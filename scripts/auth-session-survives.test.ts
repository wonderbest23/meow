import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { NextRequest } from "next/server";
import { AUTH_ACCESS_COOKIE, AUTH_REFRESH_COOKIE } from "../lib/identity-tokens";
import { PENDING_COOKIE } from "../lib/account-protection";
import {
  accessNeedsRefresh,
  freshenSession,
  REFRESH_AHEAD_SECONDS,
  SESSION_ACCESS_COOKIE,
  SESSION_MAX_AGE,
  SESSION_REFRESH_COOKIE,
  sessionCookieWrites,
  type CookieWrite,
} from "../lib/auth/session-cookies";

/*
 * 로그인은 앱을 강제 종료하고 다시 열어도 남는다 — 2026-12-07 운영(아이폰 앱): 로그인 약 2시간 뒤 앱을 강제 종료 → 다시 여니 '시작하기'(로그아웃).
 * 원인(lib/auth/session-cookies.ts 머리말): 액세스(약 1시간)가 지난 뒤 첫 화면(서버 컴포넌트)이 갱신했는데, 서버 컴포넌트는 쿠키를 못 써
 * 로그인 서버가 바꾼 새 갱신 토큰을 저장하지 못하고 옛 것만 소모했다.
 * 일반 규칙:
 *   1) 로그인 쿠키(액세스 · 갱신)는 모두 수명이 있다 — 세션 쿠키 금지. 쿠키를 쓰는 곳은 한 함수(sessionCookieWrites)뿐이고 속성(httpOnly · secure · lax)은 그대로
 *   2) 액세스가 만료(또는 곧 만료)되고 갱신 토큰이 살아 있으면 미들웨어가 그리기 전에 갱신한다 — 첫 화면이 로그인 안내로 떨어지지 않고, 같은 요청의 화면이 새 토큰을 본다
 *   3) 로그인 서버에 닿지 못하거나 잠깐 막히면(5xx · 429 · 408) 쿠키를 그대로 둔다(일시 장애로 로그아웃시키지 않는다) · 갱신 토큰 거절(400 · 401 · 403)만 지운다
 *   4) 쿠키를 쓸 수 없는 곳(서버 컴포넌트)에서는 갱신 토큰을 소모하지 않는다
 *   5) 2단계 인증을 켠 계정의 aal1 세션은 미들웨어 갱신에서도 코드 대기로(느슨해지지 않는다)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const uncomment = (source: string) => source.replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "");

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(new URL(dir, ROOT))) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = `${dir}/${name}`;
    if (statSync(new URL(path, ROOT)).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx|mts)$/.test(name)) out.push(path);
  }
  return out;
}

const b64 = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
const jwt = (claims: object) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}.sig`;
const NOW = 1_800_000_000;
const EXPIRED = jwt({ exp: NOW - 3600, aal: "aal1", session_id: "11111111-2222-3333-4444-555555555555" });
const VALID = jwt({ exp: NOW + 3000, aal: "aal1" });
const NEW_ACCESS = jwt({ exp: NOW + 3600, aal: "aal1" });

type Call = { url: string; body: string };
function fakeAuthServer(reply: () => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({ url: String(input), body: String(init?.body ?? "") });
    return reply();
  }) as typeof fetch;
  return { calls, fetcher };
}
const ok = (user: object = { email: "someone@example.com", factors: [] }, access = NEW_ACCESS) =>
  new Response(JSON.stringify({ access_token: access, refresh_token: "refresh-2", user }), { status: 200, headers: { "content-type": "application/json" } });
const deps = (fetcher: typeof fetch, extra: Partial<Parameters<typeof freshenSession>[1]> = {}) => ({ url: "https://auth.example.test", apikey: "k", fetch: fetcher, nowSeconds: NOW, ...extra });

const loginCookie = (write: CookieWrite) => write.name === SESSION_ACCESS_COOKIE || write.name === SESSION_REFRESH_COOKIE;
function assertLasting(writes: CookieWrite[]) {
  for (const cookie of writes.filter(loginCookie)) {
    if (cookie.value === "") continue;
    assert.ok(cookie.maxAge > 0, `${cookie.name} 에 수명이 없다(세션 쿠키)`);
    assert.equal(cookie.maxAge, SESSION_MAX_AGE, `${cookie.name} 수명`);
    assert.equal(cookie.httpOnly, true, `${cookie.name} httpOnly`);
    assert.equal(cookie.sameSite, "lax", `${cookie.name} sameSite`);
    assert.equal(cookie.path, "/", `${cookie.name} path`);
  }
}

async function main() {
  await rule("0) 쿠키 이름이 한 값 — 미들웨어용 모듈 · lib/identity-tokens.ts · 2단계 대기 쿠키", () => {
    assert.equal(SESSION_ACCESS_COOKIE, AUTH_ACCESS_COOKIE);
    assert.equal(SESSION_REFRESH_COOKIE, AUTH_REFRESH_COOKIE);
    assert.match(read("lib/auth/session-cookies.ts"), new RegExp(`PENDING_COOKIE = "${PENDING_COOKIE}"`));
  });

  await rule("1) 로그인 쿠키는 모두 수명이 있다 — 쓰는 곳은 sessionCookieWrites 하나, 속성은 httpOnly · lax · /", () => {
    const writes = sessionCookieWrites({ access_token: "a", refresh_token: "r" });
    assert.deepEqual(writes.map((cookie) => cookie.name).sort(), [SESSION_ACCESS_COOKIE, SESSION_REFRESH_COOKIE].sort());
    assertLasting(writes);
    // 다른 파일이 로그인 쿠키를 직접 쓰면(수명 없이 쓸 수 있다) 실패 — 지우기(delete)만 허용
    const setter = /\.set\(\s*(AUTH_ACCESS_COOKIE|AUTH_REFRESH_COOKIE|SESSION_ACCESS_COOKIE|SESSION_REFRESH_COOKIE|["'`]venture_(access|refresh)["'`])/;
    const offenders = ["app", "lib", "components"].flatMap((dir) => walk(dir)).concat("middleware.ts")
      .filter((path) => path !== "lib/auth/session-cookies.ts" && setter.test(uncomment(read(path))));
    assert.deepEqual(offenders, [], "로그인 쿠키를 직접 쓰는 파일");
    const auth = uncomment(read("lib/account-auth.ts"));
    assert.match(auth, /sessionCookieWrites\(session\)/, "setAccountSession 이 sessionCookieWrites 로 쓴다");
    assert.doesNotMatch(auth, /remember \? \{ maxAge/, "유지 여부로 수명을 빼는 길이 남아 있다");
  });

  await rule("2a) 갱신이 필요한 때 — 갱신 토큰이 있고 액세스가 없음 · 만료 · 곧 만료 · 읽을 수 없음. 갱신 토큰이 없으면 하지 않는다", () => {
    assert.equal(accessNeedsRefresh({ access: EXPIRED, refresh: "r", nowSeconds: NOW }), true);
    assert.equal(accessNeedsRefresh({ access: undefined, refresh: "r", nowSeconds: NOW }), true);
    assert.equal(accessNeedsRefresh({ access: "garbage", refresh: "r", nowSeconds: NOW }), true);
    assert.equal(accessNeedsRefresh({ access: jwt({ exp: NOW + REFRESH_AHEAD_SECONDS - 1 }), refresh: "r", nowSeconds: NOW }), true, "곧 만료");
    assert.equal(accessNeedsRefresh({ access: VALID, refresh: "r", nowSeconds: NOW }), false);
    assert.equal(accessNeedsRefresh({ access: EXPIRED, refresh: undefined, nowSeconds: NOW }), false);
  });

  await rule("2b) 만료된 액세스 + 살아 있는 갱신 → 로그인 서버에 한 번 묻고 새 쿠키(수명 있음) · 살아 있는 액세스면 묻지 않는다", async () => {
    const server = fakeAuthServer(() => ok());
    const fresh = await freshenSession({ access: EXPIRED, refresh: "refresh-1" }, deps(server.fetcher));
    assert.equal(fresh?.outcome, "refreshed");
    assert.equal(server.calls.length, 1);
    assert.match(server.calls[0].url, /\/auth\/v1\/token\?grant_type=refresh_token$/);
    assert.equal(JSON.parse(server.calls[0].body).refresh_token, "refresh-1");
    assert.equal(fresh!.writes.find((cookie) => cookie.name === SESSION_ACCESS_COOKIE)?.value, NEW_ACCESS);
    assert.equal(fresh!.writes.find((cookie) => cookie.name === SESSION_REFRESH_COOKIE)?.value, "refresh-2");
    assertLasting(fresh!.writes);
    const idle = fakeAuthServer(() => ok());
    assert.equal(await freshenSession({ access: VALID, refresh: "refresh-1" }, deps(idle.fetcher)), null);
    assert.equal(idle.calls.length, 0, "살아 있는 액세스에 갱신을 불렀다");
  });

  await rule("3) 로그인 서버에 닿지 못하면(네트워크 · 5xx · 잠깐 막힘 429 · 408 · 그 밖의 4xx · 이상한 답) 쿠키 그대로 · 갱신 토큰을 거절하면(400 · 401 · 403) 지운다", async () => {
    for (const reply of [() => { throw new Error("network"); }, () => new Response("down", { status: 503 }), () => new Response("busy", { status: 429 }), () => new Response("slow", { status: 408 }), () => new Response("?", { status: 404 }), () => new Response("{}", { status: 200 })]) {
      const server = fakeAuthServer(reply as () => Response);
      assert.equal(await freshenSession({ access: EXPIRED, refresh: "r" }, deps(server.fetcher)), null);
    }
    for (const status of [400, 401, 403]) {
      const rejected = await freshenSession({ access: EXPIRED, refresh: "r" }, deps(fakeAuthServer(() => new Response("{}", { status })).fetcher));
      assert.equal(rejected?.outcome, "rejected", `${status} 은 거절`);
      assert.deepEqual(rejected!.writes.filter(loginCookie).map((cookie) => [cookie.name, cookie.maxAge]).sort(), [[SESSION_ACCESS_COOKIE, 0], [SESSION_REFRESH_COOKIE, 0]].sort());
    }
  });

  await rule("4) 쿠키를 쓸 수 없는 곳(서버 컴포넌트)에서는 갱신 토큰을 소모하지 않는다 — 갱신 전에 쓸 수 있는지 먼저 본다", () => {
    const auth = uncomment(read("lib/account-auth.ts"));
    const body = auth.slice(auth.indexOf("export async function getAuthenticatedUser"));
    const probe = body.indexOf("cookiesWritable(cookieStore)");
    const refresh = body.indexOf("refreshSession(");
    assert.ok(probe > 0 && refresh > probe, "getAuthenticatedUser 가 쓸 수 있는지 보기 전에 갱신한다");
    assert.match(auth, /function cookiesWritable[\s\S]*?try \{[\s\S]*?catch \{ return false; \}/, "쓸 수 있는지 보는 함수");
  });

  await rule("5) 2단계 인증을 켠 계정의 aal1 세션은 갱신해도 코드 대기로 — 로그인 쿠키를 넣지 않는다", async () => {
    const user = { email: "op@example.com", factors: [{ factor_type: "totp", status: "verified" }] };
    const applies = (email: string | null) => email === "op@example.com";
    const pending = await freshenSession({ access: EXPIRED, refresh: "r" }, deps(fakeAuthServer(() => ok(user)).fetcher, { secondFactorApplies: applies }));
    assert.equal(pending?.outcome, "second_factor");
    assert.ok(pending!.writes.some((cookie) => cookie.name === PENDING_COOKIE && cookie.maxAge > 0 && cookie.httpOnly));
    assert.ok(pending!.writes.filter(loginCookie).every((cookie) => cookie.maxAge === 0), "로그인 쿠키를 남겼다");
    const aal2 = await freshenSession({ access: EXPIRED, refresh: "r" }, deps(fakeAuthServer(() => ok(user, jwt({ exp: NOW + 3600, aal: "aal2" }))).fetcher, { secondFactorApplies: applies }));
    assert.equal(aal2?.outcome, "refreshed", "2단계를 마친 세션은 그대로 갱신");
  });

  await rule("2c) 미들웨어 — 앱을 다시 열 때(액세스 만료 · 갱신 살아 있음) 첫 화면이 로그인 안내로 떨어지지 않고, 응답에 새 쿠키(수명) · 화면에 새 토큰", async () => {
    const saved = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY, talk: process.env.TALK_ENABLED, fetch: globalThis.fetch, now: Date.now };
    process.env.SUPABASE_URL = "https://auth.example.test";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
    process.env.TALK_ENABLED = "1";
    // 만료는 지금 시각 기준
    const now = Math.floor(Date.now() / 1000);
    const expired = jwt({ exp: now - 3600, aal: "aal1" });
    const renewed = jwt({ exp: now + 3600, aal: "aal1" });
    const calls: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      calls.push(String(input));
      if (String(input).includes("/auth/v1/token")) return ok({ email: "someone@example.com", factors: [] }, renewed);
      return new Response("[]", { status: 200 });
    }) as typeof fetch;
    try {
      const { middleware } = await import("../middleware");
      const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 OneulstartApp";
      const open = (path: string, cookie: string) => middleware(new NextRequest(new URL(path, "https://oneulstart.com"), { headers: new Headers({ "user-agent": UA, host: "oneulstart.com", cookie }) }));
      // 앱이 처음 여는 주소 / — 307 로 대화로 가면서 새 쿠키를 싣는다
      const home = await open("/", `${AUTH_ACCESS_COOKIE}=${expired}; ${AUTH_REFRESH_COOKIE}=refresh-1`);
      assert.equal(home.headers.get("location") ? new URL(home.headers.get("location")!).pathname : null, "/plan/talk");
      const setCookie = home.headers.getSetCookie().join("\n");
      assert.match(setCookie, new RegExp(`${AUTH_ACCESS_COOKIE}=${renewed.replace(/[.]/g, "\\.")};[^\\n]*Max-Age=${SESSION_MAX_AGE}`), "새 액세스 쿠키 · 수명");
      assert.match(setCookie, new RegExp(`${AUTH_REFRESH_COOKIE}=refresh-2;[^\\n]*Max-Age=${SESSION_MAX_AGE}`), "새 갱신 쿠키 · 수명");
      assert.match(setCookie, /HttpOnly/i);
      // 대화 화면 — 화면(서버 컴포넌트)에 넘기는 요청 쿠키가 새 토큰이다(옛 토큰으로 그리면 화면이 다시 갱신하려 든다)
      const talk = await open("/plan/talk", `${AUTH_ACCESS_COOKIE}=${expired}; ${AUTH_REFRESH_COOKIE}=refresh-1`);
      assert.ok(!talk.headers.get("location"), "대화 화면을 다른 곳으로 보냈다");
      const forwarded = talk.headers.get("x-middleware-request-cookie") ?? "";
      assert.ok(forwarded.includes(renewed), "화면에 넘긴 쿠키에 새 액세스가 없다");
      assert.ok(!forwarded.includes(expired), "화면에 옛 액세스를 넘겼다");
      // 살아 있는 액세스 — 로그인 서버를 부르지 않고 쿠키도 안 바꾼다
      const before = calls.filter((url) => url.includes("/auth/v1/token")).length;
      const live = await open("/plan/talk", `${AUTH_ACCESS_COOKIE}=${renewed}; ${AUTH_REFRESH_COOKIE}=refresh-2`);
      assert.equal(calls.filter((url) => url.includes("/auth/v1/token")).length, before, "살아 있는 액세스에 갱신을 불렀다");
      assert.ok(!live.headers.getSetCookie().some((line) => line.startsWith(`${AUTH_ACCESS_COOKIE}=`)));
    } finally {
      globalThis.fetch = saved.fetch;
      for (const [name, value] of [["SUPABASE_URL", saved.url], ["SUPABASE_SERVICE_ROLE_KEY", saved.key], ["TALK_ENABLED", saved.talk]] as const) {
        if (value === undefined) delete process.env[name]; else process.env[name] = value;
      }
    }
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nauth-session-survives: all rules ok");
}

void main();
