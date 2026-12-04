import { CREDIT_PLAN_LABELS, CREDIT_PLANS, PLAN_RANK, TICKET_KINDS, TICKET_LABEL, type CreditConfig, type CreditSettings } from "./config";
import { refillPhrase } from "./copy";
import type { CreditState } from "./ledger";
import { creditProducts } from "./orders";

/*
 * 화면에 주는 크레딧 자료 — 참고 앱 서버 응답 구조 그대로(앱 코드 사실: vocabulary.json sources.heads.credits · plans · consumables · storekit, 명세 05 §2).
 * 원가(원 · 토큰)는 싣지 않는다(R-USE-1). 초대 · 보상 칸(invite_reward · friends_reward · rewards)은 구조만 있고 값은 없음(보상 장치는 사장님 차례 — 10 §8).
 * storekit.catalog 는 웹 결제 상품(나이스페이)을 같은 모양으로 — 앱 스토어 상품 id 는 사장님이 스토어에 등록한 뒤 product_id 에 들어간다.
 */
const won = (value: number) => `${value.toLocaleString("ko-KR")}원`;
const count = (value: number) => value.toLocaleString("ko-KR");

export function creditHeads(state: CreditState, settings: CreditSettings, config: CreditConfig, now: Date) {
  const products = creditProducts(config);
  const plans = CREDIT_PLANS.filter((plan) => config.allowance[plan] !== null).map((plan) => {
    const product = products.find((item) => item.id === `plan-${plan}`);
    const credits = config.allowance[plan] ?? 0, weekly = config.weekly[plan];
    return {
      id: plan, label: CREDIT_PLAN_LABELS[plan], rank: PLAN_RANK[plan], credits, credits_text: count(credits),
      weekly_credits: weekly ?? 0, weekly_credits_text: weekly ? count(weekly) : "",
      product_ids: product ? [product.id] : [], offered: plan === "free" || Boolean(product?.price),
      upgrade_rank: Math.min(PLAN_RANK.max, PLAN_RANK[plan] + 1), upgrade_label: CREDIT_PLAN_LABELS[CREDIT_PLANS[Math.min(2, PLAN_RANK[plan] + 1)]],
      owned_product_id: state.plan === plan && product ? product.id : "", owned_price_text: state.plan === plan && product?.price ? won(product.price) : "", owned_period_unit: state.plan === plan && plan !== "free" ? "day" : "",
    };
  });
  const consumables = products.filter((item) => item.credit.kind !== "plan").map((item) => ({
    id: item.id, label: item.label, kind: item.credit.kind === "ticket" ? "reset_ticket" : "credits",
    credits: item.credit.kind === "topup" ? item.credit.credits : 0, credits_text: item.credit.kind === "topup" ? count(item.credit.credits) : "",
    ticket_count: item.credit.kind === "ticket" ? item.credit.tickets : 0, ticket_fraction_pct: item.credit.kind === "ticket" ? config.ticketFractionPct : 0,
    product_ids: item.price ? [item.id] : [], packs: [] as Array<{ count: number; credits: number; credits_text: string; product_ids: string[] }>,
  }));
  return {
    credits: {
      allowance: state.capacity, remaining: state.remaining, allowance_text: count(state.capacity), remaining_text: count(state.remaining),
      reset_label: refillPhrase(state.resetAt, now) ?? "", reset_at_epoch_ms: state.resetAt.getTime(), period: state.period,
      allowance_free: config.allowance.free, allowance_plus: config.allowance.plus, allowance_free_text: config.allowance.free === null ? "" : count(config.allowance.free), allowance_plus_text: config.allowance.plus === null ? "" : count(config.allowance.plus),
      bonus: null, bonus_text: "", balance: state.balance, balance_text: count(state.balance),
      tickets: state.tickets, tickets_by_kind: { ...state.ticketsByKind }, ticket_credits: state.ticketCredits, ticket_credits_text: count(state.ticketCredits),
      ticket_auto_use: settings.ticketAutoUse, credit_auto_use: settings.creditAutoUse, auto_use_order: settings.autoUseOrder, ticket_order: settings.ticketOrder.join(","),
      credit_spending: state.creditSpending, exhausted: state.exhausted,
      invite_reward: null, friends_reward: null, friends_reward_text: "", invite_code_claimable: false, friends_reward_claimable: false,
      percent_used: state.capacity > 0 ? Math.min(100, Math.round((state.used / state.capacity) * 100)) : 100,
      ticket_label: TICKET_LABEL, ticket_kinds: [...TICKET_KINDS],
    },
    plans: { items: plans, by_id: Object.fromEntries(plans.map((plan) => [plan.id, plan])), max_rank: PLAN_RANK.max, current: state.plan },
    consumables: { items: consumables, by_id: Object.fromEntries(consumables.map((item) => [item.id, item])), rewards: [] as unknown[] },
    storekit: {
      catalog: products.filter((item) => item.price !== null).map((item) => ({
        id: item.id, product_id: item.id, kind: item.credit.kind === "plan" ? "subs" : "inapp", display_name: item.label, description: "",
        display_price: won(item.price!), price: item.price!, currency_code: "KRW", period_unit: item.credit.kind === "plan" ? "day" : "", period_value: item.credit.kind === "plan" ? item.credit.days : 0,
        monthly_display_price: "", zero_display_price: "", intro_offer_display_price: "", intro_offer_payment_mode: "", intro_offer_eligible: false, owned: item.credit.kind === "plan" && state.plan === item.credit.plan,
      })),
      loaded: true, subscription_count: state.plan === "free" ? 0 : 1, load_failed: false, busy: false, entitled: state.plan !== "free",
    },
  };
}
export type CreditHeads = ReturnType<typeof creditHeads>;
