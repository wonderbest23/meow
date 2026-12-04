import { listConnections, type ConnectionRow } from "../agent/connections-service";
import { agentDeps, agentVaultStore } from "../agent/remote/server";
import { agentIdentitySaved, type AgentIdentity } from "../agent/remote/service";
import type { AllowedApp, AllowedCatalogApp } from "./apps";

/*
 * 연결된 앱 화면이 서버에서 한 번에 읽는 것 — 기존 길을 그대로 쓴다(새 저장 없음):
 *   서버 브라우저 로그인  lib/agent/connections-service.ts listConnections(서비스 표 + 본인 금고 줄 — 이름 · 날짜만)
 *   본인확인 정보         lib/agent/remote/service.ts agentIdentitySaved(맡겼는지만 — 값은 읽지 않는다)
 *   앱에 허락받은 연결    PR-A2(MCP)가 채운다 — 지금은 빈 목록
 * 금고를 못 읽으면 목록을 지어내지 않는다(browser: null → 화면은 '연결한 앱 없음'이 아니라 읽지 못했다고 보인다).
 */
export type ConnectedAppsData = { browser: ConnectionRow[] | null; canConnect: boolean; identitySaved: boolean; allowed: AllowedApp[]; allowedCatalog: AllowedCatalogApp[] };

export async function readConnectedApps(identity: AgentIdentity): Promise<ConnectedAppsData> {
  const deps = { ...agentDeps, vault: agentVaultStore() };
  const [list, identitySaved] = await Promise.all([
    listConnections(identity, deps).then((result) => ("items" in result.body ? result.body : null)).catch(() => null),
    agentIdentitySaved(identity, agentDeps).catch(() => false),
  ]);
  return { browser: list?.items ?? null, canConnect: list?.canConnect ?? false, identitySaved, allowed: [], allowedCatalog: [] };
}
