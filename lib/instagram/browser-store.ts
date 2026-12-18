/*
 * 브라우저 제어로 올리는 글의 저장 — 운영은 DB 표 instagram_browser_posts(서비스 역할만), 합성 미리보기 · 시험은 서버 메모리.
 *   scheduled = 때를 기다린다 · running = 서버 브라우저가 올리는 중(run_id) · published = 올라간 것을 화면에서 봤다 · failed = 올리지 못했거나 확인하지 못했다(다시 하지 않는다)
 *   한 번만 집기   claim 은 'claimed_until 이 읽은 그 값이고 아직 scheduled 일 때만' 바꾼다 — 두 실행기가 같은 줄로 서버 브라우저를 두 번 띄우지 않는다.
 */
export type IgBrowserStatus = "scheduled" | "running" | "published" | "failed";
export type IgBrowserPost = {
  id: string; ownerHash: string; userId: string; caption: string; imagePaths: string[]; imageUrls: string[];
  publishAt: string; claimedUntil: string | null; status: IgBrowserStatus; attempts: number; runId: string | null; errorCode: string | null;
  createdAt: string; publishedAt: string | null;
  /** 서버 브라우저 시작을 요청한 때 — 요청 전에 적는다(요청이 늦게 닿았어도 다시 띄우지 않게) */
  startedAt: string | null;
};
export type IgBrowserPatch = Partial<Pick<IgBrowserPost, "claimedUntil" | "status" | "attempts" | "runId" | "errorCode" | "publishedAt" | "imagePaths" | "startedAt">>;

export interface IgBrowserStore {
  insert(post: IgBrowserPost): Promise<void>;
  posts(ownerHash: string, limit: number): Promise<IgBrowserPost[]>;
  post(ownerHash: string, id: string): Promise<IgBrowserPost | null>;
  /** 때가 됐고 아무도 집지 않은(또는 집은 표시가 끝난) scheduled 글 */
  due(now: Date, limit: number): Promise<IgBrowserPost[]>;
  running(limit: number): Promise<IgBrowserPost[]>;
  claim(seen: IgBrowserPost, claimedUntil: string): Promise<IgBrowserPost | null>;
  /** 집은 그 줄(scheduled · claimed_until 이 내가 쓴 값)일 때만 running 으로 — 서버 브라우저 시작 요청 바로 앞. 바꿨으면 true */
  begin(seen: IgBrowserPost, startedAt: string, attempts: number): Promise<boolean>;
  update(id: string, patch: IgBrowserPatch): Promise<void>;
  /** 아직 시작하지 않은(scheduled · 집히지 않은) 글만 지운다 — 지운 줄 */
  removeScheduled(ownerHash: string, id: string, now: Date): Promise<IgBrowserPost | null>;
  /** 기다리는 글 + 올리는 중인 글 */
  countOpen(ownerHash: string): Promise<number>;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const free = (row: IgBrowserPost, now: Date) => !row.claimedUntil || Date.parse(row.claimedUntil) <= now.getTime();

export class MemoryIgBrowserStore implements IgBrowserStore {
  rows = new Map<string, IgBrowserPost>();
  async insert(post: IgBrowserPost) { if (this.rows.has(post.id)) throw new Error("duplicate"); this.rows.set(post.id, clone(post)); }
  async posts(ownerHash: string, limit: number) { return [...this.rows.values()].filter((row) => row.ownerHash === ownerHash).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit).map(clone); }
  async post(ownerHash: string, id: string) { const found = this.rows.get(id); return found && found.ownerHash === ownerHash ? clone(found) : null; }
  async due(now: Date, limit: number) { return [...this.rows.values()].filter((row) => row.status === "scheduled" && Date.parse(row.publishAt) <= now.getTime() && free(row, now)).sort((a, b) => a.publishAt.localeCompare(b.publishAt)).slice(0, limit).map(clone); }
  async running(limit: number) { return [...this.rows.values()].filter((row) => row.status === "running").slice(0, limit).map(clone); }
  async claim(seen: IgBrowserPost, claimedUntil: string) {
    const found = this.rows.get(seen.id);
    if (!found || found.status !== "scheduled" || found.claimedUntil !== seen.claimedUntil) return null;
    found.claimedUntil = claimedUntil;
    return clone(found);
  }
  async begin(seen: IgBrowserPost, startedAt: string, attempts: number) {
    const found = this.rows.get(seen.id);
    if (!found || found.status !== "scheduled" || found.claimedUntil !== seen.claimedUntil) return false;
    this.rows.set(seen.id, { ...found, status: "running", runId: null, startedAt, claimedUntil: null, attempts });
    return true;
  }
  async update(id: string, patch: IgBrowserPatch) { const found = this.rows.get(id); if (found) this.rows.set(id, { ...found, ...clone(patch) }); }
  async removeScheduled(ownerHash: string, id: string, now: Date) {
    const found = this.rows.get(id);
    if (!found || found.ownerHash !== ownerHash || found.status !== "scheduled" || !free(found, now)) return null;
    this.rows.delete(id);
    return clone(found);
  }
  async countOpen(ownerHash: string) { return [...this.rows.values()].filter((row) => row.ownerHash === ownerHash && (row.status === "scheduled" || row.status === "running")).length; }
}

