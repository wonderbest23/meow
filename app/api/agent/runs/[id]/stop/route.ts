import { agentDeps, agentIdentity, agentJson, crossSiteBlocked } from "../../../../../../lib/agent/remote/server";
import { stopAgentRun } from "../../../../../../lib/agent/remote/service";

export const runtime = "nodejs";

// 작업 멈추기 — 이 손님의 작업일 때만
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const { id } = await context.params;
  return agentJson(await stopAgentRun(await agentIdentity(), id, agentDeps));
}
