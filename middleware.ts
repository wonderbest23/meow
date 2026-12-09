import { NextResponse, type NextRequest } from "next/server";
import { adminClosedOnHost, closedForLaunch } from "./lib/launch-scope";
import { adminCookieName, resolveScope, verifyAdminSessionToken } from "./lib/support-chat/admin-session";
import { STUDIO_REDIRECT, studioRedirectHref } from "./lib/plan-builder/studio";
import { aiConsentBlocks } from "./lib/consent/ai-consent-gate";
import { aiConsentStepRedirect } from "./lib/consent/ai-consent-step";
import { AI_CONSENT_MESSAGES, AI_CONSENT_REQUIRED_CODE } from "./lib/consent/ai-routes";
import { retiredSampleHref } from "./lib/plan-builder/sample-id";
import { isAppRequest, webAppOnlyBlocks, webAppOnlyEnabled } from "./lib/landing/app-download";
import { appSignedOutHome, signedInFirstScreen } from "./lib/talk/entry";
import { talkOpenToEveryone } from "./lib/talk/gate";
import { signedInByCookies } from "./lib/talk/app-home";
import { talkEnabled } from "./lib/talk/config";
import { freshenSession, SESSION_ACCESS_COOKIE, SESSION_REFRESH_COOKIE, type CookieWrite } from "./lib/auth/session-cookies";
import { accountProtectionEnabled } from "./lib/account-protection";
import { closedMyScreen } from "./lib/prefs/off-screens";
import { isEditorPreviewAccount } from "./lib/landing/editor-preview";
import { syntheticPreviewEnabled } from "./lib/synthetic-preview";
import { signLinkPath } from "./lib/sign-link/config";

/** 자체 서명 링크(/sign/<토큰> · /api/sign) — 토큰이 든 주소가 새지 않게 Referrer 를 보내지 않고, 검색에 잡히지 않게(lib/sign-link). withSecurityHeaders 는 이미 단 no-referrer 를 두고 간다 */
const SIGN_HEADERS = { "Referrer-Policy": "no-referrer", "X-Robots-Tag": "noindex, nofollow" } as const;
function signLinkHeaders(pathname: string, response: NextResponse) {
  if (signLinkPath(pathname)) for (const [name, value] of Object.entries(SIGN_HEADERS)) response.headers.set(name, value);
  return response;
}

// Admin API endpoints that must stay reachable without an existing admin session:
// the session endpoint is how an operator logs in, checks status, and logs out.
const ADMIN_AUTH_EXEMPT = ["/api/admin/support/session"];


function withSecurityHeaders(response: NextResponse) {
  /*
   * 프레임 차단 — 남의 사이트가 우리 화면을 덮어씌우는 클릭재킹은 계속 막는다.
   * 다만 우리 화면끼리는 허용해야 한다: 어드민 홈 편집기(/admin/homepage)가
   * 진짜 홈을 iframe 으로 띄워 그 위에서 섹션을 고르기 때문이다(DENY 면 빈 칸).
   * frame-ancestors 'self' 가 현행 표준이고, X-Frame-Options 는 옛 브라우저용이다.
   */
  response.headers.set("X-Frame-Options", "SAMEORIGIN");
  response.headers.set("Content-Security-Policy", "frame-ancestors 'self'");
  response.headers.set("X-Content-Type-Options", "nosniff");
  // 서명 링크 화면이 먼저 단 no-referrer 는 그대로 둔다(signLinkHeaders)
  if (response.headers.get("Referrer-Policy") !== "no-referrer") response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set("Permissions-Policy", "camera=(), microphone=(self), geolocation=()");
  if (process.env.NODE_ENV === "production") {
    response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
  }
  return response;
}

/*
 * 없는 공개 홈페이지(/launch/없는-주소) — 페이지가 notFound() 를 불러도 맨 위 로딩 화면(app/loading.tsx)이 먼저 흘러 나가
 * 응답이 200 으로 굳었다(모바일 점검 r37). 검색·공유 미리보기가 빈 페이지를 살아 있는 주소로 믿는다.
 * 여기서 공개된 주소인지 한 번만 가볍게 묻고, 없으면 같은 화면(launch/[slug]/not-found)을 404 로 돌려준다.
 * DB 를 못 물으면(설정 없음·시간 초과·오류) 막지 않고 그대로 보낸다 — 있는 홈페이지를 404 로 만들지 않는다.
 */
