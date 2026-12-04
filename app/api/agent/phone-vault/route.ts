import { NextResponse } from "next/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { phoneVaultAction, phoneVaultState, registerAccountKey, type PhoneVaultReply } from "../../../../lib/agent/vault-phone/service";
import { phoneVaultDeps } from "../../../../lib/agent/vault-phone/server";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { secureEvent } from "../../../../lib/push/kinds-service";
import { pushKindDeps } from "../../../../lib/push/app-server";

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
  const identity = await agentIdentity();
  const reply = await registerAccountKey(identity, await readBoundedJson(request, 4_000).catch(() => null), phoneVaultDeps());
  // 금고 사건 푸시 — 새 열쇠를 등록하면 그 계정의 다른 앱 기기가 금고 상태를 다시 읽는다(앱 코드: secure 칸)
  if (reply.status === 200 && identity) await secureEvent(identity.userId, "new_key", pushKindDeps());
  return json(reply);
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("phone-vault", request, { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  const identity = await agentIdentity();
  const body = await readBoundedJson(request, 8_000).catch(() => null);
  const reply = await phoneVaultAction(identity, body, phoneVaultDeps());
  // 금고 접근을 끄면 그 계정의 다른 앱 기기에도 알린다(조용한 금고 사건 — 화면 알림 없음)
  if (reply.status === 200 && identity && (body as { op?: unknown } | null)?.op === "revoke") await secureEvent(identity.userId, "access_off", pushKindDeps());
  return json(reply);
}
