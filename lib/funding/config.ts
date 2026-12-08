/*
 * 보상형 펀딩(실제 돈) 설정 한 곳 — 이름만 여기 있고 값은 어디에도 적지 않는다.
 *   FUNDING_REAL_ENABLED   "1" 일 때만 길 · 화면이 있다(기본 꺼짐 — ops/feature-switches.ts 의 contract: 나이스페이 빌링 · 지급대행 계약, 약관, 변호사 확인이 먼저).
 *                          꺼져 있으면 /api/funding/** 은 404, /plan/funding/** 은 화면이 없다(notFound).
 *   FUNDING_FEE_RATE_BPS   오늘창업 중개 수수료율(만분율 정수, 예: 500 = 5%). **사장님이 정한다** — 기본값이 없다.
 *                          없거나 모양이 틀리면 null → 모집을 확인 · 공개할 수 없다(lib/funding/domain.ts publishBlockers).
 *   FUNDING_CHARGE_MODE    "reserve"(결제 예약 — 권장 · 기본) | "immediate"(바로 결제 + 미달이면 전부 취소). 이 한 곳에서만 고른다.
 * 빌링키(나이스페이 bid)는 연결 열쇠 고리(CONNECT_VAULT_KEY)로 봉인한다 — 까닭은 lib/funding/billkey-vault.ts 머리 주석.
 * 날짜는 모두 한국 시간(KST) 기준 — 아래 kst* 함수 한 곳에서만 계산한다.
 */
export const FUNDING_REAL_ENV = "FUNDING_REAL_ENABLED";
export const FUNDING_FEE_ENV = "FUNDING_FEE_RATE_BPS";
export const FUNDING_MODE_ENV = "FUNDING_CHARGE_MODE";

export type ChargeMode = "reserve" | "immediate";
type Env = Record<string, string | undefined>;
const envOf = (env?: Env): Env => env ?? process.env;

export const fundingRealEnabled = (env?: Env): boolean => envOf(env)[FUNDING_REAL_ENV]?.trim() === "1";

/** 수수료율(만분율). 사장님이 정하지 않았으면 null — 지어낸 기본값을 두지 않는다 */
export function fundingFeeBps(env?: Env): number | null {
  const raw = envOf(env)[FUNDING_FEE_ENV]?.trim() ?? "";
  if (!/^\d{1,4}$/.test(raw)) return null;
  const value = Number(raw);
  return value >= 0 && value <= 3000 ? value : null;
}

export function fundingChargeMode(env?: Env): ChargeMode {
  return envOf(env)[FUNDING_MODE_ENV]?.trim() === "immediate" ? "immediate" : "reserve";
}

/* ── 한국 시간 한 곳 ── */
const KST_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 한국 날짜 YYYY-MM-DD */
export const kstDate = (at: Date): string => new Date(at.getTime() + KST_MS).toISOString().slice(0, 10);

/** 마감일(YYYY-MM-DD, 한국 날짜)의 끝 = 그날 23:59:59.999 KST 의 UTC 시각. 틀린 날짜면 null */
export function kstDeadlineEnd(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!match) return null;
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const utc = Date.UTC(year, month - 1, date);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== date) return null;
  return new Date(utc + DAY_MS - 1 - KST_MS);
}

/** 마감까지 남은 날(한국 날짜로 센다 — 마감 당일은 0, 지났으면 -1 이하) */
export function kstDaysLeft(deadlineEnd: Date, now: Date): number {
  const end = Date.parse(`${kstDate(deadlineEnd)}T00:00:00Z`);
  const today = Date.parse(`${kstDate(now)}T00:00:00Z`);
  return Math.round((end - today) / DAY_MS);
}

/** 보내는 달 YYYY-MM 이 맞는 모양인지 */
export const validShipMonth = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
