/*
 * 보상형 펀딩(실제 돈) 설정 한 곳 — 이름만 여기 있고 값은 어디에도 적지 않는다.
 *   FUNDING_REAL_ENABLED       "1" 일 때만 길 · 화면이 있다(기본 꺼짐 — ops/feature-switches.ts: 사장님 '병합해' · 수수료율 · 약관 글 넣기 뒤).
 *                              꺼져 있으면 /api/funding/** 은 404, /plan/funding/** 은 화면이 없다(notFound), 찾아보기의 실제 모집 띠도 없다.
 *   FUNDING_FEE_RATE_BPS       오늘창업 수수료율(만분율 정수, 예: 500 = 5%). **사장님이 정한다** — 기본값이 없다.
 *                              없거나 모양이 틀리면 null → 모집을 확인 · 공개할 수 없다(lib/funding/domain.ts publishBlockers).
 *   FUNDING_CHARGE_MODE        "immediate"(기본 — 지금 연결된 일반 카드 결제창 → 승인, 미달이면 전부 자동 취소) | "reserve"(빌링키 결제 예약).
 *                              reserve 는 FUNDING_BILLING_CONTRACTED=1(나이스페이 빌링 계약 뒤)일 때만 골라진다 — 아니면 immediate.
 *   FUNDING_SELLER_MODEL       "direct"(기본 — 오늘창업이 파는 곳, 창업자는 만드는 곳(공급자)) | "broker"(나중 — 중개형).
 *                              broker 는 FUNDING_PAYOUT_CONTRACTED=1(나이스페이 지급대행 계약 뒤)일 때만 골라진다 — 아니면 direct.
 *                              까닭: 중개자가 참여금을 우리 계좌로 받아 제3자 판매자에게 넘기면 전자지급결제대행 등록 문제가 생긴다. 우리가 판매 당사자면 일반 통신판매(예약 판매)다.
 *   FUNDING_FIRST_PAYOUT_BPS   1차 지급 비율(만분율, 기본 5000 = 공급가의 50%). 나머지는 '보냈어요' + 청약철회 7일 뒤 2차. 까닭: 환불 재원.
 *   FUNDING_MAX_GOAL           1단계 목표 금액 상한(원, 기본 500만 원 — 사장님이 정하면 그 값). 넘으면 공개 불가 · 화면에 적는다.
 * 1단계 안전장치는 아래 FUNDING_SAFETY 한 표(규칙 시험 scripts/funding-rules.test.ts 가 잠근다).
 * 빌링키 · 창업자 정산 계좌는 연결 열쇠 고리(CONNECT_VAULT_KEY)로 봉인한다 — 까닭은 lib/funding/billkey-vault.ts 머리 주석.
 * 날짜는 모두 한국 시간(KST) 기준 — 아래 kst* 함수 한 곳에서만 계산한다.
 */
export const FUNDING_REAL_ENV = "FUNDING_REAL_ENABLED";
export const FUNDING_FEE_ENV = "FUNDING_FEE_RATE_BPS";
export const FUNDING_MODE_ENV = "FUNDING_CHARGE_MODE";
export const FUNDING_SELLER_ENV = "FUNDING_SELLER_MODEL";
export const FUNDING_FIRST_PAYOUT_ENV = "FUNDING_FIRST_PAYOUT_BPS";
export const FUNDING_MAX_GOAL_ENV = "FUNDING_MAX_GOAL";
export const FUNDING_BILLING_CONTRACT_ENV = "FUNDING_BILLING_CONTRACTED";
export const FUNDING_PAYOUT_CONTRACT_ENV = "FUNDING_PAYOUT_CONTRACTED";

export type ChargeMode = "reserve" | "immediate";
export type SellerModel = "direct" | "broker";
type Env = Record<string, string | undefined>;
const envOf = (env?: Env): Env => env ?? process.env;

