import { NextResponse } from "next/server";
import { readBoundedJson } from "../../../../../lib/http/bounded-json";
import { AGENT_KEY_HEADER } from "../../../../../lib/agent/remote/token";
import { VAULT_LOG_BODY_MAX_BYTES, vaultLogApi } from "../../../../../lib/agent/vault-log-api";
import { agentVaultLogStore } from "../../../../../lib/agent/vault-log-server";

export const runtime = "nodejs";

// 금고 사용 기록(서버끼리 — 작업 서버만 부른다. 머리글 x-agent-key). 금고 값을 쓰기 전에 한 줄. 규칙은 lib/agent/vault-log-api.ts (시험 scripts/agent-vault-log.test.ts)
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

async function handle(request: Request) {
  const body = request.method === "PUT" ? await readBoundedJson(request, VAULT_LOG_BODY_MAX_BYTES).catch(() => null) : null;
  const result = await vaultLogApi({ method: request.method, key: request.headers.get(AGENT_KEY_HEADER), body }, { store: agentVaultLogStore() });
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

export const PUT = handle;
