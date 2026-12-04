/*
 * 하루 대화 횟수 — 한도 문구와 '끊긴 차례'.
 *   다시 차는 시각: 한도에 닿으면 몇 시에 다시 쓸 수 있는지 한국 시각으로 말한다(lib/rate-limit.ts 가 돌려주는 retryAfterSeconds).
 *   끊긴 차례: AI 가 한 글자도 · 카드도 내지 못하고 실패한 차례는 횟수에서 뺀다(손님 탓이 아닌 실패로 하루 횟수를 잃지 않게).
 *   같은 말 다시 보내기(clientMsgId): 같은 번호의 말은 하루 횟수를 두 번 세지 않는다.
 * 규칙 시험: scripts/talk-send.test.ts
 */
const KST = 9 * 60 * 60 * 1000;

/** 지금부터 seconds 뒤를 "오늘 오후 3:20" · "내일 오전 9:00" · "12월 6일 오전 9:00" 로(한국 시각) */
export function refillAt(seconds: number, now: number): string {
  const at = new Date(now + Math.max(0, seconds) * 1000 + KST), today = new Date(now + KST);
  const dayNo = (date: Date) => Math.floor(date.getTime() / 86_400_000);
  const hour = at.getUTCHours(), clock = `${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}:${String(at.getUTCMinutes()).padStart(2, "0")}`;
  const gap = dayNo(at) - dayNo(today);
  return `${gap === 0 ? "오늘" : gap === 1 ? "내일" : `${at.getUTCMonth() + 1}월 ${at.getUTCDate()}일`} ${clock}`;
}

/** 하루 한도 문구 — 다시 차는 시각을 넣는다 */
export function dailyLimitLine(seconds: number, now: number): string {
  return `오늘 쓸 수 있는 대화를 다 써서 보내지 못했어요. ${refillAt(seconds, now)}에 다시 채워지니 그때 보내 주세요.`;
}

/** 이 차례를 하루 횟수에서 뺄까 — AI 호출이 실패했고 손님에게 보인 글 · 카드가 하나도 없을 때만 */
export function turnWasCut(result: { reason: string }, shown: { text: number; cards: number }): boolean {
  return result.reason === "failed" && shown.text === 0 && shown.cards === 0;
}
