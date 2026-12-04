import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentDeps, agentIdentity, agentJson, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readAgentIdentity, removeAgentIdentity, saveAgentIdentity } from "../../../../lib/agent/remote/service";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 본인확인 정보(이름 · 생년월일 · 휴대폰 번호) — 채팅 안 전용 입력 카드만 부른다(components/agent-identity-card.tsx).
 *   GET     받았는지 · 맡을 수 있는지만({ saved, available }) · POST  작업 서버의 금고로 넘긴다 · DELETE  지운다
 * 이 파일은 받은 값을 기록하지 않는다(console · 분석 · DB 없음). 규칙은 lib/agent/remote/service.ts (시험 scripts/agent-identity.test.ts)
 */
export async function GET() {
  return agentJson(await readAgentIdentity(await agentIdentity(), agentDeps));
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("agent-identity", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 2_000).catch(() => null);
  return agentJson(await saveAgentIdentity(await agentIdentity(), body, agentDeps));
}

export async function DELETE(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  return agentJson(await removeAgentIdentity(await agentIdentity(), agentDeps));
}
