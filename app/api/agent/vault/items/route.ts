import { NextResponse } from "next/server";
import { readBoundedJson, RequestBodyError } from "../../../../../lib/http/bounded-json";
import { agentVaultStore } from "../../../../../lib/agent/remote/server";
import { AGENT_KEY_HEADER } from "../../../../../lib/agent/remote/token";
import { VAULT_BODY_MAX_BYTES, vaultApi } from "../../../../../lib/agent/vault-api";
import { vaultAccessCheck } from "../../../../../lib/agent/vault-access";
import { vaultAccessStore } from "../../../../../lib/agent/vault-access-server";

export const runtime = "nodejs";

// 금고 API(서버끼리 — 작업 서버만 부른다. 머리글 x-agent-key). 암호문 한 줄을 읽고 · 쓰고 · 지운다. 규칙은 lib/agent/vault-api.ts (시험 scripts/agent-vault-api.test.ts)
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

async function handle(request: Request) {
  let body: unknown, tooLarge = false;
  if (request.method === "PUT") {
    try { body = await readBoundedJson(request, VAULT_BODY_MAX_BYTES); }
    catch (error) { if (error instanceof RequestBodyError && error.status === 413) tooLarge = true; body = null; }
  }
  const result = await vaultApi({ method: request.method, key: request.headers.get(AGENT_KEY_HEADER), query: new URL(request.url).searchParams, body, tooLarge }, { store: agentVaultStore(), access: vaultAccessCheck(vaultAccessStore()) });
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

export const GET = handle;
export const PUT = handle;
export const DELETE = handle;
