import type { TalkMessage } from "./protocol";
import { cleanTalkMessages } from "./storage";

/*
 * 화면 쪽 구멍 메우기 규칙 — 참고 앱 앱 코드 사실(명세 02 §3-3 `B/eq2.java:627-656` · `B/eq2.java:926` · `B/up2.java`).
 *   새로 온 말의 prevSeq ≤ 내가 가진 마지막 번호 → 이어진 것이니 바로 붙인다
 *   아니면(사이가 비었다) → afterSeq=내 마지막으로 빈 곳을 받는다(까닭 'live')
 *   이미 가진 번호 → 버린다
 *   logEpoch 가 바뀌면(다른 기기에서 되감음 등) 기기 기록을 버리고 서버 것으로 다시 — 보내지 못한 말만 남긴다
 * 실시간 통로가 이 규칙을 쓴다 — 방 사건(advanced: last_seq · prev_seq · element)을 liveAction 이 붙이기 · 빈 곳 받기 · 처음부터로 가르고,
 * 화면(app/plan/talk/Talk.tsx)은 lib/talk/live-apply.ts applyLive 로 그대로 한다. 열 때(attach)는 logEpoch 를 본다.
 * 규칙 시험: scripts/talk-seq.test.ts · scripts/talk-bubble-delivery.test.ts 4)
 */
/** 다시 받는 까닭 이름(`B/up2.java`) — attach 방에 들어감 · live 실시간에서 구멍 발견 · hint 서버가 '새 것 있음'만 알림 · provisional · retry · foreground */
export const TALK_SYNC_REASONS = ["attach", "live", "hint", "provisional", "retry", "foreground"] as const;
export type TalkSyncReason = (typeof TALK_SYNC_REASONS)[number];

export function placeLive(lastSeq: number, incoming: { seq: number; prevSeq: number }): "append" | "fetch" | "have" {
  if (incoming.seq <= lastSeq) return "have";
  return incoming.prevSeq <= lastSeq ? "append" : "fetch";
}
/** 내 마지막 번호 — 서버 번호가 붙은 말 가운데 가장 큰 것(없으면 0 — 대화 번호가 꺼져 있거나 아직 받지 않았다) */
export const lastSeqOf = (messages: readonly TalkMessage[]) => messages.reduce((max, message) => (typeof message.seq === "number" && message.seq > max ? message.seq : max), 0);
export type LiveAct = { act: "ignore" } | { act: "have" } | { act: "full" } | { act: "append"; message: TalkMessage } | { act: "fetch"; afterSeq: number };
const whole = (raw: unknown) => (typeof raw === "number" && Number.isSafeInteger(raw) && raw >= 0 ? raw : null);
/**
 * 방 사건 하나를 무엇으로 받을지 — 새 말(advanced)은 실어 온 말과 앞 번호(prev_seq)로 placeLive, 번호만 오면(여럿 · 보내는 중) 빈 곳 받기.
 * 대화가 지워짐(removed) · 답 준비 끝(pending 꺼짐 — 번호는 그대로)은 처음부터. 내 번호를 아직 모르면 처음부터(지금과 같다)
 */
export function liveAction(lastSeq: number, data: unknown): LiveAct {
  const room = data && typeof data === "object" ? data as Record<string, unknown> : {};
  if (room.kind === "removed" || (room.kind === "pending" && room.on === false)) return { act: "full" };
  if (room.kind !== "advanced") return { act: "ignore" };
  const last = whole(room.last_seq);
  if (lastSeq <= 0 || last === null) return { act: "full" };
  if (last <= lastSeq) return { act: "have" };
  const element = room.element && typeof room.element === "object" ? (room.element as { message?: unknown }).message : undefined;
  const message = element ? cleanTalkMessages([element])[0] : undefined;
  const prev = whole(room.prev_seq);
  if (message?.seq !== undefined && prev !== null) {
    const place = placeLive(lastSeq, { seq: message.seq, prevSeq: prev });
    return place === "append" ? { act: "append", message } : place === "have" ? { act: "have" } : { act: "fetch", afterSeq: lastSeq };
  }
  return { act: "fetch", afterSeq: lastSeq };
}
/** 처음 보는 epoch 은 바뀜이 아니다(이 기기가 아직 기억하지 않았다) */
export const epochChanged = (known: number | undefined, next: number | undefined) => known !== undefined && next !== undefined && known !== next;
/** epoch 이 바뀌었을 때 기기에 남길 말 — 서버가 본 적 없는 말(보내지 못함 · 번호 없음)만 */
export const keepAcrossEpoch = (message: TalkMessage) => Boolean(message.sendError) || message.seq === undefined;

/* ───────── 이 기기가 기억한 epoch(대화별) ───────── */
const KEY = "oneul:talk-epoch:v1";
const keyOf = (planId: string | null) => planId ?? "new";
function readAll(): Record<string, number> {
  try { const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as unknown; return raw && typeof raw === "object" ? raw as Record<string, number> : {}; } catch { return {}; }
}
export function knownEpoch(planId: string | null): number | undefined {
  if (typeof window === "undefined") return undefined;
  const value = readAll()[keyOf(planId)];
  return Number.isInteger(value) && value > 0 ? value : undefined;
}
export function rememberEpoch(planId: string | null, epoch: number | undefined) {
  if (typeof window === "undefined" || !Number.isInteger(epoch) || !epoch || epoch < 1) return;
  try { window.localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [keyOf(planId)]: epoch })); } catch { /* 저장 못 해도 다음에 다시 */ }
}
