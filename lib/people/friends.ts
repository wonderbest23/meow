import type { AgentIdentity } from "../agent/remote/service";
import { stripBidiControls } from "../text/bidi";
import { ADD_FRIEND_HREF, FRIEND_LIMITS, LINK_STATES, peopleFriendsOn, type FriendView, type LinkState } from "./friends-config";
import type { PersonLevel } from "./store";

/*
 * 친구(계정끼리) — 요청 · 수락 · 거절 · 끊기 · 막기 · 사람별 공개 단계. 판단만 여기(서버 연결은 friends-server.ts). 시험: scripts/people-friends.test.ts
 *
 * 표 people_links(새 표 — supabase/migrations/20261209100000_people_links.sql): 한 줄 = 한 계정이 본 다른 한 계정.
 *   (owner, peer) · state(sent 보낸 요청 · received 받은 요청 · friends 친구 · blocked 내가 막음) · name(내가 보는 상대 이름) · level(상대에게 나를 말하는 단계 1~4)
 *   · brief(상대에게 내 AI 가 말하지 말 것 — 내가 적은 한 마디, 친구에게만 · 막으면 지운다 · 상대 화면에는 가지 않는다)
 *   친구가 되면 두 줄(내 쪽 · 상대 쪽)이 함께 바뀐다. 막으면 내 줄은 blocked, 상대 쪽 줄은 지운다(상대는 막힌 줄을 모른다 — 요청만 못 보낸다).
 * 서로를 찾는 길은 초대 링크 하나: 링크를 만든 계정이 봉인돼 들어 있다(AES-GCM, 서버 비밀값에서 가른 열쇠 — 링크에 계정 값이 맨글로 보이지 않는다). 7일.
 * 화면에는 상대 계정 값이 가지 않는다 — 이 계정에서만 뜻이 있는 번호(link = 비밀값을 섞은 해시)로 고른다.
 * 켜면 로그인한 모든 계정 · 기본 꺼짐(PEOPLE_FRIENDS_ENABLED). 꺼져 있으면 모든 길이 404. 하루 요청 · 줄 수 상한은 늘 건다(FRIEND_LIMITS).
 */
type Env = Record<string, string | undefined>;
export type LinkRow = { owner: string; peer: string; state: LinkState; name: string; level: PersonLevel; brief: string; createdAt: string; updatedAt: string };
export interface LinkStore {
  list(owner: string): Promise<LinkRow[]>;
  get(owner: string, peer: string): Promise<LinkRow | null>;
  put(row: LinkRow): Promise<void>;
  remove(owner: string, peer: string): Promise<void>;
}

export type FriendsDeps = {
  env?: Env;
  /** 합성 미리보기인가 — 시험 쿠키 · 시험 요청 만들기는 여기서만 */
  synthetic(): boolean;
  previewCookie(): Promise<boolean>;
  /** 저장소 — 운영 DB 가 있으면 표, 없으면 프로세스 메모리 */
  store(): LinkStore | null;
  /** 초대 링크 · 줄 번호를 만드는 서버 비밀값(없으면 준비 중) */
  secret(): string | null;
  /** 하루 요청 수 — 넘으면 false */
  admitRequest(owner: string, limit: number): Promise<boolean>;
  now?: () => Date;
};
type Body = { error: { code: string; message: string } };
export type FriendsResult<T> = { status: number; body: T | Body };
const fail = (status: number, code: string, message: string): FriendsResult<never> => ({ status, body: { error: { code, message } } });
export const FRIENDS_NOT_FOUND = () => fail(404, "NOT_FOUND", "찾는 화면이 없어요.");
const nowOf = (deps: FriendsDeps) => (deps.now ?? (() => new Date()))();

/* ── 이름 ── */
export function friendName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = stripBidiControls(value).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return name && name.length <= FRIEND_LIMITS.nameMax ? name : null;
}
const isLevel = (value: unknown): value is PersonLevel => value === 1 || value === 2 || value === 3 || value === 4;

