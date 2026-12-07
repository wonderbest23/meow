import type { SupabaseClient } from "@supabase/supabase-js";
import type { Handoff, HandoffStore } from "./handoffs";

/*
 * 큰 일 저장의 Supabase 구현 — 표 talk_handoffs(마이그레이션 20261207180000_talk_handoffs.sql · 서비스 열쇠만, RLS 켬).
 * 표가 없으면(적용 전 — PGRST205 · 42P01) HandoffTableMissing 을 던지고, 고르는 곳(server.ts)이 메모리로 넘어간다.
 */
const MISSING = new Set(["PGRST205", "42P01"]);
export class HandoffTableMissing extends Error {}
function check(error: { code?: string } | null, what: string) {
  if (!error) return;
  if (MISSING.has(error.code ?? "")) throw new HandoffTableMissing(what);
  throw Object.assign(new Error(`handoff store ${what} ${error.code ?? "error"}`), { code: error.code });
}
type Row = Record<string, unknown>;
const toHandoff = (row: Row): Handoff => ({
  ownerHash: String(row.owner_hash), name: String(row.name), status: row.status as Handoff["status"], plan: String(row.plan ?? ""),
  log: Array.isArray(row.log) ? row.log.filter((line): line is string => typeof line === "string") : [], result: typeof row.result === "string" ? row.result : null,
  acknowledged: row.acknowledged === true, runId: typeof row.run_id === "string" ? row.run_id : null,
  actionIds: Array.isArray(row.action_ids) ? row.action_ids.filter((id): id is string => typeof id === "string") : [], createdAt: String(row.created_at), updatedAt: String(row.updated_at),
});
const toRow = (entry: Handoff): Row => ({ owner_hash: entry.ownerHash, name: entry.name, status: entry.status, plan: entry.plan, log: entry.log, result: entry.result, acknowledged: entry.acknowledged, run_id: entry.runId, action_ids: entry.actionIds, created_at: entry.createdAt, updated_at: entry.updatedAt });

export class SupabaseHandoffStore implements HandoffStore {
  constructor(private readonly db: SupabaseClient) {}
  async get(ownerHash: string, name: string) { const { data, error } = await this.db.from("talk_handoffs").select("*").eq("owner_hash", ownerHash).eq("name", name).maybeSingle(); check(error, "get"); return data ? toHandoff(data as Row) : null; }
  async list(ownerHash: string) { const { data, error } = await this.db.from("talk_handoffs").select("*").eq("owner_hash", ownerHash).order("updated_at", { ascending: false }).limit(50); check(error, "list"); return (data ?? []).map((row) => toHandoff(row as Row)); }
  async save(entry: Handoff) { const { data, error } = await this.db.from("talk_handoffs").upsert(toRow(entry), { onConflict: "owner_hash,name" }).select("*").single(); check(error, "save"); return toHandoff(data as Row); }
  async byRun(runId: string) { const { data, error } = await this.db.from("talk_handoffs").select("*").eq("run_id", runId).limit(1).maybeSingle(); check(error, "by-run"); return data ? toHandoff(data as Row) : null; }
  async removeOwner(ownerHash: string) { const { count, error } = await this.db.from("talk_handoffs").delete({ count: "exact" }).eq("owner_hash", ownerHash); if (error && MISSING.has(error.code ?? "")) return 0; check(error, "remove"); return count ?? 0; }
}
