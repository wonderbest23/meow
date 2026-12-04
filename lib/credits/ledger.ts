import { allowanceFor, TICKET_KINDS, TICKET_LABEL, type CreditConfig, type CreditPeriod, type CreditPlan, type CreditSettings, type TicketKind } from "./config";
import { autoUsedLine, AUTO_USE_SETTINGS_LABEL, balanceAutoLine, ticketUsedLine } from "./copy";
import { creditWindow } from "./period";

/*
 * 크레딧 장부 — 순수 함수(저장은 lib/credits/store*.ts, 문은 lib/credits/meter.ts).
 * 장부 한 줄 = 일 하나(표 talk_credit_ledger): 차례 하나를 깎은 것(turn) · 쿠폰 직접 쓰기(ticket_use) · 쿠폰 받기(ticket_grant) · 잔액 받기(balance_grant).
 * 산 것(요금제 · 충전 · 쿠폰)은 결제 주문에서 읽는다(lib/credits/orders.ts — 환불된 주문은 저절로 빠진다).
 *
 * 남음   = 이 창의 한도(요금제별) + 이 창에서 쓴 쿠폰이 채운 몫 − 이 창에서 기본 한도로 쓴 몫 (0 아래로 내려가지 않는다)
 * 잔액   = 산 충전 + 받은 잔액 − 잔액으로 쓴 몫 (0 아래 없음)
 * 쿠폰   = 산 쿠폰 + 받은 쿠폰 − 쓴 쿠폰, 종류별 (0 아래 없음)
 * 깎는 순서(앱 코드 사실, 명세 05 §2 L083): ① 기본 한도 → ② (켜 두면) 쿠폰 자동 사용 = 한도를 한 번 다시 채움 → ③ (켜 두면) 충전 잔액.
 *   auto_use_order 가 credit_first 면 ②와 ③을 바꾼다. 그래도 남는 몫은 absorbed 로 적기만 한다(손님을 음수로 만들지 않는다 — 차례는 이미 끝났다).
 * 규칙 시험: scripts/talk-credits.test.ts
 */
export type CreditEntry = {
  seq: number; key: string;
  kind: "turn" | "ticket_use" | "ticket_grant" | "balance_grant";
  windowStart?: string;
  /** 기본 한도(+ 쿠폰이 채운 몫)에서 쓴 크레딧 */
  allowance: number;
  /** turn: 잔액에서 쓴 몫 · balance_grant: 받은 잔액 */
  balance: number;
  /** 남은 것이 없어 깎지 못한 몫(기록만) */
  absorbed: number;
  /** turn · ticket_use: 쓴 쿠폰 장수 · ticket_grant: 받은 장수 */
  tickets: number; ticketKind?: TicketKind;
  /** 쓴 쿠폰이 이 창에 채운 크레딧 */
  ticketCredits: number;
  /** 이 차례의 실제 AI 원가(원) — 장부 확인용, 손님에게 보이지 않는다 */
  costKrw?: number;
  at?: string;
};
export type PaidCredits = { balance: number; tickets: Partial<Record<TicketKind, number>> };

export type CreditState = {
  period: CreditPeriod; plan: CreditPlan;
  allowance: number; capacity: number; used: number; remaining: number;
  windowStart: Date; resetAt: Date;
  balance: number; tickets: number; ticketsByKind: Record<TicketKind, number>; ticketCredits: number;
  exhausted: boolean; creditSpending: boolean; balanceUsedInWindow: boolean;
};
export type CreditNotice = { code: "credit_ticket_auto_used" | "credit_balance_auto_used" | "credit_ticket_used"; text: string; action?: { id: "auto_use_settings"; label: string } };

const pos = (value: number) => (Number.isFinite(value) && value > 0 ? value : 0);

export function creditState(input: { entries: CreditEntry[]; paid: PaidCredits; now: Date; config: CreditConfig; plan: CreditPlan; settings?: CreditSettings }): CreditState {
  const { config, now } = input;
  const { start, resetAt } = creditWindow(now, config.period, config.resetHour);
  const startIso = start.toISOString();
  const allowance = allowanceFor(config, input.plan);
  let used = 0, refill = 0, granted = 0, spent = 0, balanceUsedInWindow = false;
  const tickets = Object.fromEntries(TICKET_KINDS.map((kind) => [kind, pos(input.paid.tickets[kind] ?? 0)])) as Record<TicketKind, number>;
  for (const entry of input.entries) {
    const here = entry.windowStart && new Date(entry.windowStart).toISOString() === startIso;
    if (entry.kind === "turn" || entry.kind === "ticket_use") {
      if (here) { used += entry.kind === "turn" ? pos(entry.allowance) : 0; refill += pos(entry.ticketCredits); }
      if (entry.ticketKind) tickets[entry.ticketKind] -= pos(entry.tickets);
      if (entry.kind === "turn") { spent += pos(entry.balance); if (here && entry.balance > 0) balanceUsedInWindow = true; }
    } else if (entry.kind === "ticket_grant" && entry.ticketKind) tickets[entry.ticketKind] += pos(entry.tickets);
    else if (entry.kind === "balance_grant") granted += pos(entry.balance);
  }
  for (const kind of TICKET_KINDS) tickets[kind] = Math.max(0, tickets[kind]);
  const capacity = allowance + refill;
  const remaining = Math.max(0, capacity - used);
  const balance = Math.max(0, pos(input.paid.balance) + granted - spent);
  const ticketCount = TICKET_KINDS.reduce((sum, kind) => sum + tickets[kind], 0);
  const creditSpending = Boolean(input.settings?.spendingUntil && Date.parse(input.settings.spendingUntil) > now.getTime());
  return {
    period: config.period, plan: input.plan, allowance, capacity, used: Math.min(used, capacity), remaining, windowStart: start, resetAt,
    balance, tickets: ticketCount, ticketsByKind: tickets, ticketCredits: Math.max(1, Math.round(allowance * config.ticketFractionPct / 100)),
    exhausted: remaining <= 0, creditSpending, balanceUsedInWindow,
  };
}

