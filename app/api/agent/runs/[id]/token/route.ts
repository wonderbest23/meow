import { agentDeps, agentIdentity, agentJson, crossSiteBlocked } from "../../../../../../lib/agent/remote/server";
import { renewAgentTicket } from "../../../../../../lib/agent/remote/service";
import { enforceRateLimit } from "../../../../../../lib/rate-limit";

export const runtime = "nodejs";

// 실시간 화면 입장권(5분) 새로 받기 — 연결이 끊기거나 만료됐을 때. 이 손님의 작업일 때만
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("agent-run-token", request, { limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  const { id } = await context.params;
  return agentJson(await renewAgentTicket(await agentIdentity(), id, agentDeps));
}
