/*
 * 내 채널 화면이 인스타그램 상태를 글로 바꾸는 표 · 서버 부르기 — 화면(app/plan/my/channel/Instagram.tsx)만 쓴다.
 * 화면은 서버가 준 상태(state)를 이 표로만 글로 바꾼다 — '올렸어요'는 서버가 published 라고 한 줄에만 붙는다(규칙 시험 scripts/instagram-publish.test.ts 6).
 * 부르는 곳은 우리 서버의 /api/instagram/* 뿐이다. 길이 404(스위치 꺼짐)면 null — 화면은 예전 그대로(사진 저장 · 글 복사)다.
 */
import type { MessageKey } from "../i18n";

/** unsure: 올리기를 눌렀을 수 있는데 올라간 것을 보지 못했다 — 올렸다고도 못 올렸다고도 하지 않고, 다시 보내기 단추를 내지 않는다(두 번 올라가지 않게) */
export type IgState = "scheduled" | "sending" | "published" | "failed" | "unsure";
export type IgPostView = { id: string; state: IgState; at: number; line: string; photos: number; link: string | null; error: string | null };
/** via: 어느 길인가 — browser = 손님이 앱 연결에서 로그인만 해 두면 서버 브라우저가 올린다(주 길) · api = 공식 API 연결(꺼 둔 예비) */
export type IgView = { via: "browser" | "api"; ready: boolean; account: { username: string | null; reconnect: boolean } | null; posts: IgPostView[] };

export const IG_STATE_KEYS: Record<IgState, MessageKey> = {
  scheduled: "channel.ig.state.scheduled",
  sending: "channel.ig.state.sending",
  published: "channel.ig.state.published",
  failed: "channel.ig.state.failed",
  unsure: "channel.ig.state.unsure",
};
/** 실패 이름 → 화면 글 열쇠. 표에 없는 이름은 '올리지 못했어요' 한 줄 */
export const IG_ERROR_KEYS: Record<string, MessageKey> = {
  IG_NOT_READY: "channel.ig.err.notReady", IG_STATE: "channel.ig.err.state", IG_DENIED: "channel.ig.err.denied", IG_SCOPE: "channel.ig.err.scope", IG_TOKEN: "channel.ig.err.token",
  IG_RECONNECT: "channel.ig.err.reconnect", IG_NOT_CONNECTED: "channel.ig.err.reconnect", IG_LIMIT: "channel.ig.err.limit", IG_DAILY: "channel.ig.err.limit", IG_PENDING_FULL: "channel.ig.err.pending",
  IG_MEDIA: "channel.ig.err.media", IG_PHOTO_TYPE: "channel.ig.err.media", IG_PHOTO_RATIO: "channel.ig.err.media", IG_PHOTO_BIG: "channel.ig.err.big", IG_PHOTO_COUNT: "channel.ig.err.count",
  IG_UNSURE: "channel.ig.err.unsure",
  IG_CAPTION_LONG: "channel.ig.err.caption", IG_WHEN_PAST: "channel.ig.err.past", IG_WHEN_FAR: "channel.ig.err.far", IG_WHEN: "channel.ig.err.past", IG_MISSED: "channel.ig.err.missed", IG_SENDING: "channel.ig.err.sending",
};
export const igErrorKey = (code: string | null | undefined): MessageKey => (code && IG_ERROR_KEYS[code]) || "channel.ig.err.failed";
/**
 * 글과 올릴 날 화면이 무엇을 보일지 — 한 곳에서 정한다(규칙 시험 scripts/rule-prepared-post.test.ts 12).
 * sentId: 이 기기가 보내기 전에 적어 둔 글 번호 · listed: 목록에서 찾은 그 글 · one: 서버에 그 번호 하나를 물은 답(글 · null = 서버가 없다고 답함 · undefined = 아직 모름)
 * buttons(올리기 · 예약 단추)는 그 글이 서버에 없다고 확인됐거나 '올리지 못했어요'(failed)로 끝난 때만 — 보내는 중 · 올림 · 확인하지 못함 · 있는지 모름에는 내지 않는다(두 번 올라가지 않게)
 */
export function igSendView(sentId: string | undefined, listed: IgPostView | undefined, one: IgPostView | null | undefined): { sent: IgPostView | undefined; failed: IgPostView | undefined; unknown: boolean; buttons: boolean } {
  const found = sentId ? listed ?? (one || undefined) : undefined;
  const sent = found && found.state !== "failed" ? found : undefined, failed = found && found.state === "failed" ? found : undefined;
  const unknown = Boolean(sentId) && !found && one !== null;
  return { sent, failed, unknown, buttons: !sent && !unknown };
}
export const INSTAGRAM_CONNECT_HREF = "/api/instagram/connect";
/** 브라우저 제어 길의 연결 — 앱 연결 화면(로그인 카드가 거기 있다) */
export const INSTAGRAM_APPS_HREF = "/plan/my/apps";

const state = (value: unknown): value is IgState => value === "scheduled" || value === "sending" || value === "published" || value === "failed" || value === "unsure";
function postOf(raw: unknown): IgPostView | null {
  const row = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
  if (!row || typeof row.id !== "string" || !state(row.state)) return null;
  const link = typeof row.link === "string" && /^https:\/\/(www\.)?instagram\.com\//.test(row.link) ? row.link : null;
  return { id: row.id, state: row.state, at: Number(row.at) || 0, line: typeof row.line === "string" ? row.line : "", photos: Number(row.photos) || 0, link, error: typeof row.error === "string" ? row.error : null };
}
const codeOf = (body: unknown) => { const error = body && typeof body === "object" ? (body as { error?: { code?: unknown } }).error : null; return typeof error?.code === "string" ? error.code : "IG_FAILED"; };

