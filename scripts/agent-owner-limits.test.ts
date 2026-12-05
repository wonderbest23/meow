import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { CLAUDE_BRAIN_MODEL, createClaudeBrain, LIMIT_STOP_LINES, type ClaudeCall } from "../lib/agent/run/claude-brain";
import { BudgetError, CostMeter, memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { FULL_VAULT, TEST_RECIPE, testSite } from "./agent-run-fake";
import { DAILY_LIMIT_DEFAULTS, DAILY_LIMIT_ENV, memorySummaries, readConfig, RunnerCore, type Env, type PublicRun } from "./agent-runner/remote/core";

/*
 * 작업 서버 하루 상한 — 손님 한 명 · 서버 전체 두 겹(실제 AI 를 부르지 않는다, 가짜 응답 · 가짜 브라우저).
 * 1) 손님 A 가 자기 상한을 다 써도 손님 B 는 시작된다(429 daily_limit 은 A 에게만)
 * 2) 서버 전체 상한이 먼저 닿으면 모두 거절(429 server_limit — 처음 오는 손님도)
 * 3) 상한을 넘는 실행은 중간에 멈춘다 — 부르기 전에 멈추고, 손님에게 가는 말은 겹마다 다르다(내 한도 / 서버 혼잡)
 * 4) 장부는 다시 떠도(새 RunnerCore · 새 계량기) 이어서 센다
 * 5) 환경값: 새 이름이 먼저, 예전 이름(AGENT_DAILY_*)은 서버 전체 값으로만 읽는다. 기본값은 예전보다 크지 않다(돈이 더 나가지 않는다)
 */
const KEY = `runner-key-${"k".repeat(40)}`;
const BASE: Env = { AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "sk-ant-test-only", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" };
const alias = (name: string) => `test-${name}`.padEnd(32, "x");
const A = alias("a"), B = alias("b"), C = alias("c");
const START = Date.parse("2026-12-05T03:00:00Z");
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

/** 부를 때마다 아래로 굴리고 정해진 만큼 돈을 쓰는 가짜 Claude */
function spender(spent: Anthropic.Usage) {
  let serial = 0;
  const call: ClaudeCall = async () => ({ id: "msg", type: "message", role: "assistant", model: CLAUDE_BRAIN_MODEL, stop_reason: "tool_use", stop_sequence: null, usage: spent, content: [{ type: "tool_use", id: `toolu_${++serial}`, name: "scroll", toolset_name: "computer", input: { scroll_direction: "down", scroll_amount: 1 } }] } as unknown as Anthropic.Message);
  return call;
}
const usage = (input: number, output: number) => ({ input_tokens: input, output_tokens: output, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } as unknown as Anthropic.Usage);

function server(env: Env, opts: { ledgers?: Map<string, ReturnType<typeof memoryLedger>>; claude?: Anthropic.Usage } = {}) {
  const read = readConfig({ ...BASE, ...env });
  assert.ok(read.ok, "설정이 읽혀야 한다");
  const ledgers = opts.ledgers ?? new Map<string, ReturnType<typeof memoryLedger>>();
  const core = new RunnerCore({
    config: read.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, now: () => START,
    ledgerFor: (day) => { if (!ledgers.has(day)) ledgers.set(day, memoryLedger()); return ledgers.get(day)!; },
    schedule: () => () => {},
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async () => ({ driver: testSite(), dispose: async () => {} }),
    createBrain: ({ meter, allow }) => (opts.claude ? createClaudeBrain({ call: spender(opts.claude), meter, allow }) : createScriptedBrain()),
  });
  const call = (method: string, path: string, body?: unknown) => core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null });
  const start = (owner: string) => call("POST", "/runs", { owner, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 } });
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).body as PublicRun;
  const settle = async (id: string) => { for (let i = 0; i < 4000; i++) { const now = await state(id); if (now.status !== "running") return now; await tick(); } throw new Error("끝나지 않았어요"); };
  /** 시작해서 손님 차례까지 간 뒤 멈춘다(자리를 비운다) */
  const runOnce = async (owner: string) => {
    const reply = await start(owner);
    assert.equal(reply.status, 200, `${owner} 시작: ${JSON.stringify(reply.body)}`);
    const id = String((reply.body as { runId: string }).runId);
    const before = await settle(id);
    if (before.endedAt === null) { await call("POST", `/runs/${id}/stop`); for (let i = 0; i < 200 && (await state(id)).endedAt === null; i++) await tick(); }
    return { id, state: await state(id) };
  };
  return { core, config: read.config, ledgers, start, state, settle, runOnce, call };
}

