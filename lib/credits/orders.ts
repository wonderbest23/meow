import { CREDIT_PLAN_LABELS, PLAN_RANK, TICKET_LABEL, type CreditConfig, type CreditPlan, type TicketKind } from "./config";
import type { PaidCredits } from "./ledger";

/*
 * 크레딧 상품 — 요금제(이용권) · 충전 · 초기화 쿠폰. 참고 앱 구조(앱 코드 사실, 명세 05 §2 L090 · L091):
 *   plans.items[] = 요금제(구독 subs) · consumables.items[] = 1회 구매(inapp — 충전 묶음 packs · 쿠폰 ticket_count).
 * 웹은 기존 나이스페이 결제 길(payment_orders)에 상품 종류 'talk-credits' 하나를 더한다 — opportunity.product = "talk-credits", opportunity.credit = 아래 모양.
 * 산 것은 끝난(done) 주문에서 읽는다 → 환불하면 주문이 refunded 가 되어 저절로 빠진다(환불 코드는 그대로). 계획서 주문(PLAN_PRODUCT_NAME)과 이름이 겹치지 않는다.
 * 웹 요금제는 정기 결제가 아니라 TALK_PLAN_DAYS 일 이용권(구현(다른 길): 나이스페이 정기결제는 빌링키 계약이 따로라 1회 결제 이용권으로 같은 결과).
 * 값(가격 · 크레딧)은 설정값(lib/credits/config.ts) — 비어 있으면 그 상품은 팔지 않는다.
 */
export const TALK_CREDIT_PRODUCT = "talk-credits" as const;
export type CreditPurchase = { kind: "plan"; plan: Exclude<CreditPlan, "free">; days: number } | { kind: "topup"; credits: number } | { kind: "ticket"; tickets: number };
export type CreditProduct = { id: string; label: string; price: number | null; credit: CreditPurchase; allowance?: number | null };

export function creditOrderName(credit: CreditPurchase): string {
  if (credit.kind === "plan") return `대화 요금제 ${CREDIT_PLAN_LABELS[credit.plan]} ${credit.days}일`;
  if (credit.kind === "topup") return `대화 크레딧 충전 ${credit.credits.toLocaleString("ko-KR")}`;
  return `${TICKET_LABEL} ${credit.tickets}장`;
}

export function creditProducts(config: CreditConfig): CreditProduct[] {
  const plans = (["plus", "max"] as const).filter((plan) => config.allowance[plan] !== null).map((plan): CreditProduct => {
    const credit: CreditPurchase = { kind: "plan", plan, days: config.planDays };
    return { id: `plan-${plan}`, label: creditOrderName(credit), price: config.price[plan], credit, allowance: config.allowance[plan] };
  });
  const topups = config.topups.map((pack): CreditProduct => { const credit: CreditPurchase = { kind: "topup", credits: pack.credits }; return { id: `topup-${pack.price}`, label: creditOrderName(credit), price: pack.price, credit }; });
  const ticket: CreditPurchase = { kind: "ticket", tickets: 1 };
  return [...plans, ...topups, { id: "ticket-1", label: creditOrderName(ticket), price: config.ticketPrice, credit: ticket }];
}
export const sellableCreditProduct = (config: CreditConfig, id: unknown) => creditProducts(config).find((item) => item.id === id && item.price !== null) ?? null;

type OrderRow = { status?: unknown; confirmed_at?: unknown; created_at?: unknown; opportunity?: unknown };
const DAY_MS = 86_400_000;

function readPurchase(value: unknown): CreditPurchase | null {
  const item = (value ?? {}) as Record<string, unknown>;
  const n = (raw: unknown) => (typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0);
  if (item.kind === "plan" && (item.plan === "plus" || item.plan === "max") && n(item.days)) return { kind: "plan", plan: item.plan, days: n(item.days) };
  if (item.kind === "topup" && n(item.credits)) return { kind: "topup", credits: n(item.credits) };
  if (item.kind === "ticket" && n(item.tickets)) return { kind: "ticket", tickets: n(item.tickets) };
  return null;
}

/** 끝난 크레딧 주문 → 지금 요금제 · 산 충전 잔액 · 산 쿠폰. 환불 · 다른 상품 주문은 뺀다 */
export function summarizeCreditOrders(rows: OrderRow[], now: Date): PaidCredits & { plan: CreditPlan; planEndsAt: string | null } {
  let plan: CreditPlan = "free", planEndsAt: number | null = null, balance = 0;
  const tickets: Partial<Record<TicketKind, number>> = {};
  for (const row of rows) {
    const opportunity = (row.opportunity ?? {}) as Record<string, unknown>;
    if (row.status !== "done" || opportunity.product !== TALK_CREDIT_PRODUCT) continue;
    const credit = readPurchase(opportunity.credit);
    if (!credit) continue;
    if (credit.kind === "topup") balance += credit.credits;
    else if (credit.kind === "ticket") tickets.reset = (tickets.reset ?? 0) + credit.tickets;
    else {
      const paidAt = Date.parse(String(row.confirmed_at ?? row.created_at ?? ""));
      const ends = Number.isFinite(paidAt) ? paidAt + credit.days * DAY_MS : 0;
      if (ends > now.getTime() && PLAN_RANK[credit.plan] >= PLAN_RANK[plan]) { plan = credit.plan; planEndsAt = Math.max(planEndsAt ?? 0, ends); }
    }
  }
  return { plan, balance, tickets, planEndsAt: planEndsAt ? new Date(planEndsAt).toISOString() : null };
}
