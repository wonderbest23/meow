import { exhaustedErrorLine, resetLabel } from "../prefs/usage-period";

/*
 * 하루 대화 횟수 — 한도 문구와 '끊긴 차례'.
 *   다시 차는 시각: 한도에 닿으면 몇 시에 다시 쓸 수 있는지 한국 시각으로 말한다(lib/rate-limit.ts 가 돌려주는 retryAfterSeconds).
 *     문구는 사용량 기간 표 하나에서 나온다(lib/prefs/usage-period.ts — 내 설정 사용량 카드와 같은 말 · 같은 시각 모양)
 *   끊긴 차례: 우리 쪽 오류(서버 · AI 오류)로 끊긴 차례만 횟수에서 뺀다(명세 05 ② R-USE-5 — 손님 탓이 아닌 실패로 하루 횟수를 잃지 않게).
 *     손님이 스스로 끊은 차례는 보인 글이 없어도 돌려주지 않는다 — 예전엔 첫 글자 전에 끊으면 돌려줘서,
 *     '보내고 바로 끊기'를 되풀이하면 하루 한도 없이 AI 비용을 쓸 수 있었다(AI 는 끊기 전까지 이미 돌았다).
 *     규칙 시험: scripts/rule-client-abort-counts.test.ts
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
 * 이 차례를 하루 횟수에서 뺄까 — 우리 쪽 실패(AI 호출 실패 · 서버 오류)일 때만.
 * 손님이 끊었으면(how.aborted) 보인 글 · 카드가 있든 없든 센다. 끊었는지는 반드시 넘긴다(모르는 채로 돌려주지 않는다)
 */
export function turnWasCut(result: { reason: string }, how: { aborted: boolean }): boolean {
  return result.reason === "failed" && how.aborted === false;
}
