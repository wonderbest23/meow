import { TICKET_KINDS, type CreditConfig, type CreditPlan, type CreditSettings, type TicketKind } from "./config";
import { exhaustedLine } from "./copy";
import { admitTurn, creditState, creditsFor, planCharge, planTicketUse, type CreditNotice, type CreditState, type PaidCredits } from "./ledger";
import type { CreditStore } from "./store";

/*
 * 크레딧 계량기 — 문(gate: 다 쓰면 AI 를 부르기 전에 멈춤)과 깎기(charge: 차례가 끝난 뒤 실제 AI 원가만큼, 한 번만).
 * 저장소를 쓸 수 없으면(표 없음) null · "unavailable" — 부르는 쪽은 기존 하루 말 횟수만으로 이어 간다(운영 상태 ready 유지).
 * 규칙 시험: scripts/talk-credits.test.ts
 */
export type CreditMeterDeps = { store: CreditStore; config: CreditConfig; orders(ownerId: string): Promise<PaidCredits & { plan: CreditPlan }>; now(): Date };
export type ChargeResult = { status: "charged" | "duplicate" | "free" | "unavailable"; credits: number; notices: CreditNotice[] };

const MAX_TRIES = 6;

export function creditMeter(deps: CreditMeterDeps) {
  const load = async (ownerId: string): Promise<{ state: CreditState; settings: CreditSettings; lastSeq: number } | null> => {
    const now = deps.now();
    const [paid, settings] = await Promise.all([deps.orders(ownerId).catch(() => ({ balance: 0, tickets: {}, plan: "free" as const })), deps.store.settings(ownerId).catch(() => null)]);
    if (!settings) return null;
    const probe = creditState({ entries: [], paid, now, config: deps.config, plan: paid.plan, settings });
    const read = await deps.store.read(ownerId, probe.windowStart.toISOString()).catch(() => null);
    if (!read) return null;
    return { state: creditState({ entries: read.entries, paid, now, config: deps.config, plan: paid.plan, settings }), settings, lastSeq: read.lastSeq };
  };

  return {
    async state(ownerId: string) { const loaded = await load(ownerId); return loaded ? { state: loaded.state, settings: loaded.settings } : null; },

    /** 이 차례를 받을까 — 다 썼고 켜 둔 자동 사용도 없으면 기간 문구와 함께 거절 */
    async gate(ownerId: string): Promise<{ ok: true; state: CreditState } | { ok: false; line: string; state: CreditState } | null> {
      const loaded = await load(ownerId);
      if (!loaded) return null;
      return admitTurn(loaded.state, loaded.settings).ok ? { ok: true, state: loaded.state } : { ok: false, line: exhaustedLine(loaded.state.period, loaded.state.resetAt, deps.now()), state: loaded.state };
    },

    /** 차례 하나를 깎는다 — key 가 같으면 한 번만(동시에 와도) */
    async charge(ownerId: string, key: string, costKrw: number): Promise<ChargeResult> {
      const credits = creditsFor(costKrw, deps.config.krwPerCredit);
      if (credits <= 0) return { status: "free", credits: 0, notices: [] };
      for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
        const loaded = await load(ownerId);
        if (!loaded) return { status: "unavailable", credits: 0, notices: [] };
        const { entry, notices } = planCharge(loaded.state, loaded.settings, credits);
        const result = await deps.store.append(ownerId, { ...entry, seq: loaded.lastSeq + 1, key, costKrw: Math.round(costKrw * 100) / 100 }).catch(() => "unavailable" as const);
        if (result === "ok") return { status: "charged", credits, notices };
        if (result === "duplicate") return { status: "duplicate", credits: 0, notices: [] };
        if (result === "unavailable") return { status: "unavailable", credits: 0, notices: [] };
      }
      return { status: "unavailable", credits: 0, notices: [] };
    },

    /** 쿠폰 직접 쓰기(credit_ticket_use) — key 로 한 번만 */
    async useTicket(ownerId: string, kind: TicketKind | null, key: string): Promise<{ ok: boolean; notice?: CreditNotice }> {
      for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
        const loaded = await load(ownerId);
        if (!loaded) return { ok: false };
        const plan = planTicketUse(loaded.state, kind);
        if (!plan) return { ok: false };
        const result = await deps.store.append(ownerId, { ...plan.entry, seq: loaded.lastSeq + 1, key }).catch(() => "unavailable" as const);
        if (result === "ok") return { ok: true, notice: plan.notice };
        if (result !== "seq_taken") return { ok: result === "duplicate" };
      }
      return { ok: false };
    },

    /** 충전 크레딧 쓰기 시작(credit_balance_use) — 이번 창이 끝날 때까지(credit_spending) */
    async startSpending(ownerId: string): Promise<boolean> {
      const loaded = await load(ownerId);
      if (!loaded || loaded.state.balance <= 0) return false;
      return deps.store.saveSettings(ownerId, { ...loaded.settings, spendingUntil: loaded.state.resetAt.toISOString() });
    },

    /** 자동 사용 설정(credit_settings · credit_ticket_auto_use) — 모르는 값은 버린다 */
    async saveSettings(ownerId: string, patch: Record<string, unknown>): Promise<CreditSettings | null> {
      const current = await deps.store.settings(ownerId).catch(() => null);
      if (!current) return null;
      const next: CreditSettings = {
        ...current,
        ...(typeof patch.credit_auto_use === "boolean" ? { creditAutoUse: patch.credit_auto_use } : {}),
        ...(typeof patch.ticket_auto_use === "boolean" ? { ticketAutoUse: patch.ticket_auto_use } : {}),
        ...(patch.auto_use_order === "ticket_first" || patch.auto_use_order === "credit_first" ? { autoUseOrder: patch.auto_use_order } : {}),
        ...(Array.isArray(patch.ticket_order) && patch.ticket_order.every((kind) => (TICKET_KINDS as readonly unknown[]).includes(kind)) ? { ticketOrder: [...new Set(patch.ticket_order as TicketKind[])] } : {}),
      };
      return (await deps.store.saveSettings(ownerId, next).catch(() => false)) ? next : null;
    },
  };
}
export type CreditMeter = ReturnType<typeof creditMeter>;
