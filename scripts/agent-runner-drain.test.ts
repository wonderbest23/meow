import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import type { AgentAction, Brain } from "../lib/agent/run/types";
import { RUNNER_RESTARTING_MESSAGE, startAgentRun, type AgentDeps, type AgentIdentity } from "../lib/agent/remote/service";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { FULL_VAULT, TEST_RECIPE, testSite, type FakeSite } from "./agent-run-fake";
import { CLOSE_RUN_ENDED, DRAIN, memorySummaries, readConfig, RESTART_REASON, RunnerCore, type Env, type LiveSink, type PublicRun } from "./agent-runner/remote/core";

/*
 * 작업 서버 내려가기(새 판 올리기 · SIGTERM) 규칙 — 가짜 시계 · 가짜 브라우저 · 가짜 두뇌(실제 AI · 도커 0번).
 * 2026-12-07 운영: docker compose up --force-recreate 마다 돌던 일이 전부 '서버가 다시 시작돼 멈췄어요'로 끝났다(로그인 대기 1건이 배포로 죽음).
 * 1) 종료 신호 뒤 새 일은 거절한다 — POST /runs 503 shutting_down(다시 해 볼 수 있는 거절) · 웹은 '새로 올리는 중' 말로, 하루 횟수는 돌려준다
 * 2) 돌던 일이 한도 안에 끝나면 제 결과(done)로 기록되고, 한도까지 기다리지 않고 곧바로 내려간다
 * 3) 한도를 넘으면(손님 차례 — 로그인 대기) 까닭 한 줄(RESTART_REASON)과 함께 멈추고 화면 통로를 닫는다. 한도 1ms 전에는 그대로 기다린다
 * 4) 돌던 일이 없으면 기다리지 않는다 · healthz 는 숫자와 참/거짓만(손님 · 작업 번호 없음)
 * 5) 한도 설정값 하나: 기본 = 한 실행 시간 상한 기본(25분), 위쪽 끝 25분 · compose stop_grace_period 가 한도 + 정리 여유보다 길다 · 입구의 강제 종료 시계도 같은 값
 * 6) 배포 스크립트 · 문서: '남은 일 0 까지 기다림' 단계가 있고, healthz 새 모양을 읽는다
 */
const KEY = `runner-key-${"k".repeat(40)}`;
const BASE: Env = { AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "sk-ant-test-only", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" };
const alias = (name: string) => `drain-${name}`.padEnd(32, "x");
const START = Date.parse("2026-12-07T03:00:00Z");
const MIN = 60_000;
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** 문이 열릴 때까지 생각하다가 '다 했어요'를 내는 두뇌 — 내려가는 동안 '움직이는 중'인 일 */
function gatedBrain() {
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => { open = resolve; });
  const brain: Brain = { async next(): Promise<AgentAction> { await gate; return { kind: "done", summary: "다 했어요", result: { label: "접수 번호", value: "R-DRAIN-1" } }; } };
  return { brain, release: () => open() };
}

function harness(env: Env = {}, brains: Array<() => Brain> = []) {
  const config = readConfig({ ...BASE, ...env });
  assert.ok(config.ok, "설정이 읽혀야 한다");
  const logs: string[] = [];
  const clock = { at: START };
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  const sites: FakeSite[] = [];
  const disposed: string[] = [];
  let made = 0;
  const core = new RunnerCore({
    config: config.config, log: (line) => logs.push(line), summaries: memorySummaries(), stepDelayMs: 0,
    ledgerFor: (() => { const ledger = memoryLedger(); return () => ledger; })(),
    now: () => clock.at,
    schedule: (fn, ms) => { const item = { fn, at: clock.at + ms, off: false }; timers.push(item); return () => { item.off = true; }; },
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async ({ runId }) => { const site = testSite(); sites.push(site); return { driver: site, dispose: async () => { disposed.push(runId); } }; },
    createBrain: () => (brains[made++]?.() ?? createScriptedBrain()),
  });
  const advance = async (ms: number) => {
    clock.at += ms;
    for (const item of [...timers]) if (!item.off && item.at <= clock.at) { item.off = true; item.fn(); }
    for (let i = 0; i < 40; i++) await tick();
  };
  const call = (method: string, path: string, body?: unknown, key: string | null = KEY) => core.handle({ method, path, headers: key ? { [AGENT_KEY_HEADER]: key } : {}, body: async () => body ?? null });
  const start = (owner: string) => call("POST", "/runs", { owner, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 } });
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).body as PublicRun;
  const until = async (id: string, ok: (run: PublicRun) => boolean) => { for (let i = 0; i < 2000; i++) { const now = await state(id); if (ok(now)) return now; await tick(); } throw new Error("그 상태가 오지 않았어요"); };
  const startId = async (owner: string) => { const reply = await start(owner); assert.equal(reply.status, 200, JSON.stringify(reply.body)); return String((reply.body as { runId: string }).runId); };
  return { core, config: config.config, logs, clock, timers, sites, disposed, advance, call, start, state, until, startId };
}

