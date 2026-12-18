import { fromBase64, open, seal, toBase64, type Binding, type Envelope, type KeyRing } from "../agent/vault-sealed/crypto";
import { randomToken, type Fetch } from "../connect/oauth";
import {
  containerStatus, createCarouselContainer, createImageContainer, exchangeInstagramCode, instagramAuthorizeUrl, InstagramError, instagramMe, instagramRetryable,
  longLivedInstagramToken, mediaPermalink, publishContainer, refreshInstagramToken, type InstagramClient, type InstagramEndpoints,
} from "./api";
import { INSTAGRAM, INSTAGRAM_CALLBACK_PATH, INSTAGRAM_LIMITS, INSTAGRAM_PENDING_TTL_MS, INSTAGRAM_PUBLISH_SCOPE, instagramCallback, instagramClient, instagramEnabled } from "./config";
import type { IgAccount, IgPost, InstagramStore } from "./store";

/*
 * 인스타그램에 대신 올리기 — 연결 · 끊기 · 올리기 · 예약 · 예약 실행. 바깥(시계 · 저장소 · 사진 보관 · fetch)은 deps 로 받는다(시험은 가짜를 넘긴다 — scripts/instagram-publish.test.ts).
 *   문        스위치 "1" → 로그인(없으면 401) → 저장소. 스위치가 꺼졌거나 저장소가 없으면 404(있는지도 알리지 않는다)
 *   연결      state 를 봉인한 쪽지를 돌아오는 길 쿠키에(10분 · 이 계정에 묶임) → 인스타그램 허락 화면 → 돌아오면 state · 계정 · 10분을 확인 →
 *             코드 → 짧은 열쇠 → 올리기 권한을 받았는지 확인 → 60일 열쇠 → 봉인해 저장(평문 열쇠는 어디에도 두지 않는다)
 *   올리기    사진(JPEG · 비율 · 크기 확인)을 공개 보관소에 올리고 글 한 줄을 만든다. '바로'도 '예약'도 같은 줄 · 같은 길(publishPost)로 간다
 *   한 번만   올리기 전 줄을 조건 쓰기로 집는다(store.claim). 그릇(container)을 만든 뒤 답을 놓쳐도, 다음 차례가 그릇 상태(PUBLISHED)를 먼저 읽어 두 번 올리지 않는다
 *   정직      status 는 Meta 가 '올라갔다'고 답한 뒤에만 published 가 된다. 실패는 이름 하나(errorCode)로 남고 화면이 그대로 말한다
 * 열쇠 · 코드 · 앱 시크릿 · Meta 의 오류 글은 응답 · 기록에 가지 않는다.
 */
type Env = Record<string, string | undefined>;
export type IgIdentity = { userId: string; ownerHash: string };
export type IgImages = { put(userId: string, bytes: Uint8Array): Promise<{ url: string; path: string } | null>; remove(paths: string[]): Promise<void> };
export type InstagramDeps = {
  env: Env;
  fetch: Fetch;
  now(): Date;
  store(): InstagramStore | null;
  keyRing(): Promise<KeyRing | null>;
  images(): IgImages | null;
  /** 하루 올리기 · 예약 수 — 넘으면 false */
  admit(ownerHash: string, limit: number): Promise<boolean>;
  /** 합성 미리보기 · 시험에서만 넘긴다 — 가짜 앱 · 가짜 주소 */
  client?: InstagramClient | null;
  ends?: InstagramEndpoints;
  /** 합성 미리보기의 가짜 허락 화면 — 바로 돌아오는 길로 보낸다 */
  fakeConsent?: boolean;
  sleep?(ms: number): Promise<void>;
  log?(line: string): void;
};
export type IgResult<T> = { status: number; body: T | { error: { code: string } } };
export type IgPostView = { id: string; state: "scheduled" | "sending" | "published" | "failed" | "unsure"; at: number; line: string; photos: number; link: string | null; error: string | null };
export type IgStateView = { ready: boolean; account: { username: string | null; reconnect: boolean } | null; posts: IgPostView[] };

