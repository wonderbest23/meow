import assert from "node:assert/strict";
import { AGENT_RECIPES, findRecipe } from "../lib/agent/recipes";
import { AGENT_KEY_HEADER, signLiveToken } from "../lib/agent/remote/token";
import { CLAUDE_BRAIN_MODEL } from "../lib/agent/run/claude-brain";
import { CostMeter, memoryLedger, type Ledger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { loginSaveAllowed } from "../lib/agent/run/site-policy";
import type { Brain } from "../lib/agent/run/types";
import type { AgentRecipe } from "../lib/agent/types";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FakeSite, FULL_VAULT, listBrain, TEST_RECIPE, testSite } from "./agent-run-fake";
import { CLOSE_RUN_ENDED, CLOSE_TOKEN_EXPIRED, cleanVault, HANDOFF_TIMEOUT_REASON, kstDay, memorySummaries, readConfig, RESTART_REASON, RunnerCore, targetOf, VERIFY_ENV, type CoreDeps, type Env, type LiveSink, type PublicRun } from "./agent-runner/remote/core";

/*
 * 작업 서버(server 모드) 규칙 — 네트워크 · 브라우저 없이 scripts/agent-runner/remote/core.ts 를 가짜 브라우저로 돌린다.
 * 1) 시작 거부: 열쇠 없음 · 짧음 · Claude 열쇠 없음 · 대본 두뇌를 검증 스위치 없이
 * 2) 인증 표: 서버끼리 길은 x-agent-key 가 맞을 때만(healthz 만 열쇠 없이 {ok, draining, active}), 손님 길은 Origin · 입장권 · owner 가 모두 맞을 때만
 * 3) 흐름: 입장권으로 붙어 넘겨받기 입력 → 이어 가기 → 끝. 상태에 화면 그림 · 입력 내용이 없다
 * 4) 상한: 손님당 1개 · 동시 실행 · 하루 횟수 · 하루 금액(한국 날짜) · 넘겨받기 대기 · 입장권 만료 · 걸음 수 · 여럿이 함께 쓰는 장부
 * 5) 정부 사이트는 로그인 저장을 받지 않는다(묻지 않고, 저장하라는 답이 와도 무시)
 * 6) 다시 뜨면 돌던 작업은 '서버가 다시 시작돼 멈췄어요', 끝난 작업의 결과는 24시간 조회된다. 내려갈 때 브라우저를 모두 닫는다
 * 7) 로그: 정해진 모양의 줄뿐이고, 열쇠 · 입장권 · 손님 입력 · 사업 정보 값 · 손님 번호 · 두뇌의 말이 0번 나온다
 */
const KEY = `runner-key-MARK-${"k".repeat(40)}`;
const CLAUDE_KEY = "sk-ant-MARK-claude-key";
const ORIGIN = "https://oneulstart.com";
const HUMAN_TEXT = "손님이-친-글-MARK-9471";
const BRAIN_NOTE = "두뇌가-한-말-MARK-5521";
// 손님 가명은 32글자(웹 쪽 ownerAlias 와 같은 모양)
const alias = (name: string) => `MARK-${name}`.padEnd(32, "x");
const OWNER_A = alias("owner-a"), OWNER_B = alias("owner-b"), OWNER_C = alias("owner-c");
const GOV_RECIPE: AgentRecipe = { ...TEST_RECIPE, id: "test-gov", site: { name: "시험 정부 사이트", url: "https://hometax.go.kr/" } };
const SOON_RECIPE: AgentRecipe = { ...TEST_RECIPE, id: "test-soon", status: "soon" };
const BASE_ENV: Env = { AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: CLAUDE_KEY, AGENT_ALLOWED_ORIGINS: `${ORIGIN}, https://app.oneulstart.com/` };
const START = Date.parse("2026-12-03T03:00:00Z");
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

