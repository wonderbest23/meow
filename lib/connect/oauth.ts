import { toBase64 } from "../agent/vault-sealed/crypto";
import type { McpCatalogEntry } from "./mcp-catalog";
import { checkAuthUrl } from "./url-guard";

/*
 * MCP 서버의 OAuth — MCP 권한 규격(보호 자원 정보 RFC 9728 → 권한 서버 정보 RFC 8414 → 동적 클라이언트 등록 RFC 7591 → 인가 코드 + PKCE S256 → 토큰, 자원 표시 RFC 8707).
 * 설계 13 의 3-5. 모든 요청은 넘겨받은 fetch 로만(시험은 가짜 서버) · 리다이렉트를 따라가지 않는다 · 20초 · 받는 글 256KB 까지 ·
 * 찾아낸 주소는 하나하나 주소 규칙(lib/connect/url-guard.ts)을 다시 거친다(목록 서버는 그 회사 도메인 안). 토큰은 이 파일 밖에서 바로 봉인된다(lib/connect/vault.ts).
 * 오류 글에는 토큰 · 코드 · 응답 본문을 넣지 않는다 — 단계 이름만.
 * 클라이언트 등록은 DCR 만 한다(사장님 2026-12-04: 앱 심사 없이 바로 붙는 곳부터). 등록 끝점이 없으면 "아직 연결할 수 없어요"로 끝낸다.
 */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;
export const OAUTH_TIMEOUT_MS = 20_000;
export const OAUTH_BODY_MAX = 256 * 1024;
export const CLIENT_NAME = "오늘창업";

export class ConnectError extends Error {
  constructor(readonly code: string, message: string) { super(message); this.name = "ConnectError"; }
}
const fail = (code: string, message: string): never => { throw new ConnectError(code, message); };

async function readBody(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > OAUTH_BODY_MAX) { await reader.cancel().catch(() => {}); fail("CONNECT_TOO_LARGE", "서버의 답이 너무 커요."); }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.byteLength; }
  return new TextDecoder().decode(all);
}

/** 한 번 부르기 — 리다이렉트 안 따라감 · 시간 제한 · 크기 제한. 응답 상태와 본문 글 */
export async function call(fetcher: Fetch, url: string, init: RequestInit = {}): Promise<{ status: number; headers: Headers; text: string }> {
  let res: Response;
  try { res = await fetcher(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(OAUTH_TIMEOUT_MS) }); }
  catch (error) { if (error instanceof ConnectError) throw error; return fail("CONNECT_UNREACHABLE", "서버에 닿지 못했어요."); }
  if (res.status >= 300 && res.status < 400) fail("CONNECT_REDIRECT", "서버가 다른 주소로 보냈어요. 따라가지 않아요.");
  return { status: res.status, headers: res.headers, text: await readBody(res) };
}
const json = (text: string): Record<string, unknown> | null => { try { const value = JSON.parse(text); return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null; } catch { return null; } };
const str = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);

export type AuthServer = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint: string | null;
  revocationEndpoint: string | null;
  scopes: string[];
};
export type Discovery = { resource: string; server: AuthServer };

/** WWW-Authenticate 의 resource_metadata="…" */
export function resourceMetadataFrom(header: string | null): string | null {
  const match = header?.match(/resource_metadata="([^"]+)"/i);
  return match ? match[1] : null;
}

/** RFC 8414 · OIDC — 권한 서버 정보 주소 후보(경로가 있으면 경로를 끼운 주소가 먼저) */
export function authServerMetadataUrls(issuer: string): string[] {
  const url = new URL(issuer);
  const path = url.pathname.replace(/\/+$/, "");
  const origin = url.origin;
  return path
    ? [`${origin}/.well-known/oauth-authorization-server${path}`, `${origin}/.well-known/openid-configuration${path}`, `${origin}${path}/.well-known/openid-configuration`]
    : [`${origin}/.well-known/oauth-authorization-server`, `${origin}/.well-known/openid-configuration`];
}

const guard = (url: unknown, entry: McpCatalogEntry | null, what: string): string => {
  const verdict = checkAuthUrl(url, entry);
  if (!verdict.ok) fail("CONNECT_AUTH_URL", `${what}: ${verdict.why}`);
  return url as string;
};

