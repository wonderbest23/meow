import type { SupabaseClient } from "@supabase/supabase-js";
// 값은 잎 모듈(memory-view)에서만 — 탈퇴(lib/account-delete.ts)가 이 파일을 가져오므로 대화 엔진 · AI 코드에 닿지 않게(scripts/ai-transfer-consent.test.ts)
import type { TalkMemoryNew, TalkMemoryRow, TalkMemoryStore } from "./memory";
import { ARCHIVE_PREFIX } from "./memory-view";

/*
 * 자율 채팅 기억 — 운영 저장소(표 talk_memories, 마이그레이션 20261206120000_talk_memories.sql). 서비스 역할 클라이언트만.
 * 모든 질의에 owner_hash 를 건다(남의 기억에 닿지 않게). 검사 · 근거 · 상한은 이 앞(lib/talk/memory.ts TalkMemory)에서 끝난다.
 * 오류는 코드만 실어 던진다(오류 글에는 기억 내용이 섞일 수 있다) — TalkMemory 가 받아 '기억 없이 계속'으로 바꾼다.
 */
const TABLE = "talk_memories";
const COLUMNS = "path,plan_key,source_msg,title,content,quotes,created_at,updated_at";
type DbRow = { path: string; plan_key: string; source_msg: string | null; title: string; content: string; quotes: unknown; created_at: string; updated_at: string };
type DbError = { code?: string | null } | null;
const fromDb = (row: DbRow): TalkMemoryRow => ({ path: row.path, planKey: row.plan_key, sourceMsg: row.source_msg ?? null, title: row.title, content: row.content, quotes: Array.isArray(row.quotes) ? row.quotes.filter((item): item is string => typeof item === "string") : [], at: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString() });
const fail = (what: string, error: DbError) => Object.assign(new Error(`기억: ${what}에 실패했어요`), { code: error?.code ?? "unknown" });
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

export class SupabaseTalkMemoryStore implements TalkMemoryStore {
  constructor(private readonly client: SupabaseClient) {}

  async list(ownerHash: string, options: { before?: string; from?: string; to?: string; limit: number }) {
    let query = this.client.from(TABLE).select(COLUMNS).eq("owner_hash", ownerHash);
    if (options.before) query = query.lt("created_at", options.before);
    if (options.from) query = query.gte("created_at", options.from);
    if (options.to) query = query.lt("created_at", options.to);
    const { data, error } = await query.order("created_at", { ascending: false }).order("path", { ascending: false }).limit(options.limit);
    if (error) throw fail("목록", error);
    return ((data ?? []) as DbRow[]).map(fromDb);
  }
  async times(ownerHash: string, from: string, to: string) {
    const { data, error } = await this.client.from(TABLE).select("created_at").eq("owner_hash", ownerHash).gte("created_at", from).lt("created_at", to).limit(1000);
    if (error) throw fail("날짜별 개수", error);
    return ((data ?? []) as Array<{ created_at: string }>).map((row) => new Date(row.created_at).toISOString());
  }
  async count(ownerHash: string) {
    const { count, error } = await this.client.from(TABLE).select("path", { count: "exact", head: true }).eq("owner_hash", ownerHash);
    if (error) throw fail("개수", error);
    return count ?? 0;
  }
  async get(ownerHash: string, path: string) {
    const { data, error } = await this.client.from(TABLE).select(COLUMNS).eq("owner_hash", ownerHash).eq("path", path).maybeSingle();
    if (error) throw fail("읽기", error);
    return data ? fromDb(data as DbRow) : null;
  }
  async bySource(ownerHash: string, sourceMsg: string) {
    const { data, error } = await this.client.from(TABLE).select(COLUMNS).eq("owner_hash", ownerHash).eq("source_msg", sourceMsg).maybeSingle();
    if (error) throw fail("차례 찾기", error);
    return data ? fromDb(data as DbRow) : null;
  }
  async lastArchive(ownerHash: string, planKey: string) {
    const { data, error } = await this.client.from(TABLE).select(COLUMNS).eq("owner_hash", ownerHash).eq("plan_key", planKey).like("source_msg", `${ARCHIVE_PREFIX}%`).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) throw fail("마지막 정리 찾기", error);
    return data ? fromDb(data as DbRow) : null;
  }
  async create(ownerHash: string, row: TalkMemoryNew) {
    // 같은 차례(owner_hash, source_msg)가 이미 있으면 넣지 않는다(R-MEM-3) — 그 줄을 돌려준다
    const made = await this.client.from(TABLE).upsert({ path: row.path, owner_hash: ownerHash, plan_key: row.planKey, source_msg: row.sourceMsg, title: row.title, content: row.content, quotes: row.quotes, created_at: row.at, updated_at: row.at }, { onConflict: "owner_hash,source_msg", ignoreDuplicates: true });
    if (made.error) throw fail("만들기", made.error);
    const saved = row.sourceMsg ? await this.bySource(ownerHash, row.sourceMsg) : await this.get(ownerHash, row.path);
    if (!saved) throw fail("만들기", { code: "not_saved" });
    return { row: saved, created: saved.path === row.path };
  }
  async edit(ownerHash: string, path: string, change: Pick<TalkMemoryRow, "title" | "content" | "quotes">) {
    const { data, error } = await this.client.from(TABLE).update({ title: change.title, content: change.content, quotes: change.quotes, updated_at: new Date().toISOString() }).eq("owner_hash", ownerHash).eq("path", path).select(COLUMNS).maybeSingle();
    if (error) throw fail("고치기", error);
    return data ? fromDb(data as DbRow) : null;
  }
  async remove(ownerHash: string, path: string) {
    const { data, error } = await this.client.from(TABLE).delete().eq("owner_hash", ownerHash).eq("path", path).select("path");
    if (error) throw fail("지우기", error);
    return (data?.length ?? 0) > 0;
  }
  async removeTurns(ownerHash: string, turns: readonly string[]) {
    if (!turns.length) return 0;
    const { data, error } = await this.client.from(TABLE).delete().eq("owner_hash", ownerHash).in("source_msg", [...turns]).select("path");
    if (error) throw fail("되돌리기", error);
    return data?.length ?? 0;
  }
  async removeOwner(ownerHash: string) { return removeTalkMemoryRows(this.client, ownerHash); }
}

/**
 * 회원 탈퇴 — 그 계정의 기억을 지운다(lib/account-delete.ts 가 부른다). 표가 없으면(적용 전) 0줄.
 * 그 밖의 DB 오류는 던진다 — 탈퇴가 '완료'라고 답하지 않게(account-delete.ts 와 같은 규칙). 규칙 시험: scripts/talk-memory.test.ts
 */
export async function removeTalkMemoryRows(db: Pick<SupabaseClient, "from">, ownerHash: string): Promise<number> {
  const result = await db.from(TABLE).delete({ count: "exact" }).eq("owner_hash", ownerHash);
  if (result.error && !MISSING_TABLE.has(result.error.code ?? "")) throw Object.assign(new Error(`ACCOUNT_DELETE_FAILED:${TABLE}`), { cause: result.error });
  return result.error ? 0 : result.count ?? 0;
}
