import { agentDeps, agentIdentity, agentJson } from "../../../../../lib/agent/remote/server";
import { agentEstablishment } from "../../../../../lib/agent/remote/service";
import { enforceRateLimit } from "../../../../../lib/rate-limit";

export const runtime = "nodejs";

// 세션 세우기 상태 — 줄 서 있는 화면이 pollAfterS 마다 묻는다(lib/agent/remote/session-ready.ts · 스위치 AGENT_QUEUE_ENABLED · 운영자만). 규칙 시험 scripts/agent-session-ready.test.ts
export async function GET(request: Request) {
  const limited = await enforceRateLimit("agent-establishment", request, { limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  return agentJson(await agentEstablishment(await agentIdentity(), agentDeps));
}
