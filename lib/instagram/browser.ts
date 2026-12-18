import { INSTAGRAM_LIMITS } from "./config";
import { photoProblem, type IgImages, type IgPostView, type IgResult } from "./service";
import type { IgBrowserPost, IgBrowserStore } from "./browser-store";

/*
 * 인스타그램에 대신 올리기 — 브라우저 제어 길(주 길 · 2026-12-18 사장님: "인앱브라우저 내부브라우저 제어로 예약걸면 되잖아", 참고 앱 방식).
 * 손님은 인스타그램에 로그인만 한 번 해 두고(앱 연결 — 로그인 상태는 금고에), 올리기는 서버 브라우저가 인스타그램 화면을 직접 눌러서 한다.
 * Meta 개발자 앱 · 앱 심사 · 프로 계정 조건이 없다. 공식 API 길(lib/instagram/service.ts)은 꺼 둔 예비다.
 *   문        스위치 INSTAGRAM_BROWSER_POST_ENABLED "1" → 로그인(없으면 401) → 저장소. 꺼졌으면 404(화면은 예전 그대로 — 사진 저장 · 글 복사)
 *   올리기    사진(JPEG · 비율 · 크기)을 공개 보관소에 두고 줄 하나를 만든다. '바로'도 '예약'도 같은 줄 · 같은 길(startPost)
 *   승인      손님이 내 채널 화면에서 본 그 사진 · 그 글만 올라간다 — 사진과 글은 엔진이 쥐고 AI 는 누르기만 한다(lib/agent/run/prepared-post.ts)
 *   한 번만   줄을 조건 쓰기로 집고(claim) 서버 브라우저는 한 번만 띄운다. 올리기 단추를 누른 뒤에는 실패해도 다시 하지 않는다(두 번 올라가지 않게)
 *   정직      published 는 인스타그램 화면에서 '공유되었습니다'를 본 줄뿐. 눌렀는데 못 봤으면 IG_UNSURE('올렸는지 확인하지 못했어요')
 */
type Env = Record<string, string | undefined>;
export const INSTAGRAM_BROWSER_ENV = "INSTAGRAM_BROWSER_POST_ENABLED";
export const instagramBrowserEnabled = (env: Env) => env[INSTAGRAM_BROWSER_ENV] === "1";
export const INSTAGRAM_BROWSER_GOAL = "인스타그램에 준비된 게시물 올리기";
export const INSTAGRAM_BROWSER_START = "https://www.instagram.com/";
/** 연결(로그인)은 앱 연결 화면에서 — 로그인 카드가 거기 있다 */
export const INSTAGRAM_BROWSER_CONNECT_HREF = "/plan/my/apps";
/** 서버 브라우저가 끝났는지 읽지 못한 채 이만큼 지나면 '확인하지 못함'으로 닫는다(엔진 상한 25분 + 손님 기다림 30분보다 길게) */
const SETTLE_MAX_MS = 90 * 60 * 1000;
/** 시작 요청의 답을 못 받은 줄(일 번호 없음)은 엔진 상한(25분)을 넘기면 닫는다 */
const UNANSWERED_MAX_MS = 40 * 60 * 1000;