type Get = typeof fetch;
/** 연결 상태 · 보낸 글 — 스위치가 꺼졌거나(404) 읽지 못하면 null */
export async function readInstagram(get: Get = fetch): Promise<IgView | null> {
  try {
    const res = await get("/api/instagram/posts", { headers: { Accept: "application/json" }, cache: "no-store" });
    if (!res.ok) return null;
    const body = await res.json() as Record<string, unknown>;
    const account = body.account && typeof body.account === "object" ? body.account as Record<string, unknown> : null;
    return { via: body.via === "browser" ? "browser" : "api", ready: body.ready === true, account: account ? { username: typeof account.username === "string" ? account.username : null, reconnect: account.reconnect === true } : null, posts: (Array.isArray(body.posts) ? body.posts : []).map(postOf).filter((post): post is IgPostView => Boolean(post)) };
  } catch { return null; }
}
/**
 * 올리기 · 예약 — when 이 null 이면 바로. id: 화면이 보내기 전에 정한 글 번호(서버는 같은 번호를 한 번만 받는다).
 * 돌려받는 것: 서버가 본 그 글의 상태 · 서버가 받지 않았다는 답(code) · unknown(답을 못 받았다 — 서버가 받았을 수 있다: 화면은 실패라고 하지 않고 다시 보내기 단추도 내지 않는다)
 */
export async function sendInstagram(input: { id: string; caption: string; when: number | null; photos: Blob[] }, get: Get = fetch): Promise<{ ok: true; post: IgPostView } | { ok: false; code: string; unknown: boolean }> {
  try {
    const form = new FormData();
    form.set("id", input.id);
    form.set("caption", input.caption);
    if (input.when !== null) form.set("when", String(input.when));
    input.photos.forEach((photo, order) => form.append("photo", photo, `${order + 1}.jpg`));
    const res = await get("/api/instagram/posts", { method: "POST", body: form });
    const body = await res.json().catch(() => null) as { post?: unknown; error?: unknown } | null;
    const post = res.ok ? postOf(body?.post) : null;
    if (post) return { ok: true, post };
    // 서버가 까닭을 적어 거절한 답(4xx + 실패 이름)만 '받지 않았다'가 분명하다. 그 밖(5xx · 글이 아닌 답 · 모양이 다른 답)은 모른다
    const refused = res.status >= 400 && res.status < 500 && Boolean(body && typeof body === "object" && body.error);
    return { ok: false, code: res.status === 429 && codeOf(body) === "IG_FAILED" ? "IG_DAILY" : codeOf(body), unknown: !refused };
  } catch { return { ok: false, code: "IG_FAILED", unknown: true }; }
}
/** 내가 보낸 그 글 하나 — 있으면 그 상태, 서버가 없다고 답하면 null, 읽지 못하면 undefined(모른다) */
export async function readInstagramPost(id: string, get: Get = fetch): Promise<IgPostView | null | undefined> {
  try {
    const res = await get(`/api/instagram/posts/${encodeURIComponent(id)}`, { headers: { Accept: "application/json" }, cache: "no-store" });
    const body = await res.json().catch(() => null) as { post?: unknown } | null;
    if (res.ok) return postOf(body?.post) ?? undefined;
    return res.status === 404 && codeOf(body) === "NOT_FOUND" ? null : undefined;
  } catch { return undefined; }
}
export async function cancelInstagram(id: string, get: Get = fetch): Promise<{ ok: true } | { ok: false; code: string }> {
  try { const res = await get(`/api/instagram/posts/${encodeURIComponent(id)}`, { method: "DELETE" }); return res.ok ? { ok: true } : { ok: false, code: codeOf(await res.json().catch(() => null)) }; }
  catch { return { ok: false, code: "IG_FAILED" }; }
}
export async function disconnectInstagramHere(get: Get = fetch): Promise<boolean> {
  try { return (await get("/api/instagram/connect", { method: "DELETE" })).ok; } catch { return false; }
}

/**
 * 올리기 칸이 지금 어떤 모양인가 — 이 한 곳에서 정한다. 올리기 단추가 있는 것은 login · ready 둘뿐이고, [올릴 곳]의 '여기서 올려요'도 같은 값을 본다(둘이 어긋나지 않게).
 *   login     = 브라우저 제어 길: 단추는 있고, 로그인이 없으면 누른 그때 로그인 화면으로 간다(2026-12-19 사장님: "로그인하고 안 하고가 중요해?")
 *   open      = 연결하기만 있다(또는 연결이 준비 중)
 *   reconnect = 다시 연결하기만 있다
 *   ready     = 연결된 계정으로 올린다
 */
export type IgSendStage = "open" | "reconnect" | "login" | "ready";
export function igSendStage(ig: Pick<IgView, "via" | "ready" | "account">): IgSendStage {
  if (ig.via === "browser" && ig.ready && (!ig.account || ig.account.reconnect)) return "login";
  if (!ig.account) return "open";
  return ig.account.reconnect ? "reconnect" : "ready";
}
/** 이 화면에 올리기 단추가 있나 — 읽는 중 · 꺼짐(없음)이면 아니다 */
export function igCanSendHere(ig: Pick<IgView, "via" | "ready" | "account"> | null | undefined): boolean {
  if (!ig) return false;
  const stage = igSendStage(ig);
  return stage === "login" || stage === "ready";
}