const err = (status: number, code: string) => ({ status, body: { error: { code } } });
const ends = (deps: InstagramDeps) => deps.ends ?? INSTAGRAM;
const clientOf = (deps: InstagramDeps) => (deps.client !== undefined ? deps.client : instagramClient(deps.env));
const tokenBinding = (account: Pick<IgAccount, "id" | "ownerHash">): Binding => ({ id: account.id, customerId: account.ownerHash, site: "instagram", kind: "ig_token" });
const uuid = () => crypto.randomUUID();
const POST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 화면에 보이는 글 한 줄 — 때가 안 된 scheduled 는 '예약', 때가 된 scheduled 는 '올리는 중'. published 는 Meta 가 올라갔다고 답한 줄뿐 */
export function postView(post: IgPost, now: Date): IgPostView {
  const at = Date.parse(post.status === "published" && post.publishedAt ? post.publishedAt : post.publishAt);
  const state = post.status === "scheduled" ? (Date.parse(post.publishAt) > now.getTime() ? "scheduled" : "sending") : post.status === "failed" && post.errorCode === "IG_UNSURE" ? "unsure" : post.status;
  return { id: post.id, state, at, line: [...post.caption.split("\n")[0]].slice(0, 40).join(""), photos: post.imageUrls.length || post.imagePaths.length, link: post.status === "published" ? post.permalink : null, error: post.status === "failed" ? post.errorCode ?? "IG_FAILED" : null };
}

type Gate = { ok: false; result: IgResult<never> } | { ok: true; identity: IgIdentity; store: InstagramStore };
export function instagramGate(identity: IgIdentity | null, deps: InstagramDeps): Gate {
  if (!instagramEnabled(deps.env)) return { ok: false, result: err(404, "NOT_FOUND") };
  const store = deps.store();
  if (!store) return { ok: false, result: err(404, "NOT_FOUND") };
  if (!identity) return { ok: false, result: err(401, "LOGIN_REQUIRED") };
  return { ok: true, identity, store };
}