export type IgWho = { userId: string; email: string | null; ownerHash: string };
export type IgRunView = { status: "running" | "needs_human" | "done" | "failed" | "stopped"; login: boolean; post: { shared: boolean; confirmed: boolean } | null };
export type BrowserDeps = {
  env: Env;
  now(): Date;
  store(): IgBrowserStore | null;
  images(): IgImages | null;
  admit(ownerHash: string, limit: number): Promise<boolean>;
  /** 인스타그램 로그인 상태를 맡겨 두었는가 · 맡길 수 있는 계정인가(서버 브라우저 문) */
  connection(who: IgWho): Promise<{ connected: boolean; canConnect: boolean }>;
  /** 예약 실행(손님이 없는 차례)에서 그 줄의 주인 — 계정이 없어졌거나 AI 국외 이전 동의가 지금 판이 아니면 null */
  whoFor(post: IgBrowserPost): Promise<IgWho | null>;
  /** 서버 브라우저 시작 — retry: 지금 바빠서 못 했다(자리 없음 · 그 손님의 다른 일이 도는 중) */
  /** started "no" = 시작하지 않았다고 분명히 답했다 · "unknown" = 답을 못 받았다(시작했을 수 있다 — 다시 띄우지 않는다) */
  start(who: IgWho, post: IgBrowserPost): Promise<{ ok: true; runId: string } | { ok: false; started: "no" | "unknown"; retry: boolean }>;
  read(who: IgWho, runId: string): Promise<IgRunView | null>;
  stop(who: IgWho, runId: string): Promise<void>;
  log?(line: string): void;
};
export type IgBrowserStateView = { via: "browser"; ready: boolean; account: { username: null; reconnect: boolean } | null; posts: IgPostView[] };

const err = (status: number, code: string) => ({ status, body: { error: { code } } });
const POST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** 화면에 보이는 글 한 줄 — 때가 안 된 scheduled 는 '예약', 때가 된 scheduled · running 은 '올리는 중'. published 는 화면에서 올라간 것을 본 줄뿐 */
export function browserPostView(post: IgBrowserPost, now: Date): IgPostView {
  const at = Date.parse(post.status === "published" && post.publishedAt ? post.publishedAt : post.publishAt);
  // 확인하지 못한 줄은 '올리지 못했어요'가 아니다 — 올라갔을 수 있다. 화면은 이 상태에서 다시 보내기 단추를 내지 않는다
  const state = post.status === "running" ? "sending" : post.status === "scheduled" ? (Date.parse(post.publishAt) > now.getTime() ? "scheduled" : "sending") : post.status === "failed" && post.errorCode === "IG_UNSURE" ? "unsure" : post.status;
  return { id: post.id, state, at, line: [...post.caption.split("\n")[0]].slice(0, 40).join(""), photos: post.imageUrls.length, link: null, error: post.status === "failed" ? post.errorCode ?? "IG_FAILED" : null };
}

type Gate = { ok: false; result: IgResult<never> } | { ok: true; who: IgWho; store: IgBrowserStore };
export function browserGate(who: IgWho | null, deps: BrowserDeps): Gate {
  if (!instagramBrowserEnabled(deps.env)) return { ok: false, result: err(404, "NOT_FOUND") };
  const store = deps.store();
  if (!store) return { ok: false, result: err(404, "NOT_FOUND") };
  if (!who) return { ok: false, result: err(401, "LOGIN_REQUIRED") };
  return { ok: true, who, store };
}

export async function browserState(who: IgWho | null, deps: BrowserDeps): Promise<IgResult<IgBrowserStateView>> {
  const gate = browserGate(who, deps);
  if (!gate.ok) return gate.result;
  const now = deps.now(), link = await deps.connection(gate.who).catch(() => ({ connected: false, canConnect: false }));
  const posts = await gate.store.posts(gate.who.ownerHash, 20);
  // 올리다가 로그인이 풀린 글이 가장 최근이면 다시 연결하라고 알린다
  const reconnect = posts[0]?.status === "failed" && posts[0].errorCode === "IG_RECONNECT";
  return { status: 200, body: { via: "browser", ready: link.canConnect && Boolean(deps.images()), account: link.connected ? { username: null, reconnect } : null, posts: posts.map((post) => browserPostView(post, now)) } };
}

async function close(deps: BrowserDeps, store: IgBrowserStore, post: IgBrowserPost, patch: { status: "published" | "failed"; errorCode?: string }) {
  // 사진은 올린 뒤 · 실패 뒤 공개 보관소에서 지운다
  await deps.images()?.remove(post.imagePaths).catch(() => {});
  await store.update(post.id, { status: patch.status, errorCode: patch.errorCode ?? null, claimedUntil: null, imagePaths: [], ...(patch.status === "published" ? { publishedAt: deps.now().toISOString() } : {}) });
}

