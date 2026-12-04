import { agentIdentity, agentJson, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { connectDeps } from "../../../../../lib/connect/server";
import { disconnectMcp } from "../../../../../lib/connect/service";

export const runtime = "nodejs";

// 연결 끊기 — '끊음' 기록 → 철회 주소가 있으면 철회 → 비밀 · 연결 줄 삭제(AI 없음). 꺼져 있으면 404
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const { id } = await context.params;
  return agentJson(await disconnectMcp(await agentIdentity(), id, connectDeps));
}