/* ── 진행 쪽지(쿠키) ── */
type Pending = { state: string; expiresAt: string };
const STATE = /^[A-Za-z0-9_-]{32,64}$/;
const pendingBinding = (ownerHash: string, id: string): Binding => ({ id, customerId: ownerHash, site: "instagram-pending", kind: "ig_oauth" });
const b64u = (text: string) => toBase64(new TextEncoder().encode(text)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (text: string) => { const raw = text.replace(/-/g, "+").replace(/_/g, "/"); return new TextDecoder().decode(fromBase64(raw + "=".repeat((4 - (raw.length % 4)) % 4))); };
async function openPending(ring: KeyRing, ownerHash: string, cookie: string | null | undefined): Promise<Pending | null> {
  if (typeof cookie !== "string" || cookie.length > 4000) return null;
  const cut = cookie.indexOf("."), id = cut > 0 ? cookie.slice(0, cut) : "";
  if (!STATE.test(id)) return null;
  try {
    const value = JSON.parse(await open(ring, pendingBinding(ownerHash, id), JSON.parse(unb64u(cookie.slice(cut + 1))) as Envelope)) as Pending;
    return value && value.state === id ? value : null;
  } catch { return null; }
}

/** 화면이 읽는 상태 — 연결됐는지 · 연결할 수 있는지(앱 열쇠가 있는지) · 보낸 글 */
export async function instagramState(identity: IgIdentity | null, deps: InstagramDeps): Promise<IgResult<IgStateView>> {
  const gate = instagramGate(identity, deps);
  if (!gate.ok) return gate.result;
  const now = deps.now(), account = await gate.store.account(gate.identity.ownerHash);
  const ready = Boolean(clientOf(deps)) && Boolean(await deps.keyRing().catch(() => null)) && Boolean(deps.images());
  const posts = account || ready ? await gate.store.posts(gate.identity.ownerHash, 20) : [];
  return { status: 200, body: { ready, account: account ? { username: account.username, reconnect: account.needsReconnect || Date.parse(account.tokenExpiresAt) <= now.getTime() } : null, posts: posts.map((post) => postView(post, now)) } };
}

const back = (code: string) => `/plan/my/channel?ig=${code}`;
/** [연결하기] — 인스타그램 허락 화면 주소와 진행 쪽지. 앱 열쇠 · 봉인 열쇠가 없으면 내 채널로 돌려보낸다 */
export async function startInstagramConnect(identity: IgIdentity | null, deps: InstagramDeps): Promise<{ status: number; body?: { error: { code: string } }; redirect?: string; cookie?: string }> {
  const gate = instagramGate(identity, deps);
  if (!gate.ok) return { status: gate.result.status, body: gate.result.body };
  const client = clientOf(deps), ring = await deps.keyRing().catch(() => null);
  if (!client || !ring) return { status: 303, redirect: back("IG_NOT_READY") };
  const state = randomToken(32);
  const pending: Pending = { state, expiresAt: new Date(deps.now().getTime() + INSTAGRAM_PENDING_TTL_MS).toISOString() };
  const cookie = `${state}.${b64u(JSON.stringify(await seal(ring, pendingBinding(gate.identity.ownerHash, state), JSON.stringify(pending))))}`;
  const redirect = deps.fakeConsent ? `${INSTAGRAM_CALLBACK_PATH}?code=preview-code&state=${state}` : instagramAuthorizeUrl({ client, callback: instagramCallback(deps.env), state, ends: ends(deps) });
  return { status: 303, redirect, cookie };
}

/** 돌아오는 길 — state · 계정 · 10분을 확인한 뒤에만 코드를 바꾼다. 끝은 늘 내 채널(?ig=connected 또는 실패 이름) */
export async function finishInstagramConnect(identity: IgIdentity | null, query: { code?: string | null; state?: string | null; error?: string | null }, cookie: string | null | undefined, deps: InstagramDeps): Promise<{ status: number; body?: { error: { code: string } }; redirect?: string }> {
  const gate = instagramGate(identity, deps);
  if (!gate.ok) return { status: gate.result.status, body: gate.result.body };
  const client = clientOf(deps), ring = await deps.keyRing().catch(() => null), now = deps.now();
  if (!client || !ring) return { status: 303, redirect: back("IG_NOT_READY") };
  const pending = await openPending(ring, gate.identity.ownerHash, cookie);
  if (!pending || pending.state !== query.state || !(Date.parse(pending.expiresAt) > now.getTime())) return { status: 303, redirect: back("IG_STATE") };
  if (query.error) return { status: 303, redirect: back("IG_DENIED") };
  // 인스타그램은 코드 끝에 #_ 를 붙여 돌려보내기도 한다(주소 조각이라 보통 서버에 오지 않지만, 왔으면 뗀다)
  const code = typeof query.code === "string" ? query.code.replace(/#_$/, "") : "";
  if (!code || code.length > 2000) return { status: 303, redirect: back("IG_DENIED") };
  try {
    const short = await exchangeInstagramCode(deps.fetch, { client, code, callback: instagramCallback(deps.env), ends: ends(deps) });
    if (!short.permissions.includes(INSTAGRAM_PUBLISH_SCOPE)) return { status: 303, redirect: back("IG_SCOPE") };
    const long = await longLivedInstagramToken(deps.fetch, { client, accessToken: short.accessToken, now, ends: ends(deps) });
    const me = await instagramMe(deps.fetch, { accessToken: long.accessToken, ends: ends(deps) });
    const igUserId = me.userId ?? (short.userId && /^[0-9]{1,40}$/.test(short.userId) ? short.userId : null);
    if (!igUserId) return { status: 303, redirect: back("IG_TOKEN") };
    const before = await gate.store.account(gate.identity.ownerHash);
    const id = before?.id ?? uuid(), at = now.toISOString();
    const account: IgAccount = { id, ownerHash: gate.identity.ownerHash, igUserId, username: me.username, envelope: await seal(ring, tokenBinding({ id, ownerHash: gate.identity.ownerHash }), JSON.stringify({ accessToken: long.accessToken })), tokenExpiresAt: long.expiresAt, refreshedAt: at, needsReconnect: false, createdAt: before?.createdAt ?? at };
    await gate.store.putAccount(account);
    return { status: 303, redirect: back("connected") };
  } catch (error) {
    return { status: 303, redirect: back(error instanceof InstagramError ? error.code : "IG_FAILED") };
  }
}

/** 연결 끊기 — 연결 열쇠와 아직 올리지 않은 글 · 그 사진을 지운다(올라간 글은 인스타그램에 그대로 있다) */
export async function disconnectInstagram(identity: IgIdentity | null, deps: InstagramDeps): Promise<IgResult<{ ok: true }>> {
  const gate = instagramGate(identity, deps);
  if (!gate.ok) return gate.result;
  const gone = await gate.store.removeAllScheduled(gate.identity.ownerHash);
  await deps.images()?.remove(gone.flatMap((post) => post.imagePaths));
  await gate.store.removeAccount(gate.identity.ownerHash);
  return { status: 200, body: { ok: true } };
}

/** JPEG 의 가로 · 세로 — SOF 표식에서 읽는다. JPEG 가 아니거나 읽지 못하면 null */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) return null;
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const mark = bytes[at + 1];
    if (mark === 0xff) { at += 1; continue; }
    if (mark === 0xd8 || (mark >= 0xd0 && mark <= 0xd7) || mark === 0x01) { at += 2; continue; }
    const length = (bytes[at + 2] << 8) | bytes[at + 3];
    if (length < 2) return null;
    if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc) {
      const height = (bytes[at + 5] << 8) | bytes[at + 6], width = (bytes[at + 7] << 8) | bytes[at + 8];
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (mark === 0xda) return null;
    at += 2 + length;
  }
  return null;
}
/** 인스타그램 피드가 받는 사진인가 — JPEG · 크기 · 비율(4:5 ~ 1.91:1) */
export function photoProblem(bytes: Uint8Array): "IG_PHOTO_TYPE" | "IG_PHOTO_BIG" | "IG_PHOTO_RATIO" | null {
  if (bytes.length > INSTAGRAM_LIMITS.photoBytesMax) return "IG_PHOTO_BIG";
  const size = jpegSize(bytes);
  if (!size) return "IG_PHOTO_TYPE";
  const ratio = size.width / size.height;
  return size.width < INSTAGRAM_LIMITS.widthMin || ratio < INSTAGRAM_LIMITS.ratioMin - 0.005 || ratio > INSTAGRAM_LIMITS.ratioMax + 0.005 ? "IG_PHOTO_RATIO" : null;
}

