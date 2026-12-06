import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "../../../lib/account-auth";
import { isSameOriginRequest } from "../../../lib/http/same-origin";
import { chooseLocale, i18nEnabled, LOCALE_COOKIE } from "../../../lib/i18n/locales";
import { isEditorPreviewAccount } from "../../../lib/landing/editor-preview";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const YEAR_SECONDS = 365 * 24 * 3600;

// 화면 언어 고르기 — 로그인한 운영자 + I18N_ENABLED=1 일 때만 쿠키를 쓴다. 규칙은 lib/i18n/locales.ts(chooseLocale), 시험은 scripts/i18n-foundation.test.ts
/** 다른 사이트의 화면이 부르지 못하게 — Origin 이 이 주소와 같아야 한다(서버가 request.url 을 localhost 로 바꿔도 Host 머리글로 견준다 · lib/agent/remote/server.ts crossSiteBlocked 와 같은 규칙) */
function sameSite(request: Request) {
  if (isSameOriginRequest(request)) return true;
  const origin = request.headers.get("origin"), host = request.headers.get("host");
  try { return !!origin && !!host && new URL(origin).host === host; } catch { return false; }
}

export async function POST(request: Request) {
  if (!sameSite(request)) return NextResponse.json({ error: { code: "FORBIDDEN" } }, { status: 403, headers: NO_STORE });
  const user = await getAuthenticatedUser().catch(() => null);
  const body = await request.json().catch(() => null) as { locale?: unknown } | null;
  const choice = chooseLocale({ signedIn: !!user, enabled: i18nEnabled({ operator: isEditorPreviewAccount(user?.email) }), value: body?.locale });
  const response = NextResponse.json(choice.body, { status: choice.status, headers: NO_STORE });
  if (choice.cookie === "clear") response.cookies.delete(LOCALE_COOKIE);
  else if (choice.cookie) response.cookies.set(LOCALE_COOKIE, choice.cookie.set, { httpOnly: false, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: YEAR_SECONDS });
  return response;
}