/* ── 봉인 링크 · 줄 번호(Web Crypto — 엣지 · Node · 시험에서 그대로) ── */
const encoder = new TextEncoder(), decoder = new TextDecoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64url = (text: string) => { const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=")); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };
async function inviteKey(secret: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(`people-invite-v1|${secret}`));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
type InvitePayload = { v: 1; o: string; n: string; e: number };
/** 말하지 말 것 — 글이면 숨은 방향 글자 · 줄바꿈을 지우고 앞뒤 빈칸을 뺀 0~300자, 아니면 null(빈 글 = 지우기) */
export function friendBrief(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = stripBidiControls(value).replace(/\s+/g, " ").trim();
  return text.length <= FRIEND_LIMITS.briefMax ? text : null;
}

export async function sealInvite(secret: string, payload: Omit<InvitePayload, "v">): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await inviteKey(secret), encoder.encode(JSON.stringify({ v: 1, ...payload }))));
  const out = new Uint8Array(iv.length + sealed.length); out.set(iv); out.set(sealed, iv.length);
  return b64url(out);
}
export async function openInvite(secret: string, token: unknown, now: Date): Promise<{ ok: true; owner: string; name: string } | { ok: false; code: "FRIEND_INVITE_INVALID" | "FRIEND_INVITE_EXPIRED" }> {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{30,600}$/.test(token)) return { ok: false, code: "FRIEND_INVITE_INVALID" };
  try {
    const raw = unb64url(token);
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.slice(0, 12) }, await inviteKey(secret), raw.slice(12));
    const payload = JSON.parse(decoder.decode(plain)) as Partial<InvitePayload>;
    const name = friendName(payload.n);
    if (payload.v !== 1 || typeof payload.o !== "string" || !payload.o || !name || typeof payload.e !== "number") return { ok: false, code: "FRIEND_INVITE_INVALID" };
    if (payload.e < now.getTime()) return { ok: false, code: "FRIEND_INVITE_EXPIRED" };
    return { ok: true, owner: payload.o, name };
  } catch { return { ok: false, code: "FRIEND_INVITE_INVALID" }; }
}
/** 이 계정에서만 뜻이 있는 줄 번호 — 상대 계정 값을 화면에 보내지 않는다 */
export async function linkId(secret: string, owner: string, peer: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(`people-link-v1|${secret}|${owner}|${peer}`)));
  return `l_${b64url(digest).slice(0, 22)}`;
}

/* ── 문 ── */
export type FriendsReady = { identity: AgentIdentity; store: LinkStore; secret: string };
export async function friendsGate(identity: AgentIdentity | null, deps: FriendsDeps): Promise<FriendsReady | FriendsResult<never>> {
  const previewCookie = deps.synthetic() ? await deps.previewCookie().catch(() => false) : false;
  if (!peopleFriendsOn({ env: deps.env, previewCookie })) return FRIENDS_NOT_FOUND();
  if (!identity) return fail(401, "UNAUTHORIZED", "로그인해 주세요.");
  const store = deps.store(), secret = deps.secret();
  if (!store || !secret) return fail(503, "FRIEND_NOT_READY", "친구 기능을 준비 중이에요.");
  return { identity, store, secret };
}
export const isFriendsFail = (value: unknown): value is FriendsResult<never> => Boolean(value) && typeof value === "object" && "status" in (value as object);

const ORDER: Record<LinkState, number> = { received: 0, friends: 1, sent: 2, blocked: 3 };
async function viewOf(ready: FriendsReady, row: LinkRow): Promise<FriendView> {
  const friends = row.state === "friends";
  return { link: await linkId(ready.secret, row.owner, row.peer), name: row.name, state: row.state, level: friends ? row.level : 1, brief: friends ? row.brief : "", at: row.updatedAt };
}
export async function rowByLink(ready: FriendsReady, link: unknown): Promise<LinkRow | null> {
  if (typeof link !== "string" || !/^l_[A-Za-z0-9_-]{22}$/.test(link)) return null;
  for (const row of await ready.store.list(ready.identity.ownerHash)) if ((await linkId(ready.secret, row.owner, row.peer)) === link) return row;
  return null;
}

/** 내 사람 줄 — 받은 요청 · 친구 · 보낸 요청 · 막은 사람 순 */
export async function listFriends(identity: AgentIdentity | null, deps: FriendsDeps): Promise<FriendsResult<{ friends: FriendView[] }>> {
  const ready = await friendsGate(identity, deps);
  if (isFriendsFail(ready)) return ready;
  const rows = (await ready.store.list(ready.identity.ownerHash)).filter((row) => (LINK_STATES as readonly string[]).includes(row.state)).slice(0, FRIEND_LIMITS.linksMax);
  rows.sort((a, b) => ORDER[a.state] - ORDER[b.state] || b.updatedAt.localeCompare(a.updatedAt));
  return { status: 200, body: { friends: await Promise.all(rows.map((row) => viewOf(ready, row))) } };
}

