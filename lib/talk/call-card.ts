import { CALL_VERB, cleanApprovalPairs, type ApprovalPair } from "../agent/run/approval";
import { outcomeOf, PHONE_OUTCOMES } from "../phone/outcome";
import type { PhoneLine } from "../phone/transcript";
import type { TalkCallCard, TalkCallLine, TalkCard, TalkMessage } from "./protocol";

/*
 * 전화 대행 카드(kind "call")의 저장 · 그림 · 기록 한 곳 — 공유 파일(storage.ts · Talk.tsx · TalkCards.tsx)에는 이 함수를 부르는 한 줄씩만.
 *   그림     승인 카드(components/agent-approval-card.tsx — 명세 09 실측) 한 장: 📞 + 무슨 전화 · 주소 줄 자리에 번호 · 이름–값(상대 · 물을 것 · 첫마디) · [취소] [걸기] + 다음 말풍선의 질문
 *            답하면 대화 기록의 '답한 승인 카드'(회색 + ✓)와 손님 말풍선(걸어 주세요. / 걸지 말고 취소해 주세요.)으로 남는다 — 서버 일의 승인과 같은 길(Talk 의 onApproved)
 *   진행     건 뒤에는 대화 안에 아무것도 그리지 않고 머리줄 상태 한 줄(명세 10 §4-4 서버 일과 같음). 통화 중 카드(받아쓰기 · 통화 끊기)는 참고 앱 실측이 없어 '실측 대기'
 *   끝       결과는 AI 말풍선 하나로(lib/phone/summary.ts summaryText — AI 를 부르지 않는다)
 *   저장     chosen(답) · live(건 뒤 통화표) · ended(결과 · 때)를 카드에 적어 둔다 — 새로 열어도 승인 카드가 다시 뜨지 않고, 통화 중이면 진행을 다시 읽는다
 *            ended 에는 받은 때(from) · 확정된 받아쓰기 줄(lines — 줄 수 · 글 길이 상한)도 — ☰ 서랍 '통화' 줄이 여는 통화 방(lib/talk/call-rooms.ts)이 읽는다.
 *            통화표(서명)는 끝나고 30분이면 읽을 수 없어 받아쓰기는 끝날 때 카드에 남긴다. AI 에게 다시 보내는 지난 대화(callCardHistory)에는 싣지 않는다
 */
export const CALL_LINE_LIMITS = { lines: 80, text: 300 } as const;
const cleanLines = (raw: unknown): TalkCallLine[] => (Array.isArray(raw) ? raw : []).flatMap((line): TalkCallLine[] => {
  const one = (line ?? {}) as { side?: unknown; text?: unknown };
  const text = typeof one.text === "string" ? one.text.replace(/\s+/g, " ").trim().slice(0, CALL_LINE_LIMITS.text) : "";
  return text && (one.side === "me" || one.side === "them") ? [{ side: one.side, text }] : [];
}).slice(0, CALL_LINE_LIMITS.lines);
/** 끝난 통화의 받아쓰기 — 확정된 줄만(진행 줄은 버린다) · 차례대로 · 상한 */
export function callEndedLines(lines: readonly PhoneLine[] | undefined): TalkCallLine[] {
  return cleanLines((lines ?? []).filter((line) => line.final).map((line) => ({ side: line.speaker === "me" ? "me" : "them", text: line.text })));
}
export type CallPatch = Partial<Pick<TalkCallCard, "chosen" | "live" | "ended">>;
const TICKET = /^[A-Za-z0-9_-]{10,4000}\.[A-Za-z0-9_-]{20,200}$/;
const str = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
export const CALL_EMOJI = "📞";
export const CALL_QUESTION = "이대로 전화를 걸까요?";

export function cleanCallCard(card: Record<string, unknown>): TalkCallCard | null {
  if (!str(card.id, 120) || !str(card.title, 80) || !str(card.line, 300) || !str(card.counterpart, 40) || !card.counterpart || !str(card.number, 30) || !/^[\d\s()+.-]{3,30}$/.test(card.number) || !str(card.disclosure, 300) || !str(card.ticket, 4300) || !TICKET.test(card.ticket)) return null;
  const questions = (Array.isArray(card.questions) ? card.questions : []).filter((item): item is string => str(item, 80) && item.trim().length > 0).slice(0, 5);
  if (!questions.length) return null;
  const ended = (card.ended ?? null) as { outcome?: unknown; at?: unknown; from?: unknown; lines?: unknown } | null;
  return {
    kind: "call", id: card.id, title: card.title, line: card.line, counterpart: card.counterpart, number: card.number, questions, disclosure: card.disclosure, ticket: card.ticket,
    ...(card.chosen === "approve" || card.chosen === "decline" ? { chosen: card.chosen } : {}),
    ...(str(card.live, 4300) && TICKET.test(card.live) ? { live: card.live } : {}),
    ...(ended && typeof ended.at === "number" && Number.isFinite(ended.at) ? { ended: { outcome: outcomeOf(ended.outcome), at: ended.at, ...(typeof ended.from === "number" && Number.isFinite(ended.from) && ended.from <= ended.at ? { from: ended.from } : {}), ...(cleanLines(ended.lines).length ? { lines: cleanLines(ended.lines) } : {}) } } : {}),
  };
}

/** AI 에게 다시 보낼 지난 대화의 한 줄 — 걸었는지 · 결과만(번호 · 통화표는 싣지 않는다) */
export function callCardHistory(card: TalkCallCard): string {
  const state = card.ended ? `끝남 — ${PHONE_OUTCOMES[outcomeOf(card.ended.outcome)].title}` : card.chosen === "decline" ? "손님이 취소" : card.live ? "통화 중" : card.chosen === "approve" ? "거는 중" : "손님 답 기다림";
  return `(전화 카드: ${card.counterpart} — ${card.title} · ${state})`;
}

/** 승인 카드에 그릴 것 — 번호는 주소 줄 자리(이름–값에 넣으면 숫자 덩어리라 가려진다), 이름–값은 승인 카드의 둑(cleanApprovalPairs)을 한 번 더 지난다 */
export function callApprovalView(card: TalkCallCard): { title: string; emoji: string; site: string; pairs: ApprovalPair[]; verb: string; question: string; keyKind: "call" } {
  return { title: card.title, emoji: CALL_EMOJI, site: card.number, pairs: cleanApprovalPairs([{ name: "상대", value: card.counterpart }, { name: "문의 내용", value: card.questions.join(" · ") }, { name: "첫 인사말", value: card.disclosure }]), verb: CALL_VERB, question: CALL_QUESTION, keyKind: "call" };
}

/** 대화 기록에서 그 카드만 고친다 */
export function patchCallCard(messages: readonly TalkMessage[], cardId: string, patch: CallPatch): TalkMessage[] {
  return messages.map((message) => (message.cards?.some((card) => card.id === cardId && card.kind === "call")
    ? { ...message, cards: message.cards.map((card): TalkCard => (card.id === cardId && card.kind === "call" ? { ...card, ...patch } : card)) }
    : message));
}
