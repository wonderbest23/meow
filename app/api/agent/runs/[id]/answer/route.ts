import { readBoundedJson } from "../../../../../../lib/http/bounded-json";
import { agentDeps, agentIdentity, agentJson, crossSiteBlocked } from "../../../../../../lib/agent/remote/server";
import { answerAgentRun } from "../../../../../../lib/agent/remote/service";

export const runtime = "nodejs";

// 승인 요청 카드의 답 — 이 손님의 작업일 때만, 대기 중인 그 카드에만 먹는다(lib/agent/run/requests.ts)
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const { id } = await context.params;
  const body = await readBoundedJson(request, 2_000).catch(() => null);
  return agentJson(await answerAgentRun(await agentIdentity(), id, body, agentDeps));
}
