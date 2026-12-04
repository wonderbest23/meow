import type { SupabaseClient } from "@supabase/supabase-js";
import type { VaultLogEntry } from "./vault-log";

/*
 * 금고 사용 기록 저장소 — 더하기 · 읽기 · (탈퇴 때만) 지우기. 고치는 길은 없다.
 *   MemoryVaultLogStore   개발 · 시험
 *   SupabaseVaultLogStore 운영 표 agent_vault_log(마이그레이션 20261207120000) — 서비스 역할도 넣기 · 읽기만 되고,
 *                         지우기는 탈퇴용 함수 agent_vault_log_forget 하나뿐이다
 * 표가 없거나 넣지 못하면 던진다 — 기록을 못 남기면 금고를 쓰지 않는다(vault-log-access.ts).
 */
export interface VaultLogStore {
  append(entry: VaultLogEntry): Promise<void>;
  /** 이 손님의 기록 — since(ISO) 이후, 새것부터 limit 줄 */
  list(owner: string, since: string, limit: number): Promise<VaultLogEntry[]>;
  /** 탈퇴 — 이 손님의 기록을 지운다. 지운 줄 수 */
  forget(owner: string): Promise<number>;
}

export class MemoryVaultLogStore implements VaultLogStore {
  readonly rows: VaultLogEntry[] = [];
  async append(entry: VaultLogEntry) { this.rows.push({ ...entry }); }
  async list(owner: string, since: string, limit: number) {
    return this.rows.filter((row) => row.owner === owner && row.at >= since).sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit).map((row) => ({ ...row }));
  }
  async forget(owner: string) { const before = this.rows.length; this.rows.splice(0, this.rows.length, ...this.rows.filter((row) => row.owner !== owner)); return before - this.rows.length; }
}

const TABLE = "agent_vault_log";
type Row = Record<string, unknown>;
const toEntry = (row: Row): VaultLogEntry => ({
  owner: String(row.owner), at: String(row.at), event: row.event as VaultLogEntry["event"], action: row.action as VaultLogEntry["action"], host: String(row.host ?? ""),
  method: typeof row.method === "string" ? row.method : null, path: typeof row.path === "string" ? row.path : null,
  field: (typeof row.field === "string" ? row.field : null) as VaultLogEntry["field"], context: (typeof row.context === "string" ? row.context : null) as VaultLogEntry["context"],
  runId: typeof row.run_id === "string" ? row.run_id : null,
});

export class SupabaseVaultLogStore implements VaultLogStore {
  constructor(private readonly db: SupabaseClient) {}
  async append(entry: VaultLogEntry) {
    // 오류 글에는 줄 내용을 싣지 않는다(코드만)
    const { error } = await this.db.from(TABLE).insert({ owner: entry.owner, at: entry.at, event: entry.event, action: entry.action, host: entry.host, method: entry.method, path: entry.path, field: entry.field, context: entry.context, run_id: entry.runId });
    if (error) throw new Error(`vault log append ${error.code ?? "error"}`);
  }
  async list(owner: string, since: string, limit: number) {
    const { data, error } = await this.db.from(TABLE).select("owner, at, event, action, host, method, path, field, context, run_id").eq("owner", owner).gte("at", since).order("at", { ascending: false }).limit(limit);
    if (error) throw new Error(`vault log list ${error.code ?? "error"}`);
    return ((data ?? []) as Row[]).map(toEntry);
  }
  async forget(owner: string) {
    const { data, error } = await this.db.rpc("agent_vault_log_forget", { p_owner: owner });
    if (error) throw new Error(`vault log forget ${error.code ?? "error"}`);
    return typeof data === "number" ? data : 0;
  }
}
