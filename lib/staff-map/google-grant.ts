import { fromBase64, open, seal, toBase64, type Envelope, type KeyRing } from "../agent/vault-sealed/crypto";
import { exchangeCode, pkceChallenge, randomToken, revokeToken, type Fetch } from "../connect/oauth";
import { STAFF_GOOGLE_SCOPES } from "./config";
import type { GoogleGrantScopes } from "./google-read";

/*
 * 구글 권한 한 번 — OAuth 인가 코드 + PKCE(S256). 받는 권한은 읽기 둘뿐(drive.readonly · gmail.readonly — config.ts).
 *   start   state · 증명 글을 연결 열쇠(CONNECT_VAULT_KEY)로 봉인해 쿠키 하나로(돌아오는 길에만 · 10분 · 이 계정에 묶임) → 구글 허락 화면 주소
 *           access_type=online — 오래 사는 갱신 열쇠(refresh token)를 받지 않는다. 훑기 한 번에 쓰고 돌려준다
 *   finish  쿠키 state = 돌아온 state · 같은 계정 · 10분 안 → 코드 교환 → 받은 권한 범위가 읽기 둘 밖이면 바로 철회하고 멈춘다 →
 *           접근 열쇠를 봉인한 '훑기 표'를 쿠키 하나로(훑기 주소에만 · 10분 · 같은 사이트에서만)
 *   훑기 뒤 열쇠를 철회한다(service.ts). 우리 서버 · DB 에 열쇠가 남지 않는다
 * 열쇠 · 코드 · 클라이언트 비밀은 주소 · 응답 · 오류 글 · 기록에 가지 않는다.
 */
export const GOOGLE_OAUTH = {
  authorize: "https://accounts.google.com/o/oauth2/v2/auth",
  token: "https://oauth2.googleapis.com/token",
  revoke: "https://oauth2.googleapis.com/revoke",
} as const;
export const STAFF_PENDING_COOKIE = "oneul_staffmap_pending";
export const STAFF_GRANT_COOKIE = "oneul_staffmap_grant";
export const STAFF_COOKIE_TTL_MS = 10 * 60 * 1000;

type Client = { clientId: string; clientSecret: string };
type Pending = { state: string; verifier: string; expiresAt: string };
export type Grant = { id: string; accessToken: string; scopes: GoogleGrantScopes; expiresAt: string };
const STATE = /^[A-Za-z0-9_-]{32,64}$/;
const binding = (ownerHash: string, id: string, site: "staff-map-pending" | "staff-map-grant") => ({ id, customerId: ownerHash, site, kind: "google_oauth" });
const b64u = (text: string) => toBase64(new TextEncoder().encode(text)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (text: string) => { const raw = text.replace(/-/g, "+").replace(/_/g, "/"); return new TextDecoder().decode(fromBase64(raw + "=".repeat((4 - (raw.length % 4)) % 4))); };

async function sealCookie(ring: KeyRing, ownerHash: string, id: string, site: "staff-map-pending" | "staff-map-grant", value: unknown) {
  return `${id}.${b64u(JSON.stringify(await seal(ring, binding(ownerHash, id, site), JSON.stringify(value))))}`;
}
async function openCookie<T>(ring: KeyRing, ownerHash: string, cookie: string | null | undefined, site: "staff-map-pending" | "staff-map-grant"): Promise<{ id: string; value: T } | null> {
  if (typeof cookie !== "string" || cookie.length > 6000) return null;
  const cut = cookie.indexOf(".");
  const id = cut > 0 ? cookie.slice(0, cut) : "";
  if (!STATE.test(id)) return null;
  try { return { id, value: JSON.parse(await open(ring, binding(ownerHash, id, site), JSON.parse(unb64u(cookie.slice(cut + 1))) as Envelope)) as T }; }
  catch { return null; }
}

/** 받은 권한 범위 → 읽기 둘 중 무엇을 받았나. 읽기 둘 밖의 범위가 하나라도 있으면 null(받지 않는다) */
export function grantedScopes(scope: string | null): GoogleGrantScopes | null {
  if (!scope) return null;
  const granted = scope.split(/\s+/).filter(Boolean);
  if (!granted.length || granted.some((item) => !(STAFF_GOOGLE_SCOPES as readonly string[]).includes(item))) return null;
  const drive = granted.includes(STAFF_GOOGLE_SCOPES[0]), gmail = granted.includes(STAFF_GOOGLE_SCOPES[1]);
  return drive || gmail ? { drive, gmail } : null;
}

export async function startGoogleGrant(input: { ring: KeyRing; ownerHash: string; client: Client; callback: string; now: Date }): Promise<{ url: string; cookie: string }> {
  const state = randomToken(32), verifier = randomToken(32);
  const url = new URL(GOOGLE_OAUTH.authorize);
  url.searchParams.set("client_id", input.client.clientId);
  url.searchParams.set("redirect_uri", input.callback);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", STAFF_GOOGLE_SCOPES.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", await pkceChallenge(verifier));
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("access_type", "online");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "false");
  const pending: Pending = { state, verifier, expiresAt: new Date(input.now.getTime() + STAFF_COOKIE_TTL_MS).toISOString() };
  return { url: url.toString(), cookie: await sealCookie(input.ring, input.ownerHash, state, "staff-map-pending", pending) };
}

