import type { TalkMessage } from "./protocol";

/*
 * 화면 쪽 구멍 메우기 규칙 — 참고 앱 앱 코드 사실(명세 02 §3-3 `B/eq2.java:627-656` · `B/eq2.java:926` · `B/up2.java`).
 *   새로 온 말의 prevSeq ≤ 내가 가진 마지막 번호 → 이어진 것이니 바로 붙인다
 *   아니면(사이가 비었다) → afterSeq=내 마지막으로 빈 곳을 받는다(까닭 'live')
 *   이미 가진 번호 → 버린다
 *   logEpoch 가 바뀌면(다른 기기에서 되감음 등) 기기 기록을 버리고 서버 것으로 다시 — 보내지 못한 말만 남긴다
 * 실시간 통로(묶음 S3)가 이 규칙을 쓴다. 지금 화면(app/plan/talk/Talk.tsx)은 열 때(attach) logEpoch 만 본다. 규칙 시험: scripts/talk-seq.test.ts
 */
/** 다시 받는 까닭 이름(`B/up2.java`) — attach 방에 들어감 · live 실시간에서 구멍 발견 · hint 서버가 '새 것 있음'만 알림 · provisional · retry · foreground */
export const TALK_SYNC_REASONS = ["attach", "live", "hint", "provisional", "retry", "foreground"] as const;
export type TalkSyncReason = (typeof TALK_SYNC_REASONS)[number];

export function placeLive(lastSeq: number, incoming: { seq: number; prevSeq: number }): "append" | "fetch" | "have" {
  if (incoming.seq <= lastSeq) return "have";
  return incoming.prevSeq <= lastSeq ? "append" : "fetch";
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
