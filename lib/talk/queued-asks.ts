import type { TalkMessage } from "./protocol";

/*
 * 줄 세운 부탁 — 앞 일이 도는 중에 손님이 보낸 다른 부탁(start_work 가 queued 로 돌려준 말 · lib/talk/tools.ts WORK_ONE_AT_A_TIME.queued).
 * 화면은 그 말을 버리지 않고 기억했다가, 앞 일이 끝나고(카드에 결과) 그 일의 결과 차례도 끝나면 같은 글을 숨은 차례(again)로 다시 보낸다.
 * 손님 말풍선은 처음 보낸 그 말 하나이고, 답은 앞 일의 답 뒤에 따로 온다(참고 앱 실측 2026-12-06 06-two — 알림 말풍선 없음 · 첫 답 → 둘째 답).
 * 규칙 시험: scripts/engine-reply-shape.test.ts ①
 */
export type QueuedAsk = { runId: string; id: string };

/**
 * 지금 다시 보낼 부탁 — 앞 일이 끝났고, 그 일의 결과 차례(report)가 줄에도 없고 가는 중도 아니다.
 * waiting: 줄 선 말 번호 + 지금 가는 말 번호(없으면 null)
 */
export function dueAsks(asks: readonly QueuedAsk[], messages: readonly TalkMessage[], waiting: ReadonlyArray<string | null>): QueuedAsk[] {
  const ended = (runId: string) => messages.some((message) => message.cards?.some((card) => card.kind === "work" && card.runId === runId && Boolean(card.outcome)));
  const telling = (runId: string) => waiting.some((id) => id !== null && messages.find((message) => message.id === id)?.report?.runId === runId);
  return asks.filter((ask) => ended(ask.runId) && !telling(ask.runId));
}

/** 다시 보낼 숨은 차례 — 처음 그 말의 글 그대로, 처음 말 번호(이미 다시 보낸 말이 또 줄 섰으면 그 처음 번호). 글이 없는 말(사진만)은 다시 보내지 않는다 */
export function againTurns(due: readonly QueuedAsk[], messages: readonly TalkMessage[], makeId: () => string, now: number): TalkMessage[] {
  return due.flatMap(({ id }): TalkMessage[] => {
    const first = messages.find((message) => message.id === id);
    return first?.role === "user" && first.text.trim() ? [{ id: makeId(), role: "user", text: first.text, at: now, again: { of: first.again?.of ?? first.id } }] : [];
  });
}
