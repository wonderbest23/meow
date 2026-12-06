import type { TalkMessage } from "./protocol";
import { settledBubbles, talkBubbles } from "./stream-events";

/*
 * 위로 올려 읽는 동안 새 답이 오면 입력창 위 작은 알약(얼굴 + 답 첫머리) — 참고 앱 실측(저장소 밖 행동 표 03 가 · 캡처 03-resend s_0027.1 · 10 §12-2). 누르면 맨 아래로.
 * 위로 올리기 시작할 때 보이던 마지막 AI 말풍선 자리(answerMark)를 적어 두고, 그 뒤로 새로 보인 첫 말풍선(newAnswerPreview)의 첫 줄을 알약에 쓴다.
 * '보인다'는 화면과 같은 함수 — 흘러나오는 중이면 다 쓴 말풍선만(lib/talk/stream-events.ts settledBubbles). 규칙 시험: scripts/talk-bubble-delivery.test.ts 2)
 */
export type AnswerMark = { id: string | null; count: number };

/** 말 하나에서 지금 화면에 보이는 AI 말풍선 — 그리는 쪽(Talk.tsx)과 같은 규칙. 손님 말 · 숨은 결과 차례(손님 쪽)는 없음 */
export function shownBubbles(message: TalkMessage, streaming: string | null): string[] {
  if (message.role !== "assistant") return [];
  return streaming === message.id && !message.parts ? settledBubbles(message.text, { keepBold: true }) : talkBubbles(message.text, message.parts, { keepBold: true });
}

/** 위로 올리기 시작할 때 — 그때 보이던 마지막 AI 말풍선 자리(없으면 처음부터 새 답) */
export function answerMark(messages: readonly TalkMessage[], streaming: string | null): AnswerMark {
  for (let index = messages.length - 1; index >= 0; index--) {
    const count = shownBubbles(messages[index], streaming).length;
    if (count) return { id: messages[index].id, count };
  }
  return { id: null, count: 0 };
}

const firstLine = (bubble: string) => bubble.replace(/\*\*/g, "").split("\n").map((line) => line.trim()).find(Boolean) ?? "";

/** 그 뒤로 새로 보인 첫 말풍선 — 알약 글은 그 첫 줄(서식 표시 없이). 없거나 기준 말이 사라졌으면(되감기 · 다시 받기) null */
export function newAnswerPreview(messages: readonly TalkMessage[], streaming: string | null, mark: AnswerMark): { id: string; text: string } | null {
  const start = mark.id === null ? 0 : messages.findIndex((message) => message.id === mark.id);
  if (start < 0) return null;
  for (let index = start; index < messages.length; index++) {
    const shown = shownBubbles(messages[index], streaming), from = mark.id !== null && index === start ? mark.count : 0;
    if (shown.length > from) return { id: messages[index].id, text: firstLine(shown[from]) };
  }
  return null;
}