/** 1단계 안전장치 한 표 — 화면 · 검사 · 시험이 여기서 읽는다(숫자를 다른 곳에 적지 않는다) */
export const FUNDING_SAFETY = {
  /** 카드 결제만(가상계좌 · 계좌이체 없음) */
  cardOnly: true,
  /** 운영자가 한 건씩 확인해야 공개 */
  operatorReview: true,
  /** 모집 기간 상한(일) — 바로 결제는 참여자 카드 한도를 마감까지 묶는다 */
  maxDays: 30,
  /** 목표 금액 상한 기본값(원) — FUNDING_MAX_GOAL 이 없을 때 */
  defaultMaxGoal: 5_000_000,
  /** 1차 지급 비율 기본값(만분율) */
  defaultFirstPayoutBps: 5000,
  /** 청약철회 기간(일) — 전자상거래법 제17조 ① 1호(받은 날부터 7일). 2차 지급은 '보냈어요' 뒤 이 기간이 지나야 */
  withdrawalDays: 7,
} as const;

export const fundingRealEnabled = (env?: Env): boolean => envOf(env)[FUNDING_REAL_ENV]?.trim() === "1";

/** 수수료율(만분율). 사장님이 정하지 않았으면 null — 지어낸 기본값을 두지 않는다 */
export function fundingFeeBps(env?: Env): number | null {
  const raw = envOf(env)[FUNDING_FEE_ENV]?.trim() ?? "";
  if (!/^\d{1,4}$/.test(raw)) return null;
  const value = Number(raw);
  return value >= 0 && value <= 3000 ? value : null;
}

/** 결제 방식 — 기본 바로 결제. 결제 예약(빌링키)은 빌링 계약을 적어 둔 뒤에만 */
export function fundingChargeMode(env?: Env): ChargeMode {
  const e = envOf(env);
  return e[FUNDING_MODE_ENV]?.trim() === "reserve" && e[FUNDING_BILLING_CONTRACT_ENV]?.trim() === "1" ? "reserve" : "immediate";
}

/** 판매 모델 — 기본 직접 판매. 중개형은 지급대행 계약을 적어 둔 뒤에만 */
export function fundingSellerModel(env?: Env): SellerModel {
  const e = envOf(env);
  return e[FUNDING_SELLER_ENV]?.trim() === "broker" && e[FUNDING_PAYOUT_CONTRACT_ENV]?.trim() === "1" ? "broker" : "direct";
}

/** 1차 지급 비율(만분율, 1000~9000) — 없거나 틀리면 기본 5000 */
export function fundingFirstPayoutBps(env?: Env): number {
  const raw = envOf(env)[FUNDING_FIRST_PAYOUT_ENV]?.trim() ?? "";
  if (!/^\d{4}$/.test(raw)) return FUNDING_SAFETY.defaultFirstPayoutBps;
  const value = Number(raw);
  return value >= 1000 && value <= 9000 ? value : FUNDING_SAFETY.defaultFirstPayoutBps;
}

/** 목표 금액 상한(원) — 없거나 틀리면 기본 500만 원(1만 원 ~ 10억 원 사이만 받는다) */
export function fundingMaxGoal(env?: Env): number {
  const raw = envOf(env)[FUNDING_MAX_GOAL_ENV]?.trim() ?? "";
  if (!/^\d{5,10}$/.test(raw)) return FUNDING_SAFETY.defaultMaxGoal;
  const value = Number(raw);
  return value >= 10_000 && value <= 1_000_000_000 ? value : FUNDING_SAFETY.defaultMaxGoal;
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

/** 한국 날짜에 날을 더한다(YYYY-MM-DD) — 틀린 날짜면 빈 글 */
export function kstAddDays(day: string, days: number): string {
  const end = kstDeadlineEnd(day);
  return end ? kstDate(new Date(end.getTime() + days * DAY_MS)) : "";
}

/** 'M월 D일' — 화면 문장용 */
export const kstMonthDay = (day: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일` : "");

/** 보내는 달 YYYY-MM 이 맞는 모양인지 */
export const validShipMonth = (value: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
