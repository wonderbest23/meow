/*
 * 통화 결과 — 참고 앱 코드의 결과 값 6가지(명세 05 1-1 사실: answered · no_answer · declined · busy · canceled · failed, 값 없음 = failed)와 값마다 제목 + 한 줄.
 * 제목은 짧은 이름, 한 줄은 우리 말로 썼다(참고 앱 문구를 옮기지 않았다). 표에 없는 값이 오면 '연결 실패'.
 * 규칙 시험: scripts/talk-voice-phone.test.ts P1
 */
export const PHONE_OUTCOME_KEYS = ["answered", "no_answer", "declined", "busy", "canceled", "failed"] as const;
export type PhoneOutcome = (typeof PHONE_OUTCOME_KEYS)[number];

export const PHONE_OUTCOMES: Record<PhoneOutcome, { title: string; line: string }> = {
  answered: { title: "통화 마침", line: "통화를 마쳤어요." },
  no_answer: { title: "응답 없음", line: "상대가 전화를 받지 않았어요." },
  declined: { title: "거절됨", line: "상대가 전화를 받지 않고 끊었어요." },
  busy: { title: "통화 중", line: "상대가 다른 전화를 하고 있었어요." },
  canceled: { title: "취소됨", line: "상대가 받기 전에 전화를 끊었어요." },
  failed: { title: "연결 실패", line: "전화가 연결되지 않았어요." },
};

export const outcomeOf = (value: unknown): PhoneOutcome => (PHONE_OUTCOME_KEYS as readonly unknown[]).includes(value) ? value as PhoneOutcome : "failed";
