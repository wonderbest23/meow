import { agentIdentity, agentJson, crossSiteBlocked } from "../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../lib/http/bounded-json";
import { integrationDeps } from "../../../lib/integrations/server";
import { connectIntegration, disconnectIntegration, listIntegrations } from "../../../lib/integrations/service";
import { enforceRateLimit } from "../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 바깥 연동 열쇠(문자 · 알림톡 · 전자서명) — 스위치 INTEGRATIONS_CONNECT_ENABLED + 연결 열쇠(CONNECT_VAULT_KEY) + 로그인. 아니면 404 · 401(lib/integrations/service.ts 의 문).
 *   GET     업체 표 + 내 연결 상태(공개 값만 — 잔액 · 발신번호 · 채널 이름. 열쇠 · 열쇠 힌트 없음)
 *   POST    { provider, fields } → 칸 검사 → 업체의 돈 안 드는 확인 → 봉인 저장
 *   DELETE  { id } → 끊기(비밀 · 연결 줄 삭제)
 * AI 를 부르지 않는다. 규칙 시험: scripts/integrations-connect.test.ts
 */
export async function GET() {
  return agentJson(await listIntegrations(await agentIdentity(), integrationDeps));
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("integrations-connect", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 4_000).catch(() => null);
  return agentJson(await connectIntegration(await agentIdentity(), body, integrationDeps));
}

export async function DELETE(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const body = (await readBoundedJson(request, 500).catch(() => null)) as { id?: unknown } | null;
  return agentJson(await disconnectIntegration(await agentIdentity(), body?.id, integrationDeps));
}