/** 초대 링크 만들기 — 받는 사람이 열면 내게 요청을 보낼 수 있다 */
export async function makeInvite(identity: AgentIdentity | null, body: unknown, deps: FriendsDeps): Promise<FriendsResult<{ href: string; expiresAt: string }>> {
  const ready = await friendsGate(identity, deps);
  if (isFriendsFail(ready)) return ready;
  const name = friendName((body as { name?: unknown } | null)?.name);
  if (!name) return fail(400, "FRIEND_NAME", "이름을 1~40자로 적어 주세요.");
  const expires = nowOf(deps).getTime() + FRIEND_LIMITS.inviteTtlMs;
  const token = await sealInvite(ready.secret, { o: ready.identity.ownerHash, n: name, e: expires });
  return { status: 200, body: { href: `${ADD_FRIEND_HREF}?invite=${token}`, expiresAt: new Date(expires).toISOString() } };
}

/** 링크를 연 사람에게 — 누가 보낸 링크인지(이름만)와 지금 사이 */
export async function readInvite(identity: AgentIdentity | null, token: unknown, deps: FriendsDeps): Promise<FriendsResult<{ name: string; state: LinkState | null }>> {
  const ready = await friendsGate(identity, deps);
  if (isFriendsFail(ready)) return ready;
  const opened = await openInvite(ready.secret, token, nowOf(deps));
  if (!opened.ok) return fail(400, opened.code, "링크가 맞지 않아요.");
  const me = ready.identity.ownerHash;
  if (opened.owner === me) return fail(400, "FRIEND_SELF", "내 링크예요.");
  const [mine, theirs] = await Promise.all([ready.store.get(me, opened.owner), ready.store.get(opened.owner, me)]);
  if (mine?.state === "blocked" || theirs?.state === "blocked") return fail(403, "FRIEND_UNAVAILABLE", "이 사람에게는 요청을 보낼 수 없어요.");
  return { status: 200, body: { name: opened.name, state: mine?.state ?? null } };
}

/** 친구 요청 보내기 — 링크 + 상대에게 보일 내 이름. 상대가 먼저 보냈으면 바로 친구 */
export async function sendRequest(identity: AgentIdentity | null, body: unknown, deps: FriendsDeps): Promise<FriendsResult<{ state: LinkState }>> {
  const ready = await friendsGate(identity, deps);
  if (isFriendsFail(ready)) return ready;
  const input = (body ?? {}) as { invite?: unknown; name?: unknown };
  const opened = await openInvite(ready.secret, input.invite, nowOf(deps));
  if (!opened.ok) return fail(400, opened.code, "링크가 맞지 않아요.");
  const myName = friendName(input.name);
  if (!myName) return fail(400, "FRIEND_NAME", "이름을 1~40자로 적어 주세요.");
  const me = ready.identity.ownerHash, peer = opened.owner, store = ready.store, at = nowOf(deps).toISOString();
  if (peer === me) return fail(400, "FRIEND_SELF", "내 링크예요.");
  const [mine, theirs] = await Promise.all([store.get(me, peer), store.get(peer, me)]);
  // 막힌 사이 — 어느 쪽이 막았는지 말하지 않는다
  if (mine?.state === "blocked" || theirs?.state === "blocked") return fail(403, "FRIEND_UNAVAILABLE", "이 사람에게는 요청을 보낼 수 없어요.");
  if (mine?.state === "friends") return { status: 200, body: { state: "friends" } };
  if (mine?.state === "received" && theirs?.state === "sent") {
    await store.put({ ...mine, state: "friends", updatedAt: at });
    await store.put({ ...theirs, state: "friends", name: myName, updatedAt: at });
    return { status: 200, body: { state: "friends" } };
  }
  if (mine?.state === "sent" && theirs?.state === "received") {
    await store.put({ ...theirs, name: myName, updatedAt: at });
    return { status: 200, body: { state: "sent" } };
  }
  if (!(await deps.admitRequest(me, FRIEND_LIMITS.requestsPerDay))) return fail(429, "FRIEND_DAILY_LIMIT", "오늘은 요청을 더 보낼 수 없어요.");
  const [mineCount, theirCount] = await Promise.all([store.list(me), store.list(peer)]).then(([a, b]) => [a.length, b.length]);
  if (mineCount >= FRIEND_LIMITS.linksMax || theirCount >= FRIEND_LIMITS.linksMax) return fail(409, "FRIEND_TOO_MANY", "사람이 너무 많아요.");
  const sent: LinkRow = { owner: me, peer, state: "sent", name: opened.name, level: 1, brief: "", createdAt: at, updatedAt: at };
  await store.put(sent);
  try { await store.put({ owner: peer, peer: me, state: "received", name: myName, level: 1, brief: "", createdAt: at, updatedAt: at }); }
  catch (error) { await store.remove(me, peer).catch(() => undefined); throw error; }
  return { status: 200, body: { state: "sent" } };
}

