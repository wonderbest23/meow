import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { APP_UA_MARK } from "../lib/landing/app-download";
import { AI_LOGIN_LINE_COOKIE, AI_LOGIN_LINE_TO, loginLineCookie, loginLineShown } from "../lib/consent/login-line";
import { AI_CONSENT_VERSION } from "../lib/consent/ai-routes";
import { AI_CONSENT_WITHDRAWN, agreeConsent, consentStatus, memoryConsentStore, readAccountConsent, recordLoginConsent, rememberConsentRun, withdrawConsent } from "../lib/consent/ai-consent-service";
import { aiConsentTo } from "../lib/consent/ai-consent-text";
import { aiTransferNotice, createLegalDocument, defaultPlatformLegalSettings } from "../lib/platform-legal/domain";

/*
 * 규칙: 간편 로그인은 로그인 화면의 한 줄로 동의가 끝난다 — 로그인한 뒤에 같은 것을 묻는 화면을 또 띄우지 않는다.
 * 까닭: 2026-12-30 사장님 "챗 GPT는 저딴거 안하는데 왜 우리는 저렇게 해?" · "합치기" · "남플랫폼꺼 따라하면되지".
 *   ① 한 줄이 받는 회사 · 나라를 말하고 처리방침과 같다  ② 그 줄을 보고 누른 로그인만 기록한다(보여 준 문구 버전을 같이 보낸다)
 *   ③ 아이폰 앱은 그 줄 대신 동의 화면에서 한 번 묻는다(앱 심사 5.1.2 — 남의 회사 AI 로 보내기 전 분명한 허락)
 *   ④ 이미 있는 기록은 덮지 않는다 · 손님이 끈 동의는 로그인만으로 다시 켜지지 않는다
 *   ⑤ 카카오는 다녀오는 길이라 단추가 남긴 표시 하나로 잇는다 — 주소(링크 · QR · 주소창)로 온 로그인 · 이메일 링크에는 기록하지 않는다
 *   ⑥ 위 네 가지를 진짜 로그인 길에 가짜 로그인 서버를 붙여 돌려 본다
 */
const root = new URL("..", import.meta.url).pathname;
const read = (file: string) => readFileSync(`${root}/${file}`, "utf8");
const bare = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const ENV = { NODE_ENV: "production", AUTH_PROJECT_SECRET: "test-secret-for-consent-0123456789" } as Record<string, string | undefined>;
const now = new Date(Date.UTC(2026, 11, 30, 12)), later = new Date(Date.UTC(2027, 0, 2));

