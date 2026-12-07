import { rowToMessage, type TalkHistoryRow } from "./history";
import type { TalkMessage } from "./protocol";

/*
 * 늘 열린 실시간 통로(SSE) — 참고 앱 앱 코드(저장소 밖 명세 02 §3-1: J/ds4.java · D/eb3.java:2859-4700 · J/mz9.java:1121-1131) 그대로의 모양.
 *
 *   GET  /api/talk/events?rooms=키,키(5개까지)&after=번호,번호  → text/event-stream
 *        stream {stream_id, expires_in}                        처음 한 번 — 이 줄기의 번호와 남은 초
 *        room   {room_id, kind:"advanced", last_seq, prev_seq, element?}  새 말. prev_seq = 이 사건 앞의 마지막 번호. 새 말이 하나이고 다 됐으면 그 말(v:1)을 실어 보내고,
 *                                                                 아니면 번호만 — 화면은 앞 번호가 이어지면 붙이고 비면 빈 곳만 받는다(lib/talk/live-apply.ts)
 *        room   {room_id, kind:"pending", on, mine}            답 준비 중 켜짐/꺼짐(mine = 손님이 보낸 차례)
 *        room   {room_id, kind:"removed"}                      대화가 지워짐(다른 기기에서 새 대화로 비움)
 *        sync   {v:1, rev}                                     방 목록이 바뀜(사업이 생김 · 지워짐) — rev 는 방 키 목록의 지문
 *   POST /api/talk/events/authorization {stream_id} → {stream_id, expires_in}   만료 25초 전 연장(J/ds4.java:111-119, 185, 232-324)
 *
 *   Durable Object 없이 — 줄기가 열려 있는 동안 서버가 대화 표의 마지막 번호를 짧은 주기로 본다.
 *     대입: 보는 주기 = 다시 붙기 간격과 같은 1 · 2 · 4 · 8 · 15 · 30초(조용하면 늘이고 바뀌면 1초로)
 *     대입: expires_in = 로그인 접근 토큰 수명 1시간(3600초). 줄기는 만료 때 서버가 닫고 화면이 연장한 값으로 다시 붙는다.
 *   화면(lib/talk/live-events-client.ts): 끊기면 1 · 2 · 4 · 8 · 15 · 30초(Retry-After 머리글을 따름) · 화면이 뒤로 가면 끊고 앞으로 오면 다시 연다 · 붙은 직후 빠진 것을 받는다.
 *
 *   스위치 TALK_EVENTS_ENABLED=1(기본 꺼짐) + 운영자 + 서버 대화 기록(TALK_HISTORY_ENABLED). 꺼져 있으면 404 — 화면은 다시 붙지 않는다(지금 그대로).
 *   손님 말 · 답은 이미 서버 기록에 적힌 것만 보낸다(가리기를 거친 줄 — history.ts). 새로 적는 것은 없다.
 * 규칙 시험: scripts/talk-live-events.test.ts
 */

export const TALK_EVENTS_SWITCH = "TALK_EVENTS_ENABLED";
export function talkEventsEnabled(env?: Record<string, string | undefined>): boolean {
  const source = env ?? (typeof process !== "undefined" ? process.env : {});
  return source[TALK_EVENTS_SWITCH] === "1";
}

/** 대입: 다시 붙기 · 보는 주기 — 1 · 2 · 4 · 8 · 15 · 30초(참고 앱 다시 붙기 간격 J/ds4.java:12) */
export const LIVE_STEPS_MS = [1000, 2000, 4000, 8000, 15000, 30000] as const;
export const stepDelay = (n: number): number => LIVE_STEPS_MS[Math.min(Math.max(0, n), LIVE_STEPS_MS.length - 1)];
/** 대입: 로그인 접근 토큰 수명 1시간 */
export const STREAM_EXPIRES_S = 3600;
/** 연장은 만료 25초 전(J/ds4.java:111-119) */
export const RENEW_BEFORE_S = 25;
export const MAX_ROOMS = 5;
const ROOM_KEY = /^[^\s\u0000-\u001f,]{1,120}$/;
const STREAM_ID = /^[A-Za-z0-9_-]{16,64}$/;

export const newStreamId = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
export const validStreamId = (raw: unknown): raw is string => typeof raw === "string" && STREAM_ID.test(raw);

/** ?rooms=키,키&after=번호,번호 — 모양이 맞는 방만 5개까지, 번호가 없으면 0 */
export function parseRooms(rooms: string | null, after: string | null): Array<{ key: string; after: number }> {
  const keys = (rooms ?? "").split(",").map((item) => item.trim()).filter((item) => ROOM_KEY.test(item));
  const seqs = (after ?? "").split(",").map((item) => Number(item));
  const seen = new Set<string>();
  return keys.flatMap((key, index) => { if (seen.has(key)) return []; seen.add(key); const seq = seqs[index]; return [{ key, after: Number.isInteger(seq) && seq > 0 ? seq : 0 }]; }).slice(0, MAX_ROOMS);
}

/* ── 사건 ── */
export type LiveEvent =
  | { event: "stream"; data: { stream_id: string; expires_in: number } }
  | { event: "room"; data: { room_id: string; kind: "advanced"; last_seq: number; prev_seq: number; element?: { v: 1; message: TalkMessage } } }
  | { event: "room"; data: { room_id: string; kind: "pending"; on: boolean; mine: boolean } }
  | { event: "room"; data: { room_id: string; kind: "removed" } }
  | { event: "sync"; data: { v: 1; rev: string } };
