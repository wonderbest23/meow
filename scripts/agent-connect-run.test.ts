import assert from "node:assert/strict";
import type { AgentConnection } from "../lib/agent/connections";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { CONNECT_MAX_RETRY, CONNECT_RETRY_MESSAGE, createConnectBrain } from "../lib/agent/run/connect-brain";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { AgentRun } from "../lib/agent/run/runner";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import type { AgentAction, Brain, RunState, SealedAccess } from "../lib/agent/run/types";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FakeSite, FULL_VAULT, spyBrain, TEST_RECIPE, testSite } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type CoreDeps, type PublicRun } from "./agent-runner/remote/core";

/*
 * '연결하기' 작업의 규칙 — 가짜 브라우저로 엔진(runner.ts) · 대본(connect-brain.ts) · 작업 서버(core.ts)를 돌린다. 실제 AI · 실제 사이트 0번.
 * 1) 흐름: 로그인 화면을 열고 곧바로 손님에게 → 손님이 직접 로그인 → [다 했어요] → 확인 → 로그인 상태를 금고에 넣고 "○○를 연결했어요"
 * 2) 로그인이 안 됐으면 "아직 로그인되지 않은 것 같아요" 하고 다시 넘긴다(최대 2번). 그래도 안 되면 멈추고, 아무것도 저장하지 않는다
 * 3) 저장을 받지 않는 사이트(정부)는 연결하기에서도 저장하지 않는다
 * 4) AI 를 부르지 않는다 — 두뇌를 만들지도 않고, 비용 장부에는 0원 한 줄이 남는다
 * 5) 평문(손님이 친 아이디 · 비밀번호 · 로그인 상태)이 상태 · 기록 · 로그 · 요약 · 저장소 어디에도 0번
 * 6) 대본은 이동 · 손님에게 넘기기 · 끝 · 멈춤만 낸다(아무 칸도 누르거나 채우지 않는다). 막는 화면이면 손님에게 넘기지 않고 '연결하지 못했어요'
 * 7) 그 사이트의 일을 시작하면 저장해 둔 로그인 상태를 먼저 되돌려 로그인 없이 진행한다. 통하지 않으면 손님에게 넘기고 새 상태로 갈아 넣는다
 * 8) 금고 저장소가 안 될 때: 일은 이어지고('저장하지 못했어요'), 연결하기는 '저장하지 못했어요'로 끝난다
 * 9) 작업 서버: { kind: "connect", connectionId } — 시작할 수 없는 서비스 400, 금고가 꺼져 있으면 503, 손님당 1개 · 하루 상한은 같다
 */
const USER_ID = "손님-아이디-MARK-7731", USER_PW = "손님-비밀번호-MARK-4402";
const KEY = `runner-key-MARK-${"k".repeat(40)}`;
const OWNER = "MARK-owner-a".padEnd(32, "x"), OWNER_B = "MARK-owner-b".padEnd(32, "x");
const SHOP: AgentConnection = { id: "test-shop", name: "시험 가게", category: "sell", summary: "시험이에요.", loginUrl: "https://apply.test/", site: "apply.test", allow: ["apply.test"], loginPage: [/\/login$/], keepDays: 30, status: "ready", verified: true, probe: { at: "2026-12-03", headless: "ok", headed: "ok" } };
const GOV: AgentConnection = { ...SHOP, id: "test-gov", name: "시험 정부", loginUrl: "https://hometax.go.kr/", site: "hometax.go.kr", allow: ["hometax.go.kr"] };
const connectRecipe = (connection: AgentConnection) => ({ ...TEST_RECIPE, id: `connect:${connection.id}`, title: `${connection.name} 연결`, site: { name: connection.name, url: connection.loginUrl }, fields: [] });
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

async function humanLogin(site: FakeSite, run: AgentRun) {
  await site.humanTap(run, "아이디"); await run.humanInput({ type: "text", text: USER_ID });
  await site.humanTap(run, "비밀번호"); await run.humanInput({ type: "text", text: USER_PW });
  await site.humanTap(run, "로그인");
}

async function makeVault() {
  const store = new MemorySealedStore();
  const vault = new SealedVault(store, await ephemeralKeyRing());
  return { store, vault };
}

