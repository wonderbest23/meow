import type { CreditPeriod } from "./config";

/*
 * 크레딧 문구 — 참고 앱 앱 코드의 한국어 문장 구조 그대로(dex 문자열, 클래스 t73 · lq2 · ju7 — 저장소 밖 명세 05 §2 L084~L087):
 *   다 썼을 때(t73)        "오늘 크레딧을 다 썼어요. " · "이번 주 크레딧을 다 썼어요. " + {다시 차는 때} + "에 다시 채워져요."
 *   쿠폰 자동 사용(lq2)    "일일 한도에 도달해 " · "이번 주 한도에 도달해 " · "이번 달 한도에 도달해 " · "올해 한도에 도달해 " + {쿠폰} + " 1장을 자동으로 사용했어요"
 *   쿠폰 직접 사용(lq2)    {쿠폰} + " 1장을 사용했어요"
 *   잔액 자동 사용(ju7)    "일일 한도에 도달해 크레딧을 자동으로 사용하고 있어요." + 단추 "자동 사용 설정"
 * 앱 코드에 이번 달 '다 썼어요' 문장은 없다 — 같은 틀에 기간 낱말만 바꿔 넣는다(대입: t73 의 오늘 · 이번 주 문장 틀).
 * 시각은 한국 시간 "내일 오전 4시" · "12월 8일 오전 4시" — 지난 시각이면 시각을 말하지 않고 다음 기간 낱말로(R-USE-2).
 */
export const PERIOD_WORD: Record<CreditPeriod, string> = { day: "오늘", week: "이번 주", month: "이번 달" };
const LIMIT_WORD: Record<CreditPeriod, string> = { day: "일일", week: "이번 주", month: "이번 달" };
const NEXT_WORD: Record<CreditPeriod, string> = { day: "내일", week: "다음 주", month: "다음 달" };
export const AUTO_USE_SETTINGS_LABEL = "자동 사용 설정";

const KST_MS = 9 * 3_600_000;
const DAY_MS = 86_400_000;
export function resetLabel(resetAt: Date, now: Date): string {
  const at = new Date(resetAt.getTime() + KST_MS), today = new Date(now.getTime() + KST_MS);
  const days = Math.round((Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()) - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / DAY_MS);
  const hour = at.getUTCHours(), minute = at.getUTCMinutes();
  const clock = `${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}시${minute ? ` ${minute}분` : ""}`;
  return `${days <= 0 ? "오늘" : days === 1 ? "내일" : `${at.getUTCMonth() + 1}월 ${at.getUTCDate()}일`} ${clock}`;
}
/** 다시 차는 때 — 앞으로의 시각만, 지났거나 모르면 null */
export const refillPhrase = (resetAt: Date | null, now: Date) => (resetAt && resetAt.getTime() > now.getTime() ? resetLabel(resetAt, now) : null);

export function exhaustedLine(period: CreditPeriod, resetAt: Date | null, now: Date): string {
  const refill = refillPhrase(resetAt, now);
  return `${PERIOD_WORD[period]} 크레딧을 다 썼어요. ${refill ? `${refill}에` : NEXT_WORD[period]} 다시 채워져요.`;
}
export const autoUsedLine = (period: CreditPeriod, ticket: string) => `${LIMIT_WORD[period]} 한도에 도달해 ${ticket} 1장을 자동으로 사용했어요`;
export const ticketUsedLine = (ticket: string) => `${ticket} 1장을 사용했어요`;
/** 앱 코드에는 하루 판만 있다 — 주 · 달은 같은 틀에 기간 낱말(대입: ju7 문장 틀) */
export const balanceAutoLine = (period: CreditPeriod = "day") => `${LIMIT_WORD[period]} 한도에 도달해 크레딧을 자동으로 사용하고 있어요.`;
