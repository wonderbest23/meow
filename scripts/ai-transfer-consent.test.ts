import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { middleware } from "../middleware";
import { ACCESS_COOKIE_NAME, GUEST_COOKIE_NAME, SYNTHETIC_COOKIE_NAME, aiConsentBlocks, consentSubject, readConsent, signConsent } from "../lib/consent/ai-consent-gate";
import { createConsentFetch, DECLINE_QUIET_MS } from "../lib/consent/ai-consent-client";
import { AI_CONSENT_WITHDRAWN, agreeConsent, consentStatus, memoryConsentStore, readAccountConsent, rememberConsentRun, withdrawConsent } from "../lib/consent/ai-consent-service";
import { talkFailure } from "../lib/talk/fail-table";
import { AI_CONSENT_COOKIE, AI_CONSENT_DECLINED_CODE, AI_CONSENT_EXEMPT, AI_CONSENT_MESSAGES, AI_CONSENT_REQUIRED_CODE, AI_CONSENT_ROUTES, AI_CONSENT_VERSION, aiConsentRoute, routePattern } from "../lib/consent/ai-routes";
import { aiTransferNotice, createLegalDocument, defaultPlatformLegalSettings, type PlatformLegalSettings } from "../lib/platform-legal/domain";
import { AUTH_ACCESS_COOKIE, GUEST_COOKIE } from "../lib/identity-tokens";
import { SYNTHETIC_UID_COOKIE } from "../lib/synthetic-preview";

/*
 * 첫 대화 전 AI 국외 이전 동의의 규칙(2026-12-04 사장님: "첫 대화 전 AI 국외 이전 동의 화면도 규칙 시험부터 만들어 줘").
 * 애플 심사 5.1.2(제3자 AI 에 개인 데이터를 보내기 전 고지 · 동의) · 개인정보 보호법 국외 이전 고지(받는 자 · 나라 · 항목 · 목적 · 보유 · 거부와 불이익).
 *  a) AI 에 닿는 API 길은 전부 표(lib/consent/ai-routes.ts)에 있다 — 가져오기 그래프를 따라가 찾는다. 새 길이 표에 없으면 떨어진다
 *  b) 동의 기록이 없으면 서버 길 전부에서 AI 호출 0(미들웨어 → 라우트 순서를 흉내 내 가짜 AI 호출 수를 센다). 화면을 건너뛰고 API 를 직접 불러도 막힌다
 *  c) 문구 버전이 바뀌면 예전 동의는 무효(다시 묻는다). 다른 사람의 동의 · 지어낸 서명도 무효
 *  d) 동의 카드의 받는 곳 · 나라 · 항목은 처리방침과 한 자료(aiTransferNotice)에서 나온다. 문구가 바뀌면 버전을 올려야 한다(지문)
 *  e) 화면: 동의 전에는 AI 길 요청을 내보내지 않는다(가짜 fetch 로 센다). 거부해도 앱이 깨지지 않는다(읽을 수 있는 답이 온다)
 *  f) 철회는 설정 화면에 있고, 철회하면 다시 막힌다. 운영자 계정 · 기존 손님 모두 같다(운영자 예외 없음)
 * 375px 넘침은 진짜 크롬으로 scripts/ui-rules.mjs 'AI 동의 카드' 장면이 본다.
 */
const root = path.resolve(new URL("..", import.meta.url).pathname);
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const ENV = { NODE_ENV: "production", AUTH_PROJECT_SECRET: "test-secret-for-consent-0123456789" } as Record<string, string | undefined>;
Object.assign(process.env, { AUTH_PROJECT_SECRET: ENV.AUTH_PROJECT_SECRET });