async function main() {
  // ① 한 줄 = 처리방침 자료
  const to = aiConsentTo(aiTransferNotice(defaultPlatformLegalSettings)), flat = (text: string) => text.replace(/\s/g, "");
  assert.equal(flat(AI_LOGIN_LINE_TO), flat(`(${to.to}, ${to.country})\u2060`), "로그인 줄의 받는 회사 · 나라가 처리방침과 다르다");
  // 처리방침 본문(국외 이전)의 업체 줄마다 다섯 항목이 다 있다 — 다른 문서로 넘기지 않는다. 우리가 보내는 AI 업체는 연락처까지 모두 그 안에
  const abroad = createLegalDocument("privacy", defaultPlatformLegalSettings).sections.find((one) => /국외 이전/.test(one.title))?.items ?? [], vendors = abroad.slice(0, -1);
  assert.ok(vendors.length >= 7 && /이전을 거부할 수/.test(abroad.at(-1) ?? ""), "국외 이전 절을 찾지 못했다");
  for (const line of vendors) for (const name of ["국가:", "항목:", "시기·방법:", "목적:", "보유:"]) assert.ok(line.includes(`/ ${name} `) && !/\/ (?:국가|항목|시기·방법|목적|보유): *(?:\/|$)/.test(line), `처리방침 국외 이전 — '${name}'이 없다: ${line.slice(0, 60)}`);
  for (const row of aiTransferNotice(defaultPlatformLegalSettings).rows) assert.ok(vendors.some((line) => [row.to, row.contact, row.country, row.items, row.purpose, row.retention].every((part) => line.includes(part))), `처리방침 본문에 ${row.to}의 다섯 항목이 없다`);
  const form = bare(read("components/account-auth-form.tsx"));
  assert.match(form, /SNS로 계속하면 <DocLink href="\/terms"/);
  assert.match(form, /<DocLink className=\{styles\.whole\} href="\/ai-notice#ai-transfer"[^>]*>AI 국외 이전<\/DocLink>\{AI_LOGIN_LINE_TO\}에 동의해요\./, "로그인 줄이 AI 국외 이전을 말하지 않거나, 링크가 두 줄로 쪼개진다");
  assert.match(read("components/account-auth-form.module.css"), /\.note \.whole \{ white-space: nowrap; \}/);

  // 누르면 동의가 되는 줄은 읽히는 색이다(흐린 회색으로 숨기지 않는다)
  assert.match(read("components/account-auth-form.module.css"), /\.root \.form \.note \{[^}]*color: var\(--app-muted\);/, "동의하는 줄이 흐리다");

  // ②③ 보여 준 줄이 있을 때만 — 버전이 다르거나 없으면 null · 아이폰 앱은 언제나 null
  const WEB = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/605", IOS = `${WEB} ${APP_UA_MARK}`, ANDROID = `Mozilla/5.0 (Linux; Android 16) ${APP_UA_MARK}`;
  assert.equal(loginLineShown(WEB, AI_CONSENT_VERSION), true, "아이폰의 웹 브라우저는 웹이다");
  assert.equal(loginLineShown(ANDROID, AI_CONSENT_VERSION), true);
  assert.equal(loginLineShown(IOS, AI_CONSENT_VERSION), false, "아이폰 앱에서 로그인만으로 동의가 기록된다");
  for (const wrong of [undefined, null, "", "2026-01-01", true]) assert.equal(loginLineShown(WEB, wrong), false, `${String(wrong)}: 줄을 보지 않은 로그인이 기록된다`);
  assert.match(form, /const loginLine = native !== "ios";/);
  assert.match(form, /\{loginLine \? </, "아이폰 앱에서도 같은 줄이 보인다");
  assert.match(form, /nativePlatform\(\) === "ios" \? \{\} : \{ aiConsentVersion: AI_CONSENT_VERSION \}/, "누를 때 보여 준 문구 버전을 보내지 않는다");
  for (const provider of ["google"]) assert.match(bare(read(`app/api/auth/${provider}/route.ts`)), /loginLineShown\(request\.headers\.get\("user-agent"\), input\.aiConsentVersion\)/, `${provider}: 줄을 보았는지 확인하지 않는다`);
  assert.doesNotMatch(bare(read("app/api/auth/apple/route.ts")), /aiConsentVersion|recordLoginConsent/, "애플 로그인(아이폰 앱)은 동의 화면에서 묻는다");
  const shared = bare(read("lib/id-token-sign-in.ts"));
  assert.match(shared, /if \(lineShown\) await recordLoginConsent\(/);
  assert.ok(shared.indexOf("result.error ||") < shared.indexOf("recordLoginConsent(accountConsentStore()"), "로그인이 되기 전에 기록한다");

  // ④ 기록 — 처음이면 남기고, 다음 로그인은 처음 때를 지키고, 끈 사람은 그대로 꺼져 있다
  {
    const store = memoryConsentStore();
    const login = async (id: string, at: Date) => recordLoginConsent(store, { id, saved: await store.read(id) }, at);
    assert.equal(await login("a", now), true);
    assert.deepEqual(await store.read("a"), { version: AI_CONSENT_VERSION, agreedAt: now.toISOString() });
    const first = await consentStatus({ subject: "u:a", userId: "a" }, undefined, store, ENV);
    assert.ok(first.status.agreed && first.setCookie, "로그인하면 묻는 화면 없이 대화가 열린다");
    assert.equal(await login("a", later), false);
    assert.equal((await store.read("a"))?.agreedAt, now.toISOString(), "처음 동의한 때를 덮었다");
    // 예전 문구로 동의한 계정 — 새 줄을 보고 눌렀으니 새 버전으로
    await store.write("old", { version: "2026-01-01", agreedAt: now.toISOString() });
    assert.equal(await login("old", later), true);
    // 끈 사람 — 로그인으로는 안 켜지고, 상태도 '동의 안 함', 작업 번호도 붙지 않는다. 직접 켜면 켜진다
    assert.equal((await withdrawConsent({ subject: "u:a", userId: "a" }, store, undefined, later)).accountCleared, true);
    assert.equal((await store.read("a"))?.version, AI_CONSENT_WITHDRAWN);
    assert.equal(await login("a", later), false, "내 설정에서 끈 동의가 로그인만으로 다시 켜졌다");
    await rememberConsentRun(store, "a", "run1");
    assert.deepEqual(await store.read("a"), { version: AI_CONSENT_WITHDRAWN, agreedAt: later.toISOString() });
    const off = await consentStatus({ subject: "u:a", userId: "a" }, undefined, store, ENV);
    assert.deepEqual([off.status.agreed, off.setCookie], [false, null]);
    assert.equal(readAccountConsent({ ai_transfer_consent: { version: AI_CONSENT_WITHDRAWN, agreedAt: later.toISOString() } })?.version, AI_CONSENT_WITHDRAWN);
    assert.equal((await agreeConsent({ subject: "u:a", userId: "a" }, AI_CONSENT_VERSION, store, later, ENV)).ok, true);
    assert.equal((await store.read("a"))?.version, AI_CONSENT_VERSION);
    assert.notEqual(AI_CONSENT_WITHDRAWN, AI_CONSENT_VERSION);
  }

  // ⑤ 카카오 — 단추를 누를 때만 표시(10분), 돌아와 로그인할 때 카카오 계정이면 기록하고 지운다. 주소(링크)로는 남지 않는다
  const kakao = bare(read("app/api/auth/kakao/route.ts")), session = bare(read("app/api/auth/session/route.ts"));
  assert.match(form, /const kakao = \(\) => \{\s*if \(nativePlatform\(\) !== "ios"\) document\.cookie = loginLineCookie\(window\.location\.protocol\);\s*leavePhoneFrame\(/, "단추가 표시를 남기지 않는다");
  assert.equal(form.split("loginLineCookie(").length, 2, "표시를 남기는 곳은 카카오 단추 하나"); assert.doesNotMatch(kakao, /login-line|LOGIN_LINE|cookies\.set/, "주소를 여는 것만으로 표시가 남는다");
  assert.equal(loginLineCookie("https:"), `${AI_LOGIN_LINE_COOKIE}=${AI_CONSENT_VERSION}; Path=/api/auth/session; Max-Age=600; SameSite=Lax; Secure`);
  assert.match(session, /user\.app_metadata\?\.provider === "kakao"/, "이메일 링크 로그인에도 기록한다");
  assert.match(session, /response\.cookies\.set\(AI_LOGIN_LINE_COOKIE, "", \{ path: AI_LOGIN_LINE_PATH, maxAge: 0 \}\)/, "쓴 표시를 지우지 않는다");
  // ⑥ 진짜 길을 돌린다 — 가짜 로그인 서버로 구글 · 카카오 · 이메일 링크를 끝까지. 글자가 아니라 계정에 무엇이 남는지 본다
  const run = await signIns();
  const OK = { version: AI_CONSENT_VERSION };
  assert.deepEqual(await run.google({ agent: WEB, version: AI_CONSENT_VERSION }), OK, "웹 구글 — 기록된다");
  assert.deepEqual(await run.google({ agent: ANDROID, version: AI_CONSENT_VERSION }), OK, "안드로이드 앱 구글 — 기록된다");
  assert.equal(await run.google({ agent: IOS, version: AI_CONSENT_VERSION }), null, "아이폰 앱 구글 — 기록되지 않는다(동의 화면에서)");
  assert.equal(await run.google({ agent: WEB }), null, "옛 화면(줄을 못 본 로그인) — 기록되지 않는다");
  assert.equal(await run.google({ agent: WEB, version: AI_CONSENT_VERSION, saved: { version: AI_CONSENT_WITHDRAWN, agreedAt: now.toISOString() } }), null, "끈 계정 — 다시 켜지지 않는다");
  assert.equal(await run.google({ agent: WEB, version: AI_CONSENT_VERSION, saved: { version: AI_CONSENT_VERSION, agreedAt: now.toISOString() } }), null, "이미 동의한 계정 — 덮지 않는다");
  assert.deepEqual(await run.kakao({ agent: WEB }), { saved: OK, left: false }, "웹 카카오 — 다녀와서 기록되고 표시는 지워진다");
  assert.deepEqual(await run.kakao({ agent: ANDROID }), { saved: OK, left: false }, "안드로이드 앱 카카오");
  assert.deepEqual(await run.kakao({ agent: IOS }), { saved: null, left: false }, "아이폰 앱 카카오 — 표시가 있어도 기록하지 않는다");
  assert.deepEqual(await run.kakao({ agent: WEB, pressed: false }), { saved: null, left: false }, "단추를 누르지 않고 주소로 온 카카오 로그인(링크 · QR · 주소창)");
  assert.deepEqual(await run.kakao({ agent: WEB, provider: "email" }), { saved: null, left: false }, "카카오를 누르고 이메일 링크로 돌아온 로그인 — 기록하지 않고 표시만 지운다");

  console.log("로그인 한 줄로 동의: 받는 회사 · 나라 = 처리방침 · 본 사람만 기록 · 아이폰 앱은 따로 한 번 · 끈 동의는 그대로 · 카카오는 다녀와서");
}
/** 가짜 로그인 서버 · 쿠키 통 — 로그인 길(app/api/auth/*)을 그대로 부르고, 계정 칸(app_metadata)에 쓴 값을 돌려준다 */
async function signIns() {
  const jar = new Map<string, string>(), require = createRequire(import.meta.url), Module = require("node:module") as { _load: (name: string, ...rest: unknown[]) => unknown };
  const box = { get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined), delete: (name: string) => { jar.delete(name); }, has: (name: string) => jar.has(name), getAll: () => [],
    set: (name: string | { name: string; value: string }, value?: string, options?: { maxAge?: number }) => { if (typeof name !== "string") jar.set(name.name, name.value); else if (options?.maxAge === 0) jar.delete(name); else jar.set(name, value ?? ""); } };
  const load = Module._load;
  Module._load = function (name: string, ...rest: unknown[]) { return name === "server-only" ? {} : name === "next/headers" ? { cookies: async () => box, headers: async () => new Headers() } : load.call(this, name, ...rest); };
  Object.assign(process.env, { SUPABASE_URL: "https://login.invalid", SUPABASE_SERVICE_ROLE_KEY: "k".repeat(40), AUTH_PROJECT_SECRET: ENV.AUTH_PROJECT_SECRET });
  const ID = "00000000-0000-4000-8000-000000000001", part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const token = `${part({ alg: "HS256", typ: "JWT" })}.${part({ sub: ID, exp: Math.floor(Date.now() / 1000) + 3600 })}.c2ln`;
  let account = { provider: "google", saved: null as unknown }, wrote: { version?: string } | null = null;
  const user = () => ({ id: ID, aud: "authenticated", email: "a@example.invalid", email_confirmed_at: now.toISOString(), created_at: now.toISOString(), user_metadata: {}, app_metadata: { provider: account.provider, ...(account.saved ? { ai_transfer_consent: account.saved } : {}) } });
  const real = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input)), json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    assert.equal(url.hostname, "login.invalid", `시험이 바깥으로 나갔다: ${url.hostname}`);
    if (url.pathname === "/auth/v1/token") return json({ access_token: token, refresh_token: "r", token_type: "bearer", expires_in: 3600, user: user() });
    if (url.pathname === "/auth/v1/user") return json(user());
    if (url.pathname === `/auth/v1/admin/users/${ID}` && init?.method === "PUT") { wrote = JSON.parse(String(init.body)).app_metadata.ai_transfer_consent; return json(user()); }
    return json([]);
  }) as typeof fetch;
  process.on("exit", () => { globalThis.fetch = real; });
  const google = require("../app/api/auth/google/route.ts"), kakao = require("../app/api/auth/kakao/route.ts"), session = require("../app/api/auth/session/route.ts");
  let caller = 0; // 부르는 곳마다 다른 주소 — 로그인 횟수 제한에 걸리지 않게
  const headers = (agent: string, more: Record<string, string> = {}) => ({ "content-type": "application/json", "user-agent": agent, "x-forwarded-for": `10.0.0.${++caller}`, "cf-connecting-ip": `10.0.0.${caller}`, origin: "https://oneulstart.com", host: "oneulstart.com", ...more });
  const kept = () => (wrote ? { version: wrote.version } : null);
  return {
    async google(ask: { agent: string; version?: string; saved?: unknown }) {
      jar.clear(); wrote = null; account = { provider: "google", saved: ask.saved ?? null };
      const response: Response = await google.POST(new Request("https://oneulstart.com/api/auth/google", { method: "POST", headers: headers(ask.agent), body: JSON.stringify({ credential: token, ...(ask.version ? { aiConsentVersion: ask.version } : {}) }) }));
      assert.equal(response.status, 200, `구글 로그인이 되지 않았다: ${await response.clone().text()}`);
      return kept();
    },
    async kakao(ask: { agent: string; pressed?: boolean; provider?: string }) {
      jar.clear(); wrote = null; account = { provider: ask.provider ?? "kakao", saved: null };
      // 주소에 무엇을 실어도(ai=…) 표시는 생기지 않는다 — 단추를 눌렀을 때 화면이 남긴 쿠키만
      const go: Response = await kakao.GET(new Request(`https://oneulstart.com/api/auth/kakao?next=%2Fplan&ai=${AI_CONSENT_VERSION}`, { headers: headers(ask.agent) }));
      assert.equal(go.status, 303); assert.match(go.headers.get("location") ?? "", /^https:\/\/login\.invalid\/auth\/v1\/authorize\?provider=kakao/);
      const sent = [go.headers.get("set-cookie") ?? "", ask.pressed === false ? "" : loginLineCookie("https:")].map((one) => one.split(";")[0]).filter(Boolean).join("; ");
      const back: Response = await session.POST(new Request("https://oneulstart.com/api/auth/session", { method: "POST", headers: headers(ask.agent, sent ? { cookie: `a=1; ${sent}` } : {}), body: JSON.stringify({ accessToken: token, refreshToken: "r" }) }));
      assert.equal(back.status, 200, `카카오 로그인이 되지 않았다: ${await back.clone().text()}`);
      return { saved: kept(), left: sent.includes(AI_LOGIN_LINE_COOKIE) && !new RegExp(`${AI_LOGIN_LINE_COOKIE}=;[^,]*Max-Age=0`).test(back.headers.get("set-cookie") ?? "") };
    },
  };
}
main().catch((error) => { console.error(error); process.exit(1); });