/**
 * 집어 둔 줄 하나로 서버 브라우저를 띄운다.
 * 요청을 보내기 '전에' 줄을 running 으로 바꾼다 — 답이 늦거나 끊겨도(작업 서버는 이미 시작했을 수 있다) 같은 글로 다시 띄우지 않는다(두 번 올라가지 않게).
 * 작업 서버가 '시작하지 않았다'고 분명히 답했을 때만 scheduled 로 돌려 다음 차례에 다시(횟수 상한까지).
 */
async function startPost(deps: BrowserDeps, store: IgBrowserStore, post: IgBrowserPost, who: IgWho | null) {
  if (!who) { await close(deps, store, post, { status: "failed", errorCode: "IG_FAILED" }); return; }
  const link = await deps.connection(who).catch(() => null);
  if (link && !link.connected) { await close(deps, store, post, { status: "failed", errorCode: "IG_RECONNECT" }); return; }
  const now = deps.now(), attempts = post.attempts + 1;
  // 이 쓰기가 실패하면 아무것도 시작하지 않았다 — 줄은 scheduled 그대로라 다음 차례가 다시 한다
  // 조건 쓰기 — 내가 집은 그 줄일 때만(집은 표시가 끝나 다른 실행기가 다시 집었으면 물러난다)
  if (!(await store.begin(post, now.toISOString(), attempts))) return;
  const started = await deps.start(who, post).catch(() => ({ ok: false as const, started: "unknown" as const, retry: false }));
  if (started.ok) { await store.update(post.id, { runId: started.runId }); return; }
  // 닿았는지 모른다(답이 늦음 · 끊김) — running 으로 둔다. 올리는 일을 찾지 못한 채 시간이 지나면 '확인하지 못했어요'(settlePost)
  if (started.started === "unknown") { deps.log?.(`[instagram-browser] start unanswered post=${post.id}`); return; }
  if (started.retry && attempts < INSTAGRAM_LIMITS.attemptsMax) { await store.update(post.id, { status: "scheduled", startedAt: null, claimedUntil: new Date(now.getTime() + INSTAGRAM_LIMITS.leaseMs).toISOString() }); return; }
  await close(deps, store, post, { status: "failed", errorCode: started.retry ? "IG_BUSY" : "IG_FAILED" });
}

/** 올리는 중인 줄 하나 — 서버 브라우저가 끝났는지 읽고 줄을 닫는다 */
async function settlePost(deps: BrowserDeps, store: IgBrowserStore, post: IgBrowserPost) {
  const who = await deps.whoFor(post).catch(() => null);
  const run = who && post.runId ? await deps.read(who, post.runId).catch(() => null) : null;
  if (!run) {
    // 끝났는지 읽지 못한다(시작 요청의 답을 못 받았다 · 작업 서버가 다시 떴다 · 요약이 지워졌다) — 시작을 요청한 때부터 세어 오래 지나면 '확인하지 못함'. 올라갔을 수도 있어 다시 올리지 않는다
    const since = Date.parse(post.startedAt ?? post.publishAt);
    if (deps.now().getTime() - since > (post.runId ? SETTLE_MAX_MS : UNANSWERED_MAX_MS)) await close(deps, store, post, { status: "failed", errorCode: "IG_UNSURE" });
    return;
  }
  if (run.status === "running") return;
  const shared = run.post?.shared === true;
  if (run.status === "done" && run.post?.confirmed) { await close(deps, store, post, { status: "published" }); return; }
  // 손님이 필요한 화면(로그인 · 인증) — 내 채널에는 그 카드를 둘 자리가 없다: 이 글을 올리던 일(다른 일이 아니다 — run.post 가 있다)을 멈추고 까닭을 남긴다
  // 멈추지 못했으면 줄을 닫지 않는다 — 손님이 카드에 답해 그 일이 이어 올릴 수 있다(다음 차례에 다시 멈춘다)
  if (run.status === "needs_human" && run.post) { try { await deps.stop(who!, post.runId!); } catch { return; } }
  await close(deps, store, post, { status: "failed", errorCode: shared ? "IG_UNSURE" : run.status === "needs_human" && run.login ? "IG_RECONNECT" : "IG_FAILED" });
}