/* ---------- a) 가져오기 그래프 — AI 에 닿는 길 찾기 ---------- */
const SINK = /api\.anthropic\.com|api\.openai\.com|generativelanguage\.googleapis\.com|PLAN_SECTIONS_WORKFLOW|function startAgentRun|function answerAgentRun/;
const importsOf = new Map<string, string[]>();
function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? path.join(root, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(from), spec) : null;
  if (!base) return null;
  for (const ext of ["", ".ts", ".tsx", ".mts", "/index.ts", "/index.tsx"]) { const file = base + ext; if (existsSync(file) && statSync(file).isFile()) return file; }
  return null;
}
function imports(file: string) {
  let out = importsOf.get(file);
  if (out) return out;
  out = [];
  for (const match of readFileSync(file, "utf8").matchAll(/(?:import|export)\s+(type\s+)?[^'"]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
    if (match[1]) continue;
    const resolved = resolveImport(file, match[2] ?? match[3]);
    if (resolved) out.push(resolved);
  }
  importsOf.set(file, out);
  return out;
}
const sinkCache = new Map<string, boolean>();
const isSink = (file: string) => { let hit = sinkCache.get(file); if (hit === undefined) { hit = SINK.test(readFileSync(file, "utf8")); sinkCache.set(file, hit); } return hit; };
function reachesAi(file: string) {
  const seen = new Set([file]), stack = [file];
  while (stack.length) { const current = stack.pop()!; if (isSink(current)) return true; for (const next of imports(current)) if (!seen.has(next)) { seen.add(next); stack.push(next); } }
  return false;
}
const routeFiles: string[] = [];
(function walk(dir: string) { for (const entry of readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else if (entry.name === "route.ts") routeFiles.push(full); } })(path.join(root, "app/api"));
const apiPath = (file: string) => path.relative(path.join(root, "app"), path.dirname(file)).split(path.sep).join("/").replace(/^/, "/");
const methodsOf = (file: string) => [...readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE)\b/g)].map((match) => match[1]);
const exempt = (route: string) => AI_CONSENT_EXEMPT.find((item) => routePattern(item.path).test(route) || item.path === route);
const gated = (route: string) => AI_CONSENT_ROUTES.find((item) => item.path === route);

const reaching = routeFiles.filter(reachesAi).map((file) => ({ file, route: apiPath(file) }));
assert.ok(reaching.length >= 40, `AI 에 닿는 길을 너무 적게 찾았어요(${reaching.length}) — 그래프가 고장 났을 수 있어요`);
for (const must of ["/api/talk", "/api/plan/chat", "/api/plan/queue", "/api/agent/runs", "/api/brand/logo", "/api/support/assistant"]) assert.ok(reaching.some((item) => item.route === must), `그래프가 ${must} 를 못 찾았어요`);
for (const { file, route } of reaching) {
  const rule = gated(route);
  if (!rule) { assert.ok(exempt(route), `AI 에 닿는 길 ${route} 가 동의 표(lib/consent/ai-routes.ts)에 없어요 — '막는 길'에 넣거나 '막지 않는 길'에 까닭을 적어 주세요`); continue; }
  for (const method of methodsOf(file)) {
    if (method === "GET" || rule.methods.includes(method as never)) continue;
    assert.ok(rule.plain?.[method as keyof typeof rule.plain], `${method} ${route} 가 AI 를 부르는지 표에 없어요 — methods 에 넣거나 plain 에 까닭을 적어 주세요`);
  }
}
for (const rule of AI_CONSENT_ROUTES) {
  const file = path.join(root, "app", rule.path, "route.ts");
  assert.ok(existsSync(file), `동의 표의 ${rule.path} 길이 없어요`);
  for (const method of rule.methods) assert.ok(methodsOf(file).includes(method), `동의 표의 ${method} ${rule.path} 가 그 파일에 없어요`);
  assert.equal(exempt(rule.path), undefined, `${rule.path} 가 막는 길과 막지 않는 길에 둘 다 있어요`);
}
for (const item of AI_CONSENT_EXEMPT) assert.ok(item.why.length >= 6, `막지 않는 길 ${item.path} 에 까닭이 없어요`);
console.log(`a) AI 에 닿는 길 ${reaching.length}개 — 막는 길 ${AI_CONSENT_ROUTES.length}개 · 까닭 있는 예외 ${reaching.filter((item) => !gated(item.route)).length}개`);