/** 올리기 · 예약 — when 이 없거나 곧이면 바로(화면이 기다리는 동안 끝까지 해 본다), 나중이면 그때 예약 실행이 올린다 */
/** 글 하나 읽기 — 화면이 '내가 보낸 그 글'이 서버에 있는지 확인한다. 없으면 404 NOT_FOUND */
export async function readInstagramPostOne(identity: IgIdentity | null, id: unknown, deps: InstagramDeps): Promise<IgResult<{ post: IgPostView }>> {
  const gate = instagramGate(identity, deps);
  if (!gate.ok) return gate.result;
  if (typeof id !== "string" || !POST_ID.test(id)) return err(404, "NOT_FOUND");
  const post = await gate.store.post(gate.identity.ownerHash, id);
  return post ? { status: 200, body: { post: postView(post, deps.now()) } } : err(404, "NOT_FOUND");
}

/** id: 화면이 보내기 전에 정한 글 번호 — 같은 번호는 한 번만 받는다(답을 못 받은 화면이 다시 보내도 글은 하나) */
export async function createInstagramPost(identity: IgIdentity | null, input: { id?: string | null; caption: string; when: number | null; photos: Uint8Array[] }, deps: InstagramDeps): Promise<IgResult<{ post: IgPostView }>> {
  const gate = instagramGate(identity, deps);
  if (!gate.ok) return gate.result;
  const { store, identity: who } = gate, now = deps.now(), images = deps.images(), ring = await deps.keyRing().catch(() => null);
  if (!images || !ring) return err(503, "IG_NOT_READY");
  if (input.id != null && !POST_ID.test(input.id)) return err(400, "IG_ID");
  const before = input.id ? await store.post(who.ownerHash, input.id) : null;
  if (before) return { status: 200, body: { post: postView(before, now) } };
  const account = await store.account(who.ownerHash);
  if (!account) return err(409, "IG_NOT_CONNECTED");
  if (account.needsReconnect || Date.parse(account.tokenExpiresAt) <= now.getTime()) return err(409, "IG_RECONNECT");
  const caption = typeof input.caption === "string" ? input.caption.trim() : "";
  if ([...caption].length > INSTAGRAM_LIMITS.captionMax) return err(400, "IG_CAPTION_LONG");
  if (!input.photos.length || input.photos.length > INSTAGRAM_LIMITS.photosMax) return err(400, "IG_PHOTO_COUNT");
  for (const photo of input.photos) { const problem = photoProblem(photo); if (problem) return err(400, problem); }
  let at = now.getTime();
  if (input.when !== null) {
    if (!Number.isFinite(input.when)) return err(400, "IG_WHEN");
    if (input.when > now.getTime() + INSTAGRAM_LIMITS.farMs) return err(400, "IG_WHEN_FAR");
    // 지난 때를 예약으로 받아 '바로 올리기'로 바꾸지 않는다 — 올리려던 날이 지났다고 말한다
    if (input.when < now.getTime() - INSTAGRAM_LIMITS.soonMs) return err(400, "IG_WHEN_PAST");
    if (input.when > now.getTime() + INSTAGRAM_LIMITS.soonMs) at = input.when;
  }
  if (await store.countScheduled(who.ownerHash) >= INSTAGRAM_LIMITS.pendingMax) return err(429, "IG_PENDING_FULL");
  if (!(await deps.admit(who.ownerHash, INSTAGRAM_LIMITS.postsPerDay))) return err(429, "IG_DAILY");

  const paths: string[] = [], urls: string[] = [];
  for (const photo of input.photos) {
    const put = await images.put(who.userId, photo).catch(() => null);
    if (!put) { await images.remove(paths); return err(503, "IG_UPLOAD"); }
    paths.push(put.path); urls.push(put.url);
  }
  const inline = at <= now.getTime();
  const post: IgPost = {
    id: input.id ?? uuid(), ownerHash: who.ownerHash, accountId: account.id, caption, imagePaths: paths, imageUrls: urls, publishAt: new Date(at).toISOString(),
    // 바로 올리기는 만들 때부터 집어 둔다 — 5분 예약 실행이 같은 줄을 동시에 집지 않는다
    claimedUntil: inline ? new Date(now.getTime() + INSTAGRAM_LIMITS.leaseMs).toISOString() : null,
    status: "scheduled", attempts: 0, containerId: null, childIds: [], mediaId: null, permalink: null, errorCode: null, createdAt: now.toISOString(), publishedAt: null,
  };
  try { await store.insertPost(post); } catch {
    await images.remove(paths);
    // 같은 번호가 그 사이에 들어왔다 — 먼저 들어온 줄로 답한다(다시 올리지 않는다)
    const first = await store.post(who.ownerHash, post.id).catch(() => null);
    return first ? { status: 200, body: { post: postView(first, deps.now()) } } : err(503, "IG_STORE");
  }
  if (inline) await publishPost(deps, store, ring, post, INSTAGRAM_LIMITS.inlineChecks);
  return { status: 200, body: { post: postView(await store.post(who.ownerHash, post.id).catch(() => null) ?? post, deps.now()) } };
}

