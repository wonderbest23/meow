import { agentDeps, agentIdentity, agentJson, agentVaultStore, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { wipeConnectionLogins } from "../../../../../lib/agent/connections-service";
import { connectDeps } from "../../../../../lib/connect/server";
import { disconnectMcp } from "../../../../../lib/connect/service";

export const runtime = "nodejs";

// 연결 끊기 — '끊음' 기록 → 철회 주소가 있으면 철회 → 비밀 · 연결 줄 삭제 → 같은 서비스의 로그인 상태 · 맡긴 로그인 삭제(AI 없음). 꺼져 있으면 404
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const { id } = await context.params;
  // 같은 서비스의 서버 브라우저 로그인 상태 · 맡긴 로그인까지 한 문으로(lib/agent/site-login-wipe.ts)
  return agentJson(await disconnectMcp(await agentIdentity(), id, { ...connectDeps, siteLogins: (identity, connectionId) => wipeConnectionLogins(identity, connectionId, { ...agentDeps, vault: agentVaultStore() }) }));
}
