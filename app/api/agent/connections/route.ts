import { agentDeps, agentIdentity, agentJson, agentVaultStore } from "../../../../lib/agent/remote/server";
import { listConnections } from "../../../../lib/agent/connections-service";

export const runtime = "nodejs";

// 앱 · 서비스 연결 목록 + 로그인한 본인의 연결 상태 — 규칙은 lib/agent/connections-service.ts
export async function GET() {
  return agentJson(await listConnections(await agentIdentity(), { ...agentDeps, vault: agentVaultStore() }));
}
