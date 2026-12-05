import { NextResponse } from "next/server";
import { readBoundedJson } from "../../../../../lib/http/bounded-json";
import { agentIdentity, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { phoneVaultTransfer } from "../../../../../lib/agent/vault-phone/transfer";
import { phoneVaultTransferDeps } from "../../../../../lib/agent/vault-phone/server";
import { enforceRateLimit } from "../../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 새 휴대폰으로 금고 열쇠 옮기기(아이폰 · 안드로이드 앱이 부른다) — 공개값 · 암호문만 나른다. 규칙은 lib/agent/vault-phone/transfer.ts(시험 scripts/phone-vault-transfer.test.ts).
 * 받은 값은 기록하지 않는다. PHONE_VAULT_ENABLED 가 꺼져 있으면 없는 길. 두 기기가 2초마다 상태를 물으므로 한도는 넉넉히.
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("phone-vault-transfer", request, { limit: 120, windowMs: 60_000 });
  if (limited) return limited;
  const reply = await phoneVaultTransfer(await agentIdentity(), await readBoundedJson(request, 4_000).catch(() => null), phoneVaultTransferDeps());
  return NextResponse.json(reply.body, { status: reply.status, headers: { "Cache-Control": "no-store" } });
}