async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok - ${name}`); }
  catch (error) { console.error(`not ok - ${name}`); throw error; }
}

async function main() {
  await rule("1) 종료 신호 뒤 새 일은 받지 않는다 — 503 shutting_down, 세우기도 failed, 돌던 일의 조회 · 중지는 그대로", async () => {
    const waiting = gatedBrain();
    const h = harness({}, [() => waiting.brain]);
    const id = await h.startId(alias("a"));
    await h.until(id, (run) => run.status === "running");
    assert.deepEqual((await h.call("GET", "/healthz", undefined, null)).body, { ok: true, draining: false, active: 1 });
    const draining = h.core.drain();
    let settled = false; void draining.then(() => { settled = true; });
    await tick();
    const refused = await h.start(alias("b"));
    assert.equal(refused.status, 503); assert.deepEqual(refused.body, { error: "shutting_down" }, "다시 해 볼 수 있는 거절(웹 lib/agent/remote/session-ready.ts STARTING_ERRORS)");
    assert.equal(((await h.call("POST", "/establishment", { owner: alias("b") })).body as { state: string }).state, "failed");
    assert.deepEqual((await h.call("GET", "/healthz", undefined, null)).body, { ok: true, draining: true, active: 1 }, "healthz 에 내려가는 중 · 남은 일 수");
    assert.equal((await h.state(id)).status, "running", "돌던 일은 그대로 돈다");
    assert.equal(h.sites.length, 1, "거절한 일은 브라우저를 열지 않았다");
    assert.equal(settled, false, "돌던 일이 있는 동안은 내려가지 않는다");
    assert.equal(h.core.drain(), draining, "두 번 받아도 한 번만 돈다");
    waiting.release();
    await draining;
  });

  await rule("1-웹) 작업 서버가 내려가는 중이면 손님에게 '새로 올리는 중' 한 줄(다시 해 볼 수 있는 거절) · 하루 횟수는 돌려준다", async () => {
    const identity: AgentIdentity = { userId: "user-1", email: "op@example.com", ownerHash: "hash-1" };
    let counted = 0, refunded = 0, calls = 0;
    const deps: AgentDeps = {
      env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: "k".repeat(40), OPEN_ALL_TO_SIGNED_IN: "0" },
      isOperator: () => true,
      loadPlan: async () => null,
      countDailyStart: async () => { counted++; return true; },
      refundDailyStart: async () => { refunded++; },
      sleep: async () => {},
      fetch: (async () => { calls++; return new Response(JSON.stringify({ error: "shutting_down" }), { status: 503, headers: { "content-type": "application/json" } }); }) as typeof fetch,
    };
    const result = await startAgentRun(identity, { goal: "시험 사이트에서 신청해 줘", startUrl: "https://apply.test/" }, deps);
    const error = (result.body as { error: { code: string; message: string } }).error;
    assert.equal(error.code, "AGENT_RUNNER_RESTARTING"); assert.equal(error.message, RUNNER_RESTARTING_MESSAGE);
    assert.notEqual(result.status, 503, "503 이면 화면(components/agent-remote.tsx)이 '문이 닫힘'으로 보고 단추를 감춘다 — 다시 해 볼 수 있는 거절이어야 한다");
    assert.equal(counted, 1); assert.equal(refunded, 1, "시작하지 못한 일은 하루 횟수에 세지 않는다");
    assert.equal(calls, 1, "대기열 스위치가 꺼져 있으면 한 번만 부른다");
    calls = 0;
    await startAgentRun(identity, { goal: "시험 사이트에서 신청해 줘", startUrl: "https://apply.test/" }, { ...deps, env: { ...deps.env, AGENT_QUEUE_ENABLED: "1" } });
    assert.equal(calls, 5, "대기열 스위치가 켜져 있으면 준비 중 오류로 보고 1 · 2 · 4 · 8초 넷까지 다시 부른다");
  });

  await rule("2) 돌던 일이 한도 안에 끝나면 제 결과(done)로 기록되고, 한도까지 기다리지 않는다", async () => {
    const working = gatedBrain();
    const h = harness({}, [() => working.brain]);
    const id = await h.startId(alias("a"));
    await h.until(id, (run) => run.status === "running");
    const drainAt = h.clock.at;
    const draining = h.core.drain();
    let result: { finished: number; stopped: number } | null = null;
    void draining.then((value) => { result = value; });
    await h.advance(10 * MIN);
    assert.equal(result, null, "10분 — 아직 돌던 일이 있어 기다린다");
    working.release();
    const done = await h.until(id, (run) => run.endedAt !== null);
    for (let i = 0; i < 40 && !result; i++) await tick();
    assert.deepEqual(result, { finished: 1, stopped: 0 }, "남은 일이 0 이 되자 곧바로 내려간다(25분까지 기다리지 않는다)");
    assert.equal(done.status, "done"); assert.notEqual(done.ended, RESTART_REASON, "배포 때문에 멈춘 것으로 기록되지 않는다");
    assert.ok(!done.steps.some((step) => step.text === RESTART_REASON));
    assert.deepEqual(h.disposed, [id], "브라우저 · 프로필을 치웠다");
    const limitTimers = h.timers.filter((item) => item.at === drainAt + DRAIN.defaultMinutes * MIN);
    assert.ok(limitTimers.length === 1 && limitTimers[0].off, "한도 시계는 꺼졌다");
    assert.ok(h.logs.includes("drain start active=1 limit=1500s") && h.logs.includes("drain end finished=1 stopped=0"), `내려가기 기록은 숫자만: ${h.logs.filter((line) => line.startsWith("drain")).join(" / ")}`);
  });

  await rule("3) 한도를 넘으면 — 손님 차례(로그인 대기)인 일은 까닭 한 줄과 함께 멈추고 통로를 닫는다. 한도 전에는 기다린다", async () => {
    const h = harness();
    const id = await h.startId(alias("a"));
    const waiting = await h.until(id, (run) => run.status === "needs_human");
    assert.equal(waiting.handoff?.reason, "login");
    const got: Array<{ event: string; data: unknown }> = [], closed: Array<{ code: number; reason: string }> = [];
    const sink: LiveSink = { send: (message) => { got.push(message); }, close: (code, reason) => { closed.push({ code, reason }); } };
    h.core.attach(id, Math.floor(h.clock.at / 1000) + 3600, sink);
    const draining = h.core.drain();
    let result: { finished: number; stopped: number } | null = null;
    void draining.then((value) => { result = value; });
    await h.advance(DRAIN.defaultMinutes * MIN - 1);
    assert.equal(result, null, "한도 1ms 전 — 아직 기다린다");
    assert.equal((await h.state(id)).status, "needs_human", "손님은 그동안 로그인을 마칠 수 있다");
    await h.advance(1);
    await draining;
    assert.deepEqual(result, { finished: 0, stopped: 1 });
    const cut = await h.state(id);
    assert.equal(cut.status, "stopped"); assert.equal(cut.ended, RESTART_REASON, "까닭 한 줄"); assert.equal(cut.handoff, null);
    assert.equal((got[got.length - 1].data as PublicRun).ended, RESTART_REASON, "손님 화면에 까닭이 간다");
    assert.equal(closed[0]?.code, CLOSE_RUN_ENDED, "화면 통로를 닫는다");
    assert.ok(h.sites.every((site) => site.closed), "브라우저가 하나도 남지 않는다");
    assert.deepEqual((await h.call("GET", "/healthz", undefined, null)).body, { ok: true, draining: true, active: 0 });
  });

  await rule("3-섞임) 움직이는 일은 끝나고 기다리는 일만 한도에 멈춘다", async () => {
    const working = gatedBrain();
    const h = harness({}, [() => working.brain, () => createScriptedBrain()]);
    const moving = await h.startId(alias("a"));
    const parked = await h.startId(alias("b"));
    await h.until(parked, (run) => run.status === "needs_human");
    const draining = h.core.drain();
    await h.advance(3 * MIN);
    working.release();
    await h.until(moving, (run) => run.endedAt !== null);
    await h.advance(DRAIN.defaultMinutes * MIN);
    assert.deepEqual(await draining, { finished: 1, stopped: 1 });
    assert.equal((await h.state(moving)).status, "done");
    assert.equal((await h.state(parked)).ended, RESTART_REASON);
  });

  await rule("4) 돌던 일이 없으면 기다리지 않는다 · 한도 0 이면 예전처럼 곧바로 멈춘다", async () => {
    const idle = harness();
    assert.deepEqual(await idle.core.drain(), { finished: 0, stopped: 0 }, "시계를 넘기지 않아도 끝난다");
    const now = harness({ [DRAIN.env]: "0" });
    const id = await now.startId(alias("a"));
    await now.until(id, (run) => run.status === "needs_human");
    assert.deepEqual(await now.core.drain(), { finished: 0, stopped: 1 });
    assert.equal((await now.state(id)).ended, RESTART_REASON);
  });

  await rule("5) 한도 설정값 하나 — 기본 = 한 실행 시간 상한 기본, 위쪽 끝 25분, compose · 입구 강제 종료 시계와 맞는다", () => {
    const base = readConfig(BASE);
    assert.ok(base.ok);
    assert.equal(base.config.drainMaxMs, DRAIN.defaultMinutes * MIN);
    assert.equal(base.config.drainMaxMs, base.config.runMaxMs, "기본 한도 = 한 실행이 움직이는 시간 상한 기본 — 배포 순간에 움직이던 일은 제 상한까지 돈다");
    assert.ok(!base.warnings.some((text) => text.includes(DRAIN.env)), "기본값에는 경고가 없다");
    const short = readConfig({ ...BASE, [DRAIN.env]: "5" });
    assert.ok(short.ok && short.config.drainMaxMs === 5 * MIN && short.warnings.some((text) => text.includes(DRAIN.env)), "실행 상한보다 짧으면 경고(시작은 한다)");
    for (const bad of ["26", "-1", "많이"]) { const refused = readConfig({ ...BASE, [DRAIN.env]: bad }); assert.equal(refused.ok, false, `${bad} 는 받지 않는다`); assert.ok(!refused.ok && refused.reasons.some((text) => text.includes(DRAIN.env))); }
    // compose — stop_grace_period 가 '한도 위쪽 끝 + 정리 여유'보다 길어야 도커가 기다리다 죽이지 않는다
    const compose = read("../ops/agent-runner/compose.yml");
    const grace = compose.match(/^\s*stop_grace_period:\s*(\d+)(s|m)\s*$/m);
    assert.ok(grace, "compose.yml 에 stop_grace_period 가 있다");
    assert.equal(`${grace![1]}${grace![2]}`, DRAIN.composeGrace, "표(DRAIN.composeGrace)와 compose 값이 같다");
    const graceMs = Number(grace![1]) * (grace![2] === "m" ? MIN : 1000);
    assert.ok(graceMs > DRAIN.maxMinutes * MIN + DRAIN.exitMarginMs, `stop_grace_period ${graceMs}ms 가 한도 ${DRAIN.maxMinutes}분 + 여유 ${DRAIN.exitMarginMs}ms 보다 길다`);
    // 입구의 강제 종료 시계 — 고정 10초가 아니라 작업 서버가 알려 준 값(한도 + 여유)
    const entry = read("./agent-runner/main.ts"), remote = read("./agent-runner/remote/main.ts");
    assert.match(entry, /within = remote\.closeWithinMs/); assert.match(entry, /setTimeout\(\(\) => process\.exit\(1\), within\)/);
    assert.match(remote, /closeWithinMs: \(config\.drainMaxMs \?\? 0\) \+ DRAIN\.exitMarginMs/);
    assert.match(remote, /await core\.drain\(\);/, "내려갈 때 곧바로 멈추지 않고 drain 을 거친다");
  });

  await rule("6) 배포 스크립트 · 문서 — '남은 일 0 까지 기다림' 단계, healthz 새 모양", () => {
    const deploy = read("../ops/agent-runner/deploy.sh"), rollback = read("../ops/agent-runner/rollback.sh"), readme = read("../ops/agent-runner/README.md"), smoke = read("../ops/agent-runner/smoke.mjs"), verify = read("../ops/agent-runner/verify-local.sh");
    assert.match(deploy, /"draining":true/, "배포가 내려가는 중을 읽어 남은 일 수를 보인다");
    assert.match(deploy, /남은 일/);
    for (const [name, text] of [["deploy.sh", deploy], ["rollback.sh", rollback]] as const) assert.ok(!text.includes(`= '{"ok":true}'`), `${name} 가 예전 healthz 모양({"ok":true} 통째)을 기다리지 않는다`);
    assert.ok(!smoke.includes(`=== '{"ok":true}'`), "smoke.mjs 도 새 모양");
    assert.match(readme, /AGENT_DRAIN_MAX_MINUTES/); assert.match(readme, /남은 일/);
    assert.match(verify, /AGENT_DRAIN_MAX_MINUTES=/, "이 Mac 검증은 한도를 짧게 두고 '한도에 닿으면 멈춤'을 본다");
  });

  console.log("agent-runner-drain ok");
}

main().catch((error) => { console.error(error); process.exit(1); });
