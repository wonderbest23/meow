import type { CreditPeriod } from "./config";

/*
 * 크레딧 기간 창 — 한국 시각 resetHour 시에 다시 찬다(참고 앱 실측: 하루 한도가 매일 새벽 4시 초기화, 명세 05 §2 L082).
 *   day    그날 resetHour 시 ~ 다음 날 resetHour 시
 *   week   월요일 resetHour 시부터 한 주(대입: 한국 달력의 주 시작 = 월요일 — 참고 앱 주 시작 요일 값은 서버 값)
 *   month  1일 resetHour 시부터 다음 달 1일 resetHour 시까지
 * 공유 카운터(rate_limits)를 쓰지 않으므로 운영 DB 함수(bump_rate_limit)를 바꾸지 않고 새벽 4시 창이 된다. 순수 함수.
 */
const KST_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;

export function creditWindow(now: Date, period: CreditPeriod, resetHour: number): { start: Date; resetAt: Date } {
  // 한국 시각에서 resetHour 를 빼면 '창의 날짜'가 그냥 달력 날짜가 된다
  const shifted = new Date(now.getTime() + KST_MS - resetHour * 3_600_000);
  const y = shifted.getUTCFullYear(), m = shifted.getUTCMonth(), d = shifted.getUTCDate();
  const back = (utcMidnight: number) => new Date(utcMidnight - KST_MS + resetHour * 3_600_000);
  if (period === "month") return { start: back(Date.UTC(y, m, 1)), resetAt: back(Date.UTC(y, m + 1, 1)) };
  if (period === "week") {
    const dayOfWeek = (shifted.getUTCDay() + 6) % 7; // 월 = 0
    const monday = Date.UTC(y, m, d) - dayOfWeek * DAY_MS;
    return { start: back(monday), resetAt: back(monday + 7 * DAY_MS) };
  }
  const today = Date.UTC(y, m, d);
  return { start: back(today), resetAt: back(today + DAY_MS) };
}
