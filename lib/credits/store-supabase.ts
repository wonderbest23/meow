import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_CREDIT_SETTINGS, TICKET_KINDS, type CreditSettings, type TicketKind } from "./config";
import type { CreditEntry } from "./ledger";
import type { AppendResult, CreditStore } from "./store";

/*
 * 크레딧 장부 운영 저장소 — 표 talk_credit_ledger · talk_credit_settings(마이그레이션 20261204152203_talk_credits.sql). 서비스 역할 클라이언트만.
 * 표가 없으면(적용 전) read · settings 가 null → 계량기는 돌지 않는다(운영 상태 ready 유지). 탈퇴 때 그 계정 줄을 지운다(lib/account-delete.ts).
 */
const LEDGER = "talk_credit_ledger", SETTINGS = "talk_credit_settings";
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);
type Row = { seq: number; entry_key: string; kind: CreditEntry["kind"]; window_start: string | null; allowance_credits: number; balance_credits: number; absorbed_credits: number; ticket_count: number; ticket_kind: string | null; ticket_credits: number; cost_krw: number | null; created_at: string };
const COLUMNS = "seq, entry_key, kind, window_start, allowance_credits, balance_credits, absorbed_credits, ticket_count, ticket_kind, ticket_credits, cost_krw, created_at";

const toEntry = (row: Row): CreditEntry => ({
  seq: row.seq, key: row.entry_key, kind: row.kind, ...(row.window_start ? { windowStart: row.window_start } : {}),
  allowance: row.allowance_credits, balance: row.balance_credits, absorbed: row.absorbed_credits, tickets: row.ticket_count,
  ...((TICKET_KINDS as readonly string[]).includes(row.ticket_kind ?? "") ? { ticketKind: row.ticket_kind as TicketKind } : {}),
  ticketCredits: row.ticket_credits, ...(row.cost_krw !== null ? { costKrw: Number(row.cost_krw) } : {}), at: row.created_at,
});

export class SupabaseCreditStore implements CreditStore {
  constructor(private readonly client: SupabaseClient) {}

  async read(ownerId: string, windowStart: string) {
    const rows = await this.client.from(LEDGER).select(COLUMNS).eq("owner_id", ownerId)
      .or(`window_start.eq.${new Date(windowStart).toISOString()},kind.neq.turn,ticket_count.gt.0,balance_credits.gt.0`).order("seq", { ascending: true }).limit(5000);
    if (rows.error) return null;
    const last = await this.client.from(LEDGER).select("seq").eq("owner_id", ownerId).order("seq", { ascending: false }).limit(1).maybeSingle();
    if (last.error) return null;
    return { entries: (rows.data as Row[]).map(toEntry), lastSeq: (last.data as { seq?: number } | null)?.seq ?? 0 };
  }

  async append(ownerId: string, entry: CreditEntry): Promise<AppendResult> {
    const result = await this.client.from(LEDGER).insert({
      owner_id: ownerId, seq: entry.seq, entry_key: entry.key, kind: entry.kind, window_start: entry.windowStart ?? null,
      allowance_credits: entry.allowance, balance_credits: entry.balance, absorbed_credits: entry.absorbed, ticket_count: entry.tickets, ticket_kind: entry.ticketKind ?? null,
      ticket_credits: entry.ticketCredits, cost_krw: entry.costKrw ?? null,
    });
    if (!result.error) return "ok";
    if (result.error.code === "23505") return `${result.error.message ?? ""} ${result.error.details ?? ""}`.includes("talk_credit_ledger_key") ? "duplicate" : "seq_taken";
    return "unavailable";
  }

  async settings(ownerId: string): Promise<CreditSettings | null> {
    const result = await this.client.from(SETTINGS).select("credit_auto_use, ticket_auto_use, auto_use_order, ticket_order, spending_until").eq("owner_id", ownerId).maybeSingle();
    if (result.error) return null;
    const row = result.data as { credit_auto_use: boolean; ticket_auto_use: boolean; auto_use_order: string; ticket_order: string; spending_until: string | null } | null;
    if (!row) return { ...DEFAULT_CREDIT_SETTINGS };
    const order = row.ticket_order.split(",").filter((kind): kind is TicketKind => (TICKET_KINDS as readonly string[]).includes(kind));
    return { creditAutoUse: row.credit_auto_use === true, ticketAutoUse: row.ticket_auto_use === true, autoUseOrder: row.auto_use_order === "credit_first" ? "credit_first" : "ticket_first", ticketOrder: order.length ? order : DEFAULT_CREDIT_SETTINGS.ticketOrder, spendingUntil: row.spending_until };
  }

  async saveSettings(ownerId: string, settings: CreditSettings): Promise<boolean> {
    const result = await this.client.from(SETTINGS).upsert({ owner_id: ownerId, credit_auto_use: settings.creditAutoUse, ticket_auto_use: settings.ticketAutoUse, auto_use_order: settings.autoUseOrder, ticket_order: settings.ticketOrder.join(","), spending_until: settings.spendingUntil, updated_at: new Date().toISOString() }, { onConflict: "owner_id" });
    return !result.error;
  }
}

/** 회원 탈퇴 — 그 계정의 장부 · 설정을 지운다. 표가 없으면 건너뛰고, 그 밖의 오류는 던진다. 결제 주문(법정 보존)은 그대로 */
export async function removeTalkCreditRows(db: Pick<SupabaseClient, "from">, ownerId: string): Promise<number> {
  let removed = 0;
  for (const table of [LEDGER, SETTINGS]) {
    const result = await db.from(table).delete({ count: "exact" }).eq("owner_id", ownerId);
    if (result.error && !MISSING_TABLE.has(result.error.code ?? "")) throw Object.assign(new Error(`ACCOUNT_DELETE_FAILED:${table}`), { cause: result.error });
    removed += result.error ? 0 : result.count ?? 0;
  }
  return removed;
}
