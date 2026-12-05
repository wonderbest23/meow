import { agentDeps, agentIdentity, agentJson } from "../../../../lib/agent/remote/server";
import { readVaultActivity } from "../../../../lib/agent/vault-log-api";
import { agentVaultLogStore } from "../../../../lib/agent/vault-log-server";

export const runtime = "nodejs";

/*
 * 금고 사용 기록(손님 본인 것) — 최근 7일 요약 + 날짜별 묶음(한 쪽 50 사건 · 다음 쪽은 ?before=<앞 쪽 마지막 시각 ms>). 운영자 계정 · AGENT_VAULT_LOG_ENABLED="1" 일 때만, 아니면 404.
 * 값 · 가명 · 작업 서버 주소는 가지 않는다. 규칙은 lib/agent/vault-log-api.ts (시험 scripts/agent-vault-log.test.ts)
 */
export async function GET(request: Request) {
  const before = new URL(request.url).searchParams.get("before");
  return agentJson(await readVaultActivity(await agentIdentity(), before, { ...agentDeps, store: agentVaultLogStore() }));
}
