import type { SupabaseClient } from "@supabase/supabase-js";
import type { LearnBody } from "./draft";

/*
 * 보여 주며 배운 업무 절차의 저장 — 기존 표 playbooks(마이그레이션 20261206130000_schedules_offers.sql, 예약 · 직원 연결이 같은 표)에 한 줄.
 * 새 표 · 표 바꾸기는 없다. 이 기능의 줄은 sources 의 첫 칸이 {kind:'demo'} 인 줄이다(예약이 만든 줄은 'chat' — 서로의 목록에 섞이지 않는다).
 *   초안(draft) → 사장님이 [이대로 쓰기]를 누르면 확정(active · confirmed_at). AI 가 부르는 길은 없다(설계 13 E18).
 *   이름은 계정 안에서 하나 — 예약 쪽이 이름으로 절차를 찾는다(lib/schedule/store.ts). 같은 이름이 있으면 서비스가 ' 2' · ' 3'을 붙인다.
 * 표가 없으면(적용 전 — PGRST205 · 42P01) 그 뒤로 이 서버의 메모리(예약 저장 lib/schedule/store-supabase.ts withFallback 과 같은 규칙). 그 밖의 오류는 던진다.
 * 탈퇴: lib/schedule/delete.ts 가 이미 playbooks 를 계정째 지운다(이 기능의 줄도 함께).
 */
export type LearnStatus = "draft" | "active";
export type LearnPlaybook = { id: string; name: string; status: LearnStatus; version: number; body: LearnBody; source: { ref: string; at: string }; createdAt: string; confirmedAt: string | null };
export interface LearnStore {
  mode(): "db" | "memory";
  insert(input: { ownerHash: string; name: string; body: LearnBody; ref: string; now: Date }): Promise<LearnPlaybook>;
  list(ownerHash: string): Promise<LearnPlaybook[]>;
  get(ownerHash: string, id: string): Promise<LearnPlaybook | null>;
  /** 이 계정의 모든 절차 이름(예약이 만든 것 포함) — 이름 겹침을 피하는 데만 */
  names(ownerHash: string): Promise<string[]>;
  /** 초안 → 확정. 이미 확정이면 그대로 돌려준다. 없으면 null */
  confirm(ownerHash: string, id: string, now: Date): Promise<LearnPlaybook | null>;
  remove(ownerHash: string, id: string): Promise<boolean>;
}

const DEMO = "demo";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const learnIdOk = (id: unknown): id is string => typeof id === "string" && UUID.test(id);

type Row = Record<string, unknown>;
function fromRow(row: Row): LearnPlaybook | null {
  const sources = Array.isArray(row.sources) ? row.sources as Array<Record<string, unknown>> : [];
  const first = sources[0];
  if (!first || first.kind !== DEMO) return null;
  if (row.status !== "draft" && row.status !== "active") return null;
  return { id: String(row.id), name: String(row.name), status: row.status, version: Number(row.version) || 1, body: row.body as LearnBody, source: { ref: String(first.ref ?? ""), at: String(first.at ?? "") }, createdAt: String(row.created_at), confirmedAt: typeof row.confirmed_at === "string" ? row.confirmed_at : null };
}

export function memoryLearnStore(random: () => string = () => crypto.randomUUID()): LearnStore {
  const rows = new Map<string, LearnPlaybook & { ownerHash: string }>();
  const mine = (ownerHash: string) => [...rows.values()].filter((row) => row.ownerHash === ownerHash);
  const strip = ({ ownerHash, ...row }: LearnPlaybook & { ownerHash: string }): LearnPlaybook => { void ownerHash; return structuredClone(row); };
  return {
    mode: () => "memory",
    async insert({ ownerHash, name, body, ref, now }) {
      const at = now.toISOString();
      const row = { ownerHash, id: random(), name, status: "draft" as const, version: 1, body: structuredClone(body), source: { ref, at }, createdAt: at, confirmedAt: null };
      rows.set(row.id, row);
      return strip(row);
    },
    async list(ownerHash) { return mine(ownerHash).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(strip); },
    async get(ownerHash, id) { const row = rows.get(id); return row && row.ownerHash === ownerHash ? strip(row) : null; },
    async names(ownerHash) { return mine(ownerHash).map((row) => row.name); },
    async confirm(ownerHash, id, now) {
      const row = rows.get(id);
      if (!row || row.ownerHash !== ownerHash) return null;
      if (row.status === "draft") { row.status = "active"; row.confirmedAt = now.toISOString(); }
      return strip(row);
    },
    async remove(ownerHash, id) { const row = rows.get(id); if (!row || row.ownerHash !== ownerHash) return false; rows.delete(id); return true; },
  };
}