export const FRIEND_ACTIONS = ["accept", "decline", "cancel", "remove", "block", "unblock", "level", "brief"] as const;
export type FriendAction = (typeof FRIEND_ACTIONS)[number];

/** 줄 하나에 하는 일 — 수락 · 거절 · 요청 취소 · 친구 끊기 · 막기 · 막기 풀기 · 공개 단계 · 말하지 말 것 */
export async function actOnFriend(identity: AgentIdentity | null, body: unknown, deps: FriendsDeps): Promise<FriendsResult<{ state: LinkState | null }>> {
  const ready = await friendsGate(identity, deps);
  if (isFriendsFail(ready)) return ready;
  const input = (body ?? {}) as { action?: unknown; link?: unknown; level?: unknown; brief?: unknown };
  const action = (FRIEND_ACTIONS as readonly unknown[]).includes(input.action) ? input.action as FriendAction : null;
  if (!action) return fail(400, "BAD_REQUEST", "할 일을 알 수 없어요.");
  const mine = await rowByLink(ready, input.link);
  const gone = fail(404, "FRIEND_NOT_FOUND", "이미 바뀐 줄이에요.");
  if (!mine) return gone;
  const store = ready.store, at = nowOf(deps).toISOString();
  const theirs = await store.get(mine.peer, mine.owner);
  const dropTheirs = async (states: ReadonlyArray<LinkState>) => { if (theirs && states.includes(theirs.state)) await store.remove(theirs.owner, theirs.peer); };
  switch (action) {
    case "accept":
      if (mine.state !== "received") return gone;
      if (!theirs || theirs.state !== "sent") { await store.remove(mine.owner, mine.peer); return gone; } // 상대가 요청을 거뒀다
      await store.put({ ...mine, state: "friends", updatedAt: at });
      await store.put({ ...theirs, state: "friends", updatedAt: at });
      return { status: 200, body: { state: "friends" } };
    case "decline":
      if (mine.state !== "received") return gone;
      await store.remove(mine.owner, mine.peer); await dropTheirs(["sent"]);
      return { status: 200, body: { state: null } };
    case "cancel":
      if (mine.state !== "sent") return gone;
      await store.remove(mine.owner, mine.peer); await dropTheirs(["received"]);
      return { status: 200, body: { state: null } };
    case "remove":
      if (mine.state !== "friends") return gone;
      await store.remove(mine.owner, mine.peer); await dropTheirs(["friends"]);
      return { status: 200, body: { state: null } };
    case "block":
      if (mine.state === "blocked") return { status: 200, body: { state: "blocked" } };
      // 내 줄을 먼저 막힘으로 — 상대 쪽 줄(친구 · 요청)은 지운다. 상대가 나를 막아 둔 줄은 그대로(그 사람의 막기)
      await store.put({ ...mine, state: "blocked", level: 1, brief: "", updatedAt: at });
      await dropTheirs(["sent", "received", "friends"]);
      return { status: 200, body: { state: "blocked" } };
    case "unblock":
      if (mine.state !== "blocked") return gone;
      await store.remove(mine.owner, mine.peer);
      return { status: 200, body: { state: null } };
    case "level":
      if (mine.state !== "friends") return gone;
      if (!isLevel(input.level)) return fail(400, "BAD_REQUEST", "단계는 1~4 중 하나예요.");
      await store.put({ ...mine, level: input.level, updatedAt: at });
      return { status: 200, body: { state: "friends" } };
    case "brief": {
      if (mine.state !== "friends") return gone;
      const brief = friendBrief(input.brief);
      if (brief === null) return fail(400, "FRIEND_BRIEF", "300자까지 적어 주세요.");
      await store.put({ ...mine, brief, updatedAt: at });
      return { status: 200, body: { state: "friends" } };
    }
  }
}

/**
 * 초대 링크를 보낸 사람 막기 — 친구 요청 화면의 [신고 없이 막기] · 신고(lib/reports/reports.ts)가 부른다.
 * 내 줄을 막힘으로(없으면 새로 — 이름은 링크에 든 이름), 상대 쪽 줄(요청 · 친구)은 지운다. 상대가 나를 막아 둔 줄은 그대로.
 */
