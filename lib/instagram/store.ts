import type { Envelope } from "../agent/vault-sealed/crypto";

/*
 * 인스타그램 연결 · 올릴 글 저장 — 운영은 DB 두 표(instagram_accounts · instagram_posts — supabase/migrations/…_instagram_publish.sql · 서비스 역할만),
 * 합성 미리보기 · 시험은 서버 메모리. 연결 열쇠는 봉인한 봉투(envelope)로만 둔다 — 평문 열쇠 칸이 없다.
 *   한 번만 집기   claim 은 'claimed_until 이 읽은 그 값이고 아직 scheduled 일 때만' 집은 표시를 바꾼다(조건 쓰기 한 번).
 *                  두 실행기가 같은 줄을 동시에 읽어도 하나만 이긴다 — 같은 글이 두 번 올라가지 않는다.
 */
export type IgAccount = {
  id: string; ownerHash: string; igUserId: string; username: string | null; envelope: Envelope;
  tokenExpiresAt: string; refreshedAt: string; needsReconnect: boolean; createdAt: string;
};
/** scheduled = 때를 기다리거나 올리는 중 · published = 올라감 · failed = 올리지 못함(다시 하지 않는다) */
export type IgPostStatus = "scheduled" | "published" | "failed";
export type IgPost = {
  id: string; ownerHash: string; accountId: string; caption: string; imagePaths: string[]; imageUrls: string[];
  publishAt: string; claimedUntil: string | null; status: IgPostStatus; attempts: number;
  containerId: string | null; childIds: string[]; mediaId: string | null; permalink: string | null; errorCode: string | null;
  createdAt: string; publishedAt: string | null;
};
export type IgPostPatch = Partial<Pick<IgPost, "claimedUntil" | "status" | "attempts" | "containerId" | "childIds" | "mediaId" | "permalink" | "errorCode" | "publishedAt" | "imagePaths">>;

export interface InstagramStore {
  mode(): "db" | "memory";
  account(ownerHash: string): Promise<IgAccount | null>;
  accountById(id: string): Promise<IgAccount | null>;
  /** 계정 하나에 연결 하나 — 같은 주인의 옛 줄을 바꾼다 */
  putAccount(account: IgAccount): Promise<void>;
  updateAccount(id: string, patch: Partial<Pick<IgAccount, "envelope" | "tokenExpiresAt" | "refreshedAt" | "needsReconnect" | "username">>): Promise<void>;
  removeAccount(ownerHash: string): Promise<void>;
  /** 열쇠가 그 시각 전에 끝나고, 마지막으로 고친 지 오래된 연결 */
  accountsToRefresh(expiresBefore: Date, refreshedBefore: Date, limit: number): Promise<IgAccount[]>;
  insertPost(post: IgPost): Promise<void>;
  posts(ownerHash: string, limit: number): Promise<IgPost[]>;
  post(ownerHash: string, id: string): Promise<IgPost | null>;
  /** 때가 됐고 아무도 집지 않은(또는 집은 표시가 끝난) scheduled 글 */
  duePosts(now: Date, limit: number): Promise<IgPost[]>;
  claim(seen: IgPost, claimedUntil: string): Promise<IgPost | null>;
  updatePost(id: string, patch: IgPostPatch): Promise<void>;
  /** 아직 올리지 않은(scheduled) 글만 지운다 — 지운 줄 */
  removeScheduled(ownerHash: string, id: string): Promise<IgPost | null>;
  countScheduled(ownerHash: string): Promise<number>;
  /** 그 주인의 올리지 않은 글을 모두 지운다(연결 끊기) — 지운 줄 */
  removeAllScheduled(ownerHash: string): Promise<IgPost[]>;
  /** 회원 탈퇴 — 두 표의 그 주인 줄을 모두 지운다. 남아 있던 사진 경로 */
  removeOwner(ownerHash: string): Promise<string[]>;
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/* ── 메모리(합성 미리보기 · 시험) ── */
export class MemoryInstagramStore implements InstagramStore {
  accounts = new Map<string, IgAccount>();
  rows = new Map<string, IgPost>();
  mode() { return "memory" as const; }
  async account(ownerHash: string) { const found = [...this.accounts.values()].find((row) => row.ownerHash === ownerHash); return found ? clone(found) : null; }
  async accountById(id: string) { const found = this.accounts.get(id); return found ? clone(found) : null; }
  async putAccount(account: IgAccount) { for (const row of [...this.accounts.values()]) if (row.ownerHash === account.ownerHash) this.accounts.delete(row.id); this.accounts.set(account.id, clone(account)); }
  async updateAccount(id: string, patch: Partial<IgAccount>) { const found = this.accounts.get(id); if (found) this.accounts.set(id, { ...found, ...clone(patch) }); }
  async removeAccount(ownerHash: string) { for (const row of [...this.accounts.values()]) if (row.ownerHash === ownerHash) this.accounts.delete(row.id); }
  async accountsToRefresh(expiresBefore: Date, refreshedBefore: Date, limit: number) {
    return [...this.accounts.values()].filter((row) => !row.needsReconnect && Date.parse(row.tokenExpiresAt) < expiresBefore.getTime() && Date.parse(row.refreshedAt) < refreshedBefore.getTime()).slice(0, limit).map(clone);
  }
  async insertPost(post: IgPost) { if (this.rows.has(post.id)) throw new Error("duplicate"); this.rows.set(post.id, clone(post)); }
  async posts(ownerHash: string, limit: number) { return [...this.rows.values()].filter((row) => row.ownerHash === ownerHash).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit).map(clone); }
  async post(ownerHash: string, id: string) { const found = this.rows.get(id); return found && found.ownerHash === ownerHash ? clone(found) : null; }
  async duePosts(now: Date, limit: number) {
    return [...this.rows.values()].filter((row) => row.status === "scheduled" && Date.parse(row.publishAt) <= now.getTime() && (!row.claimedUntil || Date.parse(row.claimedUntil) <= now.getTime()))
      .sort((a, b) => a.publishAt.localeCompare(b.publishAt)).slice(0, limit).map(clone);
  }
  async claim(seen: IgPost, claimedUntil: string) {
    const found = this.rows.get(seen.id);
    if (!found || found.status !== "scheduled" || found.claimedUntil !== seen.claimedUntil) return null;
    found.claimedUntil = claimedUntil;
    return clone(found);
  }
  async updatePost(id: string, patch: IgPostPatch) { const found = this.rows.get(id); if (found) this.rows.set(id, { ...found, ...clone(patch) }); }
  async removeScheduled(ownerHash: string, id: string) {
    const found = this.rows.get(id);
    if (!found || found.ownerHash !== ownerHash || found.status !== "scheduled") return null;
    this.rows.delete(id);
    return clone(found);
  }
  async countScheduled(ownerHash: string) { return [...this.rows.values()].filter((row) => row.ownerHash === ownerHash && row.status === "scheduled").length; }
  async removeAllScheduled(ownerHash: string) {
    const gone = [...this.rows.values()].filter((row) => row.ownerHash === ownerHash && row.status === "scheduled");
    for (const row of gone) this.rows.delete(row.id);
    return gone.map(clone);
  }
  async removeOwner(ownerHash: string) {
    const paths: string[] = [];
    for (const row of [...this.rows.values()]) if (row.ownerHash === ownerHash) { paths.push(...row.imagePaths); this.rows.delete(row.id); }
    await this.removeAccount(ownerHash);
    return paths;
  }
}

