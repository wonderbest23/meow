import { fromBase64, open, seal, toBase64, type Envelope, type KeyRing } from "../agent/vault-sealed/crypto";
import { connectionForSite } from "../agent/connections";
import type { AgentIdentity, AgentResult } from "../agent/remote/service";
import { connectCallbackUrl, CONNECT_PENDING_TTL_MS, mcpConnectEnabled, mcpCustomUrlAllowed } from "./config";
import { findMcpEntry, MCP_CATALOG, MCP_KEY_PREFIX, type McpCatalogEntry } from "./mcp-catalog";
import { listTools, pinTools, toolsHash, type PinnedTool } from "./mcp-client";
import { authorizeUrl, ConnectError, discover, exchangeCode, pkceChallenge, randomToken, registerClient, revokeToken, type Client, type Fetch } from "./oauth";
import { openSecret, sealSecret, type ConnectionRecord, type ConnectStore } from "./store";
import { checkMcpServerUrl } from "./url-guard";

/*
 * MCP 연결(PR-A2) — 연결 · 보관 · 목록 · 끊기 · 탈퇴만. 도구를 부르지 않는다(PR-B).
 * 문(gate): 스위치 MCP_CONNECT_ENABLED=1 · 연결 열쇠 CONNECT_VAULT_KEY(32바이트) · 저장소 · 운영자 계정 — 하나라도 없으면 404(길이 없는 것처럼). 로그인이 없으면 401.
 * 흐름(설계 13 의 3-5):
 *   start   주소 규칙 → 보호 자원 정보 → 권한 서버 정보(목록 서버는 그 회사 도메인 안) → 동적 등록 → PKCE(S256) · state
 *           진행 쪽지(state · 증명 글 · 클라이언트)를 연결 열쇠로 봉인해 쿠키 하나로(10분 · 이 계정에 묶임) → 허락 화면 주소
 *   finish  쿠키의 state = 돌아온 state · 같은 계정 · 10분 안 → 코드 교환 → 열쇠를 바로 봉인 → '열쇠 보냄' 기록(실패하면 멈춤) → tools/list → 고정본 · 해시 → 저장 → '연결됨' 기록
 *   끊기    '끊음' 기록 → 철회 주소가 있으면 철회(실패해도 이어짐) → 비밀 · 연결 줄 삭제. 지우는 일은 기록 실패로 막지 않는다
 * 열쇠(토큰) · 코드 · 클라이언트 비밀은 응답 · 기록 · 오류 글 · 로그에 가지 않는다. 규칙 시험: scripts/connect-mcp.test.ts
 */
export type ConnectDeps = {
  env?: Record<string, string | undefined>;
  fetch: Fetch;
  isOperator(email: string | null): boolean;
  store(): ConnectStore | null;
  keyRing(): Promise<KeyRing | null>;
  now?: () => Date;
  newId?: () => string;
  /** 끊을 때 그 서비스(연결 목록의 연결)의 서버 브라우저 로그인 · 맡긴 로그인도 지운다 — lib/agent/connections-service.ts wipeConnectionLogins. 없으면 건너뜀 */
  siteLogins?: (identity: AgentIdentity, connectionId: string) => Promise<number>;
};
type Ready = { identity: AgentIdentity; store: ConnectStore; ring: KeyRing; custom: boolean };
type Fail = { status: number; body: { error: { code: string; message: string } } };

const failWith = (status: number, code: string, message: string): Fail => ({ status, body: { error: { code, message } } });
export const CONNECT_NOT_FOUND = () => failWith(404, "NOT_FOUND", "찾는 화면이 없어요.");
/** 허락 화면에서 돌아온 뒤 갈 곳 — 연결된 앱 화면(참고 앱 실측 대기)이 생기기 전까지는 나 탭. 주소에는 연결 키 · 오류 코드만 싣는다 */
export const CONNECT_RETURN_PATH = "/plan/my";
const nowOf = (deps: ConnectDeps) => (deps.now ?? (() => new Date()))();

/** 문 — 꺼져 있으면 404(손님 · 꺼진 기능 · 열쇠 없음 모두 같은 답), 로그인 없으면 401 */
export async function connectGate(identity: AgentIdentity | null, deps: ConnectDeps): Promise<Ready | Fail> {
  if (!mcpConnectEnabled(deps.env)) return CONNECT_NOT_FOUND();
  if (!identity) return failWith(401, "UNAUTHORIZED", "로그인해 주세요.");
  if (!deps.isOperator(identity.email)) return CONNECT_NOT_FOUND();
  const store = deps.store();
  const ring = store ? await deps.keyRing().catch(() => null) : null;
  if (!store || !ring) return CONNECT_NOT_FOUND();
  return { identity, store, ring, custom: mcpCustomUrlAllowed(deps.env) };
}
const isFail = (value: Ready | Fail): value is Fail => "status" in value;