export async function finishGoogleGrant(input: {
  ring: KeyRing; ownerHash: string; client: Client; callback: string; fetch: Fetch; now: Date;
  query: { code?: string | null; state?: string | null; error?: string | null }; cookie: string | null | undefined;
}): Promise<{ ok: true; cookie: string; scopes: GoogleGrantScopes } | { ok: false; code: string }> {
  const opened = await openCookie<Pending>(input.ring, input.ownerHash, input.cookie, "staff-map-pending");
  if (!opened || opened.value.state !== input.query.state || opened.id !== opened.value.state || !(Date.parse(opened.value.expiresAt) > input.now.getTime())) return { ok: false, code: "STAFF_STATE" };
  if (input.query.error || typeof input.query.code !== "string" || !input.query.code || input.query.code.length > 2000) return { ok: false, code: "STAFF_DENIED" };
  let tokens: Awaited<ReturnType<typeof exchangeCode>>;
  try { tokens = await exchangeCode(input.fetch, { tokenEndpoint: GOOGLE_OAUTH.token, client: input.client, code: input.query.code, verifier: opened.value.verifier, redirectUri: input.callback, resource: "", now: input.now }); }
  catch { return { ok: false, code: "STAFF_TOKEN" }; }
  const scopes = grantedScopes(tokens.scope);
  if (!scopes) {
    // 읽기 둘 밖의 권한이 섞였거나 아무 권한도 없으면 받은 열쇠를 바로 돌려준다
    await revokeGoogle(input.fetch, input.client, tokens.refreshToken ?? tokens.accessToken);
    return { ok: false, code: "STAFF_SCOPE" };
  }
  // online 으로 물었는데 갱신 열쇠가 왔으면 받지 않는다(돌려주면 그 허락 전체가 끝난다)
  if (tokens.refreshToken) { await revokeGoogle(input.fetch, input.client, tokens.refreshToken); return { ok: false, code: "STAFF_SCOPE" }; }
  const id = randomToken(32);
  const expires = Math.min(input.now.getTime() + STAFF_COOKIE_TTL_MS, tokens.expiresAt ? Date.parse(tokens.expiresAt) : Infinity);
  const grant: Grant = { id, accessToken: tokens.accessToken, scopes, expiresAt: new Date(expires).toISOString() };
  return { ok: true, cookie: await sealCookie(input.ring, input.ownerHash, id, "staff-map-grant", grant), scopes };
}

export async function openGrant(ring: KeyRing, ownerHash: string, cookie: string | null | undefined, now: Date): Promise<Grant | null> {
  const opened = await openCookie<Grant>(ring, ownerHash, cookie, "staff-map-grant");
  if (!opened || opened.value.id !== opened.id || typeof opened.value.accessToken !== "string" || !(Date.parse(opened.value.expiresAt) > now.getTime())) return null;
  return opened.value;
}

/** 열쇠 돌려주기 — 실패해도 던지지 않는다(구글 열쇠는 한 시간 안에 저절로 끝난다) */
export const revokeGoogle = (fetcher: Fetch, client: Client, token: string) => revokeToken(fetcher, { revocationEndpoint: GOOGLE_OAUTH.revoke, client, token, hint: "access_token" });