/** 예약 취소 — 아직 올리지 않은 글만. 올리는 중(집힌 줄)은 취소하지 않는다(반쯤 올라간 글을 지웠다고 말하지 않는다) */
export async function cancelInstagramPost(identity: IgIdentity | null, id: string, deps: InstagramDeps): Promise<IgResult<{ ok: true }>> {
  const gate = instagramGate(identity, deps);
  if (!gate.ok) return gate.result;
  if (!POST_ID.test(id)) return err(404, "NOT_FOUND");
  const seen = await gate.store.post(gate.identity.ownerHash, id), now = deps.now();
  if (!seen || seen.status !== "scheduled") return err(404, "NOT_FOUND");
  if (seen.containerId || (seen.claimedUntil && Date.parse(seen.claimedUntil) > now.getTime())) return err(409, "IG_SENDING");
  // 집어서(다른 실행기가 못 집게) 지운다
  const claimed = await gate.store.claim(seen, new Date(now.getTime() + INSTAGRAM_LIMITS.leaseMs).toISOString());
  if (!claimed) return err(409, "IG_SENDING");
  const gone = await gate.store.removeScheduled(gate.identity.ownerHash, id);
  if (gone) await deps.images()?.remove(gone.imagePaths);
  return { status: 200, body: { ok: true } };
}