/* ── DB(Supabase · 서비스 역할) ── */
type Row = Record<string, unknown>;
type Query = PromiseLike<{ data: Row[] | null; error: { message?: string } | null; count?: number | null }> & {
  select(columns?: string, options?: { count?: "exact"; head?: boolean }): Query; insert(row: Row): Query; update(row: Row): Query; delete(): Query;
  eq(column: string, value: unknown): Query; in(column: string, values: unknown[]): Query; is(column: string, value: null): Query; lte(column: string, value: string): Query;
  or(filter: string): Query; order(column: string, options?: { ascending: boolean }): Query; limit(count: number): Query;
};
export type IgBrowserDb = { from(table: string): Query };
export const IG_BROWSER_TABLE = "instagram_browser_posts";

const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const text = (value: unknown) => (typeof value === "string" ? value : null);
const toPost = (row: Row): IgBrowserPost => ({
  id: String(row.id), ownerHash: String(row.owner_hash), userId: String(row.user_id), caption: String(row.caption ?? ""), imagePaths: list(row.image_paths), imageUrls: list(row.image_urls),
  publishAt: String(row.publish_at), claimedUntil: text(row.claimed_until), status: row.status as IgBrowserStatus, attempts: Number(row.attempts) || 0, runId: text(row.run_id), errorCode: text(row.error_code),
  createdAt: String(row.created_at), publishedAt: text(row.published_at), startedAt: text(row.started_at),
});
const COLUMNS: Record<keyof IgBrowserPatch, string> = { claimedUntil: "claimed_until", status: "status", attempts: "attempts", runId: "run_id", errorCode: "error_code", publishedAt: "published_at", imagePaths: "image_paths", startedAt: "started_at" };

export class SupabaseIgBrowserStore implements IgBrowserStore {
  constructor(private db: IgBrowserDb) {}
  private async rows(query: Query, what: string): Promise<Row[]> {
    const { data, error } = await query;
    if (error) throw Object.assign(new Error(`INSTAGRAM_STORE_FAILED:${what}`), { code: "INSTAGRAM_STORE_FAILED" });
    return data ?? [];
  }
  private get table() { return this.db.from(IG_BROWSER_TABLE); }
  async insert(post: IgBrowserPost) {
    await this.rows(this.table.insert({
      id: post.id, owner_hash: post.ownerHash, user_id: post.userId, caption: post.caption, image_paths: post.imagePaths, image_urls: post.imageUrls, publish_at: post.publishAt,
      claimed_until: post.claimedUntil, status: post.status, attempts: post.attempts, created_at: post.createdAt,
    }).select("id"), "insert");
  }
  async posts(ownerHash: string, limit: number) { return (await this.rows(this.table.select("*").eq("owner_hash", ownerHash).order("created_at", { ascending: false }).limit(limit), "posts")).map(toPost); }
  async post(ownerHash: string, id: string) { const [row] = await this.rows(this.table.select("*").eq("owner_hash", ownerHash).eq("id", id).limit(1), "post"); return row ? toPost(row) : null; }
  async due(now: Date, limit: number) {
    const at = now.toISOString();
    return (await this.rows(this.table.select("*").eq("status", "scheduled").lte("publish_at", at).or(`claimed_until.is.null,claimed_until.lte.${at}`).order("publish_at", { ascending: true }).limit(limit), "due")).map(toPost);
  }
  async running(limit: number) { return (await this.rows(this.table.select("*").eq("status", "running").order("publish_at", { ascending: true }).limit(limit), "running")).map(toPost); }
  async claim(seen: IgBrowserPost, claimedUntil: string) {
    const base = this.table.update({ claimed_until: claimedUntil }).eq("id", seen.id).eq("status", "scheduled");
    const [row] = await this.rows((seen.claimedUntil === null ? base.is("claimed_until", null) : base.eq("claimed_until", seen.claimedUntil)).select("*"), "claim");
    return row ? toPost(row) : null;
  }
  async begin(seen: IgBrowserPost, startedAt: string, attempts: number) {
    const base = this.table.update({ status: "running", run_id: null, started_at: startedAt, claimed_until: null, attempts }).eq("id", seen.id).eq("status", "scheduled");
    return (await this.rows((seen.claimedUntil === null ? base.is("claimed_until", null) : base.eq("claimed_until", seen.claimedUntil)).select("id"), "begin")).length > 0;
  }
  async update(id: string, patch: IgBrowserPatch) {
    const row = Object.fromEntries(Object.entries(patch).map(([key, value]) => [COLUMNS[key as keyof IgBrowserPatch], value]));
    await this.rows(this.table.update(row).eq("id", id).select("id"), "update");
  }
  async removeScheduled(ownerHash: string, id: string, now: Date) {
    const at = now.toISOString();
    const [row] = await this.rows(this.table.delete().eq("owner_hash", ownerHash).eq("id", id).eq("status", "scheduled").or(`claimed_until.is.null,claimed_until.lte.${at}`).select("*"), "remove");
    return row ? toPost(row) : null;
  }
  async countOpen(ownerHash: string) {
    const { count, error } = await this.table.select("id", { count: "exact", head: true }).eq("owner_hash", ownerHash).in("status", ["scheduled", "running"]);
    if (error) throw Object.assign(new Error("INSTAGRAM_STORE_FAILED:count"), { code: "INSTAGRAM_STORE_FAILED" });
    return count ?? 0;
  }
}
