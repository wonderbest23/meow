import { plainText } from "./bubbles";
import { TALK_HOME } from "./entry";
import type { TalkMessage } from "./protocol";
import { talkJumpHref } from "./search";
import { listBody } from "./sentences";

/*
 * 다른 화면에 있을 때 오는 결과 알림 — 참고 앱 실측(2026-12-06 화면 065: 둘러보기 탭에 있는데 예약한 일 결과가 오자 머리줄 자리에 알림 · 대화 탭에 숫자 1).
 * 값은 lib/measured/registry.json 'talk-notice/*'. 순수 모듈(화면 · 시험이 같이 쓴다 — 시계 · 저장소는 밖에서 넣는다).
 *   언제    맡긴 일(이 기기에 적힌 끝나지 않은 일 카드 — 지킴이 lib/agent/remote/run-watch.ts 로 끝을 안다) ·
 *           예약한 일(서버가 적은 결과 줄 sch-… — GET /api/talk/notices) 결과가 왔을 때, 손님이 대화 화면이 아닌 탭 · 화면(대화 틀 TalkFrame)에 있으면.
 *   모양    머리줄 자리를 덮는 흰 알림 하나: 보낸 이 이름(굵게) / 결과 첫 줄 · AWAY_NOTICE.showMs 뒤 사라진다 · 누르면 그 대화(예약한 일은 그 말까지).
 *   겹치면  차례로 하나씩 — 앞 것이 사라지거나 눌린 뒤 다음 것.
 *   대화 화면에서는 띄우지 않는다(대화에 바로 보인다). 대화 화면에 들어오면 줄 선 알림 · 숫자를 비우고, 그동안 온 결과는 나중에 알림으로 다시 오지 않는다.
 *   숫자    대화 탭 아이콘 위 검정 숫자 표 — 알림이 사라져도 대화 화면에 들어올 때까지 남는다.
 * 같은 결과는 한 번만(이 탭이 열려 있는 동안 — 본 열쇠를 sessionStorage 에 둔다). 규칙 시험: scripts/talk-away-notice.test.ts · scripts/ui-rules.d/away-notice.mjs
 */
export const AWAY_NOTICE = {
  api: "/api/talk/notices",
  /** 한 알림이 떠 있는 시간(talk-notice/show — 캡처 사이 2~7초 → 가운데 값, 추정) */
  showMs: 4_000,
  /** 서버가 적은 결과를 묻는 간격 — 실측 없음(추정). 화면이 가려져 있으면 묻지 않는다 */
  pollMs: 10_000,
  /** 이만큼 지난 일 카드는 지켜보지 않는다 — 대입: 손님 차례 기다림 상한 24시간(규칙 handover-wait-24h) */
  recentMs: 24 * 60 * 60_000,
  /** 결과 줄 길이 상한(뒤는 화면이 … 로 자른다) */
  lineMax: 80,
  /** 줄 세우는 알림 상한 — 넘치면 가장 오래 기다린 것부터 버린다(숫자는 그대로 센다) */
  maxQueue: 5,
  /** 서버가 적는 예약한 일 결과의 말 번호 앞부분(lib/schedule/runner.ts SCHEDULE_RESULT_ID) */
  postedPrefix: "sch-",
} as const;

export type AwayNotice = { key: string; name: string; line: string; href: string };
export type AwayState = { current: AwayNotice | null; unseen: number };
export type AwayClock = { now(): number; after(fn: () => void, ms: number): () => void };
/** sessionStorage 꼴 — 없으면(시험 · 막힘) 이 화면 동안만 기억한다 */
export type AwayMemory = { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void };

const KEY = { seen: "oneulstart.away.seen", unseen: "oneulstart.away.unseen", after: "oneulstart.away.after" } as const;
const SEEN_KEEP = 60;

/** 대화 화면(아래 탭 줄 첫 칸)인가 — 여기서는 알림을 띄우지 않는다 */
export const onChatScreen = (path: string) => (path || "").replace(/\/$/, "") === TALK_HOME;

/** 알림 한 줄 — 결과 글의 첫 줄(굵게 · 목록 표시를 지운다), 상한까지 */
export function noticeLine(text: string): string {
  const first = plainText(text ?? "").replace(/\*\*/g, "").split("\n").map((line) => listBody(line).replace(/\s+/g, " ").trim()).find(Boolean) ?? "";
  return first.length > AWAY_NOTICE.lineMax ? `${first.slice(0, AWAY_NOTICE.lineMax - 1)}…` : first;
}

/** 대화 주소 — 그 대화(사업 · 사업 전)를 연다. 말 번호가 있으면 그 말까지(lib/talk/search.ts) */
export const awayHref = (planId: string | null, messageId = "") => talkJumpHref(planId, messageId);

/** 이 기기에 적힌 대화들에서 지켜볼 일 카드 — 작업 번호가 있고 결과가 없고, AWAY_NOTICE.recentMs 안에 적힌 것(같은 작업은 하나) */
export function awayWorkCards(threads: ReadonlyArray<{ planId: string | null; messages: readonly TalkMessage[] }>, now: number): Array<{ runId: string; planId: string | null; title: string }> {
  const out = new Map<string, { runId: string; planId: string | null; title: string }>();
  for (const thread of threads) for (const message of thread.messages) {
    if (now - message.at > AWAY_NOTICE.recentMs) continue;
    for (const card of message.cards ?? []) if (card.kind === "work" && card.runId && !card.outcome && !out.has(card.runId)) out.set(card.runId, { runId: card.runId, planId: thread.planId, title: card.title });
  }
  return [...out.values()];
}