export const LIVE_EVENT_NAMES = ["stream", "room", "sync"] as const;

/** SSE 한 덩어리 — event: 이름 / data: JSON 한 줄 / 빈 줄 */
export const sseChunk = (item: LiveEvent): string => `event: ${item.event}\ndata: ${JSON.stringify(item.data)}\n\n`;
/** 붙어 있음 확인 — 이름 없는 주석 한 줄(받는 쪽은 버린다) */
export const SSE_PING = ": ping\n\n";

/** 받는 쪽 — 덩어리를 이름과 JSON 으로. 모르는 이름 · 깨진 JSON 은 버린다 */
export function parseSse(buffer: string): { events: Array<{ event: string; data: unknown }>; rest: string } {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  const events = parts.flatMap((part) => {
    const name = /^event: (.+)$/m.exec(part)?.[1]?.trim(), data = /^data: (.+)$/m.exec(part)?.[1];
    if (!name || !data || !LIVE_EVENT_NAMES.some((item) => item === name)) return [];
    try { return [{ event: name, data: JSON.parse(data) as unknown }]; } catch { return []; }
  });
  return { events, rest };
}

/* ── 서버: 방을 본다 ── */
export type TailRead = (planKey: string, after: number) => Promise<{ rows: TalkHistoryRow[]; lastSeq: number } | null>;
type RoomState = { seq: number; pending: boolean; known: boolean };

/** 방 키 목록의 지문 — 목록이 바뀌면 sync */
export const roomsRev = (keys: readonly string[]): string => { let hash = 0; for (const char of [...keys].sort().join("|")) hash = (hash * 31 + char.charCodeAt(0)) >>> 0; return hash.toString(36); };

/**
 * 한 번 보기 — 방마다 마지막 번호와 끝줄 상태를 보고 바뀐 것만 사건으로. 처음 본 방은 화면이 준 번호(after)를 기준으로 한다.
 * 끝 두 줄을 다시 읽으려고 마지막 번호 둘 앞부터 받는다(답이 '보내는 중'에서 끝나도 번호는 그대로 · 누구 차례의 답인지 보려고).
 */
export class RoomWatcher {
  private readonly state = new Map<string, RoomState>();
  quiet = 0;
  constructor(private readonly rooms: ReadonlyArray<{ key: string; after: number }>, private readonly read: TailRead, private readonly now: () => number = Date.now) {
    for (const room of rooms) this.state.set(room.key, { seq: room.after, pending: false, known: room.after > 0 });
  }
  async tick(): Promise<LiveEvent[]> {
    const out: LiveEvent[] = [];
    for (const { key } of this.rooms) {
      const was = this.state.get(key)!;
      const read = await this.read(key, Math.max(0, was.seq - 2)).catch(() => null);
      if (!read) continue;
      if (read.lastSeq === 0) {
        if (was.known && was.seq > 0) out.push({ event: "room", data: { room_id: key, kind: "removed" } });
        this.state.set(key, { seq: 0, pending: false, known: false });
        continue;
      }
      const fresh = read.rows.filter((row) => row.seq > was.seq);
      const last = read.rows.at(-1);
      if (read.lastSeq > was.seq) {
        const one = fresh.length === 1 && fresh[0].status !== "sending" ? fresh[0] : null;
        out.push({ event: "room", data: { room_id: key, kind: "advanced", last_seq: read.lastSeq, prev_seq: was.seq, ...(one ? { element: { v: 1 as const, message: rowToMessage(one, this.now()) } } : {}) } });
      }
      // 답 준비 중 — 끝줄이 '보내는 중'인 오늘창업 답이거나, 손님 말 뒤로 아직 답 줄이 없을 때
      const pending = Boolean(last && ((last.role === "assistant" && last.status === "sending") || (last.role === "user" && last.status === "received")));
      if (pending !== was.pending) out.push({ event: "room", data: { room_id: key, kind: "pending", on: pending, mine: last?.role === "user" || read.rows.at(-2)?.role === "user" } });
      this.state.set(key, { seq: read.lastSeq, pending, known: true });
    }
    this.quiet = out.length ? 0 : this.quiet + 1;
    return out;
  }
  /** 다음에 볼 때까지 — 바뀌었으면 1초, 조용할수록 늘여 30초까지 */
  get nextDelay(): number { return stepDelay(this.quiet); }
}

/* ── 화면: 다시 붙기 ── */

/** 다시 붙을 때까지 — Retry-After(초)가 있으면 그것, 없으면 n 번째 간격 */
export function reconnectDelay(attempt: number, retryAfter: string | null): number {
  const seconds = retryAfter !== null && /^\d{1,4}$/.test(retryAfter.trim()) ? Number(retryAfter) : NaN;
  return Number.isFinite(seconds) ? Math.min(seconds, 300) * 1000 : stepDelay(attempt);
}
/** 다시 붙지 않는 답 — 꺼짐 · 로그인 · 운영자 아님(지금 그대로 쓰는 화면에 요청을 더하지 않는다) */
export const liveGiveUp = (status: number): boolean => status === 401 || status === 403 || status === 404;
/** 연장할 때 — 만료 25초 전(남은 시간이 그보다 짧으면 곧바로) */
export const renewAfterMs = (expiresIn: number): number => Math.max(0, expiresIn - RENEW_BEFORE_S) * 1000;
