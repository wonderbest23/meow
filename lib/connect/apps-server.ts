import { listConnections, type ConnectionRow } from "../agent/connections-service";
import { agentDeps, agentVaultStore } from "../agent/remote/server";
import { agentIdentitySaved, type AgentIdentity } from "../agent/remote/service";
import type { AllowedApp, AllowedCatalogApp } from "./apps";
import { findMcpEntry } from "./mcp-catalog";
import { connectDeps } from "./server";
import { catalogView, connectGate, connectionView, type McpConnectionView } from "./service";

/*
 * 연결된 앱 화면이 서버에서 한 번에 읽는 것 — 기존 길을 그대로 쓴다:
 *   서버 브라우저 로그인  lib/agent/connections-service.ts listConnections(서비스 표 + 본인 금고 줄 — 이름 · 날짜만)
 *   본인확인 정보         lib/agent/remote/service.ts agentIdentitySaved(맡겼는지만 — 값은 읽지 않는다)
 *   앱에 허락받은 연결    lib/connect/service.ts(MCP — PR-A2). 문이 열린 계정(운영자 · 스위치 · 연결 열쇠)에게만 목록 서버 · 내 연결이 보인다. 손님은 빈 목록
 * 금고를 못 읽으면 목록을 지어내지 않는다(browser: null → 화면은 '연결한 앱 없음'이 아니라 읽지 못했다고 보인다).
 */
export type ConnectedAppsData = {
  browser: ConnectionRow[] | null; canConnect: boolean; identitySaved: boolean; allowed: AllowedApp[]; allowedCatalog: AllowedCatalogApp[];
  /** MCP 문이 열렸을 때만 — 내 연결(열쇠 · 주소 없음)과 주소 넣기 스위치 */
  mcp: { custom: boolean; connections: McpConnectionView[] } | null;
};

const MCP_LINE = { active: null, needs_reauth: "다시 연결해 주세요", tools_changed: "도구가 바뀌었어요 — 다시 확인해 주세요", paused: "쉬는 중이에요", revoked: "끊겼어요" } as const;

async function readMcp(identity: AgentIdentity): Promise<Pick<ConnectedAppsData, "allowed" | "allowedCatalog" | "mcp">> {
  const ready = await connectGate(identity, connectDeps).catch(() => null);
  if (!ready || "status" in ready) return { allowed: [], allowedCatalog: [], mcp: null };
  const rows = await ready.store.list(identity.ownerHash).catch(() => null);
  if (!rows) return { allowed: [], allowedCatalog: [], mcp: null };
  const views = rows.map(connectionView);
  const allowed = views.map((view): AllowedApp => ({
    key: view.key, name: view.name, connectedAt: view.createdAt, lastUsedAt: view.lastUsedAt,
    line: MCP_LINE[view.status] ?? findMcpEntry(view.provider)?.summary ?? "주소로 연결한 MCP 서버",
  }));
  const allowedCatalog = catalogView(rows).map((item): AllowedCatalogApp => ({
    key: item.key, name: item.name, summary: item.summary,
    state: item.connectionId ? "connected" : item.ready ? "ready" : "soon",
    reason: item.connectionId || item.ready ? null : "지금은 연결을 시작할 수 없어요. 준비되면 여기서 바로 연결해요.",
  }));
  return { allowed, allowedCatalog, mcp: { custom: ready.custom, connections: views } };
}

export async function readConnectedApps(identity: AgentIdentity): Promise<ConnectedAppsData> {
  const deps = { ...agentDeps, vault: agentVaultStore() };
  const [list, identitySaved, mcp] = await Promise.all([
    listConnections(identity, deps).then((result) => ("items" in result.body ? result.body : null)).catch(() => null),
    agentIdentitySaved(identity, agentDeps).catch(() => false),
    readMcp(identity),
  ]);
  return { browser: list?.items ?? null, canConnect: list?.canConnect ?? false, identitySaved, ...mcp };
}
