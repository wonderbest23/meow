import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { middleware } from "../middleware";
import { ACCESS_COOKIE_NAME, GUEST_COOKIE_NAME, aiConsentBlocks, signConsent } from "../lib/consent/ai-consent-gate";
import { createConsentFetch } from "../lib/consent/ai-consent-client";
import { AI_CONSENT_SHEET_PATHS, AI_CONSENT_SKIP_COOKIE, AI_CONSENT_STEP_API, AI_CONSENT_STEP_PATH, aiConsentResumeTarget, aiConsentSheetReason, aiConsentSkipValue, skipMarkedNow } from "../lib/consent/ai-consent-step";
import { AI_CONSENT_COOKIE, AI_CONSENT_DECLINED_CODE, AI_CONSENT_ENTRY_SCREENS, AI_CONSENT_ROUTES, AI_CONSENT_VERSION } from "../lib/consent/ai-routes";
import { ko } from "../lib/i18n/messages/ko";
import { AI_CONSENT_ROW_NAMES, AI_CONSENT_SIGNUP_LABEL } from "../lib/consent/ai-consent-text";

/*
 * AI 국외 이전 동의는 가입 · 로그인 단계에서 — 대화 화면 위 시트로 묻지 않는다(2026-12-06 사장님:
 *   "왜 안내 팝업이 가입할 때 안 나오고, 또 이상하게 디자인도 다 깨져 있고, 하단 팝업 형태로 왜 뜨냐").
 *  S1  로그인한 계정이 대화 화면(AI_CONSENT_ENTRY_SCREENS)에 들어왔을 때 동의 시트가 뜨는 길이 없다 — 동의 기록이 없으면 동의 단계로 보낸다
 *      (서버 문: 화면 요청을 동의 확인 길 → 동의 단계로 · 화면 쪽: 들어올 때 묻지 않고 단계로 · 보낸 뒤에도 묻지 않음)
 *  S2  동의 확인 길 — 계정 기록이 있으면 쿠키를 다시 만들어 가려던 곳으로, 없으면 동의 단계 화면으로. 돌고 도는 길이 없다
 *  S3  '동의하지 않음' 표시는 대화 화면에 들어가는 것만 막지 않는다 — AI 길은 그대로 닫혀 있다(동의 없이 통과하는 길 없음)
 *  S4  시트로 남는 길은 표(AI_CONSENT_SHEET_PATHS) 하나 — 가입 · 로그인 단계를 거칠 수 없는 길만. 시트를 여는 곳은 그 표를 거친다
 *  S5  동의 단계 화면: 체크 칸 없이 단추 한 번(한 줄 + 접힌 '자세히') · 한 화면 · 글은 서버 자료(aiTransferNotice) 그대로 · 앱 · 웹 같은 길
 * 진짜 크롬 장면: scripts/ui-rules.d/ai-consent-step.mjs(375 · 667 에서 단계 화면) · scripts/ui-rules.d/sheet-open-top.mjs(시트 열린 모양).
 */
const root = path.resolve(new URL("..", import.meta.url).pathname);
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const ENV = { NODE_ENV: "production", AUTH_PROJECT_SECRET: "test-secret-for-consent-0123456789" } as Record<string, string | undefined>;
Object.assign(process.env, { AUTH_PROJECT_SECRET: ENV.AUTH_PROJECT_SECRET, NODE_ENV: "production", APP_ENV: "prelaunch" });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const jwt = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.s`;

async function page(pathname: string, cookies: Record<string, string>, { method = "GET", ua = "" }: { method?: string; ua?: string } = {}) {
  const request = new NextRequest(`https://oneulstart.com${pathname}`, { method, headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("; "), host: "oneulstart.com", "user-agent": ua } });
  const response = await middleware(request);
  return { passed: response.headers.get("x-middleware-next") === "1", status: response.status, location: response.headers.get("location") };
}