/* ── 화면에 가는 모양(열쇠 · 주소 · 클라이언트 번호 없음) ── */
export type McpConnectionView = { id: string; key: string; provider: string; name: string; status: ConnectionRecord["status"]; createdAt: string; lastUsedAt: string | null; tools: Array<{ name: string; ask: boolean }> };
export type McpCatalogView = { id: string; key: string; name: string; summary: string; ready: boolean; connectionId: string | null };
export const mcpKey = (provider: string, id: string) => (provider === "custom" ? `${MCP_KEY_PREFIX}c-${id}` : `${MCP_KEY_PREFIX}${provider}`);

export function connectionView(record: ConnectionRecord): McpConnectionView {
  return {
    id: record.id, key: mcpKey(record.provider, record.id), provider: record.provider, name: record.label, status: record.status, createdAt: record.createdAt, lastUsedAt: record.lastUsedAt,
    tools: record.toolsPinned.filter((tool) => tool.visible).map((tool) => ({ name: tool.name, ask: tool.kind === null })),
  };
}
export function catalogView(connections: ReadonlyArray<ConnectionRecord>): McpCatalogView[] {
  return MCP_CATALOG.map((entry) => {
    const found = connections.find((row) => row.provider === entry.id) ?? null;
    return { id: entry.id, key: mcpKey(entry.id, entry.id), name: entry.name, summary: entry.summary, ready: entry.status === "ready", connectionId: found?.id ?? null };
  });
}

export async function listMcp(identity: AgentIdentity | null, deps: ConnectDeps): Promise<AgentResult<{ items: McpConnectionView[]; catalog: McpCatalogView[]; custom: boolean }>> {
  const ready = await connectGate(identity, deps);
  if (isFail(ready)) return ready;
  const rows = await ready.store.list(ready.identity.ownerHash);
  return { status: 200, body: { items: rows.map(connectionView), catalog: catalogView(rows), custom: ready.custom } };
}

/* ── 진행 쪽지(쿠키) — 연결 열쇠로 봉인, 이 계정 · 이 state 에 묶인다 ── */
type Pending = {
  state: string; verifier: string; provider: string; label: string; serverUrl: string; resource: string; scopes: string[];
  issuer: string; tokenEndpoint: string; revocationEndpoint: string | null; client: Client; expiresAt: string;
};
const pendingBinding = (ownerHash: string, state: string) => ({ id: state, customerId: ownerHash, site: "oauth-pending", kind: "mcp_oauth" });
const STATE = /^[A-Za-z0-9_-]{32,64}$/;

