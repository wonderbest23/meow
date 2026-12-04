/*
 * 대화 크레딧 설정 — 환경값 이름과 기본값을 한 곳에. 가격 · 한도 숫자는 코드에 없다(사장님이 정해 넣는다 — PR 본문 '후보 3안').
 * 구조는 참고 앱 앱 코드 사실(vocabulary.json sources.heads.credits · plans · consumables — 저장소 밖 명세 05 §2):
 *   한도(allowance) · 기간(period day/week/month) · 다시 차는 때(reset) · 요금제별 한도(free/plus/max) · 충전 잔액(balance) · 쿠폰(tickets) ·
 *   쿠폰 한 장이 한도의 몇 %를 채우나(ticket_fraction_pct) · 자동 사용(credit_auto_use · ticket_auto_use — 기본 꺼짐, 명세 05 ④-7).
 *
 *   TALK_CREDITS_ENABLED        "1" 일 때만 계량기가 돈다(기본 꺼짐). 켜도 운영자 계정만(lib/credits/server.ts)
 *   TALK_CREDIT_KRW             AI 원가 몇 원이 1크레딧인가(비움 = 설정 대기 → 계량기 안 돎, 기존 하루 말 횟수 그대로)
 *   TALK_CREDIT_PERIOD          day | week | month (비움 = day — 참고 앱 실측: 하루 한도)
 *   TALK_CREDIT_RESET_HOUR      다시 차는 한국 시각 0~23 (비움 = 4 — 참고 앱 실측: 매일 새벽 4시)
 *   TALK_CREDITS_FREE · _PLUS · _MAX  요금제별 기간 한도(크레딧). FREE 가 비면 설정 대기, PLUS · MAX 가 비면 그 요금제는 없다
 *   TALK_CREDITS_WEEKLY_PLUS · _MAX   요금제 목록의 weekly_credits 칸(참고 앱 plans.items[].weekly_credits) — 보이기만, 비움 = 없음
 *   TALK_TICKET_FRACTION_PCT    쿠폰 한 장이 기간 한도의 몇 %를 다시 채우나(비움 = 100 — 앱 코드 사실 '한도를 한 번 다시 채움')
 *   TALK_PRICE_PLUS · TALK_PRICE_MAX  요금제 값(원, 부가세 포함, TALK_PLAN_DAYS 일 이용권). 비움 = 팔지 않음
 *   TALK_PLAN_DAYS              요금제 한 번 결제로 쓰는 날(비움 = 30)
 *   TALK_TOPUP_PACKS            충전 묶음 "값:크레딧,값:크레딧"(원). 비움 = 충전 팔지 않음
 *   TALK_TICKET_PRICE           초기화 쿠폰 1장 값(원). 비움 = 팔지 않음
 * 값은 코드 · 로그 · 응답에 그대로 싣지 않고 손님 화면에는 %와 다시 차는 때만 보인다(R-USE-1).
 * 규칙 시험: scripts/talk-credits.test.ts
 */
type Env = Record<string, string | undefined>;

export const TALK_CREDITS_ENABLED_ENV = "TALK_CREDITS_ENABLED";
export const CREDIT_PERIODS = ["day", "week", "month"] as const;
export type CreditPeriod = (typeof CREDIT_PERIODS)[number];
export const CREDIT_PLANS = ["free", "plus", "max"] as const;
export type CreditPlan = (typeof CREDIT_PLANS)[number];
/** 요금제 이름 — 참고 앱 id(free · plus · max) 그대로, 보이는 이름은 우리 말 */
export const CREDIT_PLAN_LABELS: Record<CreditPlan, string> = { free: "기본", plus: "플러스", max: "맥스" };
/** 쿠폰 종류 — 앱 코드 아이콘 이름 reset-ticket-icon-ticket(산 · 받은 쿠폰) · reset-ticket-icon-users(초대 보상) */
export const TICKET_KINDS = ["reset", "invite"] as const;
export type TicketKind = (typeof TICKET_KINDS)[number];
export const TICKET_LABEL = "초기화 쿠폰";

