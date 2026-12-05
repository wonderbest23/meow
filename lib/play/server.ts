import type { SupabaseClient } from "@supabase/supabase-js";
import { getServerSupabase } from "../persistence";
import { MemoryPlayStore, type PlayStats, type PlayStore } from "./stats";

/*
 * 놀이 요소 저장소 — 운영 DB 가 있으면 표 play_stats(마이그레이션 20261207182000_play_stats.sql), 없거나 표가 없으면 메모리.
 * 셈이 실패해도 대화는 그대로(부르는 쪽이 기다리지 않는다).
 */
const MISSING = new Set(["PGRST205", "42P01"]);
type Row = Record<string, unknown>;
const toStats = (row: Row): PlayStats => ({
  ownerHash: String(row.owner_hash), xp: Number(row.xp) || 0, jelly: Number(row.jelly) || 0, day: String(row.day ?? ""), turnsToday: Number(row.turns_today) || 0,
  attendedDay: typeof row.attended_day === "string" ? row.attended_day : null, callJellyToday: Number(row.call_jelly_today) || 0,
  calls: Number(row.calls) || 0, callSeconds: Number(row.call_seconds) || 0, stallSeconds: Number(row.stall_seconds) || 0, updatedAt: String(row.updated_at ?? ""),
});
class SupabasePlayStore implements PlayStore {
  constructor(private readonly db: SupabaseClient) {}
  async get(ownerHash: string) { const { data, error } = await this.db.from("play_stats").select("*").eq("owner_hash", ownerHash).maybeSingle(); if (error) throw error; return data ? toStats(data as Row) : null; }
  async save(s: PlayStats) { const { error } = await this.db.from("play_stats").upsert({ owner_hash: s.ownerHash, xp: s.xp, jelly: s.jelly, day: s.day, turns_today: s.turnsToday, attended_day: s.attendedDay, call_jelly_today: s.callJellyToday, calls: s.calls, call_seconds: s.callSeconds, stall_seconds: s.stallSeconds, updated_at: s.updatedAt }, { onConflict: "owner_hash" }); if (error) throw error; }
  async removeOwner(ownerHash: string) { const { count, error } = await this.db.from("play_stats").delete({ count: "exact" }).eq("owner_hash", ownerHash); if (error && MISSING.has(error.code ?? "")) return 0; if (error) throw error; return count ?? 0; }
}
const MEMORY_KEY = "__oneulstartPlayMemory";
const memory = (): PlayStore => { const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: PlayStore }; return (holder[MEMORY_KEY] ??= new MemoryPlayStore()); };
/** 표가 없으면 메모리로 */
class Fallback implements PlayStore {
  constructor(private readonly db: PlayStore) {}
  private async run<T>(work: (store: PlayStore) => Promise<T>) { try { return await work(this.db); } catch (error) { if (MISSING.has((error as { code?: string } | null)?.code ?? "")) return work(memory()); throw error; } }
  get(ownerHash: string) { return this.run((store) => store.get(ownerHash)); }
  save(stats: PlayStats) { return this.run((store) => store.save(stats)); }
  removeOwner(ownerHash: string) { return this.run((store) => store.removeOwner(ownerHash)); }
}
export function playStoreServer(): PlayStore {
  const supabase = getServerSupabase();
  return supabase ? new Fallback(new SupabasePlayStore(supabase)) : memory();
}
export { SupabasePlayStore };
