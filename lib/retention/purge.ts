import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerSupabase } from "../persistence";
import { connectDeps } from "../connect/server";
import { revokeExpiredConnections } from "../connect/service";
import type { Fetch } from "../connect/oauth";
import { SupabaseConnectStore, type ConnectStore } from "../connect/store";
import type { KeyRing } from "../agent/vault-sealed/crypto";
import { RETENTION_PURGE_ENV, RETENTION_RULES, retentionPurgeDue, type RetentionRule } from "./rules";

/*
 * 보관 기간 청소 — lib/retention/rules.ts 의 표대로 기간이 지난 줄을 지운다.
 * 5분 예약 실행(sweepLeadNotifications → retention_purge)이 부르고, 하루 한 번(KST 4시)만 일한다. 스위치 RETENTION_PURGE_ENABLED="1" 일 때만.
 * 표가 없으면(마이그레이션 전 · 열린 PR 의 표) 건너뛰고, 한 줄이 실패해도 나머지 줄은 지운다. 지운 수만 남기고 내용은 남기지 않는다.
 * 규칙 시험: scripts/retention-purge.test.ts
 */

const DAY_MS = 86_400_000;
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);
const PER_ROW_BATCH = 1_000;

export type PurgeFilter = { column: string; op: "lt"; value: string } | { column: string; op: "is_null" | "not_null" };
export type PurgeAnswer<T> = { ok: true; value: T } | { ok: false; missing: boolean; code: string };

/** 청소가 쓰는 DB 동작 세 가지 — 운영은 Supabase, 시험은 메모리 */
export interface PurgeDb {
  remove(table: string, filters: PurgeFilter[]): Promise<PurgeAnswer<number>>;
  select(table: string, columns: string[], filters: PurgeFilter[], limit: number): Promise<PurgeAnswer<Record<string, unknown>[]>>;
  removeIds(table: string, ids: string[]): Promise<PurgeAnswer<number>>;
}

/**
 * 지우기 전에 부르는 철회 길(규칙의 revokeFirst) — 철회는 시도만. 길이 없으면 그 규칙은 지우지 않는다(철회 없이 토큰 줄을 지우지 않게).
 * 길이 통째로 돌 수 없으면({ unavailable: 까닭 } — 예: 금고 열쇠 CONNECT_VAULT_KEY 를 못 읽음) 그 규칙은 이번 청소에서 건너뛰고 까닭을 남긴다(다음 청소 때 다시).
 * 줄 하나의 철회가 실패하는 것은 그대로 진행한다(탈퇴 길과 같음).
 */
export type PurgeRevokeRow = { id: string; ownerHash: string };
export type PurgeRevoker = ((rows: PurgeRevokeRow[]) => Promise<void>) | { unavailable: string };
export interface PurgeHooks {
  revoke?: Partial<Record<NonNullable<RetentionRule["revokeFirst"]>, PurgeRevoker>>;
}

export interface PurgeResult {
  deleted: Record<string, number>;
  skipped: string[];
  failed: string[];
}

const cutoff = (now: Date, days: number) => new Date(now.getTime() - days * DAY_MS).toISOString();

function baseFilters(rule: RetentionRule): PurgeFilter[] {
  const filters: PurgeFilter[] = [];
  if (rule.whereNull) filters.push({ column: rule.whereNull, op: "is_null" });
  if (rule.whereNotNull) filters.push({ column: rule.whereNotNull, op: "not_null" });
  return filters;
}

/** 줄마다 날 수가 다른 표(연결 허락 기간) — 가장 짧은 하루보다 오래된 줄을 읽어 그 줄의 기간으로 가른다 */
async function purgePerRow(db: PurgeDb, rule: RetentionRule & { daysColumn: string }, now: Date, revoke?: (rows: PurgeRevokeRow[]) => Promise<void>): Promise<PurgeAnswer<number>> {
  const rows = await db.select(rule.table, ["id", "owner_hash", rule.column, rule.daysColumn], [...baseFilters(rule), { column: rule.column, op: "lt", value: cutoff(now, 1) }], PER_ROW_BATCH);
  if (!rows.ok) return rows;
  const expired = rows.value.filter((row) => {
    const at = Date.parse(String(row[rule.column] ?? ""));
    const raw = Number(row[rule.daysColumn]);
    const days = Number.isFinite(raw) && raw >= 1 ? Math.min(raw, rule.days) : rule.days;
    return !Number.isFinite(at) || now.getTime() - at > days * DAY_MS;
  });
  if (!expired.length) return { ok: true, value: 0 };
  if (revoke) await revoke(expired.map((row) => ({ id: String(row.id), ownerHash: String(row.owner_hash ?? "") }))).catch(() => { /* 철회는 시도만 — 지우는 일은 이어진다 */ });
  return db.removeIds(rule.table, expired.map((row) => String(row.id)));
}