function connectRun(connection: AgentConnection, site: FakeSite, sealed: SealedAccess | undefined, seen: RunState[] = [], brain: Brain = createConnectBrain(connection)) {
  return new AgentRun({ id: "run-c", recipe: connectRecipe(connection), vault: {}, brain, driver: site, allow: connection.allow, sealed, stepDelayMs: 0, connect: { site: connection.site, label: `${connection.name} 로그인` }, onChange: (state) => seen.push(state) });
}

async function main() {
  // 1) 흐름
  {
    const { store, vault } = await makeVault();
    const site = testSite(), seen: RunState[] = [], inputs: Parameters<Brain["next"]>[0][] = [];
    const run = connectRun(SHOP, site, vault.forCustomer(OWNER), seen, spyBrain(createConnectBrain(SHOP), inputs));
    let state = await run.start();
    assert.equal(state.status, "needs_human"); assert.equal(state.handoff?.reason, "login");
    assert.equal(state.handoff?.offerSave, false, "연결이 곧 동의 — '다음부터 자동으로 로그인'을 따로 묻지 않는다");
    assert.equal(state.handoff?.retry, undefined);
    assert.equal(state.handoff?.message, "시험 가게에 직접 로그인해 주세요");
    assert.deepEqual(site.agent("click"), [], "에이전트는 아무것도 누르지 않는다"); assert.deepEqual(site.agent("type"), []);
    assert.equal(store.dump().length, 0, "로그인 전에는 아무것도 저장하지 않는다");
    await humanLogin(site, run);
    state = await run.resume();
    assert.equal(state.status, "done"); assert.equal(state.result?.summary, "시험 가게를 연결했어요");
    assert.ok(state.steps.some((step) => step.text === "로그인 상태를 안전하게 저장했어요"));
    const rows = store.dump();
    assert.equal(rows.length, 1); assert.equal(rows[0].site, "apply.test"); assert.equal(rows[0].kind, "session"); assert.equal(rows[0].label, "시험 가게 로그인"); assert.equal(rows[0].customerId, OWNER);
    assert.equal(site.closed, true, "끝나면 브라우저를 닫는다");
    // 6) 대본이 낸 걸음
    assert.deepEqual(site.log.filter((item) => item.by === "agent").map((item) => item.what), ["goto"], "에이전트가 한 일은 로그인 화면 열기 하나");
    // 5) 평문 0번
    const everything = JSON.stringify([state, seen, rows, inputs, vault]);
    for (const secret of [USER_ID, USER_PW, site.session]) assert.ok(!everything.includes(secret), `상태 · 기록 · 저장소 · 두뇌에게 간 것에 평문: ${secret.slice(0, 8)}…`);
    assert.ok(inputs.every((input) => input.sealed.every((ref) => Object.keys(ref).sort().join() === "id,kind,label,site")), "두뇌가 보는 금고는 겉모습뿐");
  }

  // 2) 로그인이 안 됐을 때 — 다시 넘김(최대 2번) → 멈춤
  {
    const { store, vault } = await makeVault();
    const site = testSite();
    const run = connectRun(SHOP, site, vault.forCustomer(OWNER));
    let state = await run.start();
    for (let again = 1; again <= CONNECT_MAX_RETRY; again++) {
      state = await run.resume();
      assert.equal(state.status, "needs_human", `${again}번째 다시 넘김`); assert.equal(state.handoff?.reason, "login");
      assert.equal(state.handoff?.message, CONNECT_RETRY_MESSAGE); assert.equal(state.handoff?.retry, true, "화면이 '아직 로그인되지 않은 것 같아요'를 보일 수 있다");
      assert.equal(state.handoff?.offerSave, false);
    }
    state = await run.resume();
    assert.equal(state.status, "failed"); assert.match(state.ended ?? "", /로그인을 확인하지 못했어요/);
    assert.equal(store.dump().length, 0, "로그인이 확인되지 않으면 저장하지 않는다");
    assert.equal(state.steps.filter((step) => step.text === CONNECT_RETRY_MESSAGE).length, CONNECT_MAX_RETRY);
    // 두 번째에 로그인하면 연결된다
    const site2 = testSite(), run2 = connectRun(SHOP, site2, vault.forCustomer(OWNER));
    await run2.start(); await run2.resume();
    await humanLogin(site2, run2);
    assert.equal((await run2.resume()).status, "done"); assert.equal(store.dump().length, 1);
    // 비밀번호 칸이 보이는 화면(주소는 로그인 화면이 아님)도 '아직 로그인 전'
    const brain = createConnectBrain({ ...SHOP, loginPage: [] });
    const history = [{ by: "agent" as const, action: { kind: "navigate" as const, url: SHOP.loginUrl }, outcome: "ok" as const }, { by: "human" as const, reason: "login" as const }];
    const pw = await brain.next({ goal: "", recipe: connectRecipe(SHOP), vault: {}, sealed: [], history, observation: { url: "https://apply.test/somewhere", title: "", text: "", elements: [{ label: "비밀번호", kind: "input", inputType: "password", rect: { x: 0, y: 0, w: 10, h: 10 } }] } });
    assert.equal(pw.kind, "ask_human");
  }

  // 3) 저장을 받지 않는 사이트
  {
    const { store, vault } = await makeVault();
    const site = testSite({ host: "hometax.go.kr" });
    const run = connectRun(GOV, site, vault.forCustomer(OWNER));
    await run.start(); await humanLogin(site, run);
    const state = await run.resume({ saveLogin: true });
    assert.equal(state.status, "done"); assert.match(state.result?.summary ?? "", /로그인 상태를 저장하지 않아요/);
    assert.equal(store.dump().length, 0, "정부 사이트는 연결하기에서도 저장하지 않는다");
    assert.ok(!state.steps.some((step) => /저장했어요/.test(step.text)));
  }

  // 6) 막는 화면 — 손님에게 넘기지 않는다
  {
    const blocked = createConnectBrain(SHOP);
    const history = [{ by: "agent" as const, action: { kind: "navigate" as const, url: SHOP.loginUrl }, outcome: "ok" as const }];
    const action = await blocked.next({ goal: "", recipe: connectRecipe(SHOP), vault: {}, sealed: [], history, observation: { url: "https://apply.test/sso/login", title: "Access Denied", text: "You don't have permission to access", elements: [] } });
    assert.equal(action.kind, "fail"); assert.match((action as Extract<AgentAction, { kind: "fail" }>).reason, /제가 대신 열지 못하게 해 두어서 연결하지 못했어요/);
    // 대본이 낼 수 있는 걸음의 종류
    const kinds = new Set<string>();
    for (const observation of [{ url: "about:blank", title: "", text: "" }, { url: "https://apply.test/login", title: "", text: "" }, { url: "https://apply.test/form", title: "", text: "" }, { url: "https://evil.example/", title: "", text: "" }])
      for (const humans of [0, 1, 2, 3, 4]) for (const navigated of [false, true])
        kinds.add((await createConnectBrain(SHOP).next({ goal: "", recipe: connectRecipe(SHOP), vault: FULL_VAULT, sealed: [], history: [...(navigated ? [history[0]] : []), ...Array.from({ length: humans }, () => ({ by: "human" as const, reason: "login" as const }))], observation: { ...observation, elements: [] } })).kind);
    assert.deepEqual([...kinds].sort(), ["ask_human", "done", "fail", "navigate"], "대본은 누르기 · 입력 · 금고 쓰기를 내지 않는다");
  }

  // 7) 연결한 뒤 그 사이트의 일 — 로그인 없이 진행
  {
    const { store, vault } = await makeVault();
    const sealed = vault.forCustomer(OWNER);
    const first = testSite(), connect = connectRun(SHOP, first, sealed);
    await connect.start(); await humanLogin(first, connect); await connect.resume();
    assert.equal(store.dump()[0].lastUsedAt, null);
    const site = testSite(), seen: RunState[] = [];
    const run = new AgentRun({ id: "run-r", recipe: TEST_RECIPE, vault: FULL_VAULT, brain: createScriptedBrain(), driver: site, allow: ["apply.test"], sealed, stepDelayMs: 0, onChange: (state) => seen.push(state) });
    const state = await run.start();
    assert.equal(state.status, "needs_human"); assert.equal(state.handoff?.reason, "submit", "로그인을 건너뛰고 신청서를 채운 뒤 제출 앞에서 넘긴다");
    assert.ok(!seen.some((item) => item.handoff?.reason === "login"), "로그인을 요구하지 않았다");
    assert.equal(state.steps[1].text, "저장해 둔 시험 가게 로그인을(를) 불러왔어요", "시작하자마자 되돌린다");
    assert.equal(site.agent("session").length, 1, "되돌리기는 한 번");
    assert.ok(store.dump()[0].lastUsedAt, "마지막으로 쓴 때가 적힌다");
    assert.ok(!JSON.stringify([state, seen]).includes(first.session), "되돌린 로그인 상태가 상태 · 기록에 없다");
    // 다른 손님 · 다른 사이트의 일에는 되돌리지 않는다
    const others = testSite();
    const otherRun = new AgentRun({ id: "run-o", recipe: TEST_RECIPE, vault: FULL_VAULT, brain: createScriptedBrain(), driver: others, allow: ["apply.test"], sealed: vault.forCustomer(OWNER_B), stepDelayMs: 0 });
    assert.equal((await otherRun.start()).handoff?.reason, "login", "남의 로그인 상태로 들어가지 않는다"); assert.equal(others.agent("session").length, 0);
    const elsewhere = testSite({ host: "other.test" });
    const elseRun = new AgentRun({ id: "run-e", recipe: { ...TEST_RECIPE, site: { name: "다른 곳", url: "https://other.test/" } }, vault: FULL_VAULT, brain: createScriptedBrain(), driver: elsewhere, allow: ["other.test"], sealed, stepDelayMs: 0 });
    assert.equal((await elseRun.start()).handoff?.reason, "login", "다른 사이트에는 넣지 않는다"); assert.equal(elsewhere.agent("session").length, 0);

    // 통하지 않는 로그인 상태 — 손님에게 넘기고, 새 상태로 갈아 넣는다
    const stale = await makeVault();
    await stale.vault.putSession(OWNER, "apply.test", "시험 가게 로그인", JSON.stringify({ cookie: "만료된-것" }));
    const oldId = stale.store.dump()[0].id;
    const site3 = testSite();
    const run3 = new AgentRun({ id: "run-s", recipe: TEST_RECIPE, vault: FULL_VAULT, brain: createScriptedBrain(), driver: site3, allow: ["apply.test"], sealed: stale.vault.forCustomer(OWNER), stepDelayMs: 0 });
    let state3 = await run3.start();
    assert.equal(state3.handoff?.reason, "login", "되돌렸는데도 로그인 화면이면 손님에게"); assert.equal(state3.handoff?.offerSave, false, "이미 맡긴 사이트 — 다시 묻지 않는다");
    await humanLogin(site3, run3);
    state3 = await run3.resume();
    assert.ok(state3.steps.some((step) => step.text === "로그인 상태를 새로 저장했어요"));
    assert.equal(stale.store.dump().length, 1); assert.notEqual(stale.store.dump()[0].id, oldId, "새 로그인 상태로 갈아 넣었다");
    let poured = ""; await stale.vault.use(OWNER, stale.store.dump()[0].id, "session", async (plain) => { poured = plain; });
    assert.ok(poured.includes(site3.session), "새로 넣은 것은 방금 로그인한 상태");
    assert.equal(state3.handoff?.reason, "submit");
  }

  // 8) 금고 저장소가 안 될 때
  {
    const { vault } = await makeVault();
    const good = vault.forCustomer(OWNER);
    const down: SealedAccess = { refs: async () => { throw new Error("저장소 MARK"); }, use: async () => { throw new Error("저장소 MARK"); }, saveSession: async () => { throw new Error("저장소 MARK"); } };
    const site = testSite();
    const run = new AgentRun({ id: "run-d", recipe: TEST_RECIPE, vault: FULL_VAULT, brain: createScriptedBrain(), driver: site, allow: ["apply.test"], sealed: down, stepDelayMs: 0 });
    let state = await run.start();
    assert.equal(state.handoff?.reason, "login", "금고를 읽지 못해도 일은 이어진다");
    await humanLogin(site, run);
    state = await run.resume({ saveLogin: true });
    assert.equal(state.handoff?.reason, "submit"); assert.ok(state.steps.some((step) => /로그인을 저장하지 못했어요/.test(step.text)));
    assert.ok(!JSON.stringify(state).includes("MARK"));
    const site2 = testSite(), connect = connectRun(SHOP, site2, { ...good, saveSession: down.saveSession });
    await connect.start(); await humanLogin(site2, connect);
    const failed = await connect.resume();
    assert.equal(failed.status, "failed"); assert.match(failed.ended ?? "", /로그인 상태를 저장하지 못했어요/); assert.equal(failed.result, null, "저장하지 못했으면 '연결했어요'라고 하지 않는다");
    const none = connectRun(SHOP, testSite(), undefined);
    await none.start();
    assert.equal((await none.resume()).status, "needs_human");
  }

  // 9) 작업 서버 — kind: "connect"
  {
    const read = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "sk-ant-MARK-claude", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com", AGENT_DAILY_RUN_LIMIT: "4" });
    assert.ok(read.ok);
    const { store, vault } = await makeVault();
    const logs: string[] = [], sites: FakeSite[] = [];
    const ledger = memoryLedger(), summaries = memorySummaries();
    let brains = 0;
    const deps: CoreDeps = {
      config: read.config, log: (line) => logs.push(line), summaries, stepDelayMs: 0, ledgerFor: () => ledger,
      recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
      connections: (id) => [SHOP, GOV, { ...SHOP, id: "test-soon", status: "soon" as const }, { ...SHOP, id: "test-blocked", status: "blocked" as const }].find((item) => item.id === id),
      createDriver: async () => { const site = testSite(); sites.push(site); return { driver: site, dispose: async () => {} }; },
      createBrain: () => { brains++; return createScriptedBrain(); },
      sealedFor: (owner) => vault.forCustomer(owner),
    };
    const core = new RunnerCore(deps);
    const call = (method: string, path: string, body?: unknown, key: string | null = KEY) => core.handle({ method, path, headers: key ? { [AGENT_KEY_HEADER]: key } : {}, body: async () => body ?? null }).then((reply) => ({ status: reply.status, json: reply.body as Record<string, unknown> }));
    const state = async (id: string) => (await call("GET", `/runs/${id}`)).json as unknown as PublicRun;
    // 기다리기 — 차례 수(틱)로만 세면 느린 기계(PR 검사)에서 암호화 같은 진짜 비동기 일이 끝나기 전에 넘어간다. 조건을 주면 그 조건이 될 때까지(최대 10초), 없으면 넉넉히
    const settle = async (done?: () => boolean | Promise<boolean>) => {
      for (let round = 0; round < (done ? 2000 : 60); round++) {
        for (let i = 0; i < 20; i++) await tick();
        await new Promise((resolve) => setTimeout(resolve, 5));
        if (done && await done()) return;
      }
    };
    assert.equal((await call("POST", "/runs", { owner: OWNER, kind: "connect", connectionId: "test-shop" }, null)).status, 401, "열쇠 없이 시작하지 못한다");
    for (const id of ["test-gov", "test-soon", "test-blocked", "없는-것", 7, undefined]) assert.equal((await call("POST", "/runs", { owner: OWNER, kind: "connect", connectionId: id })).json.error, "connection_unavailable", `${String(id)}`);
    assert.equal(sites.length, 0, "거절한 연결은 브라우저를 열지 않는다");
    assert.equal((await new RunnerCore({ ...deps, sealedFor: undefined }).handle({ method: "POST", path: "/runs", headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => ({ owner: OWNER, kind: "connect", connectionId: "test-shop" }) })).status, 503, "금고가 꺼져 있으면 연결을 시작하지 않는다");
    const made = await call("POST", "/runs", { owner: OWNER, kind: "connect", connectionId: "test-shop", vault: { bizName: "달빛 반찬" }, planId: "plan-1" });
    assert.equal(made.status, 200);
    const id = String(made.json.runId);
    await settle();
    let now = await state(id);
    assert.equal(now.status, "needs_human"); assert.equal(now.recipeId, "connect:test-shop"); assert.equal(now.owner, OWNER); assert.equal(now.planId, "");
    assert.equal((await call("POST", "/runs", { owner: OWNER, kind: "connect", connectionId: "test-shop" })).json.reason, "owner_active", "손님당 1개는 같다");
    // 손님 기기 통로 대신 엔진에 직접(통로는 scripts/agent-server.test.ts 가 본다)
    const live = (core as unknown as { live: Map<string, { run: AgentRun }> }).live.get(id)!;
    await humanLogin(sites[0], live.run);
    await live.run.resume();
    await settle();
    now = await state(id);
    assert.equal(now.status, "done"); assert.equal(now.result?.summary, "시험 가게를 연결했어요");
    assert.equal(store.dump().length, 1); assert.equal(store.dump()[0].customerId, OWNER); assert.equal(store.dump()[0].site, "apply.test");
    // 4) AI 0번 · 장부 0원
    assert.equal(brains, 0, "연결하기는 AI 두뇌를 만들지 않는다");
    const book = ledger.current()!;
    assert.equal(book.runs.length, 1); assert.equal(book.runs[0].label, "connect:test-shop"); assert.equal(book.runs[0].calls, 0); assert.equal(book.runs[0].usd, 0); assert.equal(book.totalUsd, 0, "장부에 0원으로 남는다");
    // 이어서 그 사이트의 일 — 저장해 둔 로그인으로 시작
    const next = await call("POST", "/runs", { owner: OWNER, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT });
    await settle(async () => (await state(String(next.json.runId))).status !== "running");
    const after = await state(String(next.json.runId));
    assert.equal(after.handoff?.reason, "submit", "로그인 없이 제출 앞까지 간다"); assert.equal(brains, 1);
    // 5) 로그 · 요약에 평문 · 열쇠 · 손님 번호 0번
    const kept = JSON.stringify([logs, summaries.all(), book]);
    for (const secret of [USER_ID, USER_PW, sites[0].session, KEY, "sk-ant-MARK", "달빛 반찬"]) assert.ok(!kept.includes(secret), `로그 · 요약 · 장부에 나왔다: ${secret.slice(0, 8)}…`);
    assert.ok(!JSON.stringify(logs).includes("MARK-owner"), "로그에 손님 번호가 없다");
    assert.ok(logs.some((line) => new RegExp(`^run start run=${id} connect=test-shop$`).test(line)), "시작 줄");
    for (const line of logs) assert.match(line, /^(POST|GET) (\/runs(\/:id)?|other) \d{3} \d+ms( run=run-[0-9a-f]{20})?$|^run (start|end) run=run-[0-9a-f]{20} /, `정해진 모양의 로그만: ${line}`);

    // 검증 전용 스위치 — 연결도 가짜 사이트의 로그인 화면으로만 간다. 금고의 자리 이름은 그 서비스 그대로
    const verifyRead = readConfig({ AGENT_RUNNER_KEY: KEY, AGENT_BRAIN: "scripted", AGENT_VERIFY_FAKE_SITE: "1", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
    assert.ok(verifyRead.ok);
    const vstore = await makeVault(), vsites: FakeSite[] = [];
    const real = { ...SHOP, id: "naver-like", name: "진짜 서비스", loginUrl: "https://real.example/login", site: "real.example", allow: ["real.example"], loginPage: [/real\.example\/login/] };
    const vcore = new RunnerCore({ ...deps, config: verifyRead.config, connections: () => real, verifyTarget: { allow: ["apply.test"], start: "https://apply.test/" }, sealedFor: (owner) => vstore.vault.forCustomer(owner), createDriver: async () => { const site = testSite(); vsites.push(site); return { driver: site, dispose: async () => {} }; } });
    const vmade = await vcore.handle({ method: "POST", path: "/runs", headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => ({ owner: OWNER, kind: "connect", connectionId: "naver-like" }) });
    await settle();
    assert.deepEqual(vsites[0].agent("goto").map((item) => item.text), ["https://apply.test/login"], "실제 서비스 주소로 가지 않는다");
    const vlive = (vcore as unknown as { live: Map<string, { run: AgentRun }> }).live.get(String((vmade.body as { runId: string }).runId))!;
    await humanLogin(vsites[0], vlive.run); await vlive.run.resume(); await settle();
    assert.equal(vstore.store.dump()[0].site, "real.example", "금고의 자리 이름은 그 서비스 — 연결 목록에 연결됨으로 보인다");
    const vnext = await vcore.handle({ method: "POST", path: "/runs", headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => ({ owner: OWNER, planId: "p", recipeId: TEST_RECIPE.id, vault: FULL_VAULT }) });
    await settle(() => vsites.length > 1 && vsites[1].agent("session").length > 0);
    assert.equal(vsites[1].agent("session").length, 1, "검증에서는 저장된 로그인이 모두 가짜 사이트 것이다 — 일을 시작할 때 되돌린다");
    assert.equal(((await vcore.handle({ method: "GET", path: `/runs/${(vnext.body as { runId: string }).runId}`, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => null })).body as PublicRun).handoff?.reason, "submit");
  }

  console.log("agent-connect-run ok — 연결 흐름 · 다시 넘김 · 저장 금지 사이트 · AI 0번 · 평문 0번 · 로그인 없이 진행");
}

main().catch((error) => { console.error(error); process.exit(1); });