/** AI 원가(원) → 크레딧(올림, 0 이상 정수) */
export function creditsFor(costKrw: number, krwPerCredit: number): number {
  if (!Number.isFinite(costKrw) || costKrw <= 0 || !Number.isFinite(krwPerCredit) || krwPerCredit <= 0) return 0;
  return Math.ceil(costKrw / krwPerCredit - 1e-9);
}

/** 다음 차례를 받을 수 있나 — 남음이 있거나, 켜 둔 자동 사용으로 이어 갈 것이 있을 때만 */
export function admitTurn(state: CreditState, settings: CreditSettings): { ok: true; via: "allowance" | "ticket" | "balance" } | { ok: false } {
  if (state.remaining > 0) return { ok: true, via: "allowance" };
  const ticket = settings.ticketAutoUse && state.tickets > 0, balance = (settings.creditAutoUse || state.creditSpending) && state.balance > 0;
  if (settings.autoUseOrder === "credit_first" ? balance : ticket) return { ok: true, via: settings.autoUseOrder === "credit_first" ? "balance" : "ticket" };
  if (settings.autoUseOrder === "credit_first" ? ticket : balance) return { ok: true, via: settings.autoUseOrder === "credit_first" ? "ticket" : "balance" };
  return { ok: false };
}

const nextTicket = (state: CreditState, settings: CreditSettings): TicketKind | null =>
  [...settings.ticketOrder, ...TICKET_KINDS].find((kind) => state.ticketsByKind[kind] > 0) ?? null;

/** 차례 하나를 깎는 장부 한 줄 + 대화에 남길 알림 — 저장은 하지 않는다 */
export function planCharge(state: CreditState, settings: CreditSettings, credits: number): { entry: Omit<CreditEntry, "seq" | "key">; notices: CreditNotice[] } {
  let left = Math.max(0, Math.floor(credits));
  const entry: Omit<CreditEntry, "seq" | "key"> = { kind: "turn", windowStart: state.windowStart.toISOString(), allowance: 0, balance: 0, absorbed: 0, tickets: 0, ticketCredits: 0 };
  const notices: CreditNotice[] = [];
  const fromAllowance = Math.min(left, state.remaining);
  entry.allowance += fromAllowance; left -= fromAllowance;
  const useTicket = () => {
    if (left <= 0 || !settings.ticketAutoUse) return;
    const kind = nextTicket(state, settings);
    if (!kind) return;
    entry.tickets = 1; entry.ticketKind = kind; entry.ticketCredits = state.ticketCredits;
    const take = Math.min(left, state.ticketCredits);
    entry.allowance += take; left -= take;
    notices.push({ code: "credit_ticket_auto_used", text: autoUsedLine(state.period, TICKET_LABEL), action: { id: "auto_use_settings", label: AUTO_USE_SETTINGS_LABEL } });
  };
  const useBalance = () => {
    if (left <= 0 || !(settings.creditAutoUse || state.creditSpending) || state.balance <= 0) return;
    const take = Math.min(left, state.balance);
    entry.balance = take; left -= take;
    // 자동으로 쓰기 시작한 그 창에서 한 번만 알린다(직접 '충전 크레딧 쓰기'를 누른 경우는 알리지 않는다)
    if (settings.creditAutoUse && !state.creditSpending && !state.balanceUsedInWindow) notices.push({ code: "credit_balance_auto_used", text: balanceAutoLine(state.period), action: { id: "auto_use_settings", label: AUTO_USE_SETTINGS_LABEL } });
  };
  if (settings.autoUseOrder === "credit_first") { useBalance(); useTicket(); } else { useTicket(); useBalance(); }
  entry.absorbed = left;
  return { entry, notices };
}

/** 쿠폰 직접 쓰기(credit_ticket_use) — 이 창의 한도를 한 번 다시 채운다 */
export function planTicketUse(state: CreditState, kind: TicketKind | null): { entry: Omit<CreditEntry, "seq" | "key">; notice: CreditNotice } | null {
  const pick = kind && state.ticketsByKind[kind] > 0 ? kind : TICKET_KINDS.find((item) => state.ticketsByKind[item] > 0) ?? null;
  if (!pick) return null;
  return { entry: { kind: "ticket_use", windowStart: state.windowStart.toISOString(), allowance: 0, balance: 0, absorbed: 0, tickets: 1, ticketKind: pick, ticketCredits: state.ticketCredits }, notice: { code: "credit_ticket_used", text: ticketUsedLine(TICKET_LABEL) } };
}