type Harness = ReturnType<typeof harness>;
function harness(env: Env = {}, extra: Partial<CoreDeps> & { brain?: () => Brain } = {}) {
  const read = readConfig({ ...BASE_ENV, ...env });
  assert.ok(read.ok, "설정이 읽혀야 한다");
  const logs: string[] = [];
  const clock = { at: START };
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  const ledgers = new Map<string, ReturnType<typeof memoryLedger>>();
  const summaries = memorySummaries();
  const sites: FakeSite[] = [];
  const disposed: string[] = [];
  const { brain, ...deps } = extra;
  /** 다음에 여는 가짜 사이트의 주소 */
  const nextHost = { value: "apply.test" };
  const core = new RunnerCore({
    config: read.config, log: (line) => logs.push(line), summaries, stepDelayMs: 0,
    ledgerFor: (day) => { if (!ledgers.has(day)) ledgers.set(day, memoryLedger()); return ledgers.get(day)!; },
    now: () => clock.at,
    schedule: (fn, ms) => { const item = { fn, at: clock.at + ms, off: false }; timers.push(item); return () => { item.off = true; }; },
    recipes: (id) => [TEST_RECIPE, GOV_RECIPE, SOON_RECIPE].find((item) => item.id === id) ?? findRecipe(id),
    createDriver: async ({ runId }) => { const site = testSite({ host: nextHost.value }); sites.push(site); return { driver: site, dispose: async () => { disposed.push(runId); } }; },
    createBrain: () => brain?.() ?? createScriptedBrain(),
    ...deps,
  });
  /** 시간을 넘긴다 — 그 사이에 걸린 일들을 차례로 부른다 */
  const advance = async (ms: number) => {
    clock.at += ms;
    for (const item of [...timers]) if (!item.off && item.at <= clock.at) { item.off = true; item.fn(); }
    for (let i = 0; i < 20; i++) await tick();
  };
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = { [AGENT_KEY_HEADER]: KEY }) => {
    let read = false;
    return core.handle({ method, path, headers, body: async () => { read = true; return body ?? null; } }).then((reply) => ({ ...reply, bodyRead: read, json: reply.body as Record<string, unknown> }));
  };
  const start = (owner: string, recipeId = TEST_RECIPE.id, more: Record<string, unknown> = {}) => call("POST", "/runs", { owner, planId: "plan-1", recipeId, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, ...more });
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).body as PublicRun;
  /** 에이전트가 멈출 때(손님 차례 · 끝)까지 */
  const settle = async (id: string, before?: PublicRun) => { for (let i = 0; i < 2000; i++) { const now = await state(id); if (now.status !== "running" && (!before || now.status !== before.status || now.handoff?.reason !== before.handoff?.reason)) return now; await tick(); } throw new Error("끝나지 않았어요"); };
  const token = (runId: string, owner: string, ttl = 300, key = KEY) => signLiveToken(key, { runId, owner }, Math.floor(clock.at / 1000), ttl);
  const sink = () => { const got: Array<{ event: string; data: unknown }> = []; const closed: Array<{ code: number; reason: string }> = []; const out: LiveSink = { send: (message) => { got.push(message); }, close: (code, reason) => { closed.push({ code, reason }); } }; return { out, got, closed }; };
  /** 화면 요소를 이름으로 눌러 보내는 손님 — 진짜 손님과 같은 모양(0~1 비율)으로 보낸다 */
  const tapMessage = async (site: FakeSite, label: string) => { const el = (await site.read()).elements.find((item) => item.label === label)!; return { type: "input", input: { type: "tap", x: (el.rect.x + 5) / 412, y: (el.rect.y + 5) / 640 } }; };
  return { core, config: read.config, logs, clock, ledgers, summaries, sites, disposed, nextHost, advance, call, start, state, settle, token, sink, tapMessage };
}

