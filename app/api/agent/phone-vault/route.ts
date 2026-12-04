import { NextResponse } from "next/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { phoneVaultAction, phoneVaultState, registerAccountKey, type PhoneVaultReply } from "../../../../lib/agent/vault-phone/service";
import { phoneVaultDeps } from "../../../../lib/agent/vault-phone/server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 휴대폰 금고 열쇠(아이폰 · 안드로이드 앱만 부른다) — 공개키 등록 · 상태 · 봉인된 허락 / 서명된 끄기 넘기기. 규칙은 lib/agent/vault-phone/service.ts(시험 scripts/phone-vault.test.ts).
 * 이 서버는 열쇠가 없어 허락을 열 수 없다. 받은 값은 기록하지 않는다. PHONE_VAULT_ENABLED 가 꺼져 있으면 없는 길.
 */
const json = (reply: PhoneVaultReply) => NextResponse.json(reply.body, { status: reply.status, headers: { "Cache-Control": "no-store" } });

export async function GET() {
  return json(await phoneVaultState(await agentIdentity(), phoneVaultDeps()));
}

export async function PUT(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("phone-vault", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  return json(await registerAccountKey(await agentIdentity(), await readBoundedJson(request, 4_000).catch(() => null), phoneVaultDeps()));
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("phone-vault", request, { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  return json(await phoneVaultAction(await agentIdentity(), await readBoundedJson(request, 8_000).catch(() => null), phoneVaultDeps()));
}
