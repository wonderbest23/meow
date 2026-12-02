/*
 * 값 출처 — 칸마다 '누가 채웠나'와 '무엇에 기대나'를 한 곳에서 다룬다(2026-12-02 사장님: 꼬리표 대신 제대로 된 기록, 덮어쓰기 · 다시 계산은 함수 하나가).
 *
 * 예전엔 출처를 메시지 번호 끝 꼬리표로만 알았다(':estimate' · ':guess:estimate' · ':said' · ':parsed:said' · ':read').
 * 무엇이 무엇을 덮는지도 저장 함수 여섯 곳에 따로 적혀 있어, 하나를 고치면 다른 곳이 깨졌다.
 * 이제 새로 쓰는 답에는 출처(source)와 그때 본 손님 조건(basedOn)을 함께 적는다. 메시지 번호는 대화와 답을 잇는 번호일 뿐, 출처를 판단하는 데 쓰지 않는다.
 * 예전에 저장한 답(source 없음)은 여기 sourceOf 한 곳에서만 꼬리표를 읽는다 — 운영 DB 구조는 그대로(같은 JSON 안의 칸 하나).
 * 화면(브라우저)에서도 쓰므로 서버 전용 모듈을 불러오지 않는다.
 */

/** 누가 채웠나 — 손님 답 · 대화에서 한 말(AI 읽기) · 첫 말에서 읽은 말(AI) · 첫 말에서 낱말 규칙이 읽은 말 · AI 짐작 · 업종 기준값 */
export type AnswerSource = "user" | "read" | "said" | "parsed" | "guess" | "estimate";
export const ANSWER_SOURCES: readonly AnswerSource[] = ["user", "read", "said", "parsed", "guess", "estimate"];

type Sourced = { messageId?: string; source?: AnswerSource; basedOn?: Record<string, string | null> } | null | undefined;

/** 이 답의 출처. 기록(source)이 먼저, 없으면(예전 답) 메시지 번호 꼬리표로 읽는다. 답이 없으면 null */
export function sourceOf(answer: Sourced): AnswerSource | null {
  if (!answer) return null;
  if (answer.source && ANSWER_SOURCES.includes(answer.source)) return answer.source;
  const id = answer.messageId ?? "";
  if (id.endsWith(":guess:estimate")) return "guess";
  if (id.endsWith(":estimate")) return "estimate";
  if (id.endsWith(":parsed:said")) return "parsed";
  if (id.endsWith(":said")) return "said";
  if (id.endsWith(":read")) return "read";
  return "user";
}

/*
 * 덮어쓰기 표 — 들어오는 출처가 이미 있는 어떤 출처의 답을 바꿀 수 있는가. 이 표 하나가 규칙이다.
 *  - 손님 답 · 대화에서 한 말: 무엇이든 바꾼다("아니 아까 말한 건 취소, 예산 천만원")
 *  - 첫 말에서 읽은 말(AI): 서비스가 채운 값(기준값 · 짐작)과 낱말 규칙이 읽은 말만 바꾼다 — 손님이 직접 답했거나 대화에서 한 말은 그대로
 *  - 낱말 규칙이 읽은 말: 기준값만
 *  - AI 짐작: 기준값과 지난 짐작(다시 짐작)만 — 손님이 한 말은 절대 덮지 않는다
 *  - 기준값: 기준값만(업종을 바꿔 다시 채울 때)
 */
export const OVERWRITES: Readonly<Record<AnswerSource, readonly AnswerSource[]>> = {
  user: ANSWER_SOURCES,
  read: ANSWER_SOURCES,
  said: ["parsed", "guess", "estimate"],
  parsed: ["estimate"],
  guess: ["guess", "estimate"],
  estimate: ["estimate"],
};
/** 비어 있거나, 표가 허락하면 쓴다 */
export function mayWrite(existing: Sourced, incoming: AnswerSource): boolean {
  const now = sourceOf(existing);
  return now === null || OVERWRITES[incoming].includes(now);
}

/** 서비스가 채운 값(업종 기준값 · AI 짐작) — 손님이 한 말이 아니다. 화면에는 '채운 값'으로 보인다 */
export const isServiceFilled = (answer: Sourced) => { const source = sourceOf(answer); return source === "estimate" || source === "guess"; };
/** 첫 말에서 알아들은 값(AI 읽기 · 낱말 규칙) — 화면에는 '이렇게 알아들었어요'로 보인다 */
export const isHeard = (answer: Sourced) => { const source = sourceOf(answer); return source === "said" || source === "parsed"; };

/*
 * 다시 계산 — 짐작은 손님 조건에 기댄다. 짐작할 때 본 조건을 basedOn 에 남기고, 지금 조건과 다르면 '오래된 값'이다.
 * 사업 방향을 정리하기 직전 다시 짐작(intake-service refitGuesses)이 오래된 칸만 고친다. 손님이 답하거나 말한 값은 오래되지 않는다.
 */
export const GUESS_INPUTS = ["budget", "hoursPerWeek"] as const;
type InputQuestion = { id: string; fieldKey?: string };
type InputAnswer = { status: string; value: unknown; messageId?: string; source?: AnswerSource } | undefined;
/** 지금 손님이 직접 정한 조건(서비스가 채운 값은 '모름'으로 본다) — 질문 칸 이름 → 값 글 */
export function founderInputsFrom(questions: readonly InputQuestion[], answers: Record<string, InputAnswer>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const key of GUESS_INPUTS) {
    const question = questions.find(item => item.fieldKey === key || item.id === key);
    const answer = question ? answers[question.id] : undefined;
    out[key] = answer && answer.status === "answered" && !isServiceFilled(answer) && answer.value !== null && answer.value !== undefined ? String(answer.value) : null;
  }
  return out;
}
/** 다시 계산할 값인가 — 서비스가 채운 값이고, 그때 본 조건과 지금 조건이 다르다. 기록이 없는 예전 짐작은 손님이 조건을 하나라도 정했으면 오래된 값으로 본다 */
export function isStale(answer: Sourced & { status?: string }, inputsNow: Record<string, string | null>): boolean {
  if (!answer || answer.status === "unknown" || !isServiceFilled(answer)) return false;
  if (!answer.basedOn) return Object.values(inputsNow).some(value => value !== null);
  return Object.keys(inputsNow).some(key => (answer.basedOn?.[key] ?? null) !== inputsNow[key]);
}

// 서버 쪽 편의 — 사업 상태에서 바로 부른다(intake-core 의 질문 목록을 쓴다)
import type { CoachState } from "./coach";
import type { IntakeState } from "./intake-types";
type QuestionLister = (intake: IntakeState, coach: CoachState) => InputQuestion[];
let listQuestions: QuestionLister | null = null;
/** intake-core 가 질문 목록 함수를 알려 준다(서로 부르지 않게) */
export function registerQuestionLister(lister: QuestionLister) { listQuestions = lister; }
export function founderInputs(coach: CoachState, intake: IntakeState): Record<string, string | null> {
  return founderInputsFrom(listQuestions ? listQuestions(intake, coach) : GUESS_INPUTS.map(key => ({ id: key, fieldKey: key })), intake.answers);
}
