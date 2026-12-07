/*
 * 로그인 쿠키(액세스 · 갱신)를 쓰는 곳은 이 파일 하나 — 미들웨어(Edge)와 서버(lib/account-auth.ts)가 같이 쓴다.
 * node 전용 모듈(node:crypto · next/headers)을 가져오지 않는다(미들웨어가 부른다). 쿠키 이름은 lib/identity-tokens.ts 와 같은 값(시험이 본다).
 *
 * 2026-12-07 운영(아이폰 앱): 로그인하고 약 2시간 뒤 앱을 강제 종료했다가 다시 여니 로그아웃('시작하기' 첫 화면).
 * 원인 — 액세스 토큰(약 1시간)이 지난 뒤 첫 화면(/plan/talk, 서버 컴포넌트)이 getAuthenticatedUser 로 갱신을 했는데,
 *   ① 로그인 서버는 갱신할 때 갱신 토큰을 바꾼다(옛 것은 약 10초 뒤 못 쓴다) ② 서버 컴포넌트는 쿠키를 쓸 수 없어(Next: "Cookies can only be modified in a Server Action or Route Handler")
 *   새 토큰을 저장하지 못한 채 오류 → 로그인 안 된 것으로 그렸다. 옛 갱신 토큰은 이미 소모돼 다음에도 갱신이 실패했다.
 *   홈 단추로 나갔다 오면 화면을 다시 그리지 않아(쿠키를 쓸 수 있는 API 길만 돈다) 유지됐다.
 * 일반 규칙(시험 scripts/auth-session-survives.test.ts):
 *   1) 로그인 쿠키는 모두 수명이 있다 — 브라우저 · 앱을 닫으면 사라지는 세션 쿠키로 두지 않는다
 *   2) 액세스가 만료(또는 곧 만료)되고 갱신 토큰이 있으면, 화면을 그리기 전에 쿠키를 쓸 수 있는 곳(미들웨어)에서 갱신하고
 *      새 쿠키를 응답에 싣고 같은 요청의 쿠키도 바꿔 화면이 새 토큰을 본다
 *   3) 쿠키를 쓸 수 없는 곳(서버 컴포넌트)에서는 갱신 토큰을 소모하지 않는다
 * 쿠키 속성(httpOnly · secure · sameSite=lax · path=/)은 예전 그대로다.
 */
export const SESSION_ACCESS_COOKIE = "venture_access";
export const SESSION_REFRESH_COOKIE = "venture_refresh";
/** 2단계 인증 '코드 대기' 쿠키 — lib/account-protection.ts PENDING_COOKIE 와 같은 값 */
const PENDING_COOKIE = "venture_second_factor";
const PENDING_SECONDS = 10 * 60;

/** 로그인 쿠키 수명 — 갱신할 때마다 다시 이만큼 늘어난다 */
export const SESSION_DAYS = 30;
export const SESSION_MAX_AGE = 60 * 60 * 24 * SESSION_DAYS;
/** 액세스가 이만큼 안에 끝나면 미리 갱신한다 — 화면을 그리는 도중에 만료돼 서버 컴포넌트가 갱신하려 들지 않게 */
export const REFRESH_AHEAD_SECONDS = 5 * 60;

export type CookieWrite = {
  name: string;
  value: string;
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/";
  /** 0 이면 지우기 */
  maxAge: number;
};

const secureCookies = (env: Record<string, string | undefined> = process.env) => env.NODE_ENV === "production";
const write = (name: string, value: string, maxAge: number): CookieWrite => ({ name, value, httpOnly: true, secure: secureCookies(), sameSite: "lax", path: "/", maxAge });

/** 로그인 쿠키 두 개 — 늘 수명(SESSION_MAX_AGE)이 있다 */
export function sessionCookieWrites(session: { access_token: string; refresh_token: string }): CookieWrite[] {
  return [write(SESSION_ACCESS_COOKIE, session.access_token, SESSION_MAX_AGE), write(SESSION_REFRESH_COOKIE, session.refresh_token, SESSION_MAX_AGE)];
}

/** 로그아웃 — 로그인 쿠키 두 개를 지운다 */
export function sessionClearWrites(): CookieWrite[] {
  return [write(SESSION_ACCESS_COOKIE, "", 0), write(SESSION_REFRESH_COOKIE, "", 0)];
}

/** 2단계 인증 코드 대기 — 로그인 쿠키 대신 10분짜리 대기 쿠키만(lib/account-auth.ts setAccountSession 과 같은 모양) */
export function pendingSecondFactorWrites(session: { access_token: string; refresh_token: string }): CookieWrite[] {
  return [write(PENDING_COOKIE, JSON.stringify({ a: session.access_token, r: session.refresh_token, m: 1 }), PENDING_SECONDS), ...sessionClearWrites()];
}

