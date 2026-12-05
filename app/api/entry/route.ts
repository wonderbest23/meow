import { NextResponse } from "next/server";
import { agentDeps, crossSiteBlocked } from "../../../lib/agent/remote/server";
import { entryDecision, entryGateEnabled, redeemInvite } from "../../../lib/entry/gate";
import { entryStoreServer } from "../../../lib/entry/server";
import { readBoundedJson } from "../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../lib/rate-limit";
import { talkIdentity } from "../../../lib/talk/server";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
/*
 * 입장 제한 — GET: 지금 들어갈 수 있는지(입장 화면이 묻는다) · POST {code}: 초대 코드 넣기. 규칙은 lib/entry/gate.ts(스위치 ENTRY_GATE_ENABLED 기본 꺼짐).
 * AI 를 부르지 않는다. 코드 넣기는 1분에 5번까지(코드 맞히기를 막는다).
 */
export async function GET() {
  const who = await talkIdentity();
  if (!who) return NextResponse.json({ error: { code: "ACCOUNT_LOGIN_REQUIRED", message: "로그인이 필요해요." } }, { status: 401, headers: NO_STORE });
  const decision = await entryDecision({ userId: who.userId, operator: agentDeps.isOperator(who.email), now: new Date() }, entryStoreServer());
  return NextResponse.json(decision.ok ? { ok: true } : { ok: false, code: decision.code, message: decision.message, ...(decision.retryAfterS ? { retryAfterS: decision.retryAfterS } : {}) }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  if (!entryGateEnabled()) return NextResponse.json({ error: { code: "ENTRY_OFF", message: "아직 준비 중이에요." } }, { status: 404, headers: NO_STORE });
  const limited = await enforceRateLimit("entry-code", request, { limit: 5, windowMs: 60_000, message: "잠시 뒤 다시 넣어 주세요." });
  if (limited) return limited;
  const who = await talkIdentity();
  if (!who) return NextResponse.json({ error: { code: "ACCOUNT_LOGIN_REQUIRED", message: "로그인이 필요해요." } }, { status: 401, headers: NO_STORE });
  const body = await readBoundedJson(request, 500).catch(() => null) as { code?: unknown } | null;
  const result = await redeemInvite({ userId: who.userId, code: body?.code, now: new Date() }, entryStoreServer());
  return NextResponse.json(result.ok ? { ok: true } : { error: { code: "ENTRY_BAD_CODE", message: result.message } }, { status: result.ok ? 200 : 400, headers: NO_STORE });
}
