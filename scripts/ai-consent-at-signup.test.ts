import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { aiConsentBlocks, readConsent } from "../lib/consent/ai-consent-gate";
import { createConsentFetch, DECLINE_QUIET_MS } from "../lib/consent/ai-consent-client";
import { consentStatus, memoryConsentStore, recordSignupConsent } from "../lib/consent/ai-consent-service";
import { AI_CONSENT_COOKIE, AI_CONSENT_DECLINED_CODE, AI_CONSENT_ENTRY_SCREENS, AI_CONSENT_REQUIRED_CODE, AI_CONSENT_ROUTES, AI_CONSENT_VERSION, aiConsentEntryScreen } from "../lib/consent/ai-routes";
import { AI_CONSENT_ROW_NAMES, AI_CONSENT_SIGNUP_LABEL } from "../lib/consent/ai-consent-text";
import { aiTransferNotice, defaultPlatformLegalSettings } from "../lib/platform-legal/domain";

/*
 * 동의는 가입할 때 · 화면에 들어올 때 끝난다(2026-12-06 사장님: "대화할 때 국외이전 알람 뜨는 거, 애초에 가입할 때 그걸 동의하게 해. 채팅 중에 뜨니까 이상해").
 *  R1  대화 화면 위에서는 동의 창이 뜨지 않는다 — 계정은 대화 화면에 들어가기 전 동의 단계(/account/ai-consent)에서 받고(2026-12-06 사장님: "왜 안내 팝업이 가입할 때 안 나오고 … 하단 팝업 형태로 왜 뜨냐"),
 *      대화 화면에서는 들어올 때도 · 말을 보낸 뒤에도 묻지 않는다(거부했으면 보내지 않고 답만). 동의 단계 규칙은 scripts/ai-consent-step.test.ts
 *  R2  동의 기록이 없으면 서버는 AI 를 부르지 않는다(기존 검사 유지) — 가입 때 체크하지 않았으면 기록이 없고, 기록만으로는(쿠키 없이) 문이 열리지 않는다
 *  R3  가입 양식의 동의는 다른 약관과 따로 받는 체크이고, 글은 동의 단계 · 시트와 같은 요약 부품 · 처리방침과 같은 자료다(새로 지은 문구 없음)
 *  R4  가입 때 동의한 계정은 처음 들어와도 다시 묻지 않는다(계정 기록 → 쿠키)
 * 진짜 크롬 장면: scripts/ui-rules.d/ai-consent-step.mjs(들어올 때 동의 단계 · 대화 화면에 시트 없음) · scripts/ui-rules.mjs ⑥.
 */