function base64UrlJson(part: string): Record<string, unknown> | null {
  try {
    const padded = part.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((part.length + 3) % 4);
    const binary = atob(padded);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

/** 액세스 토큰의 만료(초) · aal — 서명은 보지 않는다(만료 판단에만 쓴다 · 로그인 확인은 서버가 로그인 서버에 묻는다) */
export function accessClaims(token: string | null | undefined): { exp: number | null; aal: string | null } {
  const part = token?.split(".")[1];
  const json = part ? base64UrlJson(part) : null;
  return { exp: typeof json?.exp === "number" ? json.exp : null, aal: typeof json?.aal === "string" ? json.aal : null };
}

/** 지금 갱신해야 하는가 — 갱신 토큰이 있고, 액세스가 없거나 · 읽을 수 없거나 · 곧(REFRESH_AHEAD_SECONDS 안에) 끝난다 */
export function accessNeedsRefresh(input: { access?: string | null; refresh?: string | null; nowSeconds: number }): boolean {
  if (!input.refresh) return false;
  const { exp } = accessClaims(input.access);
  return exp === null || exp - REFRESH_AHEAD_SECONDS <= input.nowSeconds;
}

type RefreshedUser = { email?: unknown; factors?: unknown };
type Refreshed = { access_token: string; refresh_token: string; user: RefreshedUser | null };

/** 갱신 토큰을 실제로 거절한 응답 — 이것만 로그인 쿠키를 지운다. 429 · 408 · 그 밖의 4xx 는 5xx 처럼 쿠키 그대로 */
export const REFRESH_REJECTED_STATUSES: ReadonlySet<number> = new Set([400, 401, 403]);

export type FreshenDeps = {
  url: string;
  apikey: string;
  fetch?: typeof fetch;
  nowSeconds?: number;
  /** 계정 보호(2단계 인증) 스위치가 켜져 있고 이 이메일이 그 대상인가 — 켜 둔 계정의 aal1 세션은 로그인 쿠키 대신 코드 대기로 */
  secondFactorApplies?: (email: string | null) => boolean;
};

/**
 * 미들웨어의 갱신 — 쓸 쿠키 목록(없으면 null = 손대지 않는다).
 *   갱신이 필요 없음 · 로그인 서버에 닿지 못함(시간 초과 · 5xx) · 잠깐 막힘(429 요청 너무 많음 · 408 시간 초과) · 그 밖의 4xx → null(쿠키 그대로 — 일시 장애로 로그아웃시키지 않는다)
 *   로그인 서버가 갱신 토큰을 실제로 거절(400 · 401 · 403 — REFRESH_REJECTED_STATUSES) → 로그인 쿠키 지우기(다음 화면이 로그인 안내를 바로 그린다)
 *   성공 → 새 로그인 쿠키(수명 있음). 2단계 인증을 켠 계정의 aal1 세션이면 코드 대기 쿠키
 */
export async function freshenSession(cookies: { access?: string | null; refresh?: string | null }, deps: FreshenDeps): Promise<{ writes: CookieWrite[]; outcome: "refreshed" | "second_factor" | "rejected" } | null> {
  const now = deps.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!accessNeedsRefresh({ ...cookies, nowSeconds: now }) || !cookies.refresh) return null;
  let response: Response;
  try {
    response = await (deps.fetch ?? fetch)(`${deps.url.replace(/\/$/, "")}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { apikey: deps.apikey, "content-type": "application/json" },
      body: JSON.stringify({ refresh_token: cookies.refresh }),
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    return null;
  }
  if (REFRESH_REJECTED_STATUSES.has(response.status)) {
    console.warn("[auth] middleware_refresh_rejected", JSON.stringify({ status: response.status }));
    return { writes: sessionClearWrites(), outcome: "rejected" };
  }
  if (!response.ok) return null;
  const body = await response.json().catch(() => null) as Partial<Refreshed> | null;
  if (typeof body?.access_token !== "string" || typeof body.refresh_token !== "string") return null;
  const session = { access_token: body.access_token, refresh_token: body.refresh_token };
  const user = (body.user ?? null) as RefreshedUser | null;
  const email = typeof user?.email === "string" ? user.email : null;
  const factors = Array.isArray(user?.factors) ? user!.factors as { factor_type?: unknown; status?: unknown }[] : [];
  const verifiedFactor = factors.some((factor) => factor?.factor_type === "totp" && factor?.status === "verified");
  if (verifiedFactor && accessClaims(session.access_token).aal !== "aal2" && deps.secondFactorApplies?.(email)) {
    return { writes: pendingSecondFactorWrites(session), outcome: "second_factor" };
  }
  return { writes: sessionCookieWrites(session), outcome: "refreshed" };
}
