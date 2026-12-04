import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { phoneSignIn, PHONE_SIGN_IN_ACTIONS } from "../../../../lib/account-security/actions";
import { accountSecurityEnabled } from "../../../../lib/account-security/config";
import { accountKeyRing, accountSecurityStore, accountSmsPort, sealPortFor } from "../../../../lib/account-security/server";
import { phoneSignInDeps } from "../../../../lib/account-security/sign-in";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 전화번호 로그인(참고 앱 phone_sign_in_request · phone_sign_in_verify · phone_sign_in_not_received) — 로그인 전 길.
 * 문: ACCOUNT_SECURITY_ENABLED(기본 꺼짐) · 같은 곳에서 1분 5번. 진행 표시는 httpOnly 쿠키(10분)에만 — 응답에 번호 · 가입 여부를 싣지 않는다.
 * 확인되면 그 계정의 일회용 로그인 주소(이메일 로그인과 같은 길)로 보낸다. AI 를 부르지 않는다.
 */
const COOKIE = "oneul_phone_sign_in";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  if (!accountSecurityEnabled()) return NextResponse.json({ error: { code: "FEATURE_CLOSED", message: "아직 준비 중이에요." } }, { status: 404, headers: NO_STORE });
  const limited = await enforceRateLimit("phone-sign-in", request, { limit: 5, windowMs: 60_000, message: "잠시 후 다시 해 주세요." });
  if (limited) return limited;
  const body = (await readBoundedJson(request, 2_000).catch(() => null)) as { action?: unknown; params?: Record<string, unknown> } | null;
  const action = typeof body?.action === "string" && (PHONE_SIGN_IN_ACTIONS as readonly string[]).includes(body.action) ? body.action : null;
  if (!action) return NextResponse.json({ error: { code: "UNKNOWN_ACTION", message: "지금은 할 수 없는 동작이에요." } }, { status: 404, headers: NO_STORE });
  const jar = await cookies();
  const ring = await accountKeyRing();
  const done = await phoneSignIn(action, body?.params ?? {}, jar.get(COOKIE)?.value ?? null, await phoneSignInDeps({ store: accountSecurityStore(), sms: accountSmsPort(), sealerFor: (owner) => sealPortFor(ring, owner) }));
  const response = NextResponse.json({ result: done.result, ...(done.redirect ? { redirect: done.redirect } : {}) }, { status: done.result.ok ? 200 : 409, headers: NO_STORE });
  if (done.challenge) response.cookies.set(COOKIE, done.challenge, { httpOnly: true, secure: true, sameSite: "lax", path: "/api/account-security/phone-sign-in", maxAge: 600 });
  if (done.challenge === null) response.cookies.delete(COOKIE);
  return response;
}
