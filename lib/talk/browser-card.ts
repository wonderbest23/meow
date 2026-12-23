import type { ShownStill } from "../agent/remote/still";
import type { TalkCard, TalkMessage, TalkTaskOutcome } from "./protocol";

/*
 * 대화 기록에 남는 서버 브라우저 카드(화면 넘겨받기)와 그 일의 끝 — 실행 길(서버 브라우저 · 휴대폰 안 브라우저)과 상관없이 한 길.
 *   카드가 기록으로 넘어가는 때는 둘이다: 일이 끝나는 그 순간(카드에 끝을 적는다) · 손님이 [다 했어요]로 마친 뒤(일은 아직 돈다 — 나중에 같은 일 카드의 결과로 안다).
 *   끝난 일의 카드는 빈 그림 상자 · '만료됨 · 다시 열기' · 일하던 중의 속말 없이 끝 상태 한 줄로 그린다(components/agent-browser-card.tsx).
 * 규칙 시험: scripts/rule-finished-run-card.test.ts
 */
export type RunEnd = TalkTaskOutcome["status"];
export const isRunEnd = (value: unknown): value is RunEnd => value === "done" || value === "failed" || value === "stopped";

/** 작업 카드(components/agent-run-card.tsx)가 기록에 넘길 브라우저 카드 — thumb 은 이 기기 메모리에서만 쓴다. 빈 그림 판정을 거친 것만(lib/agent/remote/still.ts shownStill) */
export type KeptBrowser = { kind: "browser"; title: string; emoji?: string; line: string; thumb?: ShownStill; ended?: RunEnd };

/** 넘기는 순간의 일 상태와 함께 — where(실행 길)는 모양을 바꾸지 않는다 */
export function keptBrowserCard(live: { title: string; emoji?: string; line: string }, run: { status?: string | null; where?: string | null }, thumb?: ShownStill | ""): KeptBrowser {
  const ended = isRunEnd(run.status) ? run.status : undefined;
  return { kind: "browser", title: live.title, ...(live.emoji ? { emoji: live.emoji } : {}), line: live.line, ...(thumb ? { thumb } : {}), ...(ended ? { ended } : {}) };
}

/** 대화 기록에 넣는 모양 — workId: 이 카드를 낸 일 카드의 번호(일이 나중에 끝나도 안다) */
export function browserTalkCard(kept: KeptBrowser, cardId: string, workId?: string): Extract<TalkCard, { kind: "browser" }> {
  return { kind: "browser", id: cardId, title: kept.title, line: kept.line, ...(kept.emoji ? { emoji: kept.emoji } : {}), ...(workId ? { workId } : {}), ...(kept.ended ? { ended: kept.ended } : {}) };
}

/** 이 카드의 일이 끝났나 — 카드에 적힌 끝, 아니면 같은 일 카드의 결과 */
export function browserCardEnded(messages: readonly TalkMessage[], card: Extract<TalkCard, { kind: "browser" }>): RunEnd | undefined {
  if (card.ended) return card.ended;
  if (!card.workId) return undefined;
  for (const message of messages) for (const other of message.cards ?? []) if (other.kind === "work" && other.id === card.workId) return other.outcome?.status;
  return undefined;
}
