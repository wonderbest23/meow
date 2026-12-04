import { AUTONOMY_LEVELS, type AutonomyLevel } from "../prefs/autonomy";
import type { TalkHistoryTurn } from "./protocol";

/*
 * 첫 대화에서 '어디까지 알아서 할까요'를 선택지로 먼저 묻는다(참고 앱 실측: 첫 대화 = 인사 → 할 수 있는 일 → 자율 단계 선택지 카드 · 명세 10 의 2-7-2 · 3-12).
 *   묻기    AI 는 도구 ask_autonomy 로 세 단계 보기를 띄울 뿐이다 — 보기 글은 이 표(AUTONOMY_LEVELS 의 이름)에서만 나온다(AI 가 짓지 않는다).
 *   고르기  손님 말이 바로 앞에 보인 단계 보기 가운데 하나와 글자 그대로 같을 때만, 서버가(AI 가 아니라) 저장한다(app/api/talk/route.ts → saveAutonomy).
 *           AI 의 도구 입력 · 웹 화면 글로는 단계가 바뀌지 않는다(lib/agent/remote/service.ts 의 같은 원칙 — AI 가 단계를 올리지 못한다).
 *   알리기  상태 덩어리에 한 줄(지금 단계 · 고른 적 있는지 · 이번 대화에서 이미 물었는지 · 방금 골랐는지)을 붙인다.
 * 카드 생김새는 지금 보기 칩(offer_choices 와 같은 choices 사건)을 그대로 쓴다 — 참고 앱 선택지 카드 모양은 아직 들어오지 않았다.
 * 규칙 시험: scripts/talk-autonomy-choice.test.ts
 */
export const AUTONOMY_QUESTION = "어디까지 알아서 할까요?";
export const AUTONOMY_STATE_MARK = "[어디까지 알아서 할까요]";

/** 보기 글 — 세 단계의 이름(표 순서 그대로) */
export const autonomyOptions = (): string[] => AUTONOMY_LEVELS.map((level) => level.label);

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((item) => b.includes(item));

/** 바로 앞 AI 차례에 보인 보기가 단계 보기였는가 */
export const shownAutonomyOptions = (shown: readonly string[] | undefined | null): boolean => Boolean(shown && sameSet(shown, autonomyOptions()));

/** 손님 말이 단계 보기 하나를 고른 것인가 — 바로 앞에 단계 보기가 보였고, 말이 그 보기 글과 글자 그대로 같을 때만. 아니면 null */
export function autonomyPicked(message: string, shown: readonly string[] | undefined | null): AutonomyLevel | null {
  if (!shownAutonomyOptions(shown)) return null;
  return AUTONOMY_LEVELS.find((level) => level.label === message.trim())?.id ?? null;
}

/** 이번 대화에서 이미 물었는가 — AI 의 앞선 말에 질문 문장이 있으면(도구를 부르기 전에 같은 질문을 말로 쓴다) */
export const autonomyAskedBefore = (history: readonly TalkHistoryTurn[]): boolean => history.some((turn) => turn.role === "assistant" && turn.text.includes("어디까지 알아서"));

/** 상태 덩어리의 한 줄 — level: 지금 단계 · chosen: 손님이 고른 적이 있는가 · picked: 이번 말로 방금 골라 저장했는가 */
export function autonomyState(input: { level: AutonomyLevel; chosen: boolean; picked: AutonomyLevel | null; askedBefore: boolean }): string {
  const label = (id: AutonomyLevel) => AUTONOMY_LEVELS.find((level) => level.id === id)?.label ?? id;
  if (input.picked) return `${AUTONOMY_STATE_MARK} 손님이 방금 보기에서 "${label(input.picked)}"를 골라 저장했어요. Confirm it in one short line (what you will do on your own and what you will still ask first), then continue with what the founder wanted. Do not ask it again.`;
  if (input.chosen) return `${AUTONOMY_STATE_MARK} 지금 "${label(input.level)}" (손님이 고름). Do not ask it unless the founder asks to change it; then call ask_autonomy.`;
  if (input.askedBefore) return `${AUTONOMY_STATE_MARK} 아직 고르지 않았어요(지금은 기본값 "${label(input.level)}"). You already asked in this conversation - do not ask again unless the founder brings it up.`;
  return `${AUTONOMY_STATE_MARK} 아직 고르지 않았어요(지금은 기본값 "${label(input.level)}"). Ask it once with ask_autonomy at the end of this turn - unless this turn starts web work or shows a card; then ask in a later turn.`;
}