async function authServerFor(fetcher: Fetch, issuer: string, entry: McpCatalogEntry | null): Promise<AuthServer> {
  guard(issuer, entry, "권한 서버");
  for (const candidate of authServerMetadataUrls(issuer)) {
    guard(candidate, entry, "권한 서버 정보");
    const res = await call(fetcher, candidate, { headers: { accept: "application/json" } });
    if (res.status !== 200) continue;
    const meta = json(res.text);
    if (!meta) continue;
    const methods = Array.isArray(meta.code_challenge_methods_supported) ? meta.code_challenge_methods_supported : [];
    // PKCE S256 을 받는다고 밝히지 않은 서버는 쓰지 않는다(MCP 권한 규격)
    if (!methods.includes("S256")) fail("CONNECT_NO_PKCE", "이 서버는 아직 연결할 수 없어요(PKCE 미지원).");
    const registration = str(meta.registration_endpoint), revocation = str(meta.revocation_endpoint);
    return {
      issuer: str(meta.issuer) ?? issuer,
      authorizationEndpoint: guard(str(meta.authorization_endpoint), entry, "로그인 화면 주소"),
      tokenEndpoint: guard(str(meta.token_endpoint), entry, "토큰 주소"),
      registrationEndpoint: registration ? guard(registration, entry, "등록 주소") : null,
      revocationEndpoint: revocation ? guard(revocation, entry, "철회 주소") : null,
      scopes: Array.isArray(meta.scopes_supported) ? meta.scopes_supported.filter((item): item is string => typeof item === "string").slice(0, 40) : [],
    };
  }
  return fail("CONNECT_NO_METADATA", "권한 서버 정보를 찾지 못했어요.");
}

/** MCP 서버 → 보호 자원 정보 → 권한 서버 정보. 보호 자원 정보가 없으면(예전 규격) 그 서버 자리의 권한 서버 정보 */
export async function discover(fetcher: Fetch, serverUrl: string, entry: McpCatalogEntry | null): Promise<Discovery> {
  const probe = await call(fetcher, serverUrl, { method: "POST", headers: { accept: "application/json, text/event-stream", "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "oneulstart", version: "1" } } }) });
  const origin = new URL(serverUrl).origin, path = new URL(serverUrl).pathname.replace(/\/+$/, "");
  const hinted = probe.status === 401 ? resourceMetadataFrom(probe.headers.get("www-authenticate")) : null;
  const candidates = [hinted, path ? `${origin}/.well-known/oauth-protected-resource${path}` : null, `${origin}/.well-known/oauth-protected-resource`].filter((item): item is string => Boolean(item));
  for (const candidate of candidates) {
    // 보호 자원 정보는 MCP 서버와 같은 자리여야 한다(남의 주소를 가리키는 안내를 따르지 않는다)
    if (new URL(candidate).origin !== origin) fail("CONNECT_AUTH_URL", "보호 자원 정보가 그 서버의 주소가 아니에요.");
    const res = await call(fetcher, candidate, { headers: { accept: "application/json" } });
    if (res.status !== 200) continue;
    const meta = json(res.text);
    const servers = Array.isArray(meta?.authorization_servers) ? meta!.authorization_servers.filter((item): item is string => typeof item === "string") : [];
    if (!servers.length) continue;
    const server = await authServerFor(fetcher, servers[0], entry);
    const scopes = Array.isArray(meta?.scopes_supported) ? meta!.scopes_supported.filter((item): item is string => typeof item === "string").slice(0, 40) : [];
    return { resource: str(meta?.resource) ?? serverUrl, server: scopes.length ? { ...server, scopes } : server };
  }
  return { resource: serverUrl, server: await authServerFor(fetcher, origin, entry) };
}

export type Client = { clientId: string; clientSecret: string | null };

/** 동적 클라이언트 등록(RFC 7591) — 공개 클라이언트(token_endpoint_auth_method none) + PKCE. 등록 끝점이 없으면 연결할 수 없다 */
export async function registerClient(fetcher: Fetch, server: AuthServer, redirectUri: string): Promise<Client> {
  if (!server.registrationEndpoint) return fail("CONNECT_NO_DCR", "이 서버는 아직 연결할 수 없어요(앱 등록이 먼저 필요해요).");
  const res = await call(fetcher, server.registrationEndpoint, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({ client_name: CLIENT_NAME, redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }),
  });
  const body = res.status === 200 || res.status === 201 ? json(res.text) : null;
  const clientId = str(body?.client_id);
  if (!clientId) return fail("CONNECT_DCR_FAILED", "서버에 오늘창업을 등록하지 못했어요.");
  return { clientId, clientSecret: str(body?.client_secret) };
}

const base64url = (bytes: Uint8Array) => toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const randomToken = (bytes = 32) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));
/** PKCE S256 — 증명 글(43자) → 도전 글 */
export async function pkceChallenge(verifier: string): Promise<string> {
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
}

