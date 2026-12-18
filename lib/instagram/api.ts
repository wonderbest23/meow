import { call, type Fetch } from "../connect/oauth";
import { INSTAGRAM, INSTAGRAM_SCOPES } from "./config";

/*
 * 인스타그램 부르기 — 주소는 config.ts 의 고정 주소뿐. 리다이렉트를 따라가지 않고, 시간 · 크기 제한이 있다(lib/connect/oauth.ts 의 call).
 * 열쇠 · 코드 · 앱 시크릿은 오류 글 · 기록에 가지 않는다 — 실패는 아래 이름 하나로만 나간다(Meta 가 준 글은 버린다).
 *   IG_TOKEN       코드 · 열쇠 바꾸기 실패          IG_SCOPE      올리기 권한을 받지 못함
 *   IG_RECONNECT   열쇠가 더는 통하지 않음(다시 연결) IG_LIMIT      Meta 의 올리기 한도
 *   IG_MEDIA       사진을 Meta 가 받지 못함          IG_UNREACHABLE 닿지 못함 · 5xx(다시 해 볼 만함)
 *   IG_FAILED      그 밖
 */
export type InstagramCode = "IG_TOKEN" | "IG_SCOPE" | "IG_RECONNECT" | "IG_LIMIT" | "IG_MEDIA" | "IG_UNREACHABLE" | "IG_FAILED";
export class InstagramError extends Error {
  constructor(public code: InstagramCode) { super(code); this.name = "InstagramError"; }
}
/** 다시 해 볼 만한 실패인가 */
export const instagramRetryable = (code: string) => code === "IG_UNREACHABLE";
export type InstagramClient = { clientId: string; clientSecret: string };
export type InstagramEndpoints = { authorize: string; token: string; graph: string; version: string };
export type ContainerStatus = "FINISHED" | "IN_PROGRESS" | "PUBLISHED" | "ERROR" | "EXPIRED";

const fail = (code: InstagramCode): never => { throw new InstagramError(code); };
const json = (text: string): Record<string, unknown> | null => { try { const value = JSON.parse(text); return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null; } catch { return null; } };
const str = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : typeof value === "number" && Number.isFinite(value) ? String(value) : null);
const ID = /^[0-9]{1,40}$/;

async function send(fetcher: Fetch, url: string, init: RequestInit): Promise<{ status: number; body: Record<string, unknown> | null }> {
  let res: Awaited<ReturnType<typeof call>>;
  try { res = await call(fetcher, url, init); } catch { return fail("IG_UNREACHABLE"); }
  return { status: res.status, body: json(res.text) };
}
/** Graph 오류 → 이름 하나. 190 = 열쇠가 통하지 않음 · 4/17/32/613 과 2207042 = 한도 · 5xx = 다시 해 볼 만함 */
function graphFail(status: number, body: Record<string, unknown> | null, fallback: InstagramCode = "IG_FAILED"): never {
  const error = body && typeof body.error === "object" && body.error ? body.error as Record<string, unknown> : null;
  const code = Number(error?.code), sub = Number(error?.error_subcode);
  if (code === 190 || status === 401) fail("IG_RECONNECT");
  if ([4, 17, 32, 613].includes(code) || sub === 2207042) fail("IG_LIMIT");
  if (status >= 500 || code === 1 || code === 2) fail("IG_UNREACHABLE");
  return fail(fallback);
}
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const graphUrl = (ends: InstagramEndpoints, path: string) => `${ends.graph}/${ends.version}/${path}`;

/** 허락 화면 주소 — state 는 우리가 만든 한 번 쓰는 값(돌아올 때 쿠키의 봉인된 값과 견준다) */
export function instagramAuthorizeUrl(input: { client: InstagramClient; callback: string; state: string; ends?: InstagramEndpoints }): string {
  const url = new URL((input.ends ?? INSTAGRAM).authorize);
  url.searchParams.set("client_id", input.client.clientId);
  url.searchParams.set("redirect_uri", input.callback);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", INSTAGRAM_SCOPES.join(","));
  url.searchParams.set("state", input.state);
  return url.toString();
}

