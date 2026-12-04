import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * 사업(대화)별 알림 끄기 — 참고 앱 코드 사실(명세 04 143줄): set_room_notifications(room_id, muted) → PUT api/rooms/{id}/notifications {muted}, 대화 목록 칸에 muted.
 * 우리 '방' = 사업 하나의 대화(planKey — 사업 번호, 사업 전이면 'new'). 끈 방은 서버가 아예 보내지 않는다(명세 04 214줄 16 — 기기에서 숨기지 않는다):
 *   - 예약 작업 기기 알림(lib/schedule/server.ts push) — 보내기 직전에 본다
 *   - 서버 일 알림(작업 알림 봉인 표) — 일을 시작할 때 끈 방이면 봉인 표를 싣지 않는다(작업 서버가 알릴 길이 없다)
 *   앱 안 알림 목록 · 대화 기록은 그대로 남는다(끄는 것은 밖으로 나가는 알림뿐).
 * 스위치 TALK_ROOM_MUTE_ENABLED="1" + 운영자만(기본 꺼짐). 저장: 운영 표 talk_room_prefs(마이그레이션 20261207160000), 없으면 메모리.
 * 규칙 시험: scripts/room-mute.test.ts
 */
export const ROOM_MUTE_ENV = "TALK_ROOM_MUTE_ENABLED";
export const roomMuteEnabled = (env: Record<string, string | undefined> = process.env) => env[ROOM_MUTE_ENV] === "1";
/** 사업 전 대화의 방 번호 — lib/talk/history.ts NEW_THREAD 와 같은 값(시험이 맞춰 본다. 화면 묶음이 대화 기록 코드를 끌어오지 않게 따로 둔다) */
export const NEW_ROOM = "new";
const planKeyOf = (planId: string | null | undefined) => (planId && planId.trim() ? planId : NEW_ROOM);
/** 방 번호 — 사업 번호(PLAN_ID 모양) 또는 'new'(사업 전 대화) */
const ROOM_ID = /^[A-Za-z0-9_-]{1,80}$/;
export const roomKeyOf = (roomId: unknown): string | null => (typeof roomId === "string" && (roomId === NEW_ROOM || ROOM_ID.test(roomId)) ? planKeyOf(roomId) : null);

/** 몸통 {muted} — 참/거짓이 아니면 거절(문자 'true' 도 받지 않는다) */
export function cleanMuted(body: unknown): boolean | null {
  const value = (body as { muted?: unknown } | null)?.muted;
  return typeof value === "boolean" ? value : null;
}

export const ROOM_MUTE_LINES = { off: "이 사업 알림 끄기", on: "이 사업 알림 켜기", muted: "알림 꺼짐", savedOff: "이 사업의 알림을 껐어요.", savedOn: "이 사업의 알림을 켰어요." } as const;

export interface RoomMuteStore {
  /** 끈 방 번호들 */
  muted(owner: string): Promise<string[]>;
  set(owner: string, roomKey: string, muted: boolean): Promise<void>;
  forget(owner: string): Promise<number>;
}

export function memoryRoomMuteStore(): RoomMuteStore {
  const rows = new Map<string, Set<string>>();
  return {
    async muted(owner) { return [...(rows.get(owner) ?? [])].sort(); },
    async set(owner, roomKey, muted) { const set = rows.get(owner) ?? new Set<string>(); if (muted) set.add(roomKey); else set.delete(roomKey); rows.set(owner, set); },
    async forget(owner) { const size = rows.get(owner)?.size ?? 0; rows.delete(owner); return size; },
  };
}

export function supabaseRoomMuteStore(db: SupabaseClient): RoomMuteStore {
  return {
    async muted(owner) {
      const found = await db.from("talk_room_prefs").select("plan_key").eq("owner_hash", owner).eq("muted", true).limit(500);
      if (found.error) throw new Error(`talk_room_prefs ${found.error.code ?? "error"}`);
      return (found.data ?? []).map((row) => String((row as { plan_key: unknown }).plan_key)).filter((key) => roomKeyOf(key)).sort();
    },
    async set(owner, roomKey, muted) {
      // 켠 방은 줄을 지운다(기본이 켜짐) — 표에는 끈 방만 남는다
      const result = muted
        ? await db.from("talk_room_prefs").upsert({ owner_hash: owner, plan_key: roomKey, muted: true, updated_at: new Date().toISOString() }, { onConflict: "owner_hash,plan_key" })
        : await db.from("talk_room_prefs").delete().eq("owner_hash", owner).eq("plan_key", roomKey);
      if (result.error) throw new Error(`talk_room_prefs ${result.error.code ?? "error"}`);
    },
    async forget(owner) {
      const result = await db.from("talk_room_prefs").delete({ count: "exact" }).eq("owner_hash", owner);
      if (result.error) throw new Error(`talk_room_prefs ${result.error.code ?? "error"}`);
      return result.count ?? 0;
    },
  };
}

/**
 * 보내기 직전에 묻는 한 곳 — 꺼진 방이면 true. 스위치가 꺼졌거나 저장소가 없으면 false(예전 그대로 보낸다).
 * 읽지 못하면 false — 알림 하나를 더 보내는 쪽이 손님이 기다리는 결과를 놓치는 쪽보다 낫다.
 */
export async function roomIsMuted(store: RoomMuteStore | null, owner: string, planId: string | null | undefined): Promise<boolean> {
  if (!store || !owner) return false;
  try { return (await store.muted(owner)).includes(planKeyOf(planId)); } catch { return false; }
}

export type RoomMuteResult = { status: number; body: Record<string, unknown> };
type Who = { ownerHash: string; email: string | null } | null;
export type RoomMuteDeps = { env?: Record<string, string | undefined>; isOperator(email: string | null): boolean; store: RoomMuteStore | null };
const fail = (status: number, code: string, message: string): RoomMuteResult => ({ status, body: { error: { code, message } } });
function gate(who: Who, deps: RoomMuteDeps): RoomMuteResult | { store: RoomMuteStore; owner: string } {
  if (!roomMuteEnabled(deps.env ?? process.env) || !deps.store) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  if (!who) return fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
  if (!deps.isOperator(who.email)) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  return { store: deps.store, owner: who.ownerHash };
}

/** GET /api/talk/rooms — 대화 목록 칸의 muted(끈 방 번호들) */
export async function listRoomMutes(who: Who, deps: RoomMuteDeps): Promise<RoomMuteResult> {
  const open = gate(who, deps);
  if ("status" in open) return open;
  try { return { status: 200, body: { muted: await open.store.muted(open.owner) } }; } catch { return fail(503, "ROOM_MUTE_NOT_READY", "지금은 알림 설정을 읽지 못했어요."); }
}

/** PUT /api/talk/rooms/{id}/notifications {muted} — set_room_notifications */
export async function setRoomNotifications(who: Who, roomId: string, body: unknown, deps: RoomMuteDeps): Promise<RoomMuteResult> {
  const open = gate(who, deps);
  if ("status" in open) return open;
  const key = roomKeyOf(roomId);
  if (!key) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  const muted = cleanMuted(body);
  if (muted === null) return fail(400, "INVALID_MUTED", "알림을 끌지 켤지 골라 주세요.");
  try {
    await open.store.set(open.owner, key, muted);
    return { status: 200, body: { room: key, muted, line: muted ? ROOM_MUTE_LINES.savedOff : ROOM_MUTE_LINES.savedOn } };
  } catch { return fail(503, "ROOM_MUTE_NOT_SAVED", "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요."); }
}
