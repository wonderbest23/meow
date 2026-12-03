import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentDeps, agentIdentity, agentJson, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { startAgentRun } from "../../../../lib/agent/remote/service";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

// 서버 가상 브라우저 작업 시작 — 문 걸기 · 보내는 것 · 돌려주는 것은 lib/agent/remote/service.ts (규칙 시험 scripts/agent-api.test.ts)
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("agent-run-start", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 20_000).catch(() => null);
  return agentJson(await startAgentRun(await agentIdentity(), body, agentDeps));
}
