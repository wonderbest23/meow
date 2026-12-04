import { listConnections } from "../agent/connections-service";
import { agentDeps, agentVaultStore } from "../agent/remote/server";
import type { AgentIdentity } from "../agent/remote/service";
import { appItems, type AppItem } from "./apps";

/*
 * 연결된 앱 화면이 서버에서 한 번에 읽는 것 — 기존 길(lib/agent/connections-service.ts listConnections: 서비스 표 + 본인 금고 줄의 이름 · 날짜)을 그대로 쓴다. 새 저장 없음.
 * 금고를 못 읽으면 '연결됨'을 지어내지 않는다(vaultRead: false → 연결 상태 없이 표만).
 */
export async function readAppItems(identity: AgentIdentity): Promise<{ items: AppItem[]; vaultRead: boolean }> {
  const list = await listConnections(identity, { ...agentDeps, vault: agentVaultStore() }).then((result) => ("items" in result.body ? result.body : null)).catch(() => null);
  return list ? { items: appItems({ rows: list.items, canConnect: list.canConnect }), vaultRead: true } : { items: [], vaultRead: false };
}
