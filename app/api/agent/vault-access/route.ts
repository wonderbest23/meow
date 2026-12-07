import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentIdentity, agentJson, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { changeVaultAccess, readVaultAccess } from "../../../../lib/agent/vault-access";
import { vaultAccessDeps } from "../../../../lib/agent/vault-access-server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 서버 금고 접근 허락(손님 본인) — GET 상태(active · none · off · 기간 · 끝나는 때) · POST {op:"days", days} · {op:"off"} · {op:"on"} · {op:"renew"}.
 * 운영자 계정 · AGENT_VAULT_ACCESS_ENABLED="1" 일 때만, 아니면 404. AI 도구는 이 길을 부르지 않는다. 규칙은 lib/agent/vault-access.ts (시험 scripts/vault-access.test.ts)
 */
export async function GET() {
  return agentJson(await readVaultAccess(await agentIdentity(), vaultAccessDeps()));
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("vault-access", request, { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  return agentJson(await changeVaultAccess(await agentIdentity(), await readBoundedJson(request, 1_000).catch(() => null), vaultAccessDeps()));
}