async function main() {
/* ---------- b) 서버 — 동의 전 AI 호출 0, 직접 불러도 막힘 ---------- */
// 오픈 범위 막기(lib/launch-scope.ts)는 프리런치에서 꺼진다 — 닫힌 길도 동의 문을 지나는지 보려고 켠다. 비밀값 규칙은 NODE_ENV=production 그대로
Object.assign(process.env, { NODE_ENV: "production", APP_ENV: "prelaunch" });
assert.equal(ACCESS_COOKIE_NAME, AUTH_ACCESS_COOKIE); assert.equal(GUEST_COOKIE_NAME, GUEST_COOKIE); assert.equal(SYNTHETIC_COOKIE_NAME, SYNTHETIC_UID_COOKIE);
const concrete = (route: string) => route.replace(/\[[^\]]+\]/g, "x1");
const jwt = (sub: string) => `h.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.s`;
let aiCalls = 0;
/** 미들웨어를 지나면 라우트가 AI 를 부른다고 본다(가장 나쁜 경우) — 미들웨어가 막으면 라우트까지 가지 않는다 */
async function pipeline(route: string, method: string, cookies: Record<string, string>) {
  const request = new NextRequest(`https://oneulstart.com${route}`, { method, headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; "), host: "oneulstart.com" } });
  const response = await middleware(request);
  const passed = response.headers.get("x-middleware-next") === "1";
  if (passed && aiConsentRoute(route, method)) aiCalls += 1;
  return { passed, status: response.status, body: passed ? null : await response.json().catch(() => null) as { code?: string; error?: { code?: string; message?: string } } | null };
}
const people = { guest: { [GUEST_COOKIE_NAME]: "guest-token-a" }, customer: { [ACCESS_COOKIE_NAME]: jwt("user-customer") }, operator: { [ACCESS_COOKIE_NAME]: jwt("user-operator") }, nobody: {} as Record<string, string> };
for (const [who, cookies] of Object.entries(people)) {
  for (const rule of AI_CONSENT_ROUTES) for (const method of rule.methods) {
    const result = await pipeline(concrete(rule.path), method, cookies);
    assert.equal(result.passed, false, `${who}: 동의 없이 ${method} ${rule.path} 가 지나갔어요`);
    assert.equal(result.status, 403);
    assert.equal(result.body?.code, AI_CONSENT_REQUIRED_CODE);
    assert.ok(result.body?.error?.message, "막힌 답에 손님이 읽을 문장이 없어요");
  }
}
assert.equal(aiCalls, 0, `동의 전에 AI 를 ${aiCalls}번 불렀어요`);
// AI 가 아닌 길 · 읽기는 동의 없이도 지나간다(거부해도 앱이 깨지지 않는다)
for (const [route, method] of [["/api/agent/runs/x1/event", "POST"], ["/api/talk/documents", "GET"], ["/api/plan/chat", "GET"], ["/api/consent/ai", "GET"], ["/api/consent/ai", "POST"], ["/api/consent/ai", "DELETE"], ["/api/plan/state", "GET"], ["/api/talk", "GET"], ["/api/consult", "DELETE"], ["/api/agent/runs/x1/stop", "POST"]] as const)
  assert.equal((await pipeline(route, method, people.guest)).passed, true, `AI 가 아닌 ${method} ${route} 가 막혔어요`);
// 동의한 사람은 지나간다 — 계정 · 손님 · 운영자 모두 같은 규칙
const signedFor = async (subject: string, version?: string) => (await signConsent(subject, Date.UTC(2026, 11, 4), ENV, version))!;
const okCookies = {
  guest: { ...people.guest, [AI_CONSENT_COOKIE]: await signedFor("g:guest-token-a") },
  customer: { ...people.customer, [AI_CONSENT_COOKIE]: await signedFor("u:user-customer") },
  operator: { ...people.operator, [AI_CONSENT_COOKIE]: await signedFor("u:user-operator") },
};
for (const [who, cookies] of Object.entries(okCookies)) for (const rule of AI_CONSENT_ROUTES)
  assert.equal((await pipeline(concrete(rule.path), rule.methods[0], cookies)).passed, true, `${who}: 동의했는데 ${rule.path} 가 막혔어요`);
// c) 다른 사람의 동의 · 예전 문구 버전 · 지어낸 서명 · 비밀값 없음은 무효
const blocked = async (cookies: Record<string, string>) => !(await pipeline("/api/talk", "POST", cookies)).passed;
assert.ok(await blocked({ ...people.customer, [AI_CONSENT_COOKIE]: await signedFor("u:user-operator") }), "다른 계정의 동의로 지나갔어요(같은 기기에서 계정을 바꾸면 다시 물어야 해요)");
assert.ok(await blocked({ ...people.customer, [AI_CONSENT_COOKIE]: await signedFor("g:guest-token-a") }), "로그인 전 손님의 동의가 계정에 그대로 쓰였어요");
assert.ok(await blocked({ ...people.customer, [AI_CONSENT_COOKIE]: await signedFor("u:user-customer", "2026-01-01") }), "예전 문구 버전의 동의로 지나갔어요(문구가 바뀌면 다시 물어야 해요)");
const real = okCookies.customer[AI_CONSENT_COOKIE];
assert.ok(await blocked({ ...people.customer, [AI_CONSENT_COOKIE]: `${real.slice(0, -2)}xx` }), "지어낸 서명으로 지나갔어요");
assert.ok(await blocked({ ...people.customer, [AI_CONSENT_COOKIE]: `1.${AI_CONSENT_VERSION}.abc.1.def` }), "아무렇게나 만든 쿠키로 지나갔어요");
assert.equal((await readConsent(real, "u:user-customer", { NODE_ENV: "production" })).ok, false, "운영에서 비밀값이 없으면 아무도 통과하지 못해야 해요(닫힌 쪽)");
assert.equal(await aiConsentBlocks({ pathname: "/api/talk", method: "POST", cookie: (name) => ({ ...people.customer, [AI_CONSENT_COOKIE]: real } as Record<string, string>)[name] }, ENV), false);
// 합성 미리보기 계정은 syn_uid 로 · 운영에서는 syn_uid 를 보지 않는다
assert.equal(consentSubject((name) => ({ [SYNTHETIC_COOKIE_NAME]: "syn-1" } as Record<string, string>)[name], { SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory", APP_ENV: "prelaunch" }), "u:syn-1");
assert.equal(consentSubject((name) => ({ [SYNTHETIC_COOKIE_NAME]: "syn-1" } as Record<string, string>)[name], {}), null);
assert.equal(aiCalls, AI_CONSENT_ROUTES.length * 3, "동의한 요청만 AI 까지 가야 해요");
// 철회 뒤(쿠키가 지워짐) 새 대행 · 대화 안 대행 · 승인 답하기는 시작하지 않는다
for (const [route, method] of [["/api/agent/runs", "POST"], ["/api/talk", "POST"], ["/api/agent/runs/x1/answer", "POST"]] as const) assert.equal((await pipeline(route, method, people.customer)).passed, false, `철회 뒤 ${route} 가 지나갔어요`);
console.log("b) c) 동의 전 서버 길 전부 AI 호출 0 · 직접 불러도 403 · 다른 사람/예전 버전/지어낸 서명 무효");

/* ---------- 서비스 — 동의 · 다른 기기 · 철회 ---------- */
{
  const store = memoryConsentStore();
  const now = new Date(Date.UTC(2026, 11, 4, 3));
  const wrong = await agreeConsent({ subject: "u:a", userId: "a" }, "2026-01-01", store, now, ENV);
  assert.equal(wrong.ok, false, "낡은 카드(예전 버전)로 동의가 저장됐어요");
  const agreed = await agreeConsent({ subject: "u:a", userId: "a" }, AI_CONSENT_VERSION, store, now, ENV);
  assert.ok(agreed.ok);
  assert.equal((await readConsent(agreed.setCookie, "u:a", ENV)).ok, true);
  assert.deepEqual(await store.read("a"), { version: AI_CONSENT_VERSION, agreedAt: now.toISOString() }, "계정 기록이 안 남았어요");
  // 다른 기기(쿠키 없음) — 계정 기록으로 쿠키를 다시 받는다
  const other = await consentStatus({ subject: "u:a", userId: "a" }, undefined, store, ENV);
  assert.equal(other.status.agreed, true); assert.ok(other.setCookie);
  // 계정 기록이 예전 버전이면 다시 묻는다
  await store.write("b", { version: "2026-01-01", agreedAt: now.toISOString() });
  assert.equal((await consentStatus({ subject: "u:b", userId: "b" }, undefined, store, ENV)).status.agreed, false, "예전 버전의 계정 기록으로 동의된 것으로 봤어요");
  // 철회 — 동의 기록 대신 끈 기록만 남는다(간편 로그인이 다시 켜지 않게 — rule-login-line-consent ④). 그 뒤 다른 기기에서도 다시 묻는다
  const withdrawn = await withdrawConsent({ subject: "u:a", userId: "a" }, store, undefined, now);
  assert.equal(withdrawn.accountCleared, true); assert.deepEqual(await store.read("a"), { version: AI_CONSENT_WITHDRAWN, agreedAt: now.toISOString() });
  assert.equal((await consentStatus({ subject: "u:a", userId: "a" }, undefined, store, ENV)).status.agreed, false);
  // 철회하면 그 계정이 돌리는 대행 작업을 멈춘다(기존 멈추기 길) — 동의 뒤 시작한 작업 번호를 계정 기록에 남겨 둔다
  const runStore = memoryConsentStore();
  await rememberConsentRun(runStore, "c", "run-before");
  assert.equal(await runStore.read("c"), null, "동의 전 작업 번호를 기록했어요");
  assert.ok((await agreeConsent({ subject: "u:c", userId: "c" }, AI_CONSENT_VERSION, runStore, now, ENV)).ok);
  await rememberConsentRun(runStore, "c", "run-1"); await rememberConsentRun(runStore, "c", "run-2"); await rememberConsentRun(runStore, "c", "run-2");
  const stopCalls: string[] = [];
  const off = await withdrawConsent({ subject: "u:c", userId: "c" }, runStore, async (runId) => { stopCalls.push(runId); });
  assert.deepEqual(stopCalls, ["run-1", "run-2"], "철회했는데 돌던 대행 작업을 멈추지 않았어요");
  assert.deepEqual(off.stopped, ["run-1", "run-2"]); assert.equal((await runStore.read("c"))?.version, AI_CONSENT_WITHDRAWN); assert.equal((await runStore.read("c"))?.runs, undefined, "끈 뒤에도 작업 번호가 남았어요");
  // 손님(계정 없음)은 쿠키만 — 계정 기록을 만들지 않는다
  const guest = await agreeConsent({ subject: "g:t", userId: null }, AI_CONSENT_VERSION, store, now, ENV);
  assert.ok(guest.ok && !guest.status.account);
  assert.equal(readAccountConsent({ ai_transfer_consent: { version: "v", agreedAt: "t" } })?.version, "v");
  assert.equal(readAccountConsent({}), null);
}
const route = read("app/api/consent/ai/route.ts");
assert.ok(!/lib\/llm|talkModel|streamToolTurn|completeText/.test(route), "동의 길이 AI 를 불러요");
assert.match(route, /accountCleared\) return/, "철회 실패를 성공처럼 보이면 안 돼요");
assert.match(route, /stopAgentRun\(identity, runId, agentDeps\)/, "철회가 기존 멈추기 길(stopAgentRun)로 대행을 멈추지 않아요");
assert.match(read("lib/agent/remote/service.ts"), /await deps\.onRunStarted\?\.\(identity!, runId\)/, "대행을 시작해도 동의 기록에 작업 번호가 남지 않아요");
assert.match(read("lib/agent/remote/server.ts"), /onRunStarted: \(identity, runId\) => rememberConsentRun\(/, "운영 연결(agentDeps)이 작업 번호를 남기지 않아요");

/* ---------- d) 카드 문구 = 처리방침(한 자료) ---------- */
const NOTICE_FINGERPRINTS: Record<string, string> = { "2026-12-04": "628457fa6cb66b5d", "2026-12-07": "4453d8d266eeaed2", "2026-12-28": "2b4d5ed7240e7061" };
const sha = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
assert.equal(sha(aiTransferNotice(defaultPlatformLegalSettings)), NOTICE_FINGERPRINTS[AI_CONSENT_VERSION], "동의 카드 문구가 바뀌었어요 — lib/consent/ai-routes.ts 의 AI_CONSENT_VERSION 을 올리고(손님에게 다시 물어요) 이 표에 새 지문을 적어 주세요");
const variants: PlatformLegalSettings[] = [defaultPlatformLegalSettings, { ...defaultPlatformLegalSettings, overseasCountries: "usa, singapore", overseasRecipient: "Anthropic, PBC", overseasTransferredData: "대화 내용" }];
for (const settings of variants) {
  const notice = aiTransferNotice(settings);
  const policy = createLegalDocument("ai", settings).sections.find((section) => section.id === "ai-transfer");
  assert.ok(policy?.items, "AI 안내 문서에 '인공지능 국외 처리' 절(#ai-transfer)이 없어요 — '자세히 보기'가 갈 곳이 없어요");
  const text = policy.items.join("\n");
  for (const row of notice.rows) {
    assert.ok(row.country.trim().length > 1, `받는 곳 '${row.to}' 의 나라가 비었어요 — 확인된 나라를 업체 표(AI_TRANSFER_RECIPIENTS)에 적어 주세요(기본값으로 채우지 않아요)`);
    assert.ok(text.includes(`이전받는 자: ${row.to}`), `카드의 받는 곳 '${row.to}' 이 처리방침에 없어요`);
    assert.ok(text.includes(`처리 국가: ${row.country}`), `카드의 나라 '${row.country}' 가 처리방침에 없어요`);
    assert.ok(text.includes(`이전 항목: ${row.items}`), "카드의 항목이 처리방침과 달라요");
    assert.ok(text.includes(`목적: ${row.purpose}`) && text.includes(`보관 기준: ${row.retention}`), "카드의 목적 · 보관이 처리방침과 달라요");
    assert.ok(!/입력 예정|확인 후 입력/.test(row.country + row.to), "손님 카드에 '입력 예정'이 보여요");
  }
  assert.ok(text.includes(notice.workServer.country), "작업 서버 나라가 처리방침에 없어요");
  assert.ok(text.includes(settings.overseasRefusalImpact), "거부 방법과 불이익이 처리방침에 없어요");
  const privacy = createLegalDocument("privacy", settings).sections.map((section) => (section.items ?? []).join("\n")).join("\n");
  for (const row of notice.rows) for (const part of [row.to, row.contact, `/ 국가: ${row.country} /`, `/ 항목: ${row.items} /`, `/ 목적: ${row.purpose} /`, `/ 보유: ${row.retention}`]) assert.ok(privacy.includes(part), `개인정보처리방침 국외 이전 절에 ${row.to} 의 '${part.slice(0, 30)}' 가 없어요 — 같은 자료를 읽어야 해요`);
}
// 나라는 업체 표의 확인된 값만 — 운영 설정의 나라 칸이 비어도 · 바뀌어도 기본값으로 채우거나 섞지 않는다
assert.deepEqual(aiTransferNotice(variants[1]).rows.map((row) => row.country), aiTransferNotice({ ...defaultPlatformLegalSettings, overseasCountries: "" }).rows.map((row) => row.country));
assert.ok(!/AI_TRANSFER_DEFAULT_COUNTRY|\|\| "미국"/.test(read("lib/platform-legal/domain.ts")), "빈 나라 칸을 '미국'으로 채우는 기본값이 남아 있어요");
// 받는 곳 = 운영에서 손님 자료가 갈 수 있는 업체 전부(코드 근거) — OpenAI 를 부르는 코드가 있으면 OpenAI 도 적는다
const vendors = aiTransferNotice(defaultPlatformLegalSettings).rows.map((row) => row.to).join(" ");
const callsOpenAi = ["lib/llm/complete.ts", "app/api/brand/logo/route.ts", "lib/market/openai-research.ts"].some((file) => read(file).includes("api.openai.com"));
const callsAnthropic = ["lib/llm/complete.ts", "lib/llm/tool-turn.ts"].some((file) => read(file).includes("api.anthropic.com"));
if (callsOpenAi) assert.match(vendors, /OpenAI/, "OpenAI 로 손님 자료가 갈 수 있는 길(대체 호출 · 로고 그림)이 있는데 동의 카드 받는 곳에 OpenAI 가 없어요");
if (callsAnthropic) assert.match(vendors, /Anthropic/, "동의 카드 받는 곳에 Anthropic 이 없어요");
assert.match(read("lib/llm/complete.ts"), /function envAlternate/, "대체 호출 함수가 바뀌었어요 — 받는 곳 근거(lib/platform-legal/domain.ts 머리 주석)를 다시 보세요");
assert.equal(aiTransferNotice(defaultPlatformLegalSettings).policyHref, "/ai-notice#ai-transfer");
assert.match(read("components/platform-legal-page.tsx"), /id=\{section\.id\}/, "'자세히 보기'가 해당 절로 가지 않아요");
// 카드 글은 요약 부품(받는 곳 · 보내는 것 · 쓰는 곳 · 보관 — 가입 양식 · 동의 단계와 같은 것)과 카드 단추로 나뉜다
const host = read("components/ai-consent/AiConsentHost.tsx"), ask = read("components/ai-consent/AiConsentAsk.tsx"), card = host + ask + read("components/ai-consent/AiConsentSummary.tsx");
assert.match(host, /<AiConsentMore notice=\{notice\} place="sheet" \/>/, "동의 카드가 '자세히'를 쓰지 않아요");
assert.match(ask, /<AiConsentSummary notice=\{notice\} look=\{place === "sheet" \? "sheet" : "list"\} whole \/>/, "'자세히'가 요약 부품을 쓰지 않아요");
assert.ok(!/Anthropic|OpenAI|미국|서울/.test(card), "동의 카드가 받는 곳 · 나라를 직접 적었어요 — 처리방침 자료(aiTransferNotice)에서만 가져와요");
for (const need of ["data-ai-consent-to", "data-ai-consent-country", "data-ai-consent-items", "rows[0]?.purpose", "rows[0]?.retention", "notice.policyHref", "aiStep.agree", "aiStep.decline", "notice.freeActions"]) assert.ok(card.includes(need), `동의 카드에 ${need} 가 없어요`);
assert.ok(defaultPlatformLegalSettings.overseasRefusalImpact.length > 10 && aiTransferNotice(defaultPlatformLegalSettings).freeActions.length >= 2, "거부해도 할 수 있는 것 안내가 없어요");
console.log("d) 카드의 받는 곳 · 나라 · 항목 · 목적 · 보관 = 처리방침(한 자료) · 문구 지문");

/* ---------- e) 화면 — 동의 전 내보낸 요청 0, 거부해도 깨지지 않음 ---------- */
{
  const sent: string[] = [];
  let serverSays = "ok";
  const base = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    sent.push(`${init?.method ?? "GET"} ${new URL(url, "https://oneulstart.com").pathname}${init?.body ? ` ${String(init.body)}` : ""}`);
    if (serverSays === "required" && url.includes("/api/talk")) { serverSays = "ok"; return new Response(JSON.stringify({ code: AI_CONSENT_REQUIRED_CODE }), { status: 403 }); }
    return new Response("{}", { status: 200 });
  }) as typeof fetch;
  let asks = 0, clock = 0;
  let answer: ((value: "agreed" | "declined") => void) | null = null;
  const wrapped = createConsentFetch(base, { origin: "https://oneulstart.com", now: () => clock, status: async () => false, ask: () => { asks += 1; return new Promise((resolve) => { answer = resolve; }); } });
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  // 첫 말 — 카드가 뜨는 동안 아무것도 보내지 않는다. AI 가 아닌 요청은 그동안에도 그대로 간다
  const first = wrapped("/api/talk", { method: "POST", body: "첫 말" });
  const second = wrapped("https://oneulstart.com/api/plan/chat", { method: "POST", body: "같이 간 요청" });
  await tick();
  assert.equal(asks, 1, "한꺼번에 간 AI 요청에 카드가 여러 번 떴어요");
  assert.deepEqual(sent, [], "동의 전에 AI 길로 요청을 보냈어요");
  await wrapped("/api/plan/state"); await wrapped("/api/talk"); await wrapped("https://elsewhere.example/api/talk", { method: "POST" });
  assert.deepEqual(sent, ["GET /api/plan/state", "GET /api/talk", "POST /api/talk"], "AI 가 아닌 요청 · 다른 출처 요청까지 붙잡았어요");
  sent.length = 0;
  // 거부 — 보내지 않고 읽을 수 있는 답을 돌려준다
  answer!("declined");
  for (const response of [await first, await second]) {
    assert.equal(response.status, 403);
    const body = await response.json() as { code: string; message: string; error: { message: string } };
    assert.equal(body.code, AI_CONSENT_DECLINED_CODE); assert.ok(body.error.message.includes("직접"), "거부했을 때 AI 없이 할 수 있는 길을 말하지 않아요");
  }
  assert.deepEqual(sent, [], "거부했는데 AI 길로 요청을 보냈어요");
  // 같은 동작의 뒤따르는 요청은 카드를 또 띄우지 않는다 · 잠시 뒤 다시 AI 를 쓰려 하면 다시 묻는다
  assert.equal((await wrapped("/api/talk", { method: "POST", body: "곧바로" })).status, 403); assert.equal(asks, 1);
  clock += DECLINE_QUIET_MS + 1;
  const again = wrapped("/api/talk", { method: "POST", body: "다시 말" });
  await tick(); assert.equal(asks, 2, "거부한 뒤 다시 AI 를 쓰려 할 때 카드를 다시 띄우지 않았어요");
  answer!("agreed");
  assert.equal((await again).status, 200);
  assert.deepEqual(sent, ["POST /api/talk 다시 말"], "동의한 뒤 붙잡아 둔 말을 그대로 보내지 않았어요");
  // 서버가 '동의 필요'(문구 버전이 바뀜)로 답하면 다시 묻고, 동의하면 한 번만 다시 보낸다
  sent.length = 0; serverSays = "required";
  const bumped = wrapped("/api/talk", { method: "POST", body: "버전 바뀐 뒤" });
  for (let i = 0; i < 5 && asks < 3; i++) await tick();
  assert.equal(asks, 3, "서버가 동의 필요라고 했는데 다시 묻지 않았어요");
  answer!("agreed");
  assert.equal((await bumped).status, 200);
  assert.deepEqual(sent, ["POST /api/talk 버전 바뀐 뒤", "POST /api/talk 버전 바뀐 뒤"]);
  // 설정에서 철회하면 다음 AI 요청 전에 다시 묻는다
  wrapped.setAgreed(false); sent.length = 0;
  const afterWithdraw = wrapped("/api/talk", { method: "POST", body: "철회 뒤" });
  await tick(); assert.equal(asks, 4); assert.deepEqual(sent, []);
  answer!("declined"); await afterWithdraw;
}
console.log("e) 화면: 동의 전 보낸 AI 요청 0 · 거부하면 읽을 수 있는 답 · 동의하면 쓴 말 그대로 보냄 · 버전 바뀌면 다시 물음");

/* ---------- f) 붙어 있는가 ---------- */
assert.match(read("middleware.ts"), /aiConsentBlocks\(/, "미들웨어에 동의 문이 없어요");
assert.ok(read("middleware.ts").indexOf("aiConsentBlocks(") < read("middleware.ts").lastIndexOf("NextResponse.next()"), "동의 문이 라우트로 넘기기 전에 있어야 해요");
assert.match(read("app/layout.tsx"), /<AiConsentHost \/>/, "모든 화면에 동의 카드가 붙어 있지 않아요");
assert.match(read("app/plan/my/My.tsx"), /<AiConsentValue /, "내 설정(/plan/my)에 동의 줄이 없어요");
assert.match(read("app/plan/my/ai-consent/page.tsx"), /<AiConsentSwitch \/>/, "내 설정 › AI 국외 이전 동의 하위 화면에 철회 스위치가 없어요");
assert.match(read("components/ai-consent/AiConsentSetting.tsx"), /method: "DELETE"/);
assert.match(read("app/plan/me/page.tsx"), /<AiConsentRow \/>/, "마이페이지(/plan/me — 모든 손님)에 동의 철회 줄이 없어요");
assert.match(read("components/ai-consent/AiConsentRow.tsx"), /method: "DELETE"/);
assert.ok(!/isOperator|operator/i.test(read("lib/consent/ai-consent-gate.ts")), "운영자 예외가 있으면 안 돼요");
// 쓴 말 보존 — 동의하지 않아 보내지 않은 말(둘러보기 [시작]으로 넘어온 문장 포함)은 입력창으로 돌아온다
const talk = read("app/plan/talk/Talk.tsx");
// 동의 안 함/필요 답(403 · 까닭 있음)은 거절 길(refused)로 간다 — 말풍선을 거두고 까닭은 입력창 위 띠, 쓴 말은 입력창으로(입력창이 비어 있을 때). 저절로 다시 보내지 않는다
// 거절 답은 실패 표(lib/talk/fail-table.ts)를 지나 — 동의 코드는 거절 길(저절로 다시 아님), 띠의 한 줄은 동의 문구
assert.match(talk, /talkFailure\(\{ status: res\.status, code: body\?\.error\?\.code, message: body\?\.error\?\.message \}\), why = failure\.line;\s*if \(said\.report\) fail\([^;]*\); else if \(failure\.next === "auto"\) offline\(failure\.kind\); else refused\(why, failure\.kind\);/, "자율 채팅이 거절 답을 거절(쓴 말 보존) 길로 보내지 않아요");
for (const [code, message] of [[AI_CONSENT_REQUIRED_CODE, AI_CONSENT_MESSAGES.required], [AI_CONSENT_DECLINED_CODE, AI_CONSENT_MESSAGES.declined]] as const) {
  const failure = talkFailure({ status: 403, code, message });
  assert.ok(failure.next !== "auto" && failure.line === message, `${code}: 동의 거절은 거절 길(쓴 말 보존) · 동의 문구 그대로`);
}
assert.match(talk, /const refused = [\s\S]{0,400}setDraft\(\(current\) => \(current\.trim\(\) \? current : said\.text\)\)/, "보내지 못한 말을 입력창으로 돌려놓지 않아요");
assert.ok(!/const refused = \(why: string, kind: TalkFailKind\) => \{[^}]*pending\.current\.add/.test(talk), "거절된 말을 저절로 다시 보내면 안 돼요");
// 둘러보기 [시작] · 사례 문장은 보내지 않고 입력창 초안으로 — 동의 전에는 아무것도 나가지 않고, 거절해도 초안이 남는다
assert.match(talk, /const opened = takeTalkOpen\(window\);\s*\n\s*if \(opened\.draft\) setDraft\(opened\.draft\)/, "둘러보기 문장이 입력창 초안으로 들어가지 않아요");
console.log("f) 미들웨어 · 모든 화면 카드 · 설정 철회 줄 · 운영자 예외 없음");
}
main().catch((error) => { console.error(error); process.exit(1); });
