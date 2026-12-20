import type { ReplyState } from "./server";

/*
 * 초안 글 칸(components/inquiry-reply.tsx)의 [다시 쓰기] — 사장님이 고친 글은 사장님이 모르게 바뀌지 않는다(2026-12-20 독립 대조 6차).
 *   누를 때: 고친 글이 있으면 먼저 한 줄로 묻고([그래도 다시 쓰기]), 물은 뒤에만 쓴다.
 *   답이 온 뒤: 새 초안을 받았을 때만 글 칸을 바꾼다 — 다시 쓰기가 실패해 옛 초안이 돌아오면(retryFailed) 고친 글을 그대로 둔다.
 * 규칙 시험: scripts/rule-inquiry-flow.test.ts F3
 */
export const draftEdited = (text: string, draft: string): boolean => text.trim() !== draft.trim();

export function regenStep(text: string, shown: ReplyState, confirmed: boolean): "ask" | "write" {
  return shown.kind === "ready" && draftEdited(text, shown.draft) && !confirmed ? "ask" : "write";
}

export function textAfterRegen(current: string, reply: ReplyState): string {
  return reply.kind === "ready" && !reply.retryFailed ? reply.draft : current;
}