/** 글 하나 읽기 — 화면이 '내가 보낸 그 글'이 서버에 있는지 확인한다(목록 20줄 밖으로 밀린 글 · 답을 못 받은 보내기). 없으면 404 */
export async function readBrowserPost(who: IgWho | null, id: unknown, deps: BrowserDeps): Promise<IgResult<{ post: IgPostView }>> {
  const gate = browserGate(who, deps);
  if (!gate.ok) return gate.result;
  if (typeof id !== "string" || !POST_ID.test(id)) return err(404, "NOT_FOUND");
  const post = await gate.store.post(gate.who.ownerHash, id);
  return post ? { status: 200, body: { post: browserPostView(post, deps.now()) } } : err(404, "NOT_FOUND");
}

/**
 * id: 화면이 보내기 전에 정한 글 번호 — 같은 번호는 한 번만 받는다. 답을 못 받은 화면이 다시 보내도(앱이 뒤로 감 · 망 끊김 · 늦게 닿은 요청) 줄은 하나고 서버 브라우저도 한 번이다.
 */
export async function createBrowserPost(who: IgWho | null, input: { id?: string | null; caption: string; when: number | null; photos: Uint8Array[] }, deps: BrowserDeps): Promise<IgResult<{ post: IgPostView }>> {
  const gate = browserGate(who, deps);
  if (!gate.ok) return gate.result;
  const { store, who: me } = gate, now = deps.now(), images = deps.images();
  if (!images) return err(503, "IG_NOT_READY");
  if (input.id != null && !POST_ID.test(input.id)) return err(400, "IG_ID");
  // 이미 받은 번호 — 새로 만들지 않고 그 글의 상태로 답한다
  const before = input.id ? await store.post(me.ownerHash, input.id) : null;
  if (before) return { status: 200, body: { post: browserPostView(before, now) } };
  const link = await deps.connection(me).catch(() => null);
  if (!link) return err(503, "IG_NOT_READY");
  if (!link.connected) return err(409, "IG_NOT_CONNECTED");
  const caption = typeof input.caption === "string" ? input.caption.trim() : "";
  if ([...caption].length > INSTAGRAM_LIMITS.captionMax || caption.length > INSTAGRAM_LIMITS.captionMax) return err(400, "IG_CAPTION_LONG");
  if (!input.photos.length || input.photos.length > INSTAGRAM_LIMITS.photosMax) return err(400, "IG_PHOTO_COUNT");
  for (const photo of input.photos) { const problem = photoProblem(photo); if (problem) return err(400, problem); }
  let at = now.getTime();
  if (input.when !== null) {
    if (!Number.isFinite(input.when)) return err(400, "IG_WHEN");
    if (input.when > now.getTime() + INSTAGRAM_LIMITS.farMs) return err(400, "IG_WHEN_FAR");
    if (input.when < now.getTime() - INSTAGRAM_LIMITS.soonMs) return err(400, "IG_WHEN_PAST");
    if (input.when > now.getTime() + INSTAGRAM_LIMITS.soonMs) at = input.when;
  }
  if (await store.countOpen(me.ownerHash) >= INSTAGRAM_LIMITS.pendingMax) return err(429, "IG_PENDING_FULL");
  if (!(await deps.admit(me.ownerHash, INSTAGRAM_LIMITS.postsPerDay))) return err(429, "IG_DAILY");

  const paths: string[] = [], urls: string[] = [];
  for (const photo of input.photos) {
    const put = await images.put(me.userId, photo).catch(() => null);
    if (!put) { await images.remove(paths); return err(503, "IG_UPLOAD"); }
    paths.push(put.path); urls.push(put.url);
  }
  const inline = at <= now.getTime();
  const post: IgBrowserPost = {
    id: input.id ?? crypto.randomUUID(), ownerHash: me.ownerHash, userId: me.userId, caption, imagePaths: paths, imageUrls: urls, publishAt: new Date(at).toISOString(),
    // 바로 올리기는 만들 때부터 집어 둔다 — 5분 예약 실행이 같은 줄을 동시에 집지 않는다
    claimedUntil: inline ? new Date(now.getTime() + INSTAGRAM_LIMITS.leaseMs).toISOString() : null,
    status: "scheduled", attempts: 0, runId: null, errorCode: null, createdAt: now.toISOString(), publishedAt: null, startedAt: null,
  };
  try { await store.insert(post); } catch {
    await images.remove(paths);
    // 같은 번호가 그 사이에 들어왔다(두 번 눌림 · 다시 보냄) — 먼저 들어온 줄로 답한다. 남의 번호였거나 저장소가 안 되면 실패
    const first = await store.post(me.ownerHash, post.id).catch(() => null);
    return first ? { status: 200, body: { post: browserPostView(first, deps.now()) } } : err(503, "IG_STORE");
  }
  // 줄을 만든 뒤의 오류는 손님에게 실패로 답하지 않는다 — 서버 브라우저가 이미 돌고 있을 수 있다(실패로 보이면 다시 눌러 두 번 올라간다). 줄의 상태 그대로 답한다
  if (inline) await startPost(deps, store, post, me).catch(() => deps.log?.(`[instagram-browser] start step failed post=${post.id}`));
  return { status: 200, body: { post: browserPostView(await store.post(me.ownerHash, post.id).catch(() => null) ?? { ...post, status: inline ? "running" : "scheduled" }, deps.now()) } };
}

