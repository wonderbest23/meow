import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getAuthenticatedUser } from "../../../../../lib/account-auth";
import { consentSubject } from "../../../../../lib/consent/ai-consent-gate";
import { isSameOriginRequest } from "../../../../../lib/http/same-origin";
import { accountConsentStore } from "../../../../../lib/consent/ai-consent-server";
import { consentStatus } from "../../../../../lib/consent/ai-consent-service";
import { AI_CONSENT_SKIP_COOKIE, aiConsentResumeTarget, aiConsentSkipValue } from "../../../../../lib/consent/ai-consent-step";
import { AI_CONSENT_COOKIE } from "../../../../../lib/consent/ai-routes";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const YEAR_SECONDS = 365 * 24 * 60 * 60;

/*
 * AI 국외 이전 동의 — 동의 단계 길(lib/consent/ai-consent-step.ts). AI 를 부르지 않고, 동의를 새로 남기지도 않는다.
 *   GET  ?next=  서버 문(middleware)이 대화 화면 대신 먼저 보내는 곳. 상태 길(GET /api/consent/ai)과 같은 규칙(consentStatus)으로 계정 기록을 본다:
 *                기록이 있으면(가입 양식에서 동의 · 다른 기기에서 동의) 이 기기의 동의 쿠키를 다시 만들어 가려던 곳으로, 없으면 동의 단계 화면으로.
 *   POST         동의 단계에서 '동의하지 않음' — 이 브라우저 세션 동안 대화 화면에 들어갈 때 다시 보내지 않는 표시만. AI 길은 그대로 닫혀 있다.
 * 규칙 시험: scripts/ai-consent-step.test.ts S2 · S3
 */
/** 다른 사이트의 화면이 '동의하지 않음' 표시를 찍지 못하게 — 대행 길의 crossSiteBlocked 와 같은 판단(그 파일은 대행 서버 전체를 가져와 여기서 쓰지 않는다) */
function crossSite(request: Request) {
  const origin = request.headers.get("origin"), host = request.headers.get("host");
  let same = isSameOriginRequest(request);
  if (!same && origin && host) { try { same = new URL(origin).host === host; } catch { same = false; } }
  return same ? null : NextResponse.json({ error: { code: "FORBIDDEN", message: "요청을 처리하지 못했어요." } }, { status: 403, headers: NO_STORE });
}

async function who() {
  const user = await getAuthenticatedUser().catch(() => null);
  const jar = await cookies();
  return { user, jar, subject: user ? `u:${user.id}` : consentSubject((name) => jar.get(name)?.value) };
}

export async function GET(request: Request) {
  const { user, jar, subject } = await who();
  const { status, setCookie } = await consentStatus({ subject, userId: user?.id ?? null }, jar.get(AI_CONSENT_COOKIE)?.value, accountConsentStore());
  const target = aiConsentResumeTarget({ account: Boolean(user), agreed: status.agreed, cookie: setCookie, next: new URL(request.url).searchParams.get("next") });
  const response = new NextResponse(null, { status: 303, headers: { ...NO_STORE, Location: target.location } });
  if (target.cookie) response.cookies.set(AI_CONSENT_COOKIE, target.cookie, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: YEAR_SECONDS });
  return response;
}

export async function POST(request: Request) {
  const cross = crossSite(request);
  if (cross) return cross;
  const jar = await cookies();
  // 서버 문과 같은 사람 판단(consentSubject) — 같은 기기에서 계정을 바꾸면 그 계정은 다시 동의 단계를 거친다
  const subject = consentSubject((name) => jar.get(name)?.value);
  if (!subject?.startsWith("u:")) return NextResponse.json({ ok: false }, { status: 400, headers: NO_STORE });
  const response = NextResponse.json({ ok: true }, { headers: NO_STORE });
  // 브라우저를 닫으면 사라진다(세션 쿠키) — 화면 쪽 안전망도 읽도록 httpOnly 는 끈다(값은 버전 · 되돌려 알 수 없는 해시뿐)
  response.cookies.set(AI_CONSENT_SKIP_COOKIE, await aiConsentSkipValue(subject), { httpOnly: false, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  return response;
}
