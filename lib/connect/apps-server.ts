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

/**
 * 내가 연결한 서비스 번호들 — 연결 권한 · 공유 목록(lib/agent/connection-settings-api.ts readConnectionSettingsList)이 이것만 줄로 만든다.
 * 금고를 못 읽으면 빈 묶음(연결을 지어내지 않는다 — 화면은 '연결한 서비스가 없어요' 빈 화면).
 */
export async function connectedConnectionIds(identity: AgentIdentity | null): Promise<ReadonlySet<string>> {
  if (!identity) return new Set();
  const list = await listConnections(identity, { ...agentDeps, vault: agentVaultStore() }).catch(() => null);
  return new Set(list && "items" in list.body ? list.body.items.filter((item) => item.connected).map((item) => item.id) : []);
}
