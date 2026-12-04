import type { TalkMessage } from "./protocol";

/*
 * 대화 기록에 남길 카드(선택지 · 끝난 서버 브라우저 카드)를 넣을 자리.
 * 넘겨받기가 끝나는 그 순간 결과 차례(숨은 손님 말 report — lib/talk/report.ts)가 먼저 줄을 섰을 수 있고, AI 답은 그 말 바로 뒤에 붙는다.
 * 그러면 카드가 AI 의 결과 말 뒤로 밀린다 — 끝에 결과 차례(와 그 답)만 이어져 있으면 그 앞, 아니면 맨 끝. 손님이 직접 한 말을 넘어 올라가지 않는다.
 * 규칙 시험: scripts/talk-cards.test.ts
 */
export function keptPlace(messages: TalkMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].report) return i;
    if (messages[i].role === "user") break;
  }
  return messages.length;
}