/** 코드 → 짧은 열쇠(1시간). 앱 시크릿은 본문으로만 보낸다. 답은 { data:[{…}] } 꼴과 납작한 꼴 둘 다 받는다 */
export async function exchangeInstagramCode(fetcher: Fetch, input: { client: InstagramClient; code: string; callback: string; ends?: InstagramEndpoints }): Promise<{ accessToken: string; userId: string | null; permissions: string[] }> {
  const form = new URLSearchParams({ client_id: input.client.clientId, client_secret: input.client.clientSecret, grant_type: "authorization_code", redirect_uri: input.callback, code: input.code });
  const res = await send(fetcher, (input.ends ?? INSTAGRAM).token, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" }, body: form.toString() });
  const first = Array.isArray(res.body?.data) && res.body.data[0] && typeof res.body.data[0] === "object" ? res.body.data[0] as Record<string, unknown> : res.body;
  const accessToken = str(first?.access_token);
  if (res.status !== 200 || !accessToken) return fail("IG_TOKEN");
  const raw = first?.permissions;
  const permissions = (Array.isArray(raw) ? raw.map(String) : typeof raw === "string" ? raw.split(/[\s,]+/) : []).map((item) => item.trim()).filter(Boolean);
  return { accessToken, userId: str(first?.user_id), permissions };
}

type Long = { accessToken: string; expiresAt: string };
function longFrom(res: { status: number; body: Record<string, unknown> | null }, now: Date): Long {
  const accessToken = str(res.body?.access_token), seconds = Number(res.body?.expires_in);
  if (res.status !== 200 || !accessToken) return graphFail(res.status, res.body, "IG_TOKEN");
  // 남은 시간이 없으면 60일이 아니라 하루로 본다(모르는 것을 길게 믿지 않는다)
  return { accessToken, expiresAt: new Date(now.getTime() + (Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 90 * 86400) : 86400) * 1000).toISOString() };
}
/** 짧은 열쇠 → 60일 열쇠. Meta 가 정한 방식이 주소의 쿼리라 그대로 보낸다 — 이 주소는 어디에도 기록하지 않는다 */
export async function longLivedInstagramToken(fetcher: Fetch, input: { client: InstagramClient; accessToken: string; now: Date; ends?: InstagramEndpoints }): Promise<Long> {
  const url = new URL(`${(input.ends ?? INSTAGRAM).graph}/access_token`);
  url.searchParams.set("grant_type", "ig_exchange_token");
  url.searchParams.set("client_secret", input.client.clientSecret);
  url.searchParams.set("access_token", input.accessToken);
  return longFrom(await send(fetcher, url.toString(), { method: "GET", headers: { Accept: "application/json" } }), input.now);
}
/** 60일 열쇠 새로 고침(받은 지 하루가 지나고 아직 살아 있을 때만 된다) */
export async function refreshInstagramToken(fetcher: Fetch, input: { accessToken: string; now: Date; ends?: InstagramEndpoints }): Promise<Long> {
  const url = new URL(`${(input.ends ?? INSTAGRAM).graph}/refresh_access_token`);
  url.searchParams.set("grant_type", "ig_refresh_token");
  url.searchParams.set("access_token", input.accessToken);
  return longFrom(await send(fetcher, url.toString(), { method: "GET", headers: { Accept: "application/json" } }), input.now);
}

/** 연결한 계정 — 올릴 때 쓰는 계정 번호(user_id) · 계정 이름 */
export async function instagramMe(fetcher: Fetch, input: { accessToken: string; ends?: InstagramEndpoints }): Promise<{ userId: string | null; username: string | null }> {
  const res = await send(fetcher, `${graphUrl(input.ends ?? INSTAGRAM, "me")}?fields=user_id,username`, { method: "GET", headers: { ...bearer(input.accessToken), Accept: "application/json" } });
  if (res.status !== 200 || !res.body) return graphFail(res.status, res.body);
  const userId = str(res.body.user_id), username = str(res.body.username);
  return { userId: userId && ID.test(userId) ? userId : null, username: username && /^[A-Za-z0-9._]{1,30}$/.test(username) ? username : null };
}

async function post(fetcher: Fetch, ends: InstagramEndpoints, token: string, path: string, body: Record<string, unknown>, fallback: InstagramCode): Promise<string> {
  const res = await send(fetcher, graphUrl(ends, path), { method: "POST", headers: { ...bearer(token), "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
  const id = str(res.body?.id);
  if (res.status !== 200 || !id || !ID.test(id)) return graphFail(res.status, res.body, fallback);
  return id;
}
type Target = { accessToken: string; igUserId: string; ends?: InstagramEndpoints };
/** 사진 한 장의 그릇(container) — 묶음에 들어갈 사진이면 글 없이 is_carousel_item */
export const createImageContainer = (fetcher: Fetch, to: Target, input: { imageUrl: string; caption?: string; carouselItem?: boolean }) =>
  post(fetcher, to.ends ?? INSTAGRAM, to.accessToken, `${to.igUserId}/media`, input.carouselItem ? { image_url: input.imageUrl, is_carousel_item: true } : { image_url: input.imageUrl, caption: input.caption ?? "" }, "IG_MEDIA");
/** 여러 장 묶음의 그릇 — 글은 여기에만 */
export const createCarouselContainer = (fetcher: Fetch, to: Target, input: { children: string[]; caption: string }) =>
  post(fetcher, to.ends ?? INSTAGRAM, to.accessToken, `${to.igUserId}/media`, { media_type: "CAROUSEL", children: input.children.join(","), caption: input.caption }, "IG_MEDIA");
/** 그릇을 글로 올린다 — 돌려받는 것은 올라간 글의 번호 */
export const publishContainer = (fetcher: Fetch, to: Target, creationId: string) =>
  post(fetcher, to.ends ?? INSTAGRAM, to.accessToken, `${to.igUserId}/media_publish`, { creation_id: creationId }, "IG_FAILED");

export async function containerStatus(fetcher: Fetch, to: Target, containerId: string): Promise<ContainerStatus> {
  const res = await send(fetcher, `${graphUrl(to.ends ?? INSTAGRAM, containerId)}?fields=status_code`, { method: "GET", headers: { ...bearer(to.accessToken), Accept: "application/json" } });
  const status = str(res.body?.status_code);
  if (res.status !== 200 || !status) return graphFail(res.status, res.body);
  return (["FINISHED", "IN_PROGRESS", "PUBLISHED", "ERROR", "EXPIRED"] as const).find((item) => item === status) ?? "ERROR";
}
/** 올라간 글의 주소 — 못 받아도 올리기는 끝난 것이다(null) */
export async function mediaPermalink(fetcher: Fetch, to: Target, mediaId: string): Promise<string | null> {
  try {
    const res = await send(fetcher, `${graphUrl(to.ends ?? INSTAGRAM, mediaId)}?fields=permalink`, { method: "GET", headers: { ...bearer(to.accessToken), Accept: "application/json" } });
    const link = str(res.body?.permalink);
    if (!link) return null;
    const url = new URL(link);
    return url.protocol === "https:" && /(^|\.)instagram\.com$/.test(url.hostname) ? url.toString() : null;
  } catch { return null; }
}
