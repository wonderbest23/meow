import type { TalkCard } from "../talk/protocol";

/*
 * 예약 확인 카드를 기기 · 서버 기록에 둘 때 거르는 곳(lib/talk/storage.ts cleanTalkCard 가 부른다) — 순수 모듈(화면 · 서버 둘 다).
 * 예약 번호는 글자 모양만, 보기는 확정 · 그만두기 두 줄만 받는다(저장소의 값으로 다른 동작이 붙지 않게).
 */
type ScheduleCard = Extract<TalkCard, { kind: "schedule" }>;
const ID = /^[A-Za-z0-9-]{1,64}$/;
const OPTION_IDS = new Set(["confirm", "cancel"]);

export function cleanScheduleCard(card: Record<string, unknown>): ScheduleCard | null {
  if (typeof card.id !== "string" || typeof card.title !== "string" || typeof card.line !== "string") return null;
  if (typeof card.scheduleId !== "string" || !ID.test(card.scheduleId) || typeof card.question !== "string" || !card.question || card.question.length > 300) return null;
  const options = (Array.isArray(card.options) ? card.options : []).flatMap((item): ScheduleCard["options"] => {
    const option = (item ?? {}) as Record<string, unknown>;
    return typeof option.id === "string" && OPTION_IDS.has(option.id) && typeof option.label === "string" && option.label && option.label.length <= 40 ? [{ id: option.id, label: option.label }] : [];
  }).slice(0, 2);
  if (!options.length) return null;
  return { kind: "schedule", id: card.id, scheduleId: card.scheduleId, title: card.title, line: card.line, question: card.question, options };
}

/** AI 에게 다시 보낼 지난 대화의 한 줄 — 같은 초안을 또 쓰지 않게 */
export const scheduleCardLine = (card: ScheduleCard) => `(예약 확인 카드: ${card.title} — ${card.line}. 손님이 [예약하기]를 눌러야 확정돼요)`;