type Outcome = "published" | "waiting" | "retry" | "failed";
/**
 * 집은 글 하나를 올린다. 끝나면 줄이 published(사진 지움) · failed(사진 지움) 이거나, 아직이면 scheduled 인 채 집은 표시를 푼다(다음 차례가 잇는다).
 *   그릇이 이미 있으면 새로 만들지 않고 상태부터 읽는다 — PUBLISHED 면 이미 올라간 것이라 다시 올리지 않는다.
 */
export async function publishPost(deps: InstagramDeps, store: InstagramStore, ring: KeyRing, post: IgPost, checks: number): Promise<Outcome> {
  const images = deps.images(), sleep = deps.sleep ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  const finish = async (status: "published" | "failed", patch: Partial<IgPost>) => {
    await store.updatePost(post.id, { status, claimedUntil: null, imagePaths: [], ...patch });
    await images?.remove(post.imagePaths);
    return status;
  };
  // 올리기를 Meta 에 요청한 적이 있는 줄(이번 차례 asked · 앞 차례가 적어 둔 IG_ASKED)은 답을 놓쳤어도 올라갔을 수 있다 — 실패로 닫지 않고 '확인하지 못함'으로 닫는다(다시 보내기 단추가 나오지 않는다)
  let asked = post.errorCode === "IG_ASKED";
  const fail = (code: string, patch: Partial<IgPost> = {}) => finish("failed", { errorCode: asked ? "IG_UNSURE" : code, ...patch });
  try {
    const account = await store.accountById(post.accountId);
    if (!account || account.ownerHash !== post.ownerHash) return await fail("IG_RECONNECT");
    if (account.needsReconnect || Date.parse(account.tokenExpiresAt) <= deps.now().getTime()) return await fail("IG_RECONNECT");
    let accessToken: string;
    try { accessToken = String((JSON.parse(await open(ring, tokenBinding(account), account.envelope)) as { accessToken?: unknown }).accessToken ?? ""); if (!accessToken) throw new Error("empty"); }
    catch { return await fail("IG_RECONNECT"); }
    const to = { accessToken, igUserId: account.igUserId, ends: ends(deps) };

    let containerId = post.containerId, childIds = post.childIds;
    if (!containerId) {
      if (post.imageUrls.length === 1) containerId = await createImageContainer(deps.fetch, to, { imageUrl: post.imageUrls[0], caption: post.caption });
      else {
        if (childIds.length !== post.imageUrls.length) {
          childIds = [];
          for (const imageUrl of post.imageUrls) childIds.push(await createImageContainer(deps.fetch, to, { imageUrl, carouselItem: true }));
          await store.updatePost(post.id, { childIds });
        }
        // 묶음 그릇은 사진 그릇이 모두 준비된 뒤에 만든다
        for (const child of childIds) {
          const status = await containerStatus(deps.fetch, to, child);
          if (status === "ERROR" || status === "EXPIRED") throw new InstagramError("IG_MEDIA");
          if (status === "IN_PROGRESS") { await store.updatePost(post.id, { claimedUntil: null }); return "waiting"; }
        }
        containerId = await createCarouselContainer(deps.fetch, to, { children: childIds, caption: post.caption });
      }
      await store.updatePost(post.id, { containerId });
    }
    for (let check = 0; ; check++) {
      const status = await containerStatus(deps.fetch, to, containerId);
      // 앞 차례가 올리고 답을 놓쳤다 — 이미 올라가 있다(글 번호는 모른다). 다시 올리지 않는다
      if (status === "PUBLISHED") return await finish("published", { publishedAt: deps.now().toISOString(), errorCode: null });
      if (status === "ERROR" || status === "EXPIRED") throw new InstagramError("IG_MEDIA");
      if (status === "FINISHED") break;
      if (check + 1 >= checks) { await store.updatePost(post.id, { claimedUntil: null }); return "waiting"; }
      await sleep(INSTAGRAM_LIMITS.checkGapMs);
    }
    await store.updatePost(post.id, { errorCode: "IG_ASKED" });
    asked = true;
    const mediaId = await publishContainer(deps.fetch, to, containerId);
    const permalink = await mediaPermalink(deps.fetch, to, mediaId);
    return await finish("published", { mediaId, permalink, publishedAt: deps.now().toISOString(), errorCode: null });
  } catch (error) {
    const code = error instanceof InstagramError ? error.code : "IG_FAILED";
    if (code === "IG_RECONNECT") await store.updateAccount(post.accountId, { needsReconnect: true }).catch(() => undefined);
    if (instagramRetryable(code) && post.attempts + 1 < INSTAGRAM_LIMITS.attemptsMax) {
      await store.updatePost(post.id, { attempts: post.attempts + 1, claimedUntil: null, errorCode: asked ? "IG_ASKED" : code }).catch(() => undefined);
      return "retry";
    }
    try { return await fail(code, { attempts: post.attempts + 1 }); } catch { return "failed"; }
  }
}