/** 예약 취소 — 아직 시작하지 않은 글만. 사진도 지운다 */
export async function cancelBrowserPost(who: IgWho | null, id: unknown, deps: BrowserDeps): Promise<IgResult<{ ok: true }>> {
  const gate = browserGate(who, deps);
  if (!gate.ok) return gate.result;
  if (typeof id !== "string" || !POST_ID.test(id)) return err(404, "NOT_FOUND");
  const removed = await gate.store.removeScheduled(gate.who.ownerHash, id, deps.now());
  if (!removed) return (await gate.store.post(gate.who.ownerHash, id)) ? err(409, "IG_SENDING") : err(404, "NOT_FOUND");
  await deps.images()?.remove(removed.imagePaths).catch(() => {});
  return { status: 200, body: { ok: true } };
}

/** 5분 예약 실행 — 올리는 중인 줄을 닫고, 때가 된 줄을 시작한다. 스위치가 꺼졌으면 아무것도 안 한다 */
export async function sweepBrowserPosts(deps: BrowserDeps): Promise<{ off: true } | { started: number; settled: number; missed: number }> {
  if (!instagramBrowserEnabled(deps.env)) return { off: true };
  const store = deps.store();
  if (!store) return { off: true };
  let started = 0, settled = 0, missed = 0;
  for (const post of await store.running(INSTAGRAM_LIMITS.perSweep * 4)) {
    try { await settlePost(deps, store, post); settled++; } catch { deps.log?.(`[instagram-browser] settle failed post=${post.id}`); }
  }
  for (const seen of await store.due(deps.now(), INSTAGRAM_LIMITS.perSweep)) {
    const now = deps.now();
    const post = await store.claim(seen, new Date(now.getTime() + INSTAGRAM_LIMITS.leaseMs).toISOString()).catch(() => null);
    if (!post) continue;
    try {
      // 너무 늦은 예약은 올리지 않는다 — 손님이 고른 그날의 글이다
      if (now.getTime() - Date.parse(post.publishAt) > INSTAGRAM_LIMITS.lateMs) { await close(deps, store, post, { status: "failed", errorCode: "IG_MISSED" }); missed++; continue; }
      await startPost(deps, store, post, await deps.whoFor(post).catch(() => null));
      started++;
    } catch { deps.log?.(`[instagram-browser] start failed post=${post.id}`); }
  }
  return { started, settled, missed };
}
