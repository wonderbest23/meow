import { exhaustedErrorLine, resetLabel } from "../prefs/usage-period";

/*
 * 하루 대화 횟수 — 한도 문구와 '끊긴 차례'.
 *   다시 차는 시각: 한도에 닿으면 몇 시에 다시 쓸 수 있는지 한국 시각으로 말한다(lib/rate-limit.ts 가 돌려주는 retryAfterSeconds).
 *     문구는 사용량 기간 표 하나에서 나온다(lib/prefs/usage-period.ts — 내 설정 사용량 카드와 같은 말 · 같은 시각 모양)
 *   끊긴 차례: 우리 쪽 오류로 끊긴 차례는 횟수에서 뺀다(명세 05 ② R-USE-5 — 손님 탓이 아닌 실패로 하루 횟수를 잃지 않게).
 *     AI 가 한 글자도 · 카드도 내지 못한 실패는 언제나 뺀다. 글이 조금 나간 뒤 끊긴 차례는 손님이 화면을 닫아 끊은 것이 아닐 때만 뺀다.
 *   같은 말 다시 보내기(clientMsgId): 같은 번호의 말은 하루 횟수를 두 번 세지 않는다.
 * 규칙 시험: scripts/talk-send.test.ts · scripts/usage-period.test.ts
 */

/** 지금부터 seconds 뒤를 "오늘 오후 3시 20분" · "내일 오전 9시" · "12월 6일 오전 9시" 로(한국 시각) */
export function refillAt(seconds: number, now: number): string {
  return resetLabel(new Date(now + Math.max(0, seconds) * 1000), new Date(now));
}

/** 하루 한도 문구 — 다시 차는 시각을 넣는다 */
export function dailyLimitLine(seconds: number, now: number): string {
  return exhaustedErrorLine("day", new Date(now + Math.max(0, seconds) * 1000), new Date(now));
}

/**
 * 이 차례를 하루 횟수에서 뺄까 — AI 호출이 실패했을 때만.
 * 보인 글 · 카드가 없으면 뺀다. 있으면 손님이 끊지 않았을 때(how.aborted === false)만 뺀다 — 모르면(how 없음) 센다
 */
export function turnWasCut(result: { reason: string }, shown: { text: number; cards: number }, how?: { aborted: boolean }): boolean {
  if (result.reason !== "failed") return false;
  return (shown.text === 0 && shown.cards === 0) || how?.aborted === false;
}
