/*
 * 세션 세우기 · 대기열 · 준비 중 자동 재시도 규칙(참고 앱 앱 코드 — 저장소 밖 명세 02 §3-4 · 작업표 21 S4)
 *   1) 상태 해석 표: none · core_ready · room_attached = 준비됨 / core_queued · core_spawning · room_attaching = pollAfterS 뒤 다시 / failed = retryAfterS 뒤 다시
 *   2) 준비 중 오류만 골라 1 · 2 · 4 · 8초 × (0.8~1.2) 넷까지 다시. 바쁨 · 거절 · 성공은 곧바로
 *   3) 스위치(AGENT_QUEUE_ENABLED)가 꺼져 있으면 지금 그대로 — 바쁨은 AGENT_BUSY 거절, 다시 부르지 않음, 상태 길은 닫힘
 *   4) 켜면 바쁨 = AGENT_QUEUED + establishment(core_queued, pollAfterS) · 다시 켜지는 중이면 다시 불러 시작 · 상태 길이 작업 서버 상태를 넘긴다
 *   5) 화면은 준비될 때까지 묻고, 상한이 지나면 그만
 *   6) 작업 서버 — 닫는 중 failed · 이 손님 작업이 돎 room_attached · 꽉 참 core_queued · 그 밖 core_ready
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanEstablishment, establishmentStep, isStarting, QUEUE_GIVE_UP_MS, runnerEstablishment, startingDelay, STARTING_RETRY_MS, waitUntilReady, withStartingRetry } from "../lib/agent/remote/session-ready";

async function main() {
  // 1) 해석 표
  for (const state of ["none", "core_ready", "room_attached"] as const) assert.equal(establishmentStep(state), "ready", state);
  for (const state of ["core_queued", "core_spawning", "room_attaching"] as const) assert.equal(establishmentStep(state), "poll", state);
  assert.equal(establishmentStep("failed"), "retry");
  assert.deepEqual(cleanEstablishment({ state: "core_queued", pollAfterS: 5 }), { state: "core_queued", pollAfterS: 5 });
  assert.deepEqual(cleanEstablishment({ state: "failed" }), { state: "failed", retryAfterS: 2 }, "간격이 없으면 대입 2초");
  assert.deepEqual(cleanEstablishment({ state: "core_ready", pollAfterS: 9 }), { state: "core_ready" }, "준비됨에는 간격이 없다");
  assert.equal(cleanEstablishment({ state: "weird" }), null);
  assert.equal(cleanEstablishment({ state: "core_queued", pollAfterS: 9999 })!.pollAfterS, 60, "간격은 60초까지");

  // 2) 준비 중 재시도 간격
  assert.deepEqual([...STARTING_RETRY_MS], [1000, 2000, 4000, 8000]);
  assert.equal(startingDelay(0, () => 0), 800); assert.equal(startingDelay(0, () => 1), 1200); assert.equal(startingDelay(3, () => 0.5), 8000); assert.equal(startingDelay(9, () => 0.5), 8000, "넷째 뒤로는 8초");
  assert.equal(isStarting(null), true, "연결이 안 됨 = 다시 켜지는 중");
  assert.equal(isStarting({ status: 503, json: { error: "core_starting" } }), true);
  assert.equal(isStarting({ status: 503, json: { error: "vault_off" } }), false, "다른 503 은 준비 중이 아니다");
  assert.equal(isStarting({ status: 429, json: { reason: "busy" } }), false);
  const slept: number[] = [];
  let calls = 0;
  const ok = await withStartingRetry(async () => (++calls < 3 ? null : { status: 200, json: { runId: "run-x" } }), { sleep: async (ms) => { slept.push(ms); }, random: () => 0.5 });
  assert.equal(ok!.status, 200); assert.deepEqual(slept, [1000, 2000], "준비되면 바로 멈춘다");
  calls = 0; slept.length = 0;
  const never = await withStartingRetry(async () => { calls++; return null; }, { sleep: async (ms) => { slept.push(ms); }, random: () => 0.5 });
  assert.equal(never, null); assert.equal(calls, 5, "처음 + 넷"); assert.deepEqual(slept, [1000, 2000, 4000, 8000]);
  calls = 0;
  await withStartingRetry(async () => { calls++; return { status: 429, json: { reason: "busy" } }; }, { sleep: async () => {} });
  assert.equal(calls, 1, "바쁨은 다시 부르지 않는다");

  // 3) · 4) 오늘창업 서버
  const { startAgentRun, agentEstablishment } = await import("../lib/agent/remote/service");
  const KEY = "k".repeat(40), identity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
  const deps = (on: boolean, replies: Array<{ status: number; body: unknown } | null>) => {
    const seen: string[] = [];
    return { seen, deps: {
      env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, ...(on ? { AGENT_QUEUE_ENABLED: "1" } : {}) },
      fetch: (async (url: string) => { seen.push(new URL(url).pathname); const next = replies.length > 1 ? replies.shift()! : replies[0]; if (!next) throw new Error("connection refused"); return new Response(JSON.stringify(next.body), { status: next.status, headers: { "content-type": "application/json" } }); }) as unknown as typeof fetch,
      isOperator: (email: string) => email === "op@example.com", loadPlan: async () => null, countDailyStart: async () => true, sleep: async () => {},
    } };
  };
  const body = { goal: "가게 정보 보기", startUrl: "https://example.com" };
  const busy = { status: 429, body: { reason: "busy", pollAfterS: 3 } };
  const off = deps(false, [busy]);
  const shut = await startAgentRun(identity, body, off.deps as never);
  assert.equal(shut.status, 429); assert.equal((shut.body as { error: { code: string } }).error.code, "AGENT_BUSY", "꺼져 있으면 지금 그대로 거절");
  const offDown = deps(false, [null]);
  await startAgentRun(identity, body, offDown.deps as never);
  assert.equal(offDown.seen.length, 1, "꺼져 있으면 다시 부르지 않는다");
  assert.equal((await agentEstablishment(identity, off.deps as never)).status, 403, "꺼져 있으면 상태 길은 닫힘");

  const on = deps(true, [busy]);
  const queued = await startAgentRun(identity, body, on.deps as never);
  assert.equal(queued.status, 429);
  assert.equal((queued.body as { error: { code: string } }).error.code, "AGENT_QUEUED");
  assert.deepEqual((queued.body as unknown as { establishment: unknown }).establishment, { state: "core_queued", pollAfterS: 3 }, "줄 섬 + 다시 물을 초");
  const restarting = deps(true, [null, { status: 503, body: { error: "core_starting" } }, { status: 200, body: { runId: "run-0123456789abcdef0123" } }]);
  const started = await startAgentRun(identity, body, restarting.deps as never);
  assert.equal(restarting.seen.filter((path) => path === "/runs").length, 3, "다시 켜지는 중이면 다시 부른다");
  assert.ok(started.status === 200 || started.status === 502, "셋째에 받아진다(입장권까지는 이 시험 밖)");
  const asked = deps(true, [{ status: 200, body: { state: "core_queued", pollAfterS: 4 } }]);
  assert.deepEqual((await agentEstablishment(identity, asked.deps as never)).body, { establishment: { state: "core_queued", pollAfterS: 4 } });
  assert.deepEqual(asked.seen, ["/establishment"]);
  assert.deepEqual((await agentEstablishment(identity, deps(true, [{ status: 404, body: {} }]).deps as never)).body, { establishment: { state: "core_ready" } }, "예전 작업 서버(길 모름)는 준비됨");
  assert.equal((await agentEstablishment({ ...identity, email: "guest@example.com" }, { ...(asked.deps as object), env: { ...((asked.deps as { env?: object }).env ?? {}), OPEN_ALL_TO_SIGNED_IN: "0" } } as never)).status, 403, "모두에게 열기를 닫으면(값 0) 운영자만 — 기본(켜짐)에서는 손님도 같은 문(scripts/open-to-all.test.ts)");

  // 5) 화면 — 준비될 때까지 묻기
  let clock = 0;
  const answers = [{ state: "core_spawning" as const, pollAfterS: 1 }, { state: "core_ready" as const }];
  const waits: number[] = [];
  assert.equal(await waitUntilReady({ state: "core_queued", pollAfterS: 3 }, { ask: async () => answers.shift() ?? null, sleep: async (ms) => { waits.push(ms); clock += ms; }, now: () => clock }), true);
  assert.deepEqual(waits, [3000, 1000], "받은 간격대로 묻는다");
  clock = 0;
  assert.equal(await waitUntilReady({ state: "core_queued", pollAfterS: 30 }, { ask: async () => ({ state: "core_queued", pollAfterS: 30 }), sleep: async (ms) => { clock += ms; }, now: () => clock }), false, "상한이 지나면 그만");
  assert.ok(clock >= QUEUE_GIVE_UP_MS);
  const remote = readFileSync("components/agent-remote.tsx", "utf8");
  assert.ok(/AGENT_QUEUED[\s\S]{0,200}QUEUE_LINE[\s\S]{0,400}waitUntilReady/.test(remote), "화면은 줄 서면 '준비하는 중'으로 기다린다");

  // 6) 작업 서버
  assert.deepEqual(runnerEstablishment({ closing: true, ownerActive: true, busy: true, pollAfterS: 2 }), { state: "failed", retryAfterS: 2 });
  assert.deepEqual(runnerEstablishment({ closing: false, ownerActive: true, busy: true, pollAfterS: 2 }), { state: "room_attached" });
  assert.deepEqual(runnerEstablishment({ closing: false, ownerActive: false, busy: true, pollAfterS: 2 }), { state: "core_queued", pollAfterS: 2 });
  assert.deepEqual(runnerEstablishment({ closing: false, ownerActive: false, busy: false, pollAfterS: 2 }), { state: "core_ready" });
  const core = readFileSync("scripts/agent-runner/remote/core.ts", "utf8");
  assert.ok(/req\.path === "\/establishment"[\s\S]{0,300}runnerEstablishment/.test(core), "작업 서버에 상태 길");
  assert.ok(/reason: "busy", pollAfterS/.test(core), "바쁨에 다시 물을 초");
  console.log("agent-session-ready: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