/* ── DB(서비스 역할) ── */
type Row = Record<string, unknown>;
type Query = PromiseLike<{ data: Row[] | null; error: { message?: string } | null; count?: number | null }> & {
  select(columns?: string, options?: { count?: "exact"; head?: boolean }): Query; insert(row: Row): Query; update(row: Row): Query; delete(): Query; upsert(row: Row, options?: { onConflict: string }): Query;
  eq(column: string, value: unknown): Query; is(column: string, value: null): Query; lt(column: string, value: string): Query; lte(column: string, value: string): Query;
  or(filter: string): Query; order(column: string, options?: { ascending: boolean }): Query; limit(count: number): Query;
};
export type InstagramDb = { from(table: string): Query };

const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []);
const text = (value: unknown) => (typeof value === "string" ? value : null);
const toAccount = (row: Row): IgAccount => ({
  id: String(row.id), ownerHash: String(row.owner_hash), igUserId: String(row.ig_user_id), username: text(row.username), envelope: row.envelope as Envelope,
  tokenExpiresAt: String(row.token_expires_at), refreshedAt: String(row.refreshed_at), needsReconnect: row.needs_reconnect === true, createdAt: String(row.created_at),
});
const toPost = (row: Row): IgPost => ({
  id: String(row.id), ownerHash: String(row.owner_hash), accountId: String(row.account_id), caption: String(row.caption ?? ""), imagePaths: list(row.image_paths), imageUrls: list(row.image_urls),
  publishAt: String(row.publish_at), claimedUntil: text(row.claimed_until), status: row.status as IgPostStatus, attempts: Number(row.attempts) || 0,
  containerId: text(row.container_id), childIds: list(row.child_ids), mediaId: text(row.media_id), permalink: text(row.permalink), errorCode: text(row.error_code),
  createdAt: String(row.created_at), publishedAt: text(row.published_at),
});
const POST_COLUMNS: Record<keyof IgPostPatch, string> = { claimedUntil: "claimed_until", status: "status", attempts: "attempts", containerId: "container_id", childIds: "child_ids", mediaId: "media_id", permalink: "permalink", errorCode: "error_code", publishedAt: "published_at", imagePaths: "image_paths" };
const ACCOUNT_COLUMNS = { envelope: "envelope", tokenExpiresAt: "token_expires_at", refreshedAt: "refreshed_at", needsReconnect: "needs_reconnect", username: "username" } as const;
const snake = (patch: Record<string, unknown>, columns: Record<string, string>) => Object.fromEntries(Object.entries(patch).filter(([key]) => key in columns).map(([key, value]) => [columns[key], value]));