export type CreditSettings = {
  /** 한도에 닿으면 충전 잔액을 자동으로 쓴다(credit_auto_use) — 기본 꺼짐 */
  creditAutoUse: boolean;
  /** 한도에 닿으면 쿠폰을 자동으로 쓴다(ticket_auto_use) — 기본 꺼짐 */
  ticketAutoUse: boolean;
  /** 자동 사용 순서(auto_use_order) — 앱 코드 사실: ① 기본 한도 → ② 쿠폰 → ③ 충전 잔액 */
  autoUseOrder: "ticket_first" | "credit_first";
  /** 쿠폰 쓰는 순서(ticket_order) */
  ticketOrder: TicketKind[];
  /** 손님이 직접 '충전 크레딧 쓰기'(credit_balance_use)를 누른 창의 끝 — 그 창 동안 credit_spending */
  spendingUntil: string | null;
};
export const DEFAULT_CREDIT_SETTINGS: CreditSettings = Object.freeze({ creditAutoUse: false, ticketAutoUse: false, autoUseOrder: "ticket_first", ticketOrder: ["invite", "reset"], spendingUntil: null }) as CreditSettings;

export type CreditConfig = {
  krwPerCredit: number;
  period: CreditPeriod;
  resetHour: number;
  allowance: Record<CreditPlan, number | null>;
  weekly: Record<CreditPlan, number | null>;
  ticketFractionPct: number;
  price: Record<Exclude<CreditPlan, "free">, number | null>;
  planDays: number;
  topups: Array<{ price: number; credits: number }>;
  ticketPrice: number | null;
};

const num = (raw: string | undefined, min: number, max: number): number | null => {
  const text = raw?.trim();
  if (!text || !/^\d{1,9}(\.\d{1,4})?$/.test(text)) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
};
const whole = (raw: string | undefined, min: number, max: number) => { const value = num(raw, min, max); return value === null ? null : Math.floor(value); };

export const creditsEnabled = (env: Env = process.env) => env[TALK_CREDITS_ENABLED_ENV]?.trim() === "1";

/** 설정 — 꺼져 있거나 숫자를 안 정했으면 null(계량기는 돌지 않고 기존 하루 말 횟수가 그대로 문이다) */
export function creditConfig(env: Env = process.env): CreditConfig | null {
  if (!creditsEnabled(env)) return null;
  const krwPerCredit = num(env.TALK_CREDIT_KRW, 0.0001, 100_000);
  const free = whole(env.TALK_CREDITS_FREE, 0, 100_000_000);
  if (krwPerCredit === null || free === null) return null;
  const period = (CREDIT_PERIODS as readonly string[]).includes(env.TALK_CREDIT_PERIOD?.trim() ?? "") ? env.TALK_CREDIT_PERIOD!.trim() as CreditPeriod : "day";
  const topups = (env.TALK_TOPUP_PACKS ?? "").split(",").flatMap((pair) => {
    const [price, credits] = pair.split(":").map((part) => whole(part, 1, 100_000_000));
    return price && credits ? [{ price, credits }] : [];
  }).slice(0, 6);
  return {
    krwPerCredit, period, resetHour: whole(env.TALK_CREDIT_RESET_HOUR, 0, 23) ?? 4,
    allowance: { free, plus: whole(env.TALK_CREDITS_PLUS, 1, 100_000_000), max: whole(env.TALK_CREDITS_MAX, 1, 100_000_000) },
    weekly: { free: null, plus: whole(env.TALK_CREDITS_WEEKLY_PLUS, 1, 100_000_000), max: whole(env.TALK_CREDITS_WEEKLY_MAX, 1, 100_000_000) },
    ticketFractionPct: whole(env.TALK_TICKET_FRACTION_PCT, 1, 1000) ?? 100,
    price: { plus: whole(env.TALK_PRICE_PLUS, 100, 10_000_000), max: whole(env.TALK_PRICE_MAX, 100, 10_000_000) },
    planDays: whole(env.TALK_PLAN_DAYS, 1, 366) ?? 30,
    topups, ticketPrice: whole(env.TALK_TICKET_PRICE, 100, 10_000_000),
  };
}

export const PLAN_RANK: Record<CreditPlan, number> = { free: 0, plus: 1, max: 2 };
/** 이 요금제의 기간 한도 — 없는 요금제면 기본(free) 한도 */
export const allowanceFor = (config: CreditConfig, plan: CreditPlan) => config.allowance[plan] ?? config.allowance.free ?? 0;