export type InstagramSweep = { off: true } | { off: false; claimed: number; published: number; waiting: number; retry: number; failed: number; missed: number; refreshed: number };
/** 5분 예약 실행 — 때가 된 글을 하나씩 집어 올리고, 곧 끝나는 연결 열쇠를 새로 고친다. 스위치가 꺼졌으면 저장소도 부르지 않는다 */
export async function sweepInstagram(deps: InstagramDeps): Promise<InstagramSweep> {
  if (!instagramEnabled(deps.env)) return { off: true };
  const store = deps.store(), ring = await deps.keyRing().catch(() => null);
  if (!store || !ring) return { off: true };
  const result = { off: false as const, claimed: 0, published: 0, waiting: 0, retry: 0, failed: 0, missed: 0, refreshed: 0 };
  for (const seen of await store.duePosts(deps.now(), INSTAGRAM_LIMITS.perSweep)) {
    const now = deps.now();
    const claimed = await store.claim(seen, new Date(now.getTime() + INSTAGRAM_LIMITS.leaseMs).toISOString());
    if (!claimed) { deps.log?.(`[instagram] lost claim ${seen.id}`); continue; }
    result.claimed += 1;
    // 너무 늦었으면(서버가 오래 못 돌았을 때) 올리지 않는다 — 올리기를 시작한 글(그릇이 있음)은 끝까지 간다
    if (!claimed.containerId && now.getTime() - Date.parse(claimed.publishAt) > INSTAGRAM_LIMITS.lateMs) {
      await store.updatePost(claimed.id, { status: "failed", errorCode: "IG_MISSED", claimedUntil: null, imagePaths: [] });
      await deps.images()?.remove(claimed.imagePaths);
      result.missed += 1;
      continue;
    }
    result[await publishPost(deps, store, ring, claimed, INSTAGRAM_LIMITS.sweepChecks)] += 1;
  }
  const now = deps.now();
  for (const account of await store.accountsToRefresh(new Date(now.getTime() + INSTAGRAM_LIMITS.refreshWhenLeftMs), new Date(now.getTime() - INSTAGRAM_LIMITS.refreshMinAgeMs), INSTAGRAM_LIMITS.refreshPerSweep)) {
    try {
      if (Date.parse(account.tokenExpiresAt) <= now.getTime()) { await store.updateAccount(account.id, { needsReconnect: true }); continue; }
      const accessToken = String((JSON.parse(await open(ring, tokenBinding(account), account.envelope)) as { accessToken?: unknown }).accessToken ?? "");
      const long = await refreshInstagramToken(deps.fetch, { accessToken, now, ends: ends(deps) });
      await store.updateAccount(account.id, { envelope: await seal(ring, tokenBinding(account), JSON.stringify({ accessToken: long.accessToken })), tokenExpiresAt: long.expiresAt, refreshedAt: now.toISOString() });
      result.refreshed += 1;
    } catch (error) {
      // 열쇠가 더는 통하지 않으면 다시 연결을 청한다. 그 밖(닿지 못함)은 다음 날 다시 — 고친 때만 올려 5분마다 두드리지 않는다
      if (error instanceof InstagramError && error.code === "IG_RECONNECT") await store.updateAccount(account.id, { needsReconnect: true }).catch(() => undefined);
      else await store.updateAccount(account.id, { refreshedAt: now.toISOString() }).catch(() => undefined);
    }
  }
  return result;
}

/** 회원 탈퇴 — 연결 · 글 줄과 남은 사진을 모두 지운다 */
export async function removeOwnerInstagram(ownerHash: string, store: InstagramStore, images: IgImages | null): Promise<void> {
  const paths = await store.removeOwner(ownerHash);
  await images?.remove(paths);
}
