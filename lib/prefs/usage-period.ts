import type { TalkUsage } from "./usage";

/*
 * 사용량 기간 — 한도 문구 · 내 설정 사용량 카드가 함께 쓰는 한 표. 순수 모듈.
 * 근거(참고 앱 코드 사실, 저장소 밖 명세 05 §2): 크레딧 자료에 기간 값 period(day · week · month · year) · 다시 차는 때(reset_at) ·
 *   남음(remaining) · 다 씀(exhausted)이 있고, 다 썼을 때 문구가 기간마다 다르다('오늘 …' · '이번 주 …'). 문구는 우리 말로 쓴다.
 * 규칙(명세 05 ② R-USE-2, 시험 scripts/usage-period.test.ts):
 *   기간 낱말   기간 값마다 낱말 하나 — 다 썼을 때 · 쓴 양 · 한도 줄은 그 기간 낱말만 쓴다
 *   다시 차는 때 지난 시각(지금 포함)이면 시각을 말하지 않고 다음 기간 낱말로 말한다
 * 지금 우리 한도는 하루 하나뿐이다(자율 채팅 하루 말 수). 주 · 달 · 해 한도나 쿠폰 · 충전은 결제 쪽 결정이라 여기서 만들지 않는다.
 */
export const USAGE_PERIODS = ["day", "week", "month", "year"] as const;
export type UsagePeriod = (typeof USAGE_PERIODS)[number];

/** 이번 기간 — 문장 첫머리 */
export const PERIOD_WORD: Record<UsagePeriod, string> = { day: "오늘", week: "이번 주", month: "이번 달", year: "올해" };
/** 기간 한 칸 — 한도를 말할 때 */
export const PERIOD_SPAN: Record<UsagePeriod, string> = { day: "하루", week: "한 주", month: "한 달", year: "한 해" };
/** 다음 기간 — 다시 차는 시각을 모를 때 */
export const NEXT_WORD: Record<UsagePeriod, string> = { day: "내일", week: "다음 주", month: "다음 달", year: "내년" };

const DAY_MS = 86_400_000;
const KST_MS = 9 * 60 * 60 * 1000;
const kst = (at: Date) => new Date(at.getTime() + KST_MS);

/** 시각을 한국 시간으로 — "오늘 오전 9시" · "내일 오후 3시 20분" · "12월 7일 오전 9시" */
export function resetLabel(resetAt: Date, now: Date): string {
  const at = kst(resetAt), today = kst(now);
  const days = Math.round((Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()) - Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) / DAY_MS);
  const hour = at.getUTCHours(), minute = at.getUTCMinutes();
  const clock = `${hour < 12 ? "오전" : "오후"} ${hour % 12 || 12}시${minute ? ` ${minute}분` : ""}`;
  return `${days <= 0 ? "오늘" : days === 1 ? "내일" : `${at.getUTCMonth() + 1}월 ${at.getUTCDate()}일`} ${clock}`;
}

/** 다시 차는 때 — 앞으로의 시각만. 모르거나 지났으면 null */
export function refillPhrase(resetAt: Date | null, now: Date): string | null {
  if (!resetAt || !Number.isFinite(resetAt.getTime()) || resetAt.getTime() <= now.getTime()) return null;
  return resetLabel(resetAt, now);
}

/** 다 썼을 때 한 줄 — 자율 채팅 한도 거절 · 사용량 카드가 같이 쓴다 */
export function exhaustedLine(period: UsagePeriod, resetAt: Date | null, now: Date): string {
  const refill = refillPhrase(resetAt, now);
  return `${PERIOD_WORD[period]} 쓸 수 있는 대화를 다 썼어요. ${refill ? `${refill}에` : NEXT_WORD[period]} 다시 채워져요.`;
}
/** 보내다 막혔을 때(오류 답) — 못 한 것 + 할 일 두 부분(명세 01 ② E-30, scripts/talk-error-shape.test.ts) */
export function exhaustedErrorLine(period: UsagePeriod, resetAt: Date | null, now: Date): string {
  const refill = refillPhrase(resetAt, now);
  return `${PERIOD_WORD[period]} 쓸 수 있는 대화를 다 써서 보내지 못했어요. ${refill ? `${refill}에` : NEXT_WORD[period]} 다시 채워지니 그때 보내 주세요.`;
}

export type UsageSummary = { percent: number | null; headline: string; detail: string; /** 쓴 수 — 모르면 null */ used: number | null; limit: number; remaining: number | null; exhausted: boolean };

/** 화면에 보일 두 줄 + 막대(%) + 남음 · 다 씀 — 쓴 양을 모르거나 한도가 0 이면 percent 는 null(막대를 그리지 않는다) */
export function usageSummary(usage: TalkUsage, now: Date): UsageSummary {
  const period = usage.period ?? "day";
  if (usage.limit <= 0) return { percent: null, headline: "지금은 쓸 수 없어요", detail: `${PERIOD_SPAN[period]} 한도가 0으로 맞춰져 있어요.`, used: null, limit: 0, remaining: 0, exhausted: true };
  if (usage.used === null) return { percent: null, headline: `${PERIOD_SPAN[period]} ${usage.limit}회까지 쓸 수 있어요`, detail: `${PERIOD_WORD[period]} 쓴 양은 아직 여기서 볼 수 없어요.`, used: null, limit: usage.limit, remaining: null, exhausted: false };
  const used = Math.min(Math.max(0, Math.floor(usage.used)), usage.limit);
  const percent = used === 0 ? 0 : Math.min(100, Math.max(1, Math.round((used / usage.limit) * 100)));
  const exhausted = used >= usage.limit, refill = refillPhrase(usage.resetAt, now);
  const detail = exhausted ? exhaustedLine(period, usage.resetAt, now) : `${PERIOD_SPAN[period]} ${usage.limit}회 중 ${used}회${refill ? ` · ${refill}에 다시 채워져요` : ""}`;
  return { percent, headline: `${PERIOD_WORD[period]} ${percent}% 썼어요`, detail, used, limit: usage.limit, remaining: usage.limit - used, exhausted };
}
