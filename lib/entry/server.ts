import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerSupabase } from "../persistence";
import { MemoryEntryStore, type EntryPass, type EntryStore } from "./gate";

/*
 * 입장 제한 저장소 — 운영 DB 가 있으면 표 entry_invite_codes · entry_passes · entry_active(마이그레이션 20261207181000_entry_gate.sql), 없으면 메모리.
 * 표가 없으면(적용 전) 문을 세우지 않는다 — 못 읽으면 통과(손님을 실수로 막지 않게). 그 밖의 오류도 통과 + 한 줄 기록.
 */
const MISSING = new Set(["PGRST205", "42P01", "PGRST202"]);
class SupabaseEntryStore implements EntryStore {
  constructor(private readonly db: SupabaseClient) {}
  async pass(userId: string): Promise<EntryPass | null> { const { data, error } = await this.db.from("entry_passes").select("user_id, via, at").eq("user_id", userId).maybeSingle(); if (error) throw error; return data ? { userId: String(data.user_id), via: data.via as EntryPass["via"], at: String(data.at) } : null; }
  async useCode(hash: string) { const { data, error } = await this.db.rpc("entry_use_invite", { p_hash: hash }); if (error) throw error; return data === true; }
  async grant(pass: EntryPass) { const { error } = await this.db.from("entry_passes").upsert({ user_id: pass.userId, via: pass.via, at: pass.at }, { onConflict: "user_id" }); if (error) throw error; }
  async touch(userId: string, now: Date) { const { error } = await this.db.from("entry_active").upsert({ user_id: userId, seen_at: now.toISOString() }, { onConflict: "user_id" }); if (error) throw error; }
  async active(userId: string, since: Date) {
    const { count, error } = await this.db.from("entry_active").select("user_id", { count: "exact", head: true }).gt("seen_at", since.toISOString());
    if (error) throw error;
    const me = await this.db.from("entry_active").select("user_id").eq("user_id", userId).gt("seen_at", since.toISOString()).maybeSingle();
    if (me.error) throw me.error;
    return { count: count ?? 0, me: Boolean(me.data) };
  }
}

/** 못 읽으면 통과로 — 문이 손님을 실수로 막지 않게(표가 없으면 조용히, 그 밖은 한 줄) */
class Lenient implements EntryStore {
  constructor(private readonly inner: EntryStore) {}
  private async safe<T>(work: () => Promise<T>, fallback: T): Promise<T> { try { return await work(); } catch (error) { const code = (error as { code?: string } | null)?.code ?? ""; if (!MISSING.has(code)) console.warn(`[entry] store failed ${code || "unknown"}`); return fallback; } }
  pass(userId: string) { return this.safe(() => this.inner.pass(userId), { userId, via: "operator" as const, at: "" }); }
  useCode(hash: string, now: Date) { return this.safe(() => this.inner.useCode(hash, now), false); }
  grant(pass: EntryPass) { return this.safe(() => this.inner.grant(pass), undefined); }
  touch(userId: string, now: Date) { return this.safe(() => this.inner.touch(userId, now), undefined); }
  active(userId: string, since: Date) { return this.safe(() => this.inner.active(userId, since), { count: 0, me: true }); }
}

const MEMORY_KEY = "__oneulstartEntryMemory";
export function entryStoreServer(): EntryStore {
  const supabase = getServerSupabase();
  if (supabase) return new Lenient(new SupabaseEntryStore(supabase));
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: EntryStore };
  return (holder[MEMORY_KEY] ??= new MemoryEntryStore());
}