export async function sealPending(ring: KeyRing, ownerHash: string, pending: Pending): Promise<string> {
  const envelope = await seal(ring, pendingBinding(ownerHash, pending.state), JSON.stringify(pending));
  return `${pending.state}.${toBase64(new TextEncoder().encode(JSON.stringify(envelope))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}
export async function openPending(ring: KeyRing, ownerHash: string, cookie: string | null | undefined, state: unknown, now: Date): Promise<Pending | null> {
  if (typeof cookie !== "string" || typeof state !== "string" || !STATE.test(state) || cookie.length > 6000) return null;
  const cut = cookie.indexOf(".");
  if (cut < 0 || cookie.slice(0, cut) !== state) return null;
  try {
    const raw = cookie.slice(cut + 1).replace(/-/g, "+").replace(/_/g, "/");
    const envelope = JSON.parse(new TextDecoder().decode(fromBase64(raw + "=".repeat((4 - (raw.length % 4)) % 4)))) as Envelope;
    const pending = JSON.parse(await open(ring, pendingBinding(ownerHash, state), envelope)) as Pending;
    if (pending.state !== state || !(Date.parse(pending.expiresAt) > now.getTime())) return null;
    return pending;
  } catch { return null; }
}

/** 연결 시작 — { catalogId } (목록 서버) 또는 { url } (운영자 · MCP_CUSTOM_URL=operator). 허락 화면 주소와 봉인한 쪽지 */
export async function startConnect(identity: AgentIdentity | null, body: unknown, deps: ConnectDeps): Promise<AgentResult<{ authorizeUrl: string }> & { pendingCookie?: string }> {
  const ready = await connectGate(identity, deps);
  if (isFail(ready)) return ready;
  const input = body && typeof body === "object" ? body as { catalogId?: unknown; url?: unknown } : {};
  let entry: McpCatalogEntry | null = null, serverUrl: string;
  if (input.catalogId !== undefined) {
    entry = findMcpEntry(input.catalogId) ?? null;
    if (!entry) return CONNECT_NOT_FOUND();
    if (entry.status !== "ready") return failWith(409, "CONNECT_NOT_READY", "아직 연결할 수 없어요.");
    const verdict = checkMcpServerUrl(entry.url, { custom: false });
    if (!verdict.ok) return failWith(400, "CONNECT_URL", verdict.why);
    serverUrl = verdict.url;
  } else {
    const verdict = checkMcpServerUrl(typeof input.url === "string" ? input.url : "", { custom: ready.custom });
    if (!verdict.ok) return failWith(400, "CONNECT_URL", verdict.why);
    entry = verdict.entry; serverUrl = verdict.url;
  }
  const already = (await ready.store.list(ready.identity.ownerHash)).find((row) => (entry ? row.provider === entry.id : row.serverUrl === serverUrl));
  if (already) return failWith(409, "CONNECT_EXISTS", "이미 연결했어요.");
  try {
    const redirectUri = connectCallbackUrl(deps.env);
    const found = await discover(deps.fetch, serverUrl, entry);
    const client = await registerClient(deps.fetch, found.server, redirectUri);
    const state = randomToken(32), verifier = randomToken(48);
    const url = authorizeUrl({ server: found.server, client, redirectUri, state, challenge: await pkceChallenge(verifier), resource: found.resource });
    const label = entry?.name ?? new URL(serverUrl).hostname.slice(0, 80);
    const pending: Pending = {
      state, verifier, provider: entry?.id ?? "custom", label, serverUrl, resource: found.resource, scopes: found.server.scopes,
      issuer: found.server.issuer, tokenEndpoint: found.server.tokenEndpoint, revocationEndpoint: found.server.revocationEndpoint, client,
      expiresAt: new Date(nowOf(deps).getTime() + CONNECT_PENDING_TTL_MS).toISOString(),
    };
    return { status: 200, body: { authorizeUrl: url }, pendingCookie: await sealPending(ready.ring, ready.identity.ownerHash, pending) };
  } catch (error) {
    return error instanceof ConnectError ? failWith(502, error.code, error.message) : failWith(502, "CONNECT_FAILED", "연결을 시작하지 못했어요.");
  }
}

/** 허락 화면에서 돌아옴 — 끝나면 갈 화면 주소(오류도 주소로: 화면은 code 만 보고 우리 글을 고른다) */
export async function finishConnect(identity: AgentIdentity | null, query: { code?: string | null; state?: string | null; error?: string | null }, cookie: string | null | undefined, deps: ConnectDeps): Promise<{ status: number; redirect: string | null }> {
  const ready = await connectGate(identity, deps);
  if (isFail(ready)) return { status: ready.status, redirect: null };
  const back = (code: string) => ({ status: 303, redirect: `${CONNECT_RETURN_PATH}?connect_error=${encodeURIComponent(code)}` });
  const now = nowOf(deps);
  const pending = await openPending(ready.ring, ready.identity.ownerHash, cookie, query.state, now);
  if (!pending) return back("CONNECT_STATE");
  if (query.error || typeof query.code !== "string" || !query.code || query.code.length > 2000) return back("CONNECT_DENIED");
  const entry = pending.provider === "custom" ? null : findMcpEntry(pending.provider) ?? null;
  let tokens: Awaited<ReturnType<typeof exchangeCode>> | null = null;
  const revokeAll = async () => { if (tokens) await revokeToken(deps.fetch, { revocationEndpoint: pending.revocationEndpoint, client: pending.client, token: tokens.refreshToken ?? tokens.accessToken, hint: tokens.refreshToken ? "refresh_token" : "access_token" }); };
  try {
    tokens = await exchangeCode(deps.fetch, { tokenEndpoint: pending.tokenEndpoint, client: pending.client, code: query.code, verifier: pending.verifier, redirectUri: connectCallbackUrl(deps.env), resource: pending.resource, now });
    const id = (deps.newId ?? (() => crypto.randomUUID()))();
    const base = { id, ownerHash: ready.identity.ownerHash, provider: pending.provider, kind: "mcp_oauth" as const };
    // 받은 열쇠는 곧바로 봉인 — 이 함수 밖으로 평문이 나가지 않는다
    const secret = await sealSecret(ready.ring, base, { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, clientSecret: pending.client.clientSecret }, tokens.expiresAt);
    // 열쇠를 서버에 보내기 전에 기록 — 기록이 실패하면 보내지 않는다(설계 3-9)
    try { await ready.store.log({ ownerHash: base.ownerHash, connectionId: id, provider: pending.provider, action: "token_sent", tool: "tools/list", result: "pending" }); }
    catch { await revokeAll(); return back("CONNECT_LOG"); }
    const pinned: PinnedTool[] = pinTools(await listTools(deps.fetch, pending.serverUrl, tokens.accessToken), entry);
    const record: ConnectionRecord = {
      ...base, label: pending.label, serverUrl: pending.serverUrl, status: "active", scopes: tokens.scope ? tokens.scope.split(/\s+/).filter(Boolean).slice(0, 40) : pending.scopes,
      toolsPinned: pinned, toolsHash: await toolsHash(pinned), createdAt: now.toISOString(), lastUsedAt: null,
      oauth: { issuer: pending.issuer, tokenEndpoint: pending.tokenEndpoint, revocationEndpoint: pending.revocationEndpoint, clientId: pending.client.clientId, resource: pending.resource },
    };
    await ready.store.insert(record, secret);
    await ready.store.log({ ownerHash: base.ownerHash, connectionId: id, provider: pending.provider, action: "connect", result: "ok" }).catch(() => undefined);
    return { status: 303, redirect: `${CONNECT_RETURN_PATH}?connected=${encodeURIComponent(mcpKey(pending.provider, id))}` };
  } catch (error) {
    // 열쇠를 받은 뒤 실패하면(도구 목록 · 저장) 받은 열쇠를 철회해 둔다 — 우리에게 남지 않은 열쇠가 서비스에 살아 있지 않게
    await revokeAll();
    return back(error instanceof ConnectError ? error.code : "CONNECT_FAILED");
  }
}

/** 끊기 — 기록 → 철회(있으면) → 비밀 · 연결 줄 삭제 */
export async function disconnectMcp(identity: AgentIdentity | null, id: unknown, deps: ConnectDeps): Promise<AgentResult<{ ok: true; removed: number; logins: number }>> {
  const ready = await connectGate(identity, deps);
  if (isFail(ready)) return ready;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return CONNECT_NOT_FOUND();
  const record = await ready.store.get(ready.identity.ownerHash, id);
  if (!record) return CONNECT_NOT_FOUND();
  await ready.store.log({ ownerHash: record.ownerHash, connectionId: id, provider: record.provider, action: "disconnect", result: "ok" }).catch(() => undefined);
  await revokeConnection(ready.store, ready.ring, record, deps.fetch);
  const removed = await ready.store.remove(record.ownerHash, id);
  // 같은 서비스의 서버 브라우저 로그인 상태 · 맡긴 로그인도 한 문으로(그 손님 것만) — 실패해도 연결 끊기는 이미 끝났다
  const site = connectionForSite(record.serverUrl);
  const logins = site && deps.siteLogins && identity ? await deps.siteLogins(identity, site.id).catch(() => 0) : 0;
  return { status: 200, body: { ok: true, removed, logins } };
}

async function revokeConnection(store: ConnectStore, ring: KeyRing, record: ConnectionRecord, fetcher: Fetch): Promise<void> {
  if (!record.oauth?.revocationEndpoint) return;
  try {
    const secret = await store.readSecret(record.ownerHash, record.id);
    if (!secret) return;
    const payload = await openSecret(ring, record, secret);
    const client = { clientId: record.oauth.clientId, clientSecret: payload.clientSecret };
    if (payload.refreshToken) await revokeToken(fetcher, { revocationEndpoint: record.oauth.revocationEndpoint, client, token: payload.refreshToken, hint: "refresh_token" });
    await revokeToken(fetcher, { revocationEndpoint: record.oauth.revocationEndpoint, client, token: payload.accessToken, hint: "access_token" });
  } catch { /* 철회는 시도만 — 지우는 일은 이어진다 */ }
}

/**
 * 보관 기간 청소(lib/retention/purge.ts) — 허락 기간이 지난 연결을 지우기 전에, 탈퇴와 같은 길로 철회를 시도한다(연결 하나의 철회가 실패해도 진행 · 지우기는 청소가 한다).
 * 열쇠(ring)는 꼭 있어야 한다 — 열쇠를 못 읽으면 청소가 이 길을 부르지 않고 그 규칙을 다음 청소로 미룬다(retentionRevokeHooks · 철회 없이 지우지 않게)
 */
export async function revokeExpiredConnections(store: ConnectStore, ring: KeyRing, fetcher: Fetch, rows: ReadonlyArray<{ id: string; ownerHash: string }>): Promise<void> {
  for (const row of rows) {
    const record = await store.get(row.ownerHash, row.id).catch(() => null);
    if (record) await revokeConnection(store, ring, record, fetcher);
  }
}

/** 회원 탈퇴 — 모든 연결의 철회를 시도(열쇠가 없거나 실패해도 진행)하고 세 표의 그 계정 줄을 지운다 */
export async function removeOwnerConnections(ownerHash: string, store: ConnectStore, ring: KeyRing | null, fetcher: Fetch): Promise<number> {
  if (ring) for (const record of await store.list(ownerHash).catch(() => [])) await revokeConnection(store, ring, record, fetcher);
  return store.removeOwner(ownerHash);
}