async function main() {
  const allLogs: string[] = [];
  const tokens: string[] = [];
  const keep = (h: Harness) => { allLogs.push(...h.logs); };

  // ── 1) 시작 거부
  {
    const refuse = (env: Env) => { const read = readConfig(env); assert.equal(read.ok, false, JSON.stringify(Object.keys(env))); return read.ok ? [] : read.reasons; };
    assert.match(refuse({ ANTHROPIC_API_KEY: CLAUDE_KEY }).join(), /AGENT_RUNNER_KEY 가 없어요/);
    assert.match(refuse({ AGENT_RUNNER_KEY: "short-MARK-key", ANTHROPIC_API_KEY: CLAUDE_KEY }).join(), /32자보다 짧아요/);
    assert.match(refuse({ AGENT_RUNNER_KEY: "k".repeat(31), ANTHROPIC_API_KEY: CLAUDE_KEY }).join(), /32자보다 짧아요/);
    assert.match(refuse({ AGENT_RUNNER_KEY: KEY }).join(), /ANTHROPIC_API_KEY 가 없어요/);
    assert.match(refuse({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: CLAUDE_KEY, AGENT_BRAIN: "scripted" }).join(), /검증 전용 스위치/, "대본 두뇌는 검증 스위치 없이 안 된다");
    assert.match(refuse({ AGENT_RUNNER_KEY: KEY, AGENT_BRAIN: "scripted" }).join(), /검증 전용 스위치/);
    refuse({ ...BASE_ENV, AGENT_MAX_CONCURRENT: "0" }); refuse({ ...BASE_ENV, AGENT_DAILY_USD_LIMIT: "많이" }); refuse({ ...BASE_ENV, AGENT_ALLOWED_ORIGINS: "oneulstart.com" }); refuse({ ...BASE_ENV, AGENT_BRAIN: "gpt" });
    // 까닭에는 값이 들어가지 않는다 — 이름만
    for (const env of [{ AGENT_RUNNER_KEY: "short-MARK-key", ANTHROPIC_API_KEY: CLAUDE_KEY }, { AGENT_RUNNER_KEY: KEY }, { ...BASE_ENV, AGENT_BRAIN: "scripted" }]) assert.ok(!/MARK/.test(refuse(env).join()), "까닭에 값이 없다");
    const ok = readConfig(BASE_ENV);
    assert.ok(ok.ok);
    assert.deepEqual({ ...ok.config, runnerKey: "" }, { runnerKey: "", allowedOrigins: [ORIGIN, "https://app.oneulstart.com"], maxConcurrent: 2, handoffTimeoutMs: 30 * 60_000, runMaxMs: 25 * 60_000, runMaxSteps: 45, runUsd: 1, dailyUsd: 5, dailyRuns: 10, ownerDailyUsd: 2, ownerDailyRuns: 5, summaryTtlMs: 24 * 3_600_000, drainMaxMs: 25 * 60_000, brain: "claude", verify: false, selfHosts: [], postHosts: [], port: 18311, host: "127.0.0.1" }, "기본 상한");
    // 준비된 게시물의 사진을 받아 올 호스트 — 따로 적어 준 것만(기본은 비어 있어 그 일을 받지 않는다)
    const withPost = readConfig({ ...BASE_ENV, AGENT_POST_FILE_HOSTS: " Files.Example.co , cdn.example.com " });
    assert.ok(withPost.ok); assert.deepEqual(withPost.config.postHosts, ["files.example.co", "cdn.example.com"]);
    assert.ok(ok.warnings.some((text) => /AGENT_VAULT_KEY/.test(text)), "금고 열쇠가 없으면 금고만 끈다고 알린다(시작은 한다)");
    const verify = readConfig({ AGENT_RUNNER_KEY: KEY, AGENT_BRAIN: "scripted", [VERIFY_ENV]: "1" });
    assert.ok(verify.ok && verify.config.brain === "scripted" && verify.config.verify && verify.warnings.some((text) => /검증 전용/.test(text)), "검증 스위치는 켜지면 경고한다");
    assert.ok(readConfig({ ...BASE_ENV, [VERIFY_ENV]: "true" }).ok && !(readConfig({ ...BASE_ENV, [VERIFY_ENV]: "true" }) as { config: { verify: boolean } }).config.verify, "스위치는 정확히 1 일 때만");
  }

  // ── 2) 인증 표 — 서버끼리
  {
    const h = harness();
    const made = await h.start(OWNER_A);
    assert.equal(made.status, 200);
    const id = String(made.json.runId);
    assert.match(id, /^run-[0-9a-f]{20}$/);
    await h.settle(id);
    const health = await h.call("GET", "/healthz", undefined, {});
    assert.equal(health.status, 200); assert.deepEqual(health.body, { ok: true, draining: false, active: 1 }, "healthz 는 살아 있음 · 내려가는 중인가 · 남은 일 수(숫자)만 — 손님 · 작업 번호가 없다");
    const guarded: Array<[string, string]> = [["GET", `/runs/${id}`], ["POST", "/runs"], ["POST", `/runs/${id}/stop`], ["GET", "/runs"], ["GET", "/"], ["GET", "/vault"], ["POST", "/healthz"], ["GET", "/healthz/"], ["GET", `/runs/${id}/live`], ["DELETE", `/runs/${id}`], ["GET", "/runs/없는-작업-MARK"]];
    const wrong: Array<Record<string, string>> = [{}, { [AGENT_KEY_HEADER]: "" }, { [AGENT_KEY_HEADER]: `${KEY}x` }, { [AGENT_KEY_HEADER]: KEY.slice(1) }, { [AGENT_KEY_HEADER]: "x".repeat(KEY.length) }, { authorization: `Bearer ${KEY}` }, { "x-agent-key-2": KEY }];
    for (const [method, path] of guarded) for (const headers of wrong) {
      const reply = await h.call(method, path, { owner: OWNER_B, planId: "p", recipeId: TEST_RECIPE.id, vault: FULL_VAULT }, headers);
      assert.equal(reply.status, 401, `${method} ${path} ${JSON.stringify(Object.keys(headers))}`);
      assert.deepEqual(reply.body, { error: "unauthorized" });
      assert.equal(reply.bodyRead, false, "열쇠가 틀리면 본문을 읽지도 않는다");
    }
    assert.equal(h.core.activeCount, 1, "열쇠 없는 요청은 작업을 만들지 못한다");
    // 맞는 열쇠
    const got = await h.state(id);
    assert.equal(got.owner, OWNER_A); assert.equal(got.planId, "plan-1"); assert.equal(got.status, "needs_human");
    assert.equal((await h.call("GET", "/runs/run-00000000000000000000")).status, 404);
    assert.equal((await h.call("GET", "/nope")).status, 404);
    for (const bad of [null, [], "x", { owner: "", planId: "p", recipeId: TEST_RECIPE.id, vault: {} }, { owner: "a b", planId: "p", recipeId: TEST_RECIPE.id, vault: {} }, { owner: "short-owner", planId: "p", recipeId: TEST_RECIPE.id, vault: {} }, { owner: `${OWNER_B}x`, planId: "p", recipeId: TEST_RECIPE.id, vault: {} }, { owner: OWNER_B, planId: "p p", recipeId: TEST_RECIPE.id, vault: {} }, { owner: OWNER_B, planId: "p", recipeId: TEST_RECIPE.id }, { owner: OWNER_B, planId: "p", recipeId: TEST_RECIPE.id, vault: "x" }, { owner: OWNER_B, recipeId: TEST_RECIPE.id, vault: {} }]) assert.equal((await h.call("POST", "/runs", bad)).status, 400, JSON.stringify(bad));
    assert.deepEqual((await h.start(OWNER_B, SOON_RECIPE.id)).body, { error: "recipe_unavailable" }, "준비되지 않은 일은 돌리지 않는다");
    assert.deepEqual((await h.start(OWNER_B, "없는-일")).body, { error: "recipe_unavailable" });

    // ── 손님 기기(WebSocket) 인증 표
    const live = (token: string | null, origin: string | null = ORIGIN, path = `/runs/${id}/live`) => h.core.authorizeLive({ path, token, origin: origin ?? undefined });
    const good = await h.token(id, OWNER_A);
    tokens.push(good);
    const pass = await live(good);
    assert.ok(pass.ok && pass.runId === id && pass.exp === Math.floor(h.clock.at / 1000) + 300);
    assert.ok((await live(good, `${ORIGIN}/`)).ok, "Origin 끝의 / 는 같은 것");
    assert.ok((await live(good, "https://app.oneulstart.com")).ok);
    // 한 글자 바꾸기 — 그 자리의 글자를 반드시 '다른' 글자로 바꾼다. 끝 두 글자를 정해 둔 글자(AA)로 덮으면 원래 값이 같을 때(약 1,000번에 한 번) 바뀐 것이 없어 통과해 버린다.
    //   서명의 첫 · 가운데 글자(여섯 비트가 다 서명 값)와 내용의 한 글자를 각각 바꾼다
    const swap = (text: string, at: number) => `${text.slice(0, at)}${text[at] === "A" ? "B" : "A"}${text.slice(at + 1)}`;
    const dot = good.indexOf(".");
    const changed = [swap(good, dot + 1), swap(good, dot + 20), swap(good, 10)];
    assert.ok(dot > 0 && changed.every((token) => token !== good && token.length === good.length));
    const tampered = async (_: string) => Promise.all(changed.map((token) => live(token)));
    const cases: Array<[string, Awaited<ReturnType<typeof live>>, number]> = [
      ["Origin 없음", await live(good, null), 403], ["다른 Origin", await live(good, "https://evil.example"), 403], ["http Origin", await live(good, "http://oneulstart.com"), 403], ["닮은 Origin", await live(good, "https://oneulstart.com.evil.example"), 403],
      ["입장권 없음", await live(null), 401], ["빈 입장권", await live(""), 401], ["열쇠를 입장권 자리에", await live(KEY), 401],
      ["만료", await live(await h.token(id, OWNER_A, -1)), 401], ["다른 손님", await live(await h.token(id, OWNER_B)), 401], ["다른 작업의 입장권", await live(await h.token("run-11111111111111111111", OWNER_A)), 401],
      ["다른 열쇠로 만든 입장권", await live(await h.token(id, OWNER_A, 300, "z".repeat(40))), 401], ...(await tampered(good)).map((result, at): [string, Awaited<ReturnType<typeof live>>, number] => [`한 글자 바뀜 ${at}`, result, 401]),
      ["없는 작업", await live(await h.token("run-22222222222222222222", OWNER_A), ORIGIN, "/runs/run-22222222222222222222/live"), 404], ["길이 다름", await live(good, ORIGIN, `/runs/${id}`), 401], ["길이 다름 2", await live(good, ORIGIN, `/runs/${id}/live/x`), 401],
    ];
    for (const [name, result, status] of cases) assert.deepEqual(result, { ok: false, status }, name);
    // 만료 직전까지는 통하고, 만료 시각부터는 안 통한다
    const short = await h.token(id, OWNER_A, 10);
    h.clock.at += 9_000; assert.ok((await live(short)).ok);
    h.clock.at += 1_000; assert.equal((await live(short)).ok, false);
    await h.call("POST", `/runs/${id}/stop`); await h.settle(id);
    keep(h);
  }

  // ── 3) 흐름: 붙기 → 넘겨받기 입력 → 이어 가기 → 끝
  {
    const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
    const h = harness({}, { sealedFor: (owner) => vault.forCustomer(owner) });
    const id = String((await h.start(OWNER_A)).json.runId);
    const waiting = await h.settle(id);
    assert.equal(waiting.handoff?.reason, "login"); assert.equal(waiting.handoff?.offerSave, true, "일반 사이트는 로그인 저장을 물을 수 있다");
    const site = h.sites[0];
    const auth = await h.core.authorizeLive({ path: `/runs/${id}/live`, token: await h.token(id, OWNER_A), origin: ORIGIN });
    assert.ok(auth.ok);
    const a = h.sink();
    const session = h.core.attach(id, auth.exp, a.out);
    assert.equal(a.got[0].event, "hello", "맨 먼저 받는 입력 · 살아 있음 간격을 알린다(예전 화면은 모르는 사건이라 버린다)");
    assert.equal(a.got[1].event, "state"); assert.equal((a.got[1].data as PublicRun).status, "needs_human");
    // 손님이 넘겨받아 로그인한다
    session.onMessage(await h.tapMessage(site, "아이디")); await tick();
    session.onMessage({ type: "input", input: { type: "text", text: HUMAN_TEXT } }); await tick();
    session.onMessage(await h.tapMessage(site, "로그인")); await tick();
    assert.equal(site.page, "form", "손님 입력이 브라우저에 닿았다");
    // 모양이 틀린 것 · 모르는 것은 버린다
    for (const bad of [null, "resume", [], { type: "stop" }, { type: "input" }, { type: "input", input: "tap" }, { type: "input", input: { type: "tap", x: 2, y: 0.5 } }, { type: "input", input: { type: "text", text: "가".repeat(201) } }, { type: "input", input: { type: "navigate", url: "https://evil.example" } }, { type: "navigate", url: "https://evil.example" }]) session.onMessage(bad);
    // 감싸지 않은 옛 모양(개발용 POST 본문)은 받지 않는다 — 약속은 {type:"input", input}
    const formBefore = site.log.length;
    session.onMessage({ type: "tap", x: 0.1, y: 0.1 }); await tick();
    assert.equal(site.log.length, formBefore, "약속과 다른 모양의 입력은 브라우저에 닿지 않는다");
    await tick();
    assert.equal((await h.state(id)).status, "needs_human", "틀린 메시지로는 아무 일도 일어나지 않는다");
    session.onMessage({ type: "resume", saveLogin: true });
    const second = await h.settle(id, waiting);
    assert.equal(second.handoff?.reason, "submit"); assert.equal(second.handoff?.offerSave, false);
    assert.equal((await vault.refs(OWNER_A)).length, 1, "동의한 일반 사이트의 로그인은 저장된다");
    assert.equal(site.agent("click").filter((item) => item.label === "제출").length, 0, "에이전트는 제출을 누르지 않았다");
    session.onMessage(await h.tapMessage(site, "제출")); await tick();
    session.onMessage({ type: "resume" });
    const done = await h.settle(id, second);
    assert.equal(done.status, "done"); assert.equal(done.result?.value, "R-20261203-0001"); assert.equal(done.owner, OWNER_A);
    await tick(); await tick();
    assert.deepEqual(a.closed, [{ code: CLOSE_RUN_ENDED, reason: "ended" }], "끝나면 통로를 닫는다");
    assert.equal(site.closed, true); assert.deepEqual(h.disposed, [id], "끝나면 브라우저를 닫고 프로필을 지운다");
    assert.equal(h.core.activeCount, 0);
    // 상태 · 보관한 요약 · 손님에게 간 메시지에 손님 입력이 없다
    const everything = JSON.stringify([done, h.summaries.all(), a.got]);
    assert.ok(!everything.includes(HUMAN_TEXT), "손님이 친 글은 어디에도 남지 않는다");
    assert.ok(!/"(frame|screenshot|cookie)"/.test(JSON.stringify([done, h.summaries.all()])), "상태에 화면 그림이 없다");
    // 끝난 작업에 다시 붙으면 마지막 상태를 받고 닫힌다
    const late = h.sink();
    h.core.attach(id, auth.exp, late.out);
    assert.equal((late.got[0].data as PublicRun).status, "done"); assert.equal(late.closed[0].code, CLOSE_RUN_ENDED);
    assert.deepEqual((await h.call("POST", `/runs/${id}/stop`)).body, { ok: true });
    keep(h);
  }

  // ── 4) 상한
  {
    // 손님당 1개 · 동시 실행 2개
    const h = harness({ AGENT_GLOBAL_DAILY_RUN_LIMIT: "3" });
    const first = String((await h.start(OWNER_A)).json.runId);
    const again = await h.start(OWNER_A);
    assert.equal(again.status, 409); assert.deepEqual(again.body, { reason: "owner_active", runId: first }, "같은 손님은 돌고 있는 작업을 돌려받는다");
    const second = String((await h.start(OWNER_B)).json.runId);
    const third = await h.start(OWNER_C);
    assert.equal(third.status, 429); assert.deepEqual(third.body, { reason: "busy", pollAfterS: 2 }, "바쁨에는 다시 물을 초(lib/agent/remote/session-ready.ts)");
    assert.equal(h.sites.length, 2, "상한에 걸린 요청은 브라우저를 열지 않는다");
    // 동시에 들어와도 상한을 넘지 못한다
    const burst = harness();
    const replies = await Promise.all(["o1", "o2", "o3", "o4", "o5"].map((owner) => burst.start(alias(owner))));
    assert.deepEqual(replies.map((reply) => reply.status).sort(), [200, 200, 429, 429, 429]);
    assert.equal(burst.core.activeCount, 2);
    await burst.core.shutdown(); keep(burst);

    // 넘겨받기 대기 상한 — 넘으면 작업을 닫고 브라우저 · 프로필을 지운다
    await h.settle(first); await h.settle(second);
    await h.advance(h.config.handoffTimeoutMs - 1000);
    assert.equal((await h.state(first)).status, "needs_human", "상한 전에는 기다린다");
    await h.advance(1000);
    const timedOut = await h.state(first);
    assert.equal(timedOut.status, "stopped"); assert.equal(timedOut.ended, HANDOFF_TIMEOUT_REASON);
    assert.ok(h.sites[0].closed && h.sites[1].closed && h.disposed.includes(first) && h.disposed.includes(second));
    assert.equal(h.core.activeCount, 0, "닫힌 작업은 자리를 비운다");

    // 하루 시작 횟수(3번) — 상한에 걸린 요청(busy · owner_active)은 세지 않는다
    const thirdRun = await h.start(OWNER_C);
    assert.equal(thirdRun.status, 200);
    const over = await h.start(OWNER_A);
    assert.equal(over.status, 429); assert.deepEqual(over.body, { reason: "server_limit" }, "서버 전체 하루 횟수 — 손님 A 는 1번만 썼어도 거절(서버 한도)");
    assert.equal(h.sites.length, 3, "하루 상한에 걸리면 브라우저를 열지 않는다");
    // 한국 자정이 지나면 새로 센다
    assert.equal(kstDay(Date.parse("2026-12-03T14:59:59Z")), "2026-12-03"); assert.equal(kstDay(Date.parse("2026-12-03T15:00:00Z")), "2026-12-04"); assert.equal(kstDay(Date.parse("2026-12-31T15:00:00Z")), "2027-01-01");
    { const run = String(thirdRun.json.runId); const before = await h.settle(run); await h.call("POST", `/runs/${run}/stop`); await h.settle(run, before); }
    h.clock.at = Date.parse("2026-12-03T15:00:01Z");
    assert.equal((await h.start(OWNER_A)).status, 200, "다음 날(한국 시간)에는 다시 돈다");
    assert.deepEqual([...h.ledgers.keys()].sort(), ["2026-12-03", "2026-12-04"]);
    await h.core.shutdown(); keep(h);
  }
  {
    // 하루 금액 — 장부에 이미 쓴 돈이 상한에 닿았으면 시작하지 않는다
    const h = harness({ AGENT_GLOBAL_DAILY_USD_LIMIT: "5" });
    const spent: Ledger = { version: 1, totalUsd: 4.99, runs: [] };
    h.ledgers.set(kstDay(START), memoryLedger(spent));
    assert.deepEqual((await h.start(OWNER_A)).body, { reason: "server_limit" }, "서버 전체 하루 금액");
    assert.equal(h.sites.length, 0);
    keep(h);

    // 여러 실행이 한 장부를 함께 쓴다 — 서로의 줄을 지우지 않고, 남이 쓴 돈까지 합쳐 상한 직전에 멈춘다
    const store = memoryLedger();
    const limits = { runUsd: 1, totalUsd: 0.5, maxRuns: 10, maxCalls: 40 };
    const one = new CostMeter({ store, model: CLAUDE_BRAIN_MODEL, limits }), two = new CostMeter({ store, model: CLAUDE_BRAIN_MODEL, limits });
    one.begin("run-a", "x"); two.begin("run-b", "x");
    const usage = { input_tokens: 50_000, output_tokens: 1_000 };
    assert.equal(one.check(), null); one.add(usage);
    assert.equal(two.check(), null); two.add(usage);
    one.add(usage);
    const ledger = store.current()!;
    assert.equal(ledger.runs.length, 2, "두 실행의 줄이 모두 남는다");
    assert.equal(ledger.runs.find((run) => run.id === "run-a")!.calls, 2); assert.equal(ledger.runs.find((run) => run.id === "run-b")!.calls, 1);
    assert.ok(Math.abs(ledger.totalUsd - 3 * 0.11) < 1e-9, "누적은 셋을 합친 값");
    // run-b 는 0.11달러만 썼지만 하루 누적(0.33)에 다음 한 번을 더하면 0.5 를 넘는다 → 부르기 전에 멈춘다
    assert.match(two.check() ?? "", /전체 비용 상한/, "남이 쓴 돈까지 합쳐서 멈춘다");
    // 한 실행 상한
    const solo = new CostMeter({ store: memoryLedger(), model: CLAUDE_BRAIN_MODEL, limits: { runUsd: 1, totalUsd: 5, maxRuns: 10, maxCalls: 40 } });
    solo.begin("run-c", "x");
    for (let i = 0; i < 20 && solo.check() === null; i++) solo.add(usage);
    assert.ok(solo.runUsd < 1, "한 실행 상한(1달러)을 넘기 전에 멈춘다"); assert.match(solo.check() ?? "", /한 실행 비용 상한/);
  }
  {
    // 걸음 수 상한 · 입장권 만료
    let n = 0;
    const h = harness({ AGENT_RUN_MAX_STEPS: "5" }, { brain: () => listBrain([{ kind: "navigate", url: "https://apply.test/" }, () => ({ kind: "scroll", dy: 100 + n++, note: BRAIN_NOTE })]) });
    const id = String((await h.start(OWNER_A, TEST_RECIPE.id, { viewport: { width: 99999, height: "x" } })).json.runId);
    const ended = await h.settle(id);
    assert.equal(ended.status, "failed"); assert.match(ended.ended ?? "", /걸음이 너무 많아져서/);
    assert.ok(ended.steps.some((step) => step.text === BRAIN_NOTE), "걸음 기록에는 두뇌의 말이 남는다(로그에는 없다)");
    keep(h);

    const live = harness();
    const run = String((await live.start(OWNER_A)).json.runId);
    await live.settle(run);
    const auth = await live.core.authorizeLive({ path: `/runs/${run}/live`, token: await live.token(run, OWNER_A, 60), origin: ORIGIN });
    assert.ok(auth.ok);
    const s = live.sink();
    const session = live.core.attach(run, auth.exp, s.out);
    await live.advance(59_000); assert.equal(s.closed.length, 0);
    await live.advance(1_000);
    assert.deepEqual(s.closed, [{ code: CLOSE_TOKEN_EXPIRED, reason: "token_expired" }], "입장권이 만료되면 구분되는 번호로 끊는다");
    // 끊긴 통로로 온 입력은 받지 않는다 — 작업은 그대로 기다린다(새 입장권으로 다시 붙으면 된다)
    session.onMessage({ type: "resume" }); await tick();
    assert.equal((await live.state(run)).status, "needs_human");
    assert.ok((await live.core.authorizeLive({ path: `/runs/${run}/live`, token: await live.token(run, OWNER_A), origin: ORIGIN })).ok);
    await live.core.shutdown(); keep(live);
  }

  // ── 5) 정부 사이트는 로그인 저장을 받지 않는다
  {
    for (const site of ["hometax.go.kr", "www.hometax.go.kr", "https://hometax.go.kr/", "https://teht.hometax.go.kr/x?y=1", "wetax.go.kr", "www.gov.kr", "gov.kr", "https://www.startbiz.go.kr/", "k-startup.go.kr", "4insure.or.kr", "HOMETAX.GO.KR", "", "://"]) assert.equal(loginSaveAllowed(site), false, `저장을 받지 않는다: ${site}`);
    for (const site of ["apply.test", "sell.smartstore.naver.com", "127.0.0.1:60312", "http://127.0.0.1:60312/login", "evilgo.kr", "go.kr.example.com"]) assert.equal(loginSaveAllowed(site), true, `일반 사이트: ${site}`);
    for (const recipe of AGENT_RECIPES) if (recipe.site && /(\.go\.kr|gov\.kr)$/.test(new URL(recipe.site.url).hostname)) assert.equal(loginSaveAllowed(recipe.site.url), false, recipe.id);
    assert.equal(loginSaveAllowed(findRecipe("biz-registration")!.site!.url), false, "사업자등록(홈택스)");

    const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
    const h = harness({}, { sealedFor: (owner) => vault.forCustomer(owner) });
    h.nextHost.value = "hometax.go.kr";
    const id = String((await h.start(OWNER_A, GOV_RECIPE.id)).json.runId);
    const waiting = await h.settle(id);
    assert.equal(waiting.handoff?.reason, "login"); assert.equal(waiting.handoff?.offerSave, false, "저장할지 묻지 않는다");
    const auth = await h.core.authorizeLive({ path: `/runs/${id}/live`, token: await h.token(id, OWNER_A), origin: ORIGIN });
    assert.ok(auth.ok);
    const s = h.sink();
    const session = h.core.attach(id, auth.exp, s.out);
    session.onMessage(await h.tapMessage(h.sites[0], "로그인")); await tick();
    // 저장하라는 답이 와도 무시한다
    session.onMessage({ type: "resume", saveLogin: true });
    const next = await h.settle(id, waiting);
    assert.equal(next.handoff?.reason, "submit");
    assert.equal((await vault.refs(OWNER_A)).length, 0, "정부 사이트의 로그인은 금고에 들어가지 않는다");
    assert.ok(!next.steps.some((step) => /저장했어요/.test(step.text)));
    await h.core.shutdown(); keep(h);
  }

  // ── 6) 허용 사이트 · 사업 정보 · 다시 뜸 · 내려감
  {
    assert.deepEqual(AGENT_RECIPES.filter((recipe) => targetOf(recipe)).map((recipe) => [recipe.id, targetOf(recipe)!.allow]), [["biz-registration", ["hometax.go.kr"]]], "지금 돌릴 수 있는 일은 사업자등록(홈택스) 하나");
    assert.equal(targetOf(SOON_RECIPE), null); assert.equal(targetOf({ ...TEST_RECIPE, mode: "guide" }), null, "화면을 띄우는 방식(screen)만"); assert.equal(targetOf({ ...TEST_RECIPE, site: undefined }), null); assert.equal(targetOf({ ...TEST_RECIPE, site: { name: "x", url: "http://apply.test/" } }), null, "https 만");
    assert.deepEqual(cleanVault({ bizName: "달빛", ssn: "900101-1234567", address: "가".repeat(301), items: 3, openDate: "" }), { bizName: "달빛" }, "아는 칸의 짧은 글만 받는다");
    assert.equal(cleanVault(null), null); assert.equal(cleanVault(["x"]), null);

    // 검증 전용 스위치 — 켜면 가짜 사이트로만 간다(허용 목록도 그것 하나)
    const verify = harness({ [VERIFY_ENV]: "1", AGENT_BRAIN: "scripted", ANTHROPIC_API_KEY: undefined }, { verifyTarget: { allow: ["127.0.0.1:60312"], start: "http://127.0.0.1:60312/" }, brain: () => createScriptedBrain({ start: "http://127.0.0.1:60312/" }) });
    const vid = String((await verify.start(OWNER_A, "biz-registration")).json.runId);
    await verify.settle(vid);
    assert.deepEqual(verify.sites[0].agent("goto").map((item) => item.text), ["http://127.0.0.1:60312/"], "검증 중에는 홈택스에 가지 않는다");
    await verify.core.shutdown(); keep(verify);

    const h = harness();
    const done = String((await h.start(OWNER_A)).json.runId);
    { const before = await h.settle(done); await h.call("POST", `/runs/${done}/stop`); await h.settle(done, before); }
    const running = String((await h.start(OWNER_B)).json.runId);
    await h.settle(running);
    // 프로세스가 갑자기 죽었다 치고 — 같은 보관소로 새 서버가 뜬다
    const saved = h.summaries;
    const reborn = harness({}, { summaries: saved });
    reborn.clock.at = h.clock.at + 60_000;
    assert.deepEqual(reborn.core.recover(), { interrupted: 1, removed: 0 });
    const cut = await reborn.state(running);
    assert.equal(cut.status, "stopped"); assert.equal(cut.ended, RESTART_REASON); assert.equal(cut.steps[cut.steps.length - 1].text, RESTART_REASON); assert.equal(cut.handoff, null);
    assert.equal((await reborn.state(done)).status, "stopped", "끝난 작업의 결과는 다시 떠도 조회된다");
    assert.equal((await reborn.state(done)).owner, OWNER_A);
    assert.equal(reborn.core.activeCount, 0, "돌던 작업이 자리를 잡고 있지 않다");
    // 24시간 뒤에는 지운다
    reborn.clock.at += 24 * 3_600_000 - 61_000;
    assert.equal(reborn.core.sweep(), 0);
    reborn.clock.at += 61_000;
    assert.equal(reborn.core.sweep(), 2);
    assert.equal((await reborn.call("GET", `/runs/${done}`)).status, 404);
    keep(reborn);

    // 내려갈 때(SIGTERM) — 도는 작업을 모두 닫고 브라우저 · 프로필을 정리한다. 새 작업은 받지 않는다
    const s = h.sink();
    const auth = await h.core.authorizeLive({ path: `/runs/${running}/live`, token: await h.token(running, OWNER_B), origin: ORIGIN });
    assert.ok(auth.ok);
    h.core.attach(running, auth.exp, s.out);
    await h.core.shutdown();
    assert.ok(h.sites.every((site) => site.closed), "브라우저가 하나도 남지 않는다");
    assert.deepEqual(h.disposed.sort(), [done, running].sort());
    assert.equal((s.got[s.got.length - 1].data as PublicRun).ended, RESTART_REASON, "손님 화면에 까닭이 간다");
    assert.equal(s.closed[0].code, CLOSE_RUN_ENDED);
    assert.equal((await h.start(OWNER_C)).status, 503);
    keep(h);
  }

  // ── 7) 로그 — 정해진 모양의 줄뿐이고 민감한 값이 0번
  {
    const h = harness();
    // 이상한 요청들: 경로 · 방법 · 머리글에 표식을 넣어 본다
    await h.call("GET", `/runs/${HUMAN_TEXT}?token=${KEY}`);
    await h.call(`${HUMAN_TEXT}`, "/runs");
    await h.call("GET", `/${CLAUDE_KEY}`, undefined, { [AGENT_KEY_HEADER]: KEY, "x-extra": HUMAN_TEXT });
    await h.core.authorizeLive({ path: `/runs/${HUMAN_TEXT}/live`, token: KEY, origin: `https://${HUMAN_TEXT}.example` });
    keep(h);
    // run end 끝의 unchecked=숫자 — 숫자 대조로 뺀 줄 수(lib/agent/run/number-guard.ts · 화면 글 대신 남기는 유일한 값, 숫자만)
    // 그 뒤 calls=호출 수 와 도구 이름(:결과 종류)=수 묶음 — 이름과 숫자뿐(lib/agent/run/call-log.ts callTally)
    const shape = /^(?:(?:GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|\?) (?:\/healthz|\/runs|\/runs\/:id|\/runs\/:id\/stop|other) \d{3} \d+ms(?: run=run-[0-9a-f]{20})?|WS \/runs\/:id\/live \d{3} \d+ms(?: run=run-[0-9a-f]{20})?|run start run=run-[0-9a-f]{20} recipe=[a-z0-9-]+(?: autonomy=(?:ask_all|ask_irreversible|max_auto))?|run end run=run-[0-9a-f]{20} status=(?:done|failed|stopped) steps=\d+ usd=\d+\.\d{4} unchecked=\d+ calls=\d+(?: \(?[a-z_]+\)?(?::[a-z_]+)?=\d+(?:,\(?[a-z_]+\)?(?::[a-z_]+)?=\d+)*)?)$/;
    assert.ok(allLogs.length > 150, `로그가 충분히 쌓였다(${allLogs.length}줄)`);
    for (const line of allLogs) assert.match(line, shape, `정해진 모양이 아닌 로그: ${line}`);
    const text = allLogs.join("\n");
    assert.ok(tokens.length > 0);
    const secrets = ["MARK", KEY, CLAUDE_KEY, HUMAN_TEXT, BRAIN_NOTE, OWNER_A, OWNER_B, ...tokens, ...Object.values(FULL_VAULT).map(String), "plan-1", "R-20261203-0001", "oneulstart.com"];
    for (const secret of secrets) assert.equal(text.split(secret).length - 1, 0, `로그에 나오면 안 된다: ${secret.slice(0, 12)}…`);
    for (const kind of ["run start", "run end", "WS /runs/:id/live 101", "WS /runs/:id/live 401", "WS /runs/:id/live 403", "POST /runs 200", "POST /runs 429", "POST /runs 409", "GET /runs/:id 200", "POST /runs/:id/stop 200", "GET /healthz 200", "other 401"]) assert.ok(text.includes(kind), `이런 줄이 있어야 한다: ${kind}`);
  }

  console.log("agent-server ok");
}

main().catch((error) => { console.error(error); process.exit(1); });