async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok - ${name}`); }
  catch (error) { console.error(`not ok - ${name}`); throw error; }
}

async function main() {
  await rule("1) 손님 A 가 자기 하루 횟수를 다 써도 손님 B 는 시작된다", async () => {
    const s = server({ [DAILY_LIMIT_ENV.ownerRuns]: "2", [DAILY_LIMIT_ENV.globalRuns]: "10" });
    await s.runOnce(A); await s.runOnce(A);
    const over = await s.start(A);
    assert.equal(over.status, 429); assert.deepEqual(over.body, { reason: "daily_limit" }, "A 는 내 한도");
    await s.runOnce(B);
    await s.core.shutdown();
  });

  await rule("1b) 손님 A 가 자기 하루 금액을 다 써도 손님 B 는 시작된다", async () => {
    const s = server({ [DAILY_LIMIT_ENV.ownerUsd]: "1", [DAILY_LIMIT_ENV.globalUsd]: "5" });
    const day = "2026-12-05";
    s.ledgers.set(day, memoryLedger({ version: 1, totalUsd: 0.99, runs: [{ id: "run-old", label: "x", model: CLAUDE_BRAIN_MODEL, owner: A, startedAt: START - 1000, endedAt: START - 500, calls: 3, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, usd: 0.99, stopped: null }] }));
    assert.deepEqual((await s.start(A)).body, { reason: "daily_limit" }, "A 가 쓴 0.99달러 + 다음 한 번 > 1달러");
    await s.runOnce(B);
    await s.core.shutdown();
  });

  await rule("2) 서버 전체 상한이 먼저 닿으면 처음 오는 손님까지 모두 거절(server_limit)", async () => {
    const s = server({ [DAILY_LIMIT_ENV.globalRuns]: "2", [DAILY_LIMIT_ENV.ownerRuns]: "5" });
    await s.runOnce(A); await s.runOnce(B);
    for (const owner of [A, B, C]) { const over = await s.start(owner); assert.equal(over.status, 429); assert.deepEqual(over.body, { reason: "server_limit" }, owner); }
    // 금액도 같다 — 손님 C 는 한 푼도 안 썼지만 서버 전체가 찼다
    const money = server({ [DAILY_LIMIT_ENV.globalUsd]: "1" });
    money.ledgers.set("2026-12-05", memoryLedger({ version: 1, totalUsd: 0.99, runs: [] }));
    assert.deepEqual((await money.start(C)).body, { reason: "server_limit" });
    await s.core.shutdown(); await money.core.shutdown();
  });

  await rule("3) 손님 하루 금액을 넘는 실행은 중간에 멈추고, 손님에게 '내 한도'라고 말한다", async () => {
    // 한 번에 약 0.24달러 — 두 번째 부르기 전에 '손님 하루 0.5달러'를 넘을 수 있어 멈춘다(한 실행 상한 1달러 · 서버 5달러는 아직 멀다)
    const s = server({ [DAILY_LIMIT_ENV.ownerUsd]: "0.5" }, { claude: usage(100_000, 4096) });
    const reply = await s.start(A);
    assert.equal(reply.status, 200);
    const ended = await s.settle(String((reply.body as { runId: string }).runId));
    assert.equal(ended.status, "failed"); assert.equal(ended.ended, LIMIT_STOP_LINES.owner);
    const ledger = s.ledgers.get("2026-12-05")!.current()!;
    assert.equal(ledger.runs.length, 1); assert.equal(ledger.runs[0].owner, A, "장부 줄에 손님 가명");
    assert.equal(ledger.runs[0].calls, 1, "넘기 전에 멈춘다 — 한 번만 불렀다");
    assert.ok(ledger.totalUsd <= 0.5, `손님 상한 안(${ledger.totalUsd})`);
    assert.match(ledger.runs[0].stopped ?? "", /손님 하루 비용 상한/);
    // 같은 날 손님 B 는 그대로 시작된다
    assert.equal((await s.start(B)).status, 200);
    await s.core.shutdown();
  });

  await rule("3b) 서버 전체 금액을 넘는 실행은 중간에 멈추고, 손님에게 '서버 혼잡'이라고 말한다", async () => {
    const s = server({ [DAILY_LIMIT_ENV.globalUsd]: "0.5", [DAILY_LIMIT_ENV.ownerUsd]: "2" }, { claude: usage(100_000, 4096) });
    // 다른 손님이 이미 0.2달러를 썼다 — A 는 손님 상한(2)에 한참 못 미쳐도 서버 전체(0.5)에 닿는다
    s.ledgers.set("2026-12-05", memoryLedger({ version: 1, totalUsd: 0.2, runs: [{ id: "run-b", label: "x", model: CLAUDE_BRAIN_MODEL, owner: B, startedAt: START, endedAt: START, calls: 1, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, usd: 0.2, stopped: null }] }));
    const reply = await s.start(A);
    assert.equal(reply.status, 200);
    const ended = await s.settle(String((reply.body as { runId: string }).runId));
    assert.equal(ended.ended, LIMIT_STOP_LINES.global);
    assert.notEqual(LIMIT_STOP_LINES.owner, LIMIT_STOP_LINES.global); assert.notEqual(LIMIT_STOP_LINES.run, LIMIT_STOP_LINES.owner);
    await s.core.shutdown();
  });

  await rule("3c) 계량기 — 겹마다 까닭이 다르고, 손님 없는 계량기(스크립트)는 예전처럼 서버 전체만 본다", () => {
    const store = memoryLedger();
    const limits = { runUsd: 10, totalUsd: 10, maxRuns: 10, ownerUsd: 0.25, ownerRuns: 2, maxCalls: 40 };
    const a = new CostMeter({ store, model: CLAUDE_BRAIN_MODEL, limits, owner: A });
    a.begin("run-a1", "x");
    assert.equal(a.check(), null); a.add(usage(100_000, 1000));
    assert.match(a.check() ?? "", /손님 하루 비용 상한/); assert.equal(a.stopScope, "owner");
    a.end();
    // 같은 손님의 새 실행 — 횟수(2)는 남았지만 금액이 찼다
    assert.throws(() => new CostMeter({ store, model: CLAUDE_BRAIN_MODEL, limits, owner: A }).begin("run-a2", "x"), (error: unknown) => error instanceof BudgetError && error.scope === "owner");
    // 다른 손님은 된다
    const b = new CostMeter({ store, model: CLAUDE_BRAIN_MODEL, limits, owner: B });
    b.begin("run-b1", "x"); assert.equal(b.check(), null); assert.equal(b.stopScope, null);
    // 손님 없는 계량기 — 손님 상한을 보지 않는다
    const free = new CostMeter({ store, model: CLAUDE_BRAIN_MODEL, limits });
    free.begin("run-x", "x"); assert.equal(free.check(), null);
    // 예전 장부 줄(owner 없음)은 손님 몫으로 세지 않고 서버 전체에만 센다
    const old = memoryLedger({ version: 1, totalUsd: 0.29, runs: [{ id: "old", label: "x", model: CLAUDE_BRAIN_MODEL, startedAt: 0, endedAt: 1, calls: 1, inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheReadTokens: 0, usd: 0.29, stopped: null }] });
    const c = new CostMeter({ store: old, model: CLAUDE_BRAIN_MODEL, limits, owner: C });
    c.begin("run-c", "x"); assert.equal(c.ownerUsdSpent, 0); assert.equal(c.ownerRunCount, 1);
  });

  await rule("4) 장부는 다시 떠도 이어서 센다 — 손님별 · 서버 전체 모두", async () => {
    const ledgers = new Map<string, ReturnType<typeof memoryLedger>>();
    const env = { [DAILY_LIMIT_ENV.ownerRuns]: "1", [DAILY_LIMIT_ENV.globalRuns]: "3" };
    const first = server(env, { ledgers });
    await first.runOnce(A); await first.runOnce(B);
    await first.core.shutdown();
    // 서버가 다시 떴다 — 같은 장부
    const again = server(env, { ledgers });
    assert.deepEqual((await again.start(A)).body, { reason: "daily_limit" }, "A 는 어제 띄운 서버에서 쓴 1번을 기억한다");
    await again.runOnce(C);
    assert.deepEqual((await again.start(alias("d"))).body, { reason: "server_limit" }, "서버 전체 3번도 이어서 센다");
    // 손님 상한 0번처럼 이상한 값은 받지 않는다(시작 거부)
    assert.equal(readConfig({ ...BASE, [DAILY_LIMIT_ENV.ownerRuns]: "0" }).ok, false);
    await again.core.shutdown();
  });

  await rule("5) 환경값 — 새 이름 먼저, 예전 이름은 서버 전체로만, 기본값은 예전보다 크지 않다", () => {
    const plain = readConfig(BASE);
    assert.ok(plain.ok);
    // 예전 기본값: 서버 전체 하루 5달러 · 10번. 새 기본값이 더 크면 돈이 더 나간다 — 금지
    assert.ok(plain.config.dailyUsd <= 5 && plain.config.dailyRuns <= 10, "서버 전체 기본값");
    assert.ok((plain.config.ownerDailyUsd ?? Infinity) <= plain.config.dailyUsd && (plain.config.ownerDailyRuns ?? Infinity) <= plain.config.dailyRuns, "손님 기본값은 서버 전체 이하");
    assert.deepEqual({ usd: plain.config.dailyUsd, runs: plain.config.dailyRuns, ownerUsd: plain.config.ownerDailyUsd, ownerRuns: plain.config.ownerDailyRuns }, { usd: DAILY_LIMIT_DEFAULTS.globalUsd, runs: DAILY_LIMIT_DEFAULTS.globalRuns, ownerUsd: DAILY_LIMIT_DEFAULTS.ownerUsd, ownerRuns: DAILY_LIMIT_DEFAULTS.ownerRuns });
    // 예전 이름만 — 서버 전체 값으로 읽고 경고한다(손님 값은 건드리지 않는다)
    const legacy = readConfig({ ...BASE, AGENT_DAILY_RUN_LIMIT: "3", AGENT_DAILY_USD_LIMIT: "2" });
    assert.ok(legacy.ok); assert.equal(legacy.config.dailyRuns, 3); assert.equal(legacy.config.dailyUsd, 2); assert.equal(legacy.config.ownerDailyRuns, DAILY_LIMIT_DEFAULTS.ownerRuns);
    assert.ok(legacy.warnings.some((line) => line.includes("AGENT_DAILY_RUN_LIMIT") && line.includes(DAILY_LIMIT_ENV.globalRuns)));
    // 둘 다 — 새 이름이 이긴다
    const both = readConfig({ ...BASE, AGENT_DAILY_RUN_LIMIT: "3", [DAILY_LIMIT_ENV.globalRuns]: "7" });
    assert.ok(both.ok); assert.equal(both.config.dailyRuns, 7); assert.ok(both.warnings.some((line) => line.includes("AGENT_DAILY_RUN_LIMIT")));
    // 이상한 값은 어느 이름이든 거부(그 이름만 말한다)
    for (const name of [DAILY_LIMIT_ENV.globalUsd, DAILY_LIMIT_ENV.globalRuns, DAILY_LIMIT_ENV.ownerUsd, DAILY_LIMIT_ENV.ownerRuns, "AGENT_DAILY_USD_LIMIT"]) {
      const bad = readConfig({ ...BASE, [name]: "많이" });
      assert.equal(bad.ok, false, name); assert.ok(!bad.ok && bad.reasons.some((line) => line.startsWith(name)), name);
    }
    // 손님 값이 서버 전체보다 크면 경고만(시작은 한다)
    const wide = readConfig({ ...BASE, [DAILY_LIMIT_ENV.ownerRuns]: "50" });
    assert.ok(wide.ok && wide.warnings.some((line) => line.includes("손님 한 명")));
  });
}

main().then(() => console.log("agent-owner-limits: 모든 규칙 통과")).catch((error) => { console.error(error); process.exit(1); });
