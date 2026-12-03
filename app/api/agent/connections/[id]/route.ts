import { agentDeps, agentIdentity, agentJson, agentVaultStore, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { disconnectConnection } from "../../../../../lib/agent/connections-service";

export const runtime = "nodejs";

// 연결 끊기 — 로그인한 본인의 그 서비스 로그인 상태(암호문 줄)를 실제로 지운다
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const { id } = await context.params;
  return agentJson(await disconnectConnection(await agentIdentity(), id, { ...agentDeps, vault: agentVaultStore() }));
}