const root = path.resolve(new URL("..", import.meta.url).pathname);
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const ENV = { NODE_ENV: "production", AUTH_PROJECT_SECRET: "test-secret-for-consent-0123456789" } as Record<string, string | undefined>;
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function main() {
/* ---------- R1 — 말을 보낸 뒤에는 묻지 않는다 ---------- */
const harness = (state: { agreed: boolean; account: boolean } | null) => {
  const sent: string[] = [];
  const box = { asks: 0, clock: 0, serverRequired: false, answer: null as ((value: "agreed" | "declined") => void) | null, sent };
  const base = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    sent.push(`${init?.method ?? "GET"} ${new URL(url, "https://oneulstart.com").pathname}`);
    if (box.serverRequired) return new Response(JSON.stringify({ code: AI_CONSENT_REQUIRED_CODE }), { status: 403 });
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  const wrapped = createConsentFetch(base, {
    origin: "https://oneulstart.com", now: () => box.clock, status: async () => Boolean(state?.agreed), entry: async () => state,
    ask: () => { box.asks += 1; return new Promise((resolve) => { box.answer = resolve; }); },
  });
  return { box, wrapped };
};
const say = (wrapped: typeof fetch, text = "첫 말") => wrapped("/api/talk", { method: "POST", body: text });
{
  // 기존 회원 · 간편 가입(기록 없음) — 대화 화면 위에서 묻지 않는다. "step" → 화면이 동의 단계로 보낸다(보통은 서버 문이 먼저). 아무 말도 보내지 않았다
  const { box, wrapped } = harness({ agreed: false, account: true });
  assert.equal(await wrapped.enter(), "step", "동의 기록이 없는 계정을 동의 단계로 보내지 않아요");
  assert.equal(box.asks, 0, "대화 화면 위에서 동의 시트를 띄웠어요 — 동의 단계로 보내야 해요");
  assert.deepEqual(box.sent, [], "들어올 때 AI 길로 요청이 나갔어요");
  // 동의 단계에서 '동의하지 않음'을 고르고 돌아와 말을 보낸다 — 창은 뜨지 않고, 보내지 않고, 읽을 수 있는 답이 온다. 한참 뒤에도 같다
  for (const wait of [0, DECLINE_QUIET_MS + 1, 60_000]) {
    box.clock += wait;
    const response = await say(wrapped);
    assert.equal(response.status, 403);
    assert.equal((await response.json() as { code: string }).code, AI_CONSENT_DECLINED_CODE);
  }
  assert.equal(box.asks, 0, "대화 화면에서 말을 보낸 뒤에 동의 창이 떴어요");
  assert.deepEqual(box.sent, [], "동의하지 않았는데 AI 길로 요청을 보냈어요");
  // 화면을 떠났다 다시 들어와도 시트는 없다(다시 "step" — 이 세션에서 거부했으면 화면이 보내지 않는다: scripts/ai-consent-step.test.ts S3)
  wrapped.leave();
  assert.equal(await wrapped.enter(), "step");
  assert.equal(box.asks, 0);
  // 동의 단계 · 내 설정에서 동의하면(setAgreed) 그 뒤 말은 그대로 간다
  wrapped.setAgreed(true);
  assert.equal((await say(wrapped)).status, 200);
  assert.deepEqual(box.sent, ["POST /api/talk"]);
  // 서버가 '동의 필요'(다른 기기에서 철회 · 문구 버전 바뀜)로 답해도 보낸 뒤에는 묻지 않는다 — 다음에 들어올 때 동의 단계로
  box.serverRequired = true;
  assert.equal((await say(wrapped, "버전 바뀐 뒤")).status, 403);
  assert.equal(box.asks, 0, "서버가 동의 필요라고 답했을 때 말을 보낸 뒤에 창이 떴어요");
}
{
  // 들어오자마자 말을 보내도(상태를 읽는 중) 순서는 같다: 묻지 않고, 아무것도 나가지 않고, '동의 안 함' 답(쓴 말은 입력창으로)
  const { box, wrapped } = harness({ agreed: false, account: true });
  const entered = wrapped.enter();
  const quick = say(wrapped, "급한 말");
  await tick(); await tick();
  assert.equal(await entered, "step");
  assert.equal((await quick).status, 403);
  assert.equal(box.asks, 0, "들어오자마자 보낸 말에 동의 창이 떴어요");
  assert.deepEqual(box.sent, []);
}
{
  // 가입 때 동의한 계정 · 이미 동의한 계정 — 들어올 때도 · 보낼 때도 묻지 않는다
  const { box, wrapped } = harness({ agreed: true, account: true });
  assert.equal(await wrapped.enter(), "agreed");
  assert.equal((await say(wrapped)).status, 200);
  assert.equal(box.asks, 0, "동의한 계정에게 물었어요");
}
{
  // 로그인 전 손님 — 화면에 들어올 때 묻지 않는다(가입 때 받는다). 전처럼 처음 AI 를 쓰려 할 때 붙잡는다(동의 전 보낸 요청 0)
  const { box, wrapped } = harness({ agreed: false, account: false });
  assert.equal(await wrapped.enter(), "skipped");
  assert.equal(box.asks, 0, "로그인 전 손님에게 화면에 들어오자마자 물었어요");
  const first = say(wrapped); await tick(); await tick();
  assert.equal(box.asks, 1); assert.deepEqual(box.sent, []);
  box.answer!("declined"); assert.equal((await first).status, 403);
}
{
  // 상태를 읽지 못했을 때 — 닫힌 쪽: 동의로 보지 않는다(보낼 때 붙잡는다)
  const { box, wrapped } = harness(null);
  assert.equal(await wrapped.enter(), "skipped");
  const first = say(wrapped); await tick(); await tick();
  assert.deepEqual(box.sent, [], "상태를 못 읽었는데 AI 길로 보냈어요");
  box.answer!("declined"); await first;
}
// 들어올 때 받는 화면 — 가입 직후 첫 화면(/plan)과 대화 화면. 설정 · 약관 · 첫 화면(/)은 아니다
for (const yes of ["/plan", "/plan/", "/plan/talk", "/plan/talk/abc", "/plan/studio", "/plan/chat"]) assert.ok(aiConsentEntryScreen(yes), `${yes} 에 들어올 때 받아야 해요`);
for (const no of ["/", "/account", "/plan/my", "/plan/my/ai-consent", "/plan/talks", "/terms", "/ai-notice", "", null]) assert.ok(!aiConsentEntryScreen(no), `${String(no)} 는 들어올 때 받는 화면이 아니에요`);
assert.ok(AI_CONSENT_ENTRY_SCREENS.includes("/plan/talk"));
const host = read("components/ai-consent/AiConsentHost.tsx");
assert.match(host, /aiConsentEntryScreen\(pathname\)/, "동의 카드가 화면 진입을 보지 않아요");
assert.match(host, /if \(on && !was\) void consentFetch\.current\?\.enter\(\)\.then\(\(result\) => \{ if \(result === "step"\) toStep\(\); \}\);/, "대화 화면에 들어올 때 동의 단계로 보내지 않아요");
assert.match(host, /entry: async \(\) =>/, "들어올 때 상태(동의 · 계정)를 읽지 않아요");
// 대화 화면은 스스로 동의 창을 열지 않는다 — 창을 여는 곳은 설정의 스위치와 시트로 남는 길 표(lib/consent/ai-consent-step.ts)뿐
for (const file of ["app/plan/talk/Talk.tsx", "app/plan/studio/Studio.tsx"]) assert.ok(!/consentBridge\(|\.ask\(\)/.test(read(file)), `${file} 가 대화 중에 동의 창을 직접 열어요`);
console.log("R1) 계정은 대화 화면 위에서 묻지 않음(들어올 때 동의 단계로 · 말을 보낸 뒤에도 창 없음 — 거부 · 한참 뒤 · 서버가 동의 필요라고 해도) · 손님은 전처럼 보내기 전에 붙잡음");

/* ---------- R2 · R4 — 서버 검사는 그대로 · 가입 때 동의는 계정 기록으로 ---------- */
{
  const store = memoryConsentStore();
  const now = new Date(Date.UTC(2026, 11, 6, 3));
  // 체크하지 않음 · 낡은 문구 버전 · 값이 true 가 아님 → 기록하지 않는다
  assert.equal(await recordSignupConsent(store, "a", false, AI_CONSENT_VERSION, now), false);
  assert.equal(await recordSignupConsent(store, "a", undefined, AI_CONSENT_VERSION, now), false);
  assert.equal(await recordSignupConsent(store, "a", "true", AI_CONSENT_VERSION, now), false);
  assert.equal(await recordSignupConsent(store, "a", true, "2026-01-01", now), false, "양식이 보여 준 문구가 예전 것인데 동의로 남겼어요");
  assert.equal(await recordSignupConsent(store, "a", true, undefined, now), false);
  assert.equal(await store.read("a"), null, "동의하지 않았는데 계정 기록이 생겼어요");
  assert.equal((await consentStatus({ subject: "u:a", userId: "a" }, undefined, store, ENV)).status.agreed, false);
  // 체크함 → 계정 기록. 기록만으로는 서버 문이 열리지 않는다(쿠키가 있어야 한다) — 처음 들어오면 상태 길이 그 사람의 쿠키를 만든다
  assert.equal(await recordSignupConsent(store, "b", true, AI_CONSENT_VERSION, now), true);
  assert.deepEqual(await store.read("b"), { version: AI_CONSENT_VERSION, agreedAt: now.toISOString() });
  const cookies = (jar: Record<string, string>) => (name: string) => jar[name];
  const token = (sub: string) => `x.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.y`;
  for (const route of AI_CONSENT_ROUTES) {
    const pathname = route.path.replace(/\[[^\]]+\]/g, "1");
    for (const method of route.methods) assert.equal(await aiConsentBlocks({ pathname, method, cookie: cookies({ venture_access: token("b") }) }, ENV), true, `${method} ${route.path}: 동의 쿠키가 없는데 서버가 막지 않아요`);
  }
  const first = await consentStatus({ subject: "u:b", userId: "b" }, undefined, store, ENV);
  assert.equal(first.status.agreed, true, "가입 때 동의한 계정에게 다시 물어요");
  assert.ok(first.setCookie);
  assert.equal((await readConsent(first.setCookie!, "u:b", ENV)).ok, true);
  assert.equal(await aiConsentBlocks({ pathname: "/api/talk", method: "POST", cookie: cookies({ venture_access: token("b"), [AI_CONSENT_COOKIE]: first.setCookie! }) }, ENV), false);
  // 그 쿠키는 다른 사람 것이 아니다 · 동의하지 않고 가입한 사람은 계속 막힌다
  assert.equal(await aiConsentBlocks({ pathname: "/api/talk", method: "POST", cookie: cookies({ venture_access: token("a"), [AI_CONSENT_COOKIE]: first.setCookie! }) }, ENV), true, "남의 동의로 통과했어요");
  assert.equal((await consentStatus({ subject: "u:a", userId: "a" }, undefined, store, ENV)).setCookie, null);
}
// 문지기 · 미들웨어는 그대로 — 진입 화면 표나 가입 기록을 보고 통과시키는 길이 없다
const gate = read("lib/consent/ai-consent-gate.ts"), middleware = read("middleware.ts");
assert.match(middleware, /pathname\.startsWith\("\/api\/"\) && await aiConsentBlocks\(/, "미들웨어의 동의 문이 바뀌었어요");
assert.ok(!/ENTRY_SCREENS|aiConsentEntryScreen|recordSignupConsent|from "[^"]*ai-consent-(service|server)"/.test(gate + middleware), "서버 문이 진입 화면 · 가입 기록을 직접 봐요 — 문은 서명 쿠키만 본다");
assert.match(gate, /return !read\.ok;/);
const register = read("app/api/auth/register/route.ts");
assert.match(register, /recordSignupConsent\(accountConsentStore\(\), user\.id, input\.aiTransfer, input\.aiTransferVersion, new Date\(\)\)/, "가입 길이 동의를 계정 기록에 남기지 않아요");
assert.ok(register.indexOf("user.identities?.length === 0") < register.indexOf("recordSignupConsent("), "이미 있는 계정(중복 가입 시도)에 동의를 쓰면 안 돼요 — 중복 확인 뒤에 남긴다");
assert.ok(!/DATABASE|\.from\("ai_|create table/i.test(read("lib/consent/ai-consent-server.ts")), "새 DB 표를 쓰면 안 돼요(계정 메타데이터만)");
console.log("R2 · R4) 체크하지 않으면 기록 없음 · 기록만으로는 서버 문이 안 열림 · 처음 들어오면 그 사람의 쿠키 · 문지기는 그대로");

/* ---------- R3 — 가입 양식: 따로 받는 체크 · 카드와 같은 글 ---------- */
const form = read("components/account-auth-form.tsx");
assert.match(form, /key: "aiTransfer", label: AI_CONSENT_SIGNUP_LABEL, required: false, href: transfer\.notice\.policyHref/, "가입 양식에 AI 국외 이전 동의 줄(따로 받는 체크)이 없어요");
assert.match(form, /setAiTransfer\(Boolean\(next\.aiTransfer\)\)/);
assert.ok(!/setAiTransfer\(Boolean\(next\.(terms|privacy|aiNotice)\)\)|aiTransfer: (terms|privacy|aiNotice)\b/.test(form), "국외 이전 동의를 다른 약관 체크에 묶었어요");
assert.ok(!/if \(mode === "register" && !\([^)]*aiTransfer/.test(form), "국외 이전 동의를 가입의 필수 조건으로 묶었어요(거부해도 가입 · AI 없는 기능은 쓸 수 있다)");
assert.match(form, /aiTransfer, aiTransferVersion: transfer\.version/, "양식이 보여 준 문구 버전을 같이 보내지 않아요");
assert.match(form, /fetch\("\/api\/consent\/ai"/, "양식의 글이 카드와 같은 자료(GET /api/consent\/ai)에서 오지 않아요");
assert.ok(!/Anthropic|OpenAI|미국|서울/.test(form + read("lib/consent/ai-consent-text.ts")), "가입 양식이 받는 곳 · 나라를 직접 적었어요");
// 이름 · 안내 한 줄 · 값은 동의 단계 · 시트와 같은 요약 부품 하나(AiConsentSummary) — 가입 양식이 따로 짓지 않는다
const summary = read("components/ai-consent/AiConsentSummary.tsx");
assert.match(form, /note: <span data-signup-ai-consent="">\{AI_CONSENT_LEAD\}<\/span>,/, "가입 양식의 안내 한 줄이 정한 글(AI_CONSENT_LEAD)이 아니에요");
assert.match(form, /detail: <AiConsentSummary notice=\{transfer\.notice\} look="list" \/>/, "가입 양식이 동의 단계 · 시트와 같은 요약을 쓰지 않아요");
for (const key of Object.keys(AI_CONSENT_ROW_NAMES)) assert.ok(summary.includes(`{AI_CONSENT_ROW_NAMES.${key}}`), `요약에 이름(${key})이 없어요`);
// 시트 · 단계 화면은 2026-12-30 부터 같은 자료로 만든 한 줄(aiConsentTo)을 쓴다 — 안내 문장은 체크 줄이 있는 가입 양식에만 남는다
assert.ok(read("components/ai-consent/AiConsentAsk.tsx").includes('tr("aiStep.line", aiConsentTo(notice))'), "묻는 화면의 한 줄이 처리방침 자료에서 오지 않아요");
assert.ok(read("components/ai-consent/AiConsentRow.tsx").includes(`<b>${AI_CONSENT_SIGNUP_LABEL}</b>`), "설정 줄과 다른 이름이에요");
// 값은 처리방침과 같은 자료 — 요약이 보여 주는 값이 빠지지 않는다(받는 곳마다 업체 · 나라 · 언제, 항목 · 목적 · 보관, 작업 서버 줄, 처리방침 전체)
for (const field of ["row.to", "row.country", "row.when", "notice.rows[0]?.items", "notice.rows[0]?.purpose", "notice.rows[0]?.retention", "notice.workServer.to", "notice.workServer.country", "notice.workServer.line"]) assert.ok(summary.includes(`{${field}}`), `요약에 ${field} 가 없어요`);
assert.ok(summary.includes("href={notice.policyHref}"), "요약에 처리방침 전체 보기가 없어요");
// 요약은 보내는 것 · 쓰는 곳 · 보관을 첫 받는 곳 것만 보여 준다 — 받는 곳마다 다르면 빠지는 글이 생기니 자료가 같아야 한다
const notice = aiTransferNotice(defaultPlatformLegalSettings);
for (const row of notice.rows) assert.deepEqual([row.items, row.purpose, row.retention], [notice.rows[0].items, notice.rows[0].purpose, notice.rows[0].retention], `${row.to}: 받는 곳마다 보내는 것 · 쓰는 곳 · 보관이 달라요 — 요약을 받는 곳마다 나눠야 해요`);
// 간편 가입은 양식이 없다 — 구글 · 카카오는 단추 아래 한 줄로 받고(scripts/rule-login-line-consent.test.ts), 아이폰 앱처럼 기록이 없으면 첫 화면(/plan)이 대화 화면이라 서버 문이 그 앞에서 동의 단계로 보낸다(scripts/ai-consent-step.test.ts S1)
assert.ok(aiConsentEntryScreen("/plan") && /window\.location\.assign\(next \?\? "\/plan"\)/.test(form), "간편 가입 직후 가는 화면이 들어올 때 받는 화면이 아니에요");
console.log("R3) 가입 양식: 따로 받는 체크(선택) · 동의 단계 · 시트와 같은 요약 · 같은 자료 · 문구 버전 같이 보냄 · 간편 가입은 로그인 줄에서 · 기록이 없으면 들어갈 때 동의 단계에서");
}
main().catch((error) => { console.error(error); process.exit(1); });
