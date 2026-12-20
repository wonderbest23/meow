import { AGENT_CONNECTIONS, connectionForSite, findConnection, publicConnection, type PublicConnection } from "./connections";
import { catalogConnections } from "./connection-catalog";
import { runnerConfig } from "./remote/config";
import { agentRemoteStatus, type AgentDeps, type AgentIdentity, type AgentResult } from "./remote/service";
import { ownerAlias } from "./remote/token";
import { loginMethodOf, type LoginMethod } from "./login-method";
import { liveVaultRows } from "./vault-api";
import { noteDisconnect } from "./vault-log-api";
import type { SealedStore } from "./vault-sealed/store";
import { wipeSiteLogins } from "./site-login-wipe";

/*
 * 손님 화면용 '앱 · 서비스 연결' — /api/agent/connections 가 부르는 한 곳(규칙 시험 scripts/agent-vault-api.test.ts).
 *   목록     서비스 목록은 누구에게나 보인다. canConnect 는 기능이 켜져 있고(작업 서버 주소 · 열쇠 · 금고 저장소) 운영자 계정일 때만 true —
 *            아니면 화면이 [연결] 대신 '준비 중'을 보인다. 내 연결 상태는 로그인한 본인 것만(가명으로 좁힌다)
 *   끊기     로그인한 본인의 그 서비스 줄(맡긴 로그인 · 2단계 키 · 로그인 상태)을 실제로 지운다 — 내 것을 지우는 일이라 운영자 문은 걸지 않는다
 * 손님에게 가는 것은 서비스 이름 · 설명 · 상태와 연결한 때 · 마지막으로 쓴 때뿐이다. 암호문 · 가명 · 줄 번호 · 로그인 주소는 가지 않는다.
 */
/** vaultLog: 금고 사용 기록 — 끊으면 '끊음' 한 줄(없으면 적지 않는다) */
export type ConnectionDeps = Pick<AgentDeps, "env" | "isOperator" | "vaultLog"> & { vault: SealedStore | null; now?: () => Date };
/** login: 로그인 방법(종류만 — lib/agent/login-method.ts). 값 · 암호문은 싣지 않는다 */
export type ConnectionRow = PublicConnection & { connected: boolean; connectedAt: string | null; lastUsedAt: string | null; login: LoginMethod | null };

const fail = (status: number, code: string, message: string): AgentResult<never> => ({ status, body: { error: { code, message } } });

async function ownRows(identity: AgentIdentity | null, deps: ConnectionDeps) {
  const config = runnerConfig(deps.env);
  if (!config || !identity || !deps.vault) return null;
  const owner = await ownerAlias(config.key, identity.userId);
  return { owner, rows: await liveVaultRows(deps.vault, owner, deps.now?.() ?? new Date()) };
}

/**
 * 이 계정이 로그인을 저장해 둔(연결한) 서비스 번호 — 연결 권한 · 공유 목록이 쓴다(lib/agent/connection-settings-api.ts).
 * listConnections 와 달리 금고 읽기 실패를 삼키지 않는다: 읽다 실패하면 null(모름) — 목록은 모를 때 줄을 숨기지 않는다.
 * 작업 서버 · 금고가 없는 곳(로그인을 저장할 길이 없음)은 빈 묶음 — 연결한 것이 있을 수 없다.
 */
export async function connectedIdsOf(identity: AgentIdentity | null, deps: ConnectionDeps): Promise<ReadonlySet<string> | null> {
  try {
    const own = await ownRows(identity, deps);
    if (!own) return new Set();
    return new Set(own.rows.filter((row) => row.kind === "session").map((row) => connectionForSite(row.site)?.id).filter((id): id is string => Boolean(id)));
  } catch { return null; }
}

export async function listConnections(identity: AgentIdentity | null, deps: ConnectionDeps): Promise<AgentResult<{ canConnect: boolean; items: ConnectionRow[] }>> {
  // 연결하기(로그인 상태 저장)는 이번에 손님에게 열지 않는다 — 서버 브라우저 스위치(AGENT_OPEN_TO_ALL)와 상관없이 운영자 문(scope "operator")
  const canConnect = agentRemoteStatus(identity, deps, "operator").remote && Boolean(deps.vault);
  // 금고를 읽지 못해도 목록은 보인다(연결 상태만 비운다)
  const own = await ownRows(identity, deps).catch(() => null);
  const items = AGENT_CONNECTIONS.map((item): ConnectionRow => {
    const mine = own?.rows.filter((candidate) => connectionForSite(candidate.site)?.id === item.id) ?? [];
    const row = mine.find((candidate) => candidate.kind === "session");
    return { ...publicConnection(item), connected: Boolean(row), connectedAt: row?.createdAt ?? null, lastUsedAt: row?.lastUsedAt ?? null, login: loginMethodOf(mine) };
  });
  // 참고 앱 목록의 나머지는 '준비 중' 줄로 뒤에(lib/agent/connection-catalog.ts — 시작할 수 없다)
  const soon = catalogConnections().map((item): ConnectionRow => ({ ...item, connected: false, connectedAt: null, lastUsedAt: null, login: null }));
  return { status: 200, body: { canConnect, items: [...items, ...soon] } };
}

export async function disconnectConnection(identity: AgentIdentity | null, connectionId: unknown, deps: ConnectionDeps): Promise<AgentResult<{ ok: true; removed: number }>> {
  if (!runnerConfig(deps.env) || !deps.vault) return fail(503, "AGENT_NOT_READY", "아직 준비 중이에요.");
  if (!identity) return fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
  const connection = findConnection(connectionId);
  if (!connection) return fail(404, "AGENT_CONNECTION_NOT_FOUND", "서비스를 찾지 못했어요.");
  try {
    return { status: 200, body: { ok: true, removed: await wipeConnectionLogins(identity, connection.id, deps) } };
  } catch { return fail(502, "AGENT_VAULT_UNAVAILABLE", "지금은 끊지 못했어요. 잠시 후 다시 눌러 주세요."); }
}

/**
 * 한 연결의 로그인을 모두 지운다 — 맡긴 로그인 · 2단계 키 · 서버 브라우저 로그인 상태(한 문 lib/agent/site-login-wipe.ts). 그 손님(가명) 것 · 그 연결의 줄만.
 * 서버 브라우저 연결 끊기(위) · MCP 연결 끊기(lib/connect/service.ts — 그 서비스 주소가 이 목록의 연결이면)가 같이 부른다. 지운 줄마다 '끊음' 한 줄(기록 실패로 끊기를 막지 않는다)
 */
export async function wipeConnectionLogins(identity: AgentIdentity, connectionId: string, deps: ConnectionDeps): Promise<number> {
  const config = runnerConfig(deps.env);
  if (!config || !deps.vault) return 0;
  const owner = await ownerAlias(config.key, identity.userId), now = deps.now?.() ?? new Date();
  const rows = await liveVaultRows(deps.vault, owner, now);
  return wipeSiteLogins(deps.vault, owner, { connectionId }, rows, (row) => noteDisconnect(deps.vaultLog?.(), deps.env, owner, row.site, now));
}