const MISSING = new Set(["PGRST205", "42P01"]);
export class LearnTableMissing extends Error {}
function check(error: { code?: string } | null, what: string) {
  if (!error) return;
  if (MISSING.has(error.code ?? "")) throw new LearnTableMissing(what);
  throw Object.assign(new Error(`learn store ${what} ${error.code ?? "error"}`), { code: error.code });
}

export function supabaseLearnStore(db: SupabaseClient): LearnStore {
  const table = () => db.from("playbooks");
  return {
    mode: () => "db",
    async insert({ ownerHash, name, body, ref, now }) {
      const at = now.toISOString();
      // 초안의 단계는 가장 조심스러운 '다 물어보기'로 시작한다(확정해도 실행 단계는 3단계에서 min(계정, 절차))
      const saved = await table().insert({ owner_hash: ownerHash, name, status: "draft", version: 1, body, autonomy: "ask_all", sources: [{ kind: DEMO, ref, at }], created_at: at, updated_at: at }).select("*").single();
      check(saved.error, "insert");
      const row = fromRow(saved.data as Row);
      if (!row) throw new Error("learn store insert shape");
      return row;
    },
    async list(ownerHash) {
      const found = await table().select("*").eq("owner_hash", ownerHash).order("created_at", { ascending: false }).limit(200);
      check(found.error, "list");
      return ((found.data ?? []) as Row[]).map(fromRow).filter((row): row is LearnPlaybook => Boolean(row));
    },
    async get(ownerHash, id) {
      if (!learnIdOk(id)) return null;
      const found = await table().select("*").eq("owner_hash", ownerHash).eq("id", id).maybeSingle();
      check(found.error, "get");
      return found.data ? fromRow(found.data as Row) : null;
    },
    async names(ownerHash) {
      const found = await table().select("name").eq("owner_hash", ownerHash).limit(500);
      check(found.error, "names");
      return ((found.data ?? []) as Row[]).map((row) => String(row.name));
    },
    async confirm(ownerHash, id, now) {
      const current = await this.get(ownerHash, id);
      if (!current || current.status === "active") return current;
      const at = now.toISOString();
      // 초안일 때만 바꾼다(두 번 눌러도 한 번)
      const saved = await table().update({ status: "active", confirmed_at: at, updated_at: at }).eq("owner_hash", ownerHash).eq("id", id).eq("status", "draft").select("*").maybeSingle();
      check(saved.error, "confirm");
      return saved.data ? fromRow(saved.data as Row) : await this.get(ownerHash, id);
    },
    async remove(ownerHash, id) {
      const current = await this.get(ownerHash, id);
      if (!current) return false;
      const removed = await table().delete({ count: "exact" }).eq("owner_hash", ownerHash).eq("id", id);
      check(removed.error, "remove");
      return (removed.count ?? 0) > 0;
    },
  };
}

/** 표가 없으면 그 뒤로 메모리 — 예약 저장과 같은 규칙 */
export function learnStoreWithFallback(primary: LearnStore | null, fallback: LearnStore): LearnStore {
  let useDb = Boolean(primary);
  const wrap = <K extends Exclude<keyof LearnStore, "mode">>(key: K) => (async (...args: unknown[]) => {
    if (useDb && primary) {
      try { return await (primary[key] as (...a: unknown[]) => Promise<unknown>).apply(primary, args); }
      catch (error) { if (!(error instanceof LearnTableMissing)) throw error; useDb = false; }
    }
    return (fallback[key] as (...a: unknown[]) => Promise<unknown>).apply(fallback, args);
  }) as LearnStore[K];
  return { mode: () => (useDb ? "db" : "memory"), insert: wrap("insert"), list: wrap("list"), get: wrap("get"), names: wrap("names"), confirm: wrap("confirm"), remove: wrap("remove") };
}
