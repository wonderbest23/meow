import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentDeps, agentIdentity, agentJson, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readVaultLogin, removeVaultLogin, saveVaultLogin } from "../../../../lib/agent/vault-login/service";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 금고형 로그인 — 채팅 안 '(사이트) 로그인' 카드(components/agent-vault-login-card.tsx)와 연결된 앱 관리만 부른다. 운영자만 · 스위치 AGENT_VAULT_LOGIN_ENABLED(기본 꺼짐).
 *   GET     맡을 수 있는가 · 작업 서버 공개키 · 맡긴 항목 겉모습 · POST  손님 브라우저가 잠근 상자를 작업 서버 금고로 넘긴다 · DELETE  사이트 연결 끊기(영구 삭제)
 * 이 파일은 받은 값을 기록하지 않는다(console · 분석 · DB 없음). 규칙은 lib/agent/vault-login/service.ts (시험 scripts/agent-vault-login.test.ts)
 */
export async function GET() {
  return agentJson(await readVaultLogin(await agentIdentity(), agentDeps));
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("agent-vault-login", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 8_000).catch(() => null);
  return agentJson(await saveVaultLogin(await agentIdentity(), body, agentDeps));
}

export async function DELETE(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const body = await readBoundedJson(request, 1_000).catch(() => null);
  return agentJson(await removeVaultLogin(await agentIdentity(), body, agentDeps));
}
