import type { ApplyRequest, ApplyState } from "./domain";
import type { ApplyKind } from "./fields";

/*
 * 신청 저장소 — 표 apply_requests 한 줄 = 신청 한 건. 운영은 Supabase(서비스 열쇠 · RLS 로 다른 길 막힘), 합성 미리보기 · 시험은 메모리.
 *   create   같은 계정 · 같은 카드(card_id)가 이미 있으면 false(유일 제약) — 두 번 눌러도 한 건
 *   move     상태 옮기기는 '지금 상태가 from 일 때만'(조건부 갱신) — 운영자 두 사람이 같이 눌러도 한 번만
 * 규칙 시험: scripts/apply-request.test.ts
 */
export interface ApplyStore {
  create(row: ApplyRequest): Promise<boolean>;
  byCard(owner: string, cardId: string): Promise<ApplyRequest | null>;
  /** 이 계정이 since(UTC ISO) 뒤에 낸 신청 수 */
  countSince(owner: string, since: string): Promise<number>;
  /** 운영자 목록 — 최신순 */
  list(limit: number): Promise<ApplyRequest[]>;
  byId(id: string): Promise<ApplyRequest | null>;
  move(id: string, from: ApplyState, to: ApplyState, at: string): Promise<boolean>;
  setMemo(id: string, memo: string, at: string): Promise<boolean>;
}

export function memoryApplyStore(): ApplyStore {
  const rows = new Map<string, ApplyRequest>();
  const copy = (row: ApplyRequest | undefined | null) => (row ? structuredClone(row) : null);
  return {
    async create(row) {
      if (rows.has(row.id) || [...rows.values()].some((item) => item.owner === row.owner && item.cardId === row.cardId)) return false;
      rows.set(row.id, structuredClone(row));
      return true;
    },
    async byCard(owner, cardId) { return copy([...rows.values()].find((row) => row.owner === owner && row.cardId === cardId)); },
    async countSince(owner, since) { return [...rows.values()].filter((row) => row.owner === owner && row.createdAt >= since).length; },
    async list(limit) { return [...rows.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit).map((row) => structuredClone(row)); },
    async byId(id) { return copy(rows.get(id)); },
    async move(id, from, to, at) {
      const row = rows.get(id);
      if (!row || row.state !== from) return false;
      rows.set(id, { ...row, state: to, updatedAt: at });
      return true;
    },
    async setMemo(id, memo, at) {
      const row = rows.get(id);
      if (!row) return false;
      rows.set(id, { ...row, memo, updatedAt: at });
      return true;
    },
  };
}

type Supa = { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
type DbRow = { id: string; owner_hash: string; card_id: string; kind: ApplyKind; answers: Record<string, string>; consent_version: string; consented_at: string; state: ApplyState; memo: string; created_at: string; updated_at: string };
const fromDb = (row: DbRow): ApplyRequest => ({
  id: row.id, owner: row.owner_hash, cardId: row.card_id, kind: row.kind, values: row.answers ?? {}, consentVersion: row.consent_version, consentedAt: row.consented_at,
  state: row.state, memo: row.memo ?? "", createdAt: row.created_at, updatedAt: row.updated_at,
});
const TABLE = "apply_requests";

export function supabaseApplyStore(supabase: Supa): ApplyStore {
  const must = <T>(result: { data: T; error: { message: string; code?: string } | null; count?: number | null }) => { if (result.error) throw new Error(`${TABLE}: ${result.error.code ?? "error"}`); return result; };
  const one = async (query: Promise<{ data: DbRow | null; error: { message: string } | null }>) => { const { data } = must(await query); return data ? fromDb(data) : null; };
  return {
    async create(row) {
      const result = await supabase.from(TABLE).insert({
        id: row.id, owner_hash: row.owner, card_id: row.cardId, kind: row.kind, answers: row.values, consent_version: row.consentVersion, consented_at: row.consentedAt,
        state: row.state, memo: row.memo, created_at: row.createdAt, updated_at: row.updatedAt,
      });
      // 같은 카드(owner_hash, card_id) 두 번 — 유일 제약 위반은 '이미 있음'
      if (result.error?.code === "23505") return false;
      must(result);
      return true;
    },
    byCard: (owner, cardId) => one(supabase.from(TABLE).select("*").eq("owner_hash", owner).eq("card_id", cardId).maybeSingle()),
    async countSince(owner, since) {
      const result = must(await supabase.from(TABLE).select("id", { count: "exact", head: true }).eq("owner_hash", owner).gte("created_at", since));
      return result.count ?? 0;
    },
    async list(limit) {
      const { data } = must(await supabase.from(TABLE).select("*").order("created_at", { ascending: false }).limit(limit)) as { data: DbRow[] | null };
      return (data ?? []).map(fromDb);
    },
    byId: (id) => one(supabase.from(TABLE).select("*").eq("id", id).maybeSingle()),
    async move(id, from, to, at) {
      const { data } = must(await supabase.from(TABLE).update({ state: to, updated_at: at }).eq("id", id).eq("state", from).select("id")) as { data: Array<{ id: string }> | null };
      return Boolean(data?.length);
    },
    async setMemo(id, memo, at) {
      const { data } = must(await supabase.from(TABLE).update({ memo, updated_at: at }).eq("id", id).select("id")) as { data: Array<{ id: string }> | null };
      return Boolean(data?.length);
    },
  };
}