/**
 * 알림 줄 — 탭 하나에 하나(화면이 바뀌어도 이어진다). 떠 있는 알림 하나 + 기다리는 줄 + 대화 탭 숫자.
 * 바뀔 때마다 듣는 쪽을 부른다(useSyncExternalStore 꼴: subscribe · snapshot).
 */
export class AwayNotices {
  private queue: AwayNotice[] = [];
  private state: AwayState;
  private stopTimer: (() => void) | null = null;
  private listeners = new Set<() => void>();
  private chat = false;
  private seenKeys: string[];
  constructor(private readonly clock: AwayClock, private readonly memory: AwayMemory | null = null) {
    this.seenKeys = this.read<string[]>(KEY.seen, []).filter((key) => typeof key === "string").slice(-SEEN_KEEP);
    const unseen = Number(this.memory?.getItem(KEY.unseen) ?? 0);
    this.state = { current: null, unseen: Number.isFinite(unseen) && unseen > 0 ? Math.floor(unseen) : 0 };
  }
  private read<T>(key: string, fallback: T): T { try { const raw = this.memory?.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; } }
  private write(key: string, value: string | null) { try { if (value === null) this.memory?.removeItem(key); else this.memory?.setItem(key, value); } catch { /* 막혀 있으면 이 화면 동안만 */ } }
  private set(next: Partial<AwayState>) {
    this.state = { ...this.state, ...next };
    this.write(KEY.unseen, this.state.unseen ? String(this.state.unseen) : null);
    for (const listener of [...this.listeners]) listener();
  }
  private remember(key: string) { this.seenKeys = [...this.seenKeys.filter((item) => item !== key), key].slice(-SEEN_KEEP); this.write(KEY.seen, JSON.stringify(this.seenKeys)); }
  private pump() {
    if (this.state.current || !this.queue.length) return;
    const next = this.queue.shift()!;
    this.stopTimer = this.clock.after(() => { this.stopTimer = null; this.set({ current: null }); this.pump(); }, AWAY_NOTICE.showMs);
    this.set({ current: next });
  }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  snapshot = (): AwayState => this.state;
  seen(key: string) { return this.seenKeys.includes(key); }
  /** 지금 화면 — 대화 화면이면 줄 선 알림 · 떠 있는 알림 · 숫자를 비운다 */
  setPath(path: string) {
    this.chat = onChatScreen(path);
    if (this.chat) this.clear();
  }
  /** 결과 하나 — 대화 화면이면 본 것으로만 적고 띄우지 않는다. 이미 본 결과면 false */
  push(notice: AwayNotice): boolean {
    if (this.seen(notice.key)) return false;
    this.remember(notice.key);
    if (this.chat) return false;
    this.queue.push(notice);
    if (this.queue.length > AWAY_NOTICE.maxQueue) this.queue.splice(0, this.queue.length - AWAY_NOTICE.maxQueue);
    this.set({ unseen: this.state.unseen + 1 });
    this.pump();
    return true;
  }
  /** 떠 있는 알림을 닫는다(눌렀거나 밀어 올렸다) — 다음 것이 곧바로 */
  dismiss() {
    if (!this.state.current) return;
    this.stopTimer?.(); this.stopTimer = null;
    this.set({ current: null });
    this.pump();
  }
  clear() {
    this.queue = [];
    this.stopTimer?.(); this.stopTimer = null;
    if (this.state.current || this.state.unseen) this.set({ current: null, unseen: 0 });
  }
  /** 서버가 적은 결과를 어디부터 물을지(서버 시각 문자열) — 대화 화면에 있는 동안은 '지금'으로 당겨 둔다(그동안 온 결과는 대화에 보였다) */
  cursor(): string | null { const raw = this.memory?.getItem(KEY.after) ?? null; return raw && Number.isFinite(Date.parse(raw)) ? raw : null; }
  setCursor(at: string | null) { this.write(KEY.after, at && Number.isFinite(Date.parse(at)) ? at : null); }
  markChatNow() { this.setCursor(new Date(this.clock.now()).toISOString()); }
}

/** GET /api/talk/notices 의 답을 읽는다 — 모양이 틀린 줄은 버린다 */
export function readPostedNotices(raw: unknown): { enabled: boolean; cursor: string | null; notices: Array<{ key: string; id: string; planId: string | null; line: string }> } {
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const notices = (Array.isArray(body.notices) ? body.notices : []).flatMap((item) => {
    const row = item && typeof item === "object" ? item as Record<string, unknown> : {};
    return typeof row.id === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(row.id) && typeof row.line === "string" && row.line.trim() && (row.planId === null || typeof row.planId === "string")
      ? [{ key: `msg:${row.id}`, id: row.id, planId: row.planId as string | null, line: noticeLine(row.line) }] : [];
  });
  return { enabled: body.enabled === true, cursor: typeof body.cursor === "string" && Number.isFinite(Date.parse(body.cursor)) ? body.cursor : null, notices };
}