export async function blockByInvite(identity: AgentIdentity | null, token: unknown, deps: FriendsDeps): Promise<FriendsResult<{ state: LinkState; name: string; peer: string }>> {
  const ready = await friendsGate(identity, deps);
  if (isFriendsFail(ready)) return ready;
  const opened = await openInvite(ready.secret, token, nowOf(deps));
  if (!opened.ok) return fail(400, opened.code, "링크가 맞지 않아요.");
  const me = ready.identity.ownerHash, peer = opened.owner, store = ready.store, at = nowOf(deps).toISOString();
  if (peer === me) return fail(400, "FRIEND_SELF", "내 링크예요.");
  const [mine, theirs] = await Promise.all([store.get(me, peer), store.get(peer, me)]);
  if (!mine && (await store.list(me)).length >= FRIEND_LIMITS.linksMax) return fail(409, "FRIEND_TOO_MANY", "사람이 너무 많아요.");
  await store.put({ owner: me, peer, state: "blocked", name: mine?.name ?? opened.name, level: 1, brief: "", createdAt: mine?.createdAt ?? at, updatedAt: at });
  if (theirs && theirs.state !== "blocked") await store.remove(theirs.owner, theirs.peer);
  return { status: 200, body: { state: "blocked", name: mine?.name ?? opened.name, peer } };
}

/** 합성 미리보기 전용 — 가짜 계정이 나에게 보낸 요청 하나(화면 규칙이 수락 · 막기를 눌러 보게). 운영에서는 404 */
export const PREVIEW_PEER_PREFIX = "synthetic-peer-";
export async function seedPreviewRequest(identity: AgentIdentity | null, index: number, deps: FriendsDeps): Promise<FriendsResult<{ state: LinkState }>> {
  if (!deps.synthetic()) return FRIENDS_NOT_FOUND();
  const ready = await friendsGate(identity, deps);
  if (isFriendsFail(ready)) return ready;
  const n = Number.isInteger(index) && index >= 1 && index <= 9 ? index : 1;
  const me = ready.identity.ownerHash, peer = `${PREVIEW_PEER_PREFIX}${n}`, at = nowOf(deps).toISOString();
  await ready.store.put({ owner: peer, peer: me, state: "sent", name: "나", level: 1, brief: "", createdAt: at, updatedAt: at });
  await ready.store.put({ owner: me, peer, state: "received", name: `시험 친구 ${n}`, level: 1, brief: "", createdAt: at, updatedAt: at });
  return { status: 200, body: { state: "received" } };
}

/* ── 저장소 ── */
export function memoryLinkStore(): LinkStore {
  const rows = new Map<string, LinkRow>();
  const key = (owner: string, peer: string) => `${owner}\u0000${peer}`;
  return {
    async list(owner) { return [...rows.values()].filter((row) => row.owner === owner).map((row) => ({ ...row })); },
    async get(owner, peer) { const row = rows.get(key(owner, peer)); return row ? { ...row } : null; },
    async put(row) { if (row.owner === row.peer) throw new Error("self link"); rows.set(key(row.owner, row.peer), { ...row }); },
    async remove(owner, peer) { rows.delete(key(owner, peer)); },
  };
}
type Supa = { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const TABLE = "people_links";
type DbRow = { owner_hash: string; peer_hash: string; state: LinkState; peer_name: string; level: number; brief: string | null; created_at: string; updated_at: string };
const fromDb = (row: DbRow): LinkRow => ({ owner: row.owner_hash, peer: row.peer_hash, state: row.state, name: row.peer_name, level: isLevel(row.level) ? row.level : 1, brief: friendBrief(row.brief) ?? "", createdAt: row.created_at, updatedAt: row.updated_at });
export function supabaseLinkStore(supabase: Supa): LinkStore {
  const must = <T>(result: { data: T; error: { message: string } | null }) => { if (result.error) throw new Error(`people_links: ${result.error.message}`); return result.data; };
  return {
    async list(owner) { return (must(await supabase.from(TABLE).select("*").eq("owner_hash", owner).limit(FRIEND_LIMITS.linksMax + 1)) as DbRow[] ?? []).map(fromDb); },
    async get(owner, peer) { const data = must(await supabase.from(TABLE).select("*").eq("owner_hash", owner).eq("peer_hash", peer).maybeSingle()) as DbRow | null; return data ? fromDb(data) : null; },
    async put(row) { must(await supabase.from(TABLE).upsert({ owner_hash: row.owner, peer_hash: row.peer, state: row.state, peer_name: row.name, level: row.level, brief: row.brief, created_at: row.createdAt, updated_at: row.updatedAt }, { onConflict: "owner_hash,peer_hash" })); },
    async remove(owner, peer) { must(await supabase.from(TABLE).delete().eq("owner_hash", owner).eq("peer_hash", peer)); },
  };
}