async function main() {
/* ---------- S1 — 서버 문: 대화 화면에 들어오는 계정(기록 없음)은 동의 단계로 ---------- */
const customer = { [ACCESS_COOKIE_NAME]: jwt("user-step") };
const agreedCookie = (await signConsent("u:user-step", Date.UTC(2026, 11, 6), ENV))!;
const APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 OneulstartApp/1.0.3";
for (const screen of AI_CONSENT_ENTRY_SCREENS) for (const ua of ["", APP]) {
  const target = `${screen}?new=1`;
  const sent = await page(target, customer, { ua });
  assert.equal(sent.passed, false, `${ua ? "앱" : "웹"}: 동의 기록이 없는 계정이 ${screen} 에 그대로 들어갔어요 — 대화 화면 위에서 시트로 묻게 돼요`);
  assert.ok(sent.status >= 300 && sent.status < 400, `${screen}: 보내는 답이 아니에요(${sent.status})`);
  const location = new URL(sent.location!, "https://oneulstart.com");
  assert.equal(location.origin, "https://oneulstart.com", "다른 사이트로 보냈어요");
  assert.equal(location.pathname, AI_CONSENT_STEP_API, `${screen}: 동의 확인 길로 보내지 않았어요(${sent.location})`);
  assert.equal(location.searchParams.get("next"), target, "다 끝나면 가려던 곳(주소 · 물음표 뒤 그대로)으로 돌아가야 해요");
  // 동의한 계정 · 로그인 전 손님 · 아무도 아님은 그대로 지나간다
  assert.equal((await page(target, { ...customer, [AI_CONSENT_COOKIE]: agreedCookie }, { ua })).passed, true, `동의한 계정이 ${screen} 에 못 들어가요`);
  assert.equal((await page(target, { [GUEST_COOKIE_NAME]: "guest-step" }, { ua })).passed, true, `로그인 전 손님을 ${screen} 에서 막았어요`);
  assert.equal((await page(target, {}, { ua })).passed, true);
}
// 다른 사람의 동의 쿠키 · 예전 문구 버전의 동의로는 들어가지 않는다(단계로)
assert.equal((await page("/plan/talk", { ...customer, [AI_CONSENT_COOKIE]: (await signConsent("u:someone-else", 1, ENV))! })).passed, false, "남의 동의 쿠키로 대화 화면에 들어갔어요");
assert.equal((await page("/plan/talk", { ...customer, [AI_CONSENT_COOKIE]: (await signConsent("u:user-step", 1, ENV, "2026-01-01"))! })).passed, false, "예전 문구 버전의 동의로 대화 화면에 들어갔어요");
// 대화 화면이 아닌 곳 · 화면이 아닌 요청은 보내지 않는다(돌고 도는 길이 없다 — 동의 단계 · 동의 확인 길 · 로그인 화면 자체도)
for (const other of ["/", "/account", AI_CONSENT_STEP_PATH, `${AI_CONSENT_STEP_PATH}?next=%2Fplan`, "/plan/my", "/plan/my/ai-consent", "/plan/explore", "/terms", "/ai-notice"]) assert.equal((await page(other, customer)).passed, true, `${other} 는 대화 화면이 아닌데 보냈어요`);
assert.equal((await page(`${AI_CONSENT_STEP_API}?next=%2Fplan`, customer)).passed, true, "동의 확인 길을 다시 막았어요(돌고 돌아요)");
assert.equal((await page("/plan/talk", customer, { method: "POST" })).passed, true, "화면이 아닌 요청(POST)을 보냈어요");
// 돌아갈 곳은 우리 사이트 안만 — 밖으로 나가는 주소가 끼어들 수 없다
for (const odd of ["/plan?next=//evil.example", "/plan/talk?x=%2F%2Fevil.example"]) {
  const sent = await page(odd, customer);
  const back = new URL(sent.location!, "https://oneulstart.com").searchParams.get("next")!;
  assert.ok(back.startsWith("/") && !back.startsWith("//") && new URL(back, "https://oneulstart.com").origin === "https://oneulstart.com", `돌아갈 곳이 밖으로 나가요(${back})`);
}
console.log(`S1) 서버 문 — 대화 화면 ${AI_CONSENT_ENTRY_SCREENS.length}곳 × 웹 · 앱: 기록 없는 계정은 동의 확인 길로 · 동의한 계정 · 손님 · 다른 화면 · POST 는 그대로`);

/* ---------- S1 — 화면 쪽: 계정은 들어올 때 묻지 않고 단계로 · 보낸 뒤에도 묻지 않는다 ---------- */
const harness = (state: { agreed: boolean; account: boolean } | null) => {
  const sent: string[] = [];
  const box = { asks: 0, answer: null as ((value: "agreed" | "declined") => void) | null, sent };
  const base = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    sent.push(`${init?.method ?? "GET"} ${new URL(url, "https://oneulstart.com").pathname}`);
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  const wrapped = createConsentFetch(base, {
    origin: "https://oneulstart.com", status: async () => Boolean(state?.agreed), entry: async () => state,
    ask: () => { box.asks += 1; return new Promise((resolve) => { box.answer = resolve; }); },
  });
  return { box, wrapped };
};
{
  const { box, wrapped } = harness({ agreed: false, account: true });
  assert.equal(await wrapped.enter(), "step", "기록 없는 계정이 대화 화면에 들어왔는데 동의 단계로 보내지 않아요");
  assert.equal(box.asks, 0, "로그인한 계정에게 대화 화면에서 동의 시트를 띄웠어요");
  for (let i = 0; i < 3; i++) {
    const response = await wrapped("/api/talk", { method: "POST", body: "말" });
    assert.equal(response.status, 403); assert.equal((await response.json() as { code: string }).code, AI_CONSENT_DECLINED_CODE);
  }
  assert.equal(box.asks, 0, "대화 화면에서 말을 보낸 뒤에 동의 시트가 떴어요");
  assert.deepEqual(box.sent, [], "동의 전에 AI 길로 요청이 나갔어요");
}
{
  const { box, wrapped } = harness({ agreed: true, account: true });
  assert.equal(await wrapped.enter(), "agreed"); assert.equal(box.asks, 0);
}
const host = read("components/ai-consent/AiConsentHost.tsx");
assert.match(host, /result === "step"/, "화면 쪽이 '동의 단계로' 답을 받아 보내지 않아요");
assert.match(host, /window\.location\.replace\(aiConsentStepHref\(/, "동의 단계로 보내는 줄이 없어요");
assert.match(host, /skipMarkedNow\(document\.cookie\)/, "'동의하지 않음'을 고른 사람을 또 단계로 보내요(돌고 돌아요)");
console.log("S1) 화면 쪽 — 계정: 들어올 때 시트 없이 단계로 · 보낸 뒤 시트 없음 · AI 요청 0");

/* ---------- S2 — 동의 확인 길: 기록 있으면 쿠키 → 가려던 곳 · 없으면 단계 화면 · 로그인 풀림 → 로그인 ---------- */
assert.deepEqual(aiConsentResumeTarget({ account: true, agreed: true, cookie: "c", next: "/plan/talk?new=1" }), { location: "/plan/talk?new=1", cookie: "c" }, "가입 때 동의한 계정을 다시 단계로 보냈어요");
assert.equal(aiConsentResumeTarget({ account: true, agreed: false, cookie: null, next: "/plan" }).location, `${AI_CONSENT_STEP_PATH}?next=%2Fplan`);
assert.equal(aiConsentResumeTarget({ account: true, agreed: true, cookie: null, next: "/plan" }).location, `${AI_CONSENT_STEP_PATH}?next=%2Fplan`, "쿠키를 못 만들었는데 가려던 곳으로 보내 서버 문과 돌고 돌아요");
assert.equal(aiConsentResumeTarget({ account: false, agreed: false, cookie: null, next: "/plan" }).location, "/account?next=%2Fplan", "로그인이 풀린 사람은 로그인 화면으로");
assert.equal(aiConsentResumeTarget({ account: true, agreed: true, cookie: "c", next: "//evil.example" }).location, "/plan", "밖으로 나가는 주소로 보냈어요");
const stepRoute = "app/api/consent/ai/step/route.ts";
assert.ok(existsSync(path.join(root, stepRoute)), "동의 확인 길이 없어요");
const route = read(stepRoute);
assert.match(route, /consentStatus\(/, "계정 기록을 같은 규칙(consentStatus)으로 읽지 않아요");
assert.match(route, /aiConsentResumeTarget\(/);
assert.ok(!/agreeConsent|recordSignupConsent|withdrawConsent|signConsent\(/.test(route), "동의 확인 길이 동의를 새로 남기거나 쿠키를 따로 만들어요 — 기록이 있을 때만 상태 길과 같은 규칙으로");
assert.match(route, /const cross = crossSite\(request\);\s+if \(cross\) return cross;/, "'동의하지 않음' 표시를 다른 사이트에서 찍을 수 있어요");
assert.match(route, /isSameOriginRequest\(request\)/);
console.log("S2) 동의 확인 길 — 기록 → 쿠키 · 가려던 곳 / 없음 → 단계 / 로그인 풀림 → 로그인 / 쿠키 못 만듦 → 단계(돌지 않음)");

/* ---------- S3 — '동의하지 않음' 표시는 대화 화면만 — AI 길은 닫힌 그대로 ---------- */
const skip = { ...customer, [AI_CONSENT_SKIP_COOKIE]: await aiConsentSkipValue("u:user-step") };
assert.equal((await page("/plan/talk", skip)).passed, true, "'동의하지 않음'을 고른 사람을 또 단계로 보냈어요(돌고 돌아요)");
for (const rule of AI_CONSENT_ROUTES) for (const method of rule.methods) {
  const pathname = rule.path.replace(/\[[^\]]+\]/g, "x1");
  assert.equal(await aiConsentBlocks({ pathname, method, cookie: (name) => (skip as Record<string, string>)[name] }, ENV), true, `'동의하지 않음' 표시로 ${method} ${rule.path} 가 열렸어요`);
}
assert.equal((await page("/plan/talk", { [ACCESS_COOKIE_NAME]: jwt("other-account"), [AI_CONSENT_SKIP_COOKIE]: skip[AI_CONSENT_SKIP_COOKIE] })).passed, false, "다른 계정의 '동의하지 않음' 표시로 단계를 건너뛰었어요");
assert.equal((await page("/plan/talk", { ...customer, [AI_CONSENT_SKIP_COOKIE]: await aiConsentSkipValue("u:user-step", "2026-01-01") })).passed, false, "예전 문구 버전의 '동의하지 않음'으로 단계를 건너뛰었어요");
assert.ok(skipMarkedNow(`a=1; ${AI_CONSENT_SKIP_COOKIE}=${encodeURIComponent(skip[AI_CONSENT_SKIP_COOKIE])}`) && !skipMarkedNow("a=1") && !skipMarkedNow(`${AI_CONSENT_SKIP_COOKIE}=2026-01-01.x`));
const skipSet = route.match(/cookies\.set\(AI_CONSENT_SKIP_COOKIE,[^\n]*/)?.[0] ?? "";
assert.ok(skipSet && !/maxAge|expires/i.test(skipSet), "'동의하지 않음' 표시는 브라우저를 닫으면 사라져야 해요(다음에 들어올 때 다시 단계)");
const gate = read("lib/consent/ai-consent-gate.ts"), step = read("lib/consent/ai-consent-step.ts");
assert.ok(!/SKIP|ai-consent-step/.test(gate), "AI 길의 문이 '동의하지 않음' 표시를 봐요");
assert.ok(!/from "[^"]*ai-consent-(service|server)"|agreeConsent|recordSignupConsent/.test(step), "단계 판단이 동의 기록을 쓰는 쪽을 가져와요(엣지 · 보내기만)");
console.log(`S3) '동의하지 않음' 표시 — 이 사람 · 이 버전 · 이 세션만 · AI 길 ${AI_CONSENT_ROUTES.length}곳 그대로 닫힘`);

/* ---------- S4 — 시트로 남는 길은 표 하나 ---------- */
const ids = AI_CONSENT_SHEET_PATHS.map((item) => item.id);
assert.deepEqual([...new Set(ids)], ids, "같은 이름이 두 번 있어요");
for (const item of AI_CONSENT_SHEET_PATHS) assert.ok(item.when.length > 10 && item.why.length > 10, `${item.id}: 언제 · 까닭이 없어요`);
for (const viaSetting of [false, true]) for (const account of [false, true]) for (const entryScreen of [false, true]) {
  const reason = aiConsentSheetReason({ viaSetting, account, entryScreen });
  if (account && entryScreen && !viaSetting) assert.equal(reason, null, "로그인한 계정이 대화 화면에 있을 때 시트를 띄울 까닭이 생겼어요");
  else assert.ok(reason && ids.includes(reason), `표에 없는 까닭(${reason})으로 시트를 띄워요`);
}
assert.match(host, /aiConsentSheetReason\(/, "시트를 여는 곳이 표를 거치지 않아요");
assert.ok(host.indexOf("aiConsentSheetReason(") < host.indexOf("setView({ step: \"ask\""), "까닭을 보기 전에 시트를 열어요");
console.log(`S4) 시트로 남는 길 ${ids.length}개(${ids.join(" · ")}) — 대화 화면의 계정은 0`);

/* ---------- S5 — 동의 단계 화면 ---------- */
const stepPage = "app/account/ai-consent/page.tsx", stepView = "components/ai-consent/AiConsentStep.tsx", summary = "components/ai-consent/AiConsentSummary.tsx";
for (const file of [stepPage, stepView, summary]) assert.ok(existsSync(path.join(root, file)), `${file} 가 없어요`);
// 2026-12-30 사장님: 체크 칸 없이 단추 한 번 · 한 줄 — 묻는 부분은 시트와 같은 부품(AiConsentAsk). 모양 · 칸 없음은 scripts/rule-consent-one-tap.test.ts 가 잠근다
const ask = read("components/ai-consent/AiConsentAsk.tsx");
const view = read(stepView), sum = read(summary);
assert.match(view, /tr\(declined \? "aiStep\.title\.declined" : "aiStep\.title"\)/);
assert.equal(ko["aiStep.title"], AI_CONSENT_SIGNUP_LABEL, "가입 양식과 같은 이름이 아니에요");
assert.match(view, /<AiConsentLine notice=\{notice\} \/>/, "받는 곳 · 나라 한 줄이 없어요");
assert.match(view, /<AiConsentMore notice=\{notice\} place="step" \/>/, "보내는 것 · 쓰는 곳 · 보관을 펴 보는 '자세히'가 없어요");
assert.match(view, /fetch\("\/api\/consent\/ai", \{ cache: "no-store"/, "글이 서버 자료(GET /api/consent/ai)에서 오지 않아요");
assert.match(view, /method: "POST", headers: \{ "content-type": "application\/json" \}, body: JSON\.stringify\(\{ version/, "동의를 같은 길(POST /api/consent/ai · 보여 준 문구 버전)로 남기지 않아요");
assert.match(view, /AI_CONSENT_STEP_API, \{ method: "POST"/, "'동의하지 않음'을 표시하지 않아요(다시 들어오면 또 단계)");
assert.match(view, /notice\.freeActions/, "'동의하지 않음' 뒤 'AI 없이 할 수 있는 것' 안내가 없어요");
assert.match(view, /safeNextPath\(/, "돌아갈 곳을 내부 경로로 거르지 않아요");
assert.ok(!/Anthropic|OpenAI|미국|서울/.test(view + ask + sum + read(stepPage)), "단계 화면이 받는 곳 · 나라를 직접 적었어요 — 서버 자료에서만");
for (const name of Object.values(AI_CONSENT_ROW_NAMES)) assert.ok(sum.includes(`AI_CONSENT_ROW_NAMES.${Object.entries(AI_CONSENT_ROW_NAMES).find(([, value]) => value === name)![0]}`), `요약에 ${name} 줄이 없어요`);
for (const need of ["data-ai-consent-to", "data-ai-consent-country", "data-ai-consent-items", "row.to", "row.country", "row.when", "rows[0]?.items", "rows[0]?.purpose", "rows[0]?.retention", "notice.workServer", "notice.policyHref", "aria-expanded"]) assert.ok(sum.includes(need), `요약에 ${need} 가 없어요 — 항목 · 값은 그대로, 보이는 모양만 바꾼다`);
// 가입 양식 · 시트 · 단계 화면이 같은 요약 하나를 쓴다(따로 지은 글 없음)
for (const file of ["components/account-auth-form.tsx", "components/ai-consent/AiConsentAsk.tsx"]) assert.match(read(file), /<AiConsentSummary /, `${file} 가 같은 요약 부품을 쓰지 않아요`);
for (const file of ["components/ai-consent/AiConsentHost.tsx", stepView]) assert.match(read(file), /<AiConsentMore /, `${file} 가 같은 '자세히'를 쓰지 않아요`);
assert.match(read(stepPage), /AiConsentStep/);
assert.ok(read("components/ai-consent/AiConsentRow.tsx").includes(`<b>${AI_CONSENT_SIGNUP_LABEL}</b>`));
console.log("S5) 단계 화면 — 단추 한 번 + 접힌 자세히 · 같은 이름 · 같은 자료 · 같은 동의 길 · 거부 뒤 AI 없이 할 수 있는 것");
await tick();

// S6) 화면 규칙이 세는 'AI 길 요청' = 서버 문이 막는 표 그대로(손으로 줄인 글자 맞추기 금지 — 2026-12-06 저장 길 /api/talk/history 를 AI 길로 잘못 셌다)
for (const file of ["scripts/ui-rules.mjs", "scripts/ui-rules.d/ai-consent-step.mjs"]) {
  const body = read(file);
  assert.match(body, /const \{ aiConsentRoute \} = await import\("(\.\.\/)+lib\/consent\/ai-routes\.ts"\);/, `${file}: AI 길을 서버 문의 표(aiConsentRoute)로 세지 않아요`);
  assert.doesNotMatch(body, /AI_PATHS\s*=/, `${file}: 손으로 줄인 AI 길 글자 맞추기가 남아 있어요`);
}
{
  const routes = await import("../lib/consent/ai-routes");
  assert.ok(routes.AI_CONSENT_ROUTES.every((route) => route.methods.every((method) => routes.aiConsentRoute(route.path.replace(/\[[^\]]+\]/g, "x1"), method))), "표의 AI 길을 모두 세지 않아요");
  assert.equal(routes.aiConsentRoute("/api/talk/history", "POST"), null, "대화 기록 저장(예외 표)을 AI 길로 세요");
}
console.log("S6) 화면 규칙의 'AI 길 요청' = 서버 문 표 45길 그대로 · 저장 길은 세지 않음");
await tick();
}
main().catch((error) => { console.error(error); process.exit(1); });
