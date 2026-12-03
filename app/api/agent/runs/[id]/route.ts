import { agentDeps, agentIdentity, agentJson } from "../../../../../lib/agent/remote/server";
import { readAgentRun } from "../../../../../lib/agent/remote/service";

export const runtime = "nodejs";

// 작업 상태 — 이 손님의 작업일 때만(남의 작업은 없는 작업과 똑같이 404)
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentJson(await readAgentRun(await agentIdentity(), id, agentDeps));
}