export function authorizeUrl(input: { server: AuthServer; client: Client; redirectUri: string; state: string; challenge: string; resource: string }): string {
  const url = new URL(input.server.authorizationEndpoint);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", input.client.clientId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("state", input.state);
  url.searchParams.set("code_challenge", input.challenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("resource", input.resource);
  if (input.server.scopes.length) url.searchParams.set("scope", input.server.scopes.join(" "));
  return url.toString();
}

export type Tokens = { accessToken: string; refreshToken: string | null; expiresAt: string | null; scope: string | null };

function tokensFrom(text: string, now: Date, keepRefresh: string | null = null): Tokens {
  const body = json(text);
  const accessToken = str(body?.access_token);
  if (!accessToken || (str(body?.token_type) ?? "bearer").toLowerCase() !== "bearer") return fail("CONNECT_TOKEN_FAILED", "열쇠를 받지 못했어요.");
  const seconds = typeof body?.expires_in === "number" && body.expires_in > 0 ? Math.min(body.expires_in, 400 * 24 * 3600) : null;
  return { accessToken, refreshToken: str(body?.refresh_token) ?? keepRefresh, expiresAt: seconds ? new Date(now.getTime() + seconds * 1000).toISOString() : null, scope: str(body?.scope) };
}

const form = (fields: Record<string, string | null | undefined>) => new URLSearchParams(Object.entries(fields).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1].length > 0));
const tokenHeaders = (client: Client): Record<string, string> => ({
  "content-type": "application/x-www-form-urlencoded", accept: "application/json",
  ...(client.clientSecret ? { authorization: `Basic ${btoa(`${encodeURIComponent(client.clientId)}:${encodeURIComponent(client.clientSecret)}`)}` } : {}),
});

/** 인가 코드 → 열쇠(PKCE 증명 글 · 자원 표시) */
export async function exchangeCode(fetcher: Fetch, input: { tokenEndpoint: string; client: Client; code: string; verifier: string; redirectUri: string; resource: string; now: Date }): Promise<Tokens> {
  const res = await call(fetcher, input.tokenEndpoint, { method: "POST", headers: tokenHeaders(input.client), body: form({ grant_type: "authorization_code", code: input.code, redirect_uri: input.redirectUri, client_id: input.client.clientId, code_verifier: input.verifier, resource: input.resource }).toString() });
  if (res.status !== 200) fail("CONNECT_TOKEN_FAILED", "열쇠를 받지 못했어요.");
  return tokensFrom(res.text, input.now);
}

/** 갱신 — invalid_grant 면 다시 연결해야 한다(needs_reauth) */
export async function refreshTokens(fetcher: Fetch, input: { tokenEndpoint: string; client: Client; refreshToken: string; resource: string; now: Date }): Promise<Tokens> {
  const res = await call(fetcher, input.tokenEndpoint, { method: "POST", headers: tokenHeaders(input.client), body: form({ grant_type: "refresh_token", refresh_token: input.refreshToken, client_id: input.client.clientId, resource: input.resource }).toString() });
  if (res.status === 400 && json(res.text)?.error === "invalid_grant") fail("CONNECT_REAUTH", "다시 연결해 주세요.");
  if (res.status !== 200) fail("CONNECT_REFRESH_FAILED", "열쇠를 새로 받지 못했어요.");
  return tokensFrom(res.text, input.now, input.refreshToken);
}

/** 철회(RFC 7009) — 철회 주소가 없으면 false. 실패해도 던지지 않는다(끊기 · 탈퇴는 이어진다) */
export async function revokeToken(fetcher: Fetch, input: { revocationEndpoint: string | null; client: Client; token: string; hint: "refresh_token" | "access_token" }): Promise<boolean> {
  if (!input.revocationEndpoint) return false;
  try {
    const res = await call(fetcher, input.revocationEndpoint, { method: "POST", headers: tokenHeaders(input.client), body: form({ token: input.token, token_type_hint: input.hint, client_id: input.client.clientId }).toString() });
    return res.status === 200;
  } catch { return false; }
}