export class SupabaseInstagramStore implements InstagramStore {
  constructor(private db: InstagramDb) {}
  mode() { return "db" as const; }
  private async rows(query: Query, what: string): Promise<Row[]> {
    const { data, error } = await query;
    if (error) throw Object.assign(new Error(`INSTAGRAM_STORE_FAILED:${what}`), { code: "INSTAGRAM_STORE_FAILED" });
    return data ?? [];
  }
  async account(ownerHash: string) { const [row] = await this.rows(this.db.from("instagram_accounts").select("*").eq("owner_hash", ownerHash).limit(1), "account"); return row ? toAccount(row) : null; }
  async accountById(id: string) { const [row] = await this.rows(this.db.from("instagram_accounts").select("*").eq("id", id).limit(1), "account_by_id"); return row ? toAccount(row) : null; }
  async putAccount(account: IgAccount) {
    await this.rows(this.db.from("instagram_accounts").upsert({
      id: account.id, owner_hash: account.ownerHash, ig_user_id: account.igUserId, username: account.username, envelope: account.envelope,
      token_expires_at: account.tokenExpiresAt, refreshed_at: account.refreshedAt, needs_reconnect: account.needsReconnect, created_at: account.createdAt,
    }, { onConflict: "owner_hash" }).select("id"), "put_account");
  }
  async updateAccount(id: string, patch: Partial<IgAccount>) { await this.rows(this.db.from("instagram_accounts").update(snake(patch, ACCOUNT_COLUMNS)).eq("id", id).select("id"), "update_account"); }
  async removeAccount(ownerHash: string) { await this.rows(this.db.from("instagram_accounts").delete().eq("owner_hash", ownerHash).select("id"), "remove_account"); }
  async accountsToRefresh(expiresBefore: Date, refreshedBefore: Date, limit: number) {
    return (await this.rows(this.db.from("instagram_accounts").select("*").eq("needs_reconnect", false).lt("token_expires_at", expiresBefore.toISOString()).lt("refreshed_at", refreshedBefore.toISOString()).order("token_expires_at", { ascending: true }).limit(limit), "to_refresh")).map(toAccount);
  }
  async insertPost(post: IgPost) {
    await this.rows(this.db.from("instagram_posts").insert({
      id: post.id, owner_hash: post.ownerHash, account_id: post.accountId, caption: post.caption, image_paths: post.imagePaths, image_urls: post.imageUrls, publish_at: post.publishAt,
      claimed_until: post.claimedUntil, status: post.status, attempts: post.attempts, child_ids: post.childIds, created_at: post.createdAt,
    }).select("id"), "insert_post");
  }
  async posts(ownerHash: string, limit: number) { return (await this.rows(this.db.from("instagram_posts").select("*").eq("owner_hash", ownerHash).order("created_at", { ascending: false }).limit(limit), "posts")).map(toPost); }
  async post(ownerHash: string, id: string) { const [row] = await this.rows(this.db.from("instagram_posts").select("*").eq("owner_hash", ownerHash).eq("id", id).limit(1), "post"); return row ? toPost(row) : null; }
  async duePosts(now: Date, limit: number) {
    const at = now.toISOString();
    return (await this.rows(this.db.from("instagram_posts").select("*").eq("status", "scheduled").lte("publish_at", at).or(`claimed_until.is.null,claimed_until.lte.${at}`).order("publish_at", { ascending: true }).limit(limit), "due")).map(toPost);
  }
  async claim(seen: IgPost, claimedUntil: string) {
    const base = this.db.from("instagram_posts").update({ claimed_until: claimedUntil }).eq("id", seen.id).eq("status", "scheduled");
    const [row] = await this.rows((seen.claimedUntil === null ? base.is("claimed_until", null) : base.eq("claimed_until", seen.claimedUntil)).select("*"), "claim");
    return row ? toPost(row) : null;
  }
  async updatePost(id: string, patch: IgPostPatch) { await this.rows(this.db.from("instagram_posts").update(snake(patch, POST_COLUMNS)).eq("id", id).select("id"), "update_post"); }
  async removeScheduled(ownerHash: string, id: string) { const [row] = await this.rows(this.db.from("instagram_posts").delete().eq("owner_hash", ownerHash).eq("id", id).eq("status", "scheduled").select("*"), "remove_scheduled"); return row ? toPost(row) : null; }
  async countScheduled(ownerHash: string) {
    const { count, error } = await this.db.from("instagram_posts").select("id", { count: "exact", head: true }).eq("owner_hash", ownerHash).eq("status", "scheduled");
    if (error) throw Object.assign(new Error("INSTAGRAM_STORE_FAILED:count"), { code: "INSTAGRAM_STORE_FAILED" });
    return count ?? 0;
  }
  async removeAllScheduled(ownerHash: string) { return (await this.rows(this.db.from("instagram_posts").delete().eq("owner_hash", ownerHash).eq("status", "scheduled").select("*"), "remove_all_scheduled")).map(toPost); }
  async removeOwner(ownerHash: string) {
    const gone = await this.rows(this.db.from("instagram_posts").delete().eq("owner_hash", ownerHash).select("image_paths"), "remove_owner_posts");
    await this.removeAccount(ownerHash);
    return gone.flatMap((row) => list(row.image_paths));
  }
}