/* app/launch/[slug]/not-found.tsx 와 같은 말·모양 — 손님이 보는 화면이라 오늘창업 로고·'내 사업' 단추는 없다 */
const LAUNCH_MISSING_HTML = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>이 홈페이지는 지금 볼 수 없어요</title><style>
body{margin:0;font-family:Pretendard,"Apple SD Gothic Neo",system-ui,sans-serif;background:#f6f8fb;color:#191f28}
main{min-height:100vh;display:grid;place-content:center;padding:24px 16px;box-sizing:border-box}
section{width:min(440px,100%);box-sizing:border-box;padding:40px 28px;border:1px solid #e3e9f1;border-radius:16px;background:#fff;text-align:center}
h1{margin:0 0 8px;font-size:24px;line-height:1.4;word-break:keep-all;text-wrap:balance}
p{margin:0;color:#4e5968;font-size:15px;line-height:1.7;word-break:keep-all;text-wrap:pretty}
@media (max-width:640px){main{min-height:100svh;padding:24px 20px;background:#fff}section{padding:0;border:0}h1{font-size:22px}}
</style></head><body><main><section><h1>이 홈페이지는 지금 볼 수 없어요</h1><p>주소가 바뀌었거나 사장님이 잠시 닫아 두었을 수 있어요. 주소를 다시 확인하거나 가게에 직접 물어봐 주세요.</p></section></main></body></html>`;
const LAUNCH_PATH = /^\/launch\/([^/]+)\/?$/;
async function launchSlugMissing(rawSlug: string): Promise<boolean> {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key || process.env.PERSISTENCE_MODE?.trim() === "demo-memory") return false;
  let slug: string;
  try { slug = decodeURIComponent(rawSlug); } catch { return true; }
  try {
    const query = `${url}/rest/v1/landing_sites?select=id&status=eq.published&published_slug=eq.${encodeURIComponent(slug)}&limit=1`;
    const res = await fetch(query, { headers: { apikey: key, Authorization: `Bearer ${key}` }, cache: "no-store", signal: AbortSignal.timeout(2500) });
    if (!res.ok) return false;
    const rows = await res.json() as unknown;
    return Array.isArray(rows) && rows.length === 0;
  } catch {
    return false;
  }
}

/*
 * 로그인 갱신은 화면을 그리기 전에 여기서(lib/auth/session-cookies.ts 의 규칙 · 시험 scripts/auth-session-survives.test.ts).
 * 액세스가 만료(또는 곧 만료)되고 갱신 쿠키가 있으면 로그인 서버에서 새 토큰을 받아 ① 이 요청의 쿠키를 바꿔 화면 · API 가 새 토큰을 보고
 * ② 응답에 새 쿠키(수명 30일)를 싣는다. 서버 컴포넌트는 쿠키를 쓸 수 없어, 거기서 갱신하면 갱신 토큰만 소모하고 로그아웃됐다(2026-12-07 앱 강제 종료 뒤 로그아웃).
 */
async function freshenLogin(request: NextRequest): Promise<CookieWrite[] | null> {
  if (syntheticPreviewEnabled()) return null;
  const url = process.env.SUPABASE_URL?.trim();
  const apikey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !apikey) return null;
  const fresh = await freshenSession(
    { access: request.cookies.get(SESSION_ACCESS_COOKIE)?.value, refresh: request.cookies.get(SESSION_REFRESH_COOKIE)?.value },
    { url, apikey, secondFactorApplies: (email) => accountProtectionEnabled() && isEditorPreviewAccount(email) },
  );
  if (!fresh) return null;
  // 같은 요청의 쿠키를 바꾼다 — 아래 판단(로그인 여부)과 화면 · API 가 새 값을 본다
  for (const cookie of fresh.writes) {
    if (cookie.maxAge > 0) request.cookies.set(cookie.name, cookie.value);
    else request.cookies.delete(cookie.name);
  }
  return fresh.writes;
}

// Edge middleware. Cloudflare(OpenNext)는 Edge 미들웨어만 지원하므로 Next 16의
// Node 전용 proxy.ts 대신 이 파일을 사용한다. 세션 검증은 Web Crypto 기반이라 Edge에서 동작한다.
export async function middleware(request: NextRequest) {
  const writes = await freshenLogin(request);
  const response = await route(request, Boolean(writes));
  for (const cookie of writes ?? []) response.cookies.set(cookie);
  return withSecurityHeaders(signLinkHeaders(request.nextUrl.pathname, response));
}

async function route(request: NextRequest, cookiesChanged: boolean): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  // 오픈 범위 밖(개발용 화면·덜 만든 기능·옛 기능)은 운영에서 없는 주소로 답한다(lib/launch-scope.ts)
  const closed = closedForLaunch(pathname) ?? adminClosedOnHost(pathname, request.headers.get("host") ?? request.nextUrl.hostname);
  if (closed === "api") {
    const gone = NextResponse.json({ error: { code: "NOT_FOUND", message: "없는 주소입니다." } }, { status: 404 });
    gone.headers.set("Cache-Control", "no-store");
    return withSecurityHeaders(gone);
  }
  if (closed === "page") return withSecurityHeaders(NextResponse.rewrite(new URL("/__closed", request.url), { status: 404 }));
  // 내 설정 아래 없는 주소 · 스위치로 꺼 둔 화면 — 화면의 notFound() 는 loading.tsx 뒤라 200 이 나가서, 그리기 전에 여기서 404(lib/prefs/off-screens.ts)
  if (closedMyScreen(pathname)) return withSecurityHeaders(NextResponse.rewrite(new URL("/__closed", request.url), { status: 404 }));

  const launch = LAUNCH_PATH.exec(pathname);
  if (launch && await launchSlugMissing(launch[1])) {
    /* 페이지로 다시 보내면(rewrite) 또 로딩 화면이 먼저 나가 200 이 된다 — 같은 문구의 작은 화면을 여기서 바로 404 로 */
    const missing = new NextResponse(LAUNCH_MISSING_HTML, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
    return withSecurityHeaders(missing);
  }

  /* 뺀 예시의 옛 주소(공유 링크 · 즐겨찾기)는 같은 가게의 남은 예시로 — 예시는 화면에만 있어 없는 id 면 빈 화면이 된다(lib/plan-builder/sample-id) */
  if (!pathname.startsWith("/api/") && request.nextUrl.searchParams.has("planId")) {
    const sample = retiredSampleHref(`${pathname}${request.nextUrl.search}`);
    if (sample) return withSecurityHeaders(NextResponse.redirect(new URL(sample, request.url)));
  }

  /*
   * 웹은 앱으로만(WEB_APP_ONLY · 기본 꺼짐) — 웹 브라우저로 대화 · 작업실 · 로그인 화면에 오면 첫 화면(앱 내려받기)으로. 표와 이유: lib/landing/app-download.ts.
   * 앱 안(OneulstartApp) · 관리자 로그인 · 결제 · 환불 · 약관 · 계정 삭제 · 산 계획서 · API 는 막지 않는다(scripts/web-app-only.test.ts).
   */
  if (webAppOnlyEnabled() && !pathname.startsWith("/api/")) {
    const admin = await verifyAdminSessionToken(request.cookies.get(adminCookieName(resolveScope("support")))?.value, resolveScope("support")).catch(() => false);
    if (webAppOnlyBlocks({ pathname, search: request.nextUrl.search, userAgent: request.headers.get("user-agent"), admin })) {
      return withSecurityHeaders(NextResponse.redirect(new URL("/", request.url)));
    }
  }

  /*
   * 예전 화면 주소(대화 · 계획서 · 홈페이지 · 사업 관리의 시작하기/유지보수)는 서버에서 바로 작업실로 보낸다.
   * 화면(StudioRedirect)에서 보내면 예전 머리줄이 잠깐 보였다가 작업실로 바뀌었다(2026-11-08 사장님). 판단은 화면과 같은 studioRedirectHref.
   * #해시는 서버가 모른다 — 브라우저가 이동 뒤에도 붙여 둔다. 화면 쪽 StudioRedirect 는 그대로 남겨 둔다(안전망).
   */
  // 웹은 앱으로만이면 웹에서 연 산 계획서(/plan/document?planId=…)는 작업실(웹에서 막힘)로 보내지 않고 그 화면 그대로 연다.
  // 화면 쪽 안전망(StudioRedirect)도 건너뛰게 예전 화면 표시(?classic=1)를 한 번 붙여 준다
  const webKeepsDocument = webAppOnlyEnabled() && pathname === "/plan/document" && !isAppRequest(request.headers.get("user-agent"));
  if (webKeepsDocument && STUDIO_REDIRECT && studioRedirectHref(`${pathname}${request.nextUrl.search}`, request.nextUrl.origin)) {
    const classic = new URL(request.url);
    classic.searchParams.set("classic", "1");
    return withSecurityHeaders(NextResponse.redirect(classic));
  }
  if (STUDIO_REDIRECT && !pathname.startsWith("/api/") && !webKeepsDocument) {
    const target = studioRedirectHref(`${pathname}${request.nextUrl.search}`, request.nextUrl.origin);
    if (target) return withSecurityHeaders(NextResponse.redirect(new URL(target, request.url)));
  }

  /*
   * 아이폰·안드로이드 앱(mobile/)에서 로그인한 사람이 앱을 열면 홍보용 첫 화면 대신 '내 사업'으로 바로 보낸다
   * (대표 요청 2026-10-14: 로그인했는데 홈 화면이 떠서 버그처럼 보였다). 화면에서 확인하면 첫 화면이 잠깐 보였다 바뀌므로 여기서 보낸다.
   * 로그인 여부는 갱신 쿠키(lib/identity-tokens.ts AUTH_REFRESH_COOKIE — 그 파일은 node:crypto 를 써서 여기서 못 불러온다)가 있는지로만 본다.
   * 쿠키가 낡았으면 내 사업 화면이 로그인 안내를 보여 준다.
   * 웹도 같다 — 로그인한 사람은 첫 화면(home-page.tsx)이 내 사업으로 보내는데, 화면에서 보내면 소개 화면이 잠깐 보였다(2026-11-08 전수조사).
   * 어드민 홈 문구 미리보기(?copyEdit=1)만 그대로 둔다.
   */
  /*
   * 앱 안 · 로그인 전 첫 화면(2026-12-06 사장님: 시뮬레이터 앱이 웹과 다른 옛 사업 첫 화면) — / · /plan 을 그리기 전에 새 대화의 로그인 안내(/plan/talk)로.
   * 규칙은 lib/talk/entry.ts appSignedOutHome 한 함수(웹 · 로그인 · 대화 꺼짐 · 다른 주소는 그대로). 로그인 여부는 쿠키가 있는지만(lib/talk/app-home.ts — 위 venture_refresh 와 같은 방식).
   * 쿠키가 낡았으면 여기서는 로그인으로 보고 지나간다 — /plan 화면(app/plan/PlanHome.tsx)이 같은 규칙으로 보낸다. 시험: scripts/app-first-screen.test.ts
   */
  const appHome = appSignedOutHome({ inApp: isAppRequest(request.headers.get("user-agent")), signedIn: signedInByCookies(request.cookies), talkOn: talkEnabled(), pathname });
  if (appHome) return withSecurityHeaders(NextResponse.redirect(new URL(appHome, request.url)));

  /*
   * 로그인한 사람의 첫 화면을 한 걸음에(lib/talk/entry.ts signedInFirstScreen) — 대화가 로그인한 누구에게나 열려 있으면 / · /plan 을 그리기 전에 바로 /plan/talk 로.
   * 예전 길(/ → /plan → 빈 화면에서 로그인 · 대화 상태를 묻고 → /plan/talk)은 배포 직후 식은 서버에서 앱이 약 20초 빈 회색 화면을 보였다(2026-12-06). 시험: scripts/first-screen-one-hop.test.ts
   */
  const signedInHome = signedInFirstScreen({ signedIn: signedInByCookies(request.cookies), openToEveryone: talkOpenToEveryone(), pathname, search: request.nextUrl.search });
  if (signedInHome && pathname !== "/") return withSecurityHeaders(NextResponse.redirect(new URL(signedInHome, request.url)));

  // 웹은 앱으로만이 켜져 있으면 웹 브라우저는 /plan 으로 보내지 않는다(막힌 /plan → / → /plan 으로 맴돈다). 앱 안은 그대로 내 사업으로.
  const webStaysHome = webAppOnlyEnabled() && !isAppRequest(request.headers.get("user-agent"));
  if (pathname === "/" && !webStaysHome && request.cookies.has("venture_refresh") && request.nextUrl.searchParams.get("copyEdit") !== "1") {
    return withSecurityHeaders(NextResponse.redirect(new URL(signedInHome ?? "/plan", request.url)));
  }

  /*
   * AI 국외 이전 동의는 가입 · 로그인 단계에서(2026-12-06 사장님: "하단 팝업 형태로 왜 뜨냐") — 대화 화면(lib/consent/ai-routes.ts 의 표)에 들어오는
   * 로그인한 계정이 이 기기에 동의 쿠키가 없으면, 화면 대신 동의 확인 길로 보낸다(기록이 있으면 쿠키를 다시 만들어 돌아오고, 없으면 한 화면짜리 동의 단계).
   * 앱(OneulstartApp) · 웹이 같은 길이다. 이 판단은 보내기만 한다 — AI 길의 문은 아래 그대로(lib/consent/ai-consent-step.ts).
   */
  if (!pathname.startsWith("/api/")) {
    const step = await aiConsentStepRedirect({ pathname, search: request.nextUrl.search, method: request.method, cookie: (name) => request.cookies.get(name)?.value });
    if (step) {
      const toStep = NextResponse.redirect(new URL(step, request.url));
      toStep.headers.set("Cache-Control", "private, no-store, max-age=0");
      return withSecurityHeaders(toStep);
    }
  }

  // Default-deny gate for the admin API surface. Even if a new /api/admin/* route
  // forgets its own hasAdminSession() check, unauthenticated access is refused here.
  const isAdminApi = pathname.startsWith("/api/admin/");
  const isExempt = ADMIN_AUTH_EXEMPT.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  if (isAdminApi && !isExempt) {
    // Payments endpoints require the payments scope (its own credential when configured,
    // otherwise the shared support session); every other admin route uses the support scope.
    const scope = resolveScope(pathname.startsWith("/api/admin/payments/") ? "payments" : "support");
    const token = request.cookies.get(adminCookieName(scope))?.value;
    if (!(await verifyAdminSessionToken(token, scope))) {
      const denied = NextResponse.json(
        { error: { code: "ADMIN_AUTH_REQUIRED", message: "관리자 로그인이 필요합니다." } },
        { status: 401 },
      );
      denied.headers.set("Cache-Control", "private, no-store, max-age=0");
      return withSecurityHeaders(denied);
    }
  }

  /*
   * AI 국외 이전 동의 문(2026-12-04) — AI 를 부르는 길(lib/consent/ai-routes.ts 의 표)은 동의 기록(서명 쿠키)이 없으면 여기서 끝난다.
   * 라우트까지 가지 않으니 AI 호출이 0 이다. 화면을 건너뛰고 API 를 직접 불러도 같다. 운영자 계정도 같다.
   */
  if (pathname.startsWith("/api/") && await aiConsentBlocks({ pathname, method: request.method, cookie: (name) => request.cookies.get(name)?.value })) {
    const needed = NextResponse.json({ code: AI_CONSENT_REQUIRED_CODE, message: AI_CONSENT_MESSAGES.required, error: { code: AI_CONSENT_REQUIRED_CODE, message: AI_CONSENT_MESSAGES.required } }, { status: 403 });
    needed.headers.set("Cache-Control", "private, no-store, max-age=0");
    return withSecurityHeaders(needed);
  }

  // 갱신했으면 바뀐 쿠키를 화면 · API 로 넘긴다(넘기지 않으면 화면은 옛 쿠키를 본다)
  return withSecurityHeaders(cookiesChanged ? NextResponse.next({ request: { headers: request.headers } }) : NextResponse.next());
}

export const config = {
  // Run on everything except Next.js internals and static assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|fonts/|icon.svg|robots.txt|sitemap.xml).*)"],
};