export async function purgeExpiredRows(db: PurgeDb, now: Date, rules: readonly RetentionRule[] = RETENTION_RULES, hooks: PurgeHooks = {}): Promise<PurgeResult> {
  const result: PurgeResult = { deleted: {}, skipped: [], failed: [] };
  for (const rule of rules) {
    const revoke = rule.revokeFirst ? hooks.revoke?.[rule.revokeFirst] : undefined;
    if (rule.revokeFirst && !revoke) { result.failed.push(`${rule.id}:no_revoker`); continue; }
    if (revoke && typeof revoke !== "function") { result.failed.push(`${rule.id}:revoke_unavailable:${revoke.unavailable}`); continue; }
    if (rule.revokeFirst && !rule.daysColumn) { result.failed.push(`${rule.id}:revoke_needs_rows`); continue; }
    const answer = rule.daysColumn
      ? await purgePerRow(db, rule as RetentionRule & { daysColumn: string }, now, typeof revoke === "function" ? revoke : undefined)
      : await db.remove(rule.table, [...baseFilters(rule), { column: rule.column, op: "lt", value: cutoff(now, rule.days) }]);
    if (answer.ok) result.deleted[rule.id] = answer.value;
    else if (answer.missing) result.skipped.push(rule.id);
    else result.failed.push(`${rule.id}:delete_failed:${answer.code}`);
  }
  return result;
}

type Filterable = { lt(column: string, value: string): Filterable; is(column: string, value: null): Filterable; not(column: string, op: string, value: null): Filterable };
function applyFilters<Q>(query: Q, filters: PurgeFilter[]): Q {
  let q = query as unknown as Filterable;
  for (const filter of filters) {
    if (filter.op === "lt") q = q.lt(filter.column, filter.value);
    else if (filter.op === "is_null") q = q.is(filter.column, null);
    else q = q.not(filter.column, "is", null);
  }
  return q as unknown as Q;
}
function answerOf<T>(error: { code?: string } | null, value: T): PurgeAnswer<T> {
  if (!error) return { ok: true, value };
  const code = error.code ?? "unknown";
  return { ok: false, missing: MISSING_TABLE.has(code), code };
}

export function supabasePurgeDb(client: Pick<SupabaseClient, "from">): PurgeDb {
  return {
    async remove(table, filters) {
      const { error, count } = await applyFilters(client.from(table).delete({ count: "exact" }), filters);
      return answerOf(error, count ?? 0);
    },
    async select(table, columns, filters, limit) {
      const { data, error } = await applyFilters(client.from(table).select(columns.join(",")), filters).limit(limit);
      return answerOf(error, (data ?? []) as unknown as Record<string, unknown>[]);
    },
    async removeIds(table, ids) {
      const { error, count } = await client.from(table).delete({ count: "exact" }).in("id", ids);
      return answerOf(error, count ?? 0);
    },
  };
}

/** 하루 청소의 철회 길 — 금고 열쇠를 못 읽으면 연결 철회는 '못 씀'(그 규칙은 이번에 건너뜀), 읽으면 탈퇴와 같은 revokeConnection 길 */
export function retentionRevokeHooks(store: ConnectStore, ring: KeyRing | null, fetcher: Fetch): PurgeHooks {
  if (!ring) return { revoke: { connection: { unavailable: "no_vault_key" } } };
  return { revoke: { connection: (rows) => revokeExpiredConnections(store, ring, fetcher, rows) } };
}

/** 5분 예약 실행에서 부른다 — 스위치가 꺼져 있거나 하루 한 번의 때가 아니면 DB 를 부르지 않는다 */
export async function runRetentionPurgeNow(now = new Date(), options: { force?: boolean } = {}): Promise<PurgeResult | { off: true } | { notDue: true } | { reason: string }> {
  if (process.env[RETENTION_PURGE_ENV] !== "1") return { off: true };
  if (!options.force && !retentionPurgeDue(now)) return { notDue: true };
  const client = getServerSupabase();
  if (!client) return { reason: "no_database" };
  // 기간 지난 앱 연결 — 지우기 전에 토큰 철회를 시도(탈퇴 길 removeOwnerConnections 와 같은 revokeConnection). 열쇠를 못 읽으면 철회 없이 지우지 않고 다음 청소로 미룬다
  const hooks = retentionRevokeHooks(new SupabaseConnectStore(client), await connectDeps.keyRing().catch(() => null), connectDeps.fetch);
  const result = await purgeExpiredRows(supabasePurgeDb(client), now, RETENTION_RULES, hooks);
  console.info("[retention] purge", JSON.stringify(result));
  return result;
}
