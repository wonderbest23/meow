import type { TalkMessage } from "./protocol";
import { againKey } from "./work-line-keep";

/*
 * 줄 세운 부탁 — 앞 일이 도는 중에 손님이 보낸 다른 부탁(start_work 가 queued 로 돌려준 말 · lib/talk/tools.ts WORK_ONE_AT_A_TIME.queued).
 * 화면은 그 말을 버리지 않고 기억했다가, 앞 일이 끝나고(카드에 결과) 그 일의 결과 차례도 끝나면 그 부탁의 목표 문장(goal)만 숨은 차례(again)로 다시 보낸다.
 * 원래 글 전체를 다시 보내지 않는다 — 한 말에 일 여러 개면 이미 시작한 일까지 다시 돌기 때문(lib/talk/work-line.ts). goal 이 없는 예전 항목만 처음 글 그대로.
 * 화면이 카드를 갖지 않은 앞 일(다른 기기에서 시작 등)은 화면이 그 일을 따로 지켜보다 끝나면 ended 에 넣는다(app/plan/talk/Talk.tsx lineRuns).
 * 손님 말풍선은 처음 보낸 그 말 하나이고, 답은 앞 일의 답 뒤에 따로 온다(참고 앱 실측 2026-12-06 06-two — 알림 말풍선 없음 · 첫 답 → 둘째 답).
 * 규칙 시험: scripts/talk-work-line.test.ts · scripts/engine-reply-shape.test.ts ①
 */
export type QueuedAsk = { runId: string; id: string; /** 다시 보낼 목표 문장(120자 안팎) */ goal?: string; /** 그 차례에서 줄 선 순서(1부터) */ order: number };

/**
 * 지금 다시 보낼 부탁 — 앞 일이 끝났고, 그 일의 결과 차례(report)가 줄에도 없고 가는 중도 아니다.
 * waiting: 줄 선 말 번호 + 지금 가는 말 번호(없으면 null) · ended: 카드 없이 화면이 따로 지켜본 앞 일 가운데 끝난 것
 */
export function dueAsks(asks: readonly QueuedAsk[], messages: readonly TalkMessage[], waiting: ReadonlyArray<string | null>, endedRuns: ReadonlySet<string> = new Set()): QueuedAsk[] {
  const ended = (runId: string) => endedRuns.has(runId) || messages.some((message) => message.cards?.some((card) => card.kind === "work" && card.runId === runId && Boolean(card.outcome)));
  const telling = (runId: string) => waiting.some((id) => id !== null && messages.find((message) => message.id === id)?.report?.runId === runId);
  return asks.filter((ask) => ended(ask.runId) && !telling(ask.runId));
}

/**
 * 다시 보낼 숨은 차례 — 줄 선 순서대로 한 항목에 하나. 글은 그 항목의 목표 문장(없으면 처음 그 말의 글), 번호는 처음 말 번호(이미 다시 보낸 말이 또 줄 섰으면 그 처음 번호).
 * 글이 없으면(사진만 보낸 말) 다시 보내지 않는다
 */
export function againTurns(due: readonly QueuedAsk[], messages: readonly TalkMessage[], makeId: () => string, now: number): TalkMessage[] {
  return due.flatMap(({ id, goal, order }): TalkMessage[] => {
    const first = messages.find((message) => message.id === id);
    const text = goal?.trim() || first?.text.trim() || "";
    // 열쇠(줄 선 말 번호:순서) — 이 항목이 이미 다시 갔음을 기록에 남긴다(앱을 다시 열어도 두 번 가지 않게, lib/talk/work-line-keep.ts)
    return first?.role === "user" && text ? [{ id: makeId(), role: "user", text, at: now, again: { of: first.again?.of ?? first.id, key: againKey(id, order) } }] : [];
  });
}
