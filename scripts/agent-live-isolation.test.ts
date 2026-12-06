import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_KEY_HEADER, signLiveToken } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { FULL_VAULT, TEST_RECIPE, testSite } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type Frame, type LiveSink, type PublicRun } from "./agent-runner/remote/core";

/*
 * 실시간 통로는 자기 작업 것만 — 작업 서버(scripts/agent-runner/remote/core.ts)가 손님 기기로 바로 보내는 것(hello · state · frame · fields · tick · device · rtc)은
 * 웹 서버의 canSave 검사를 지나지 않는다. 그래서 '다른 손님의 일이 섞여 가지 않는다'는 작업 서버 안에서 지켜져야 한다. 왜 섞이지 않는가(코드 줄):
 *   (가) 붙기 전 authorizeLive — 입장권 서명 · 그 작업 번호(runId) 것 · 만료 전 · 입장권의 owner === 작업의 owner(아니면 401)
 *   (나) main.ts 는 주소가 아니라 검사를 지난 auth.runId 로 attach 한다
 *   (다) attach 는 그 작업(live)의 sinks 에만 기기를 단다. 보내는 곳은 모두 live.sinks(broadcast · castFrame) 또는 그 sink 하나(hello · state · tick · device · rtc)
 *   (라) state 는 publicState(live) — 그 작업의 상태 + 그 작업의 owner · planId 뿐. 저장 제안(offerSave)은 엔진이 금고 없는 실행(손님)에 싣지 않는다(scripts/agent-guest-nosave.test.ts)
 * 이 시험: 두 손님이 동시에 돌 때 각자의 통로에는 자기 작업의 state · frame 만 간다 · 남의 작업에는 붙지 못한다 · main.ts 가 auth.runId 로 붙는다
 */
const KEY = `runner-key-${"k".repeat(40)}`;
const ORIGIN = "https://oneulstart.com";
const alias = (name: string) => `live-${name}`.padEnd(32, "x");
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

(async () => {
  const read = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: ORIGIN, AGENT_MAX_CONCURRENT: "2" });
  assert.ok(read.ok);
  const clock = { at: Date.parse("2026-12-05T03:00:00Z") };
  const frameOf = new Map<string, (frame: Frame) => void>();
  const core = new RunnerCore({
    config: read.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: () => clock.at,
    schedule: () => () => {},
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async ({ owner, onFrame }) => { frameOf.set(owner, onFrame); return { driver: testSite({ host: "apply.test" }), dispose: async () => {} }; },
    createBrain: () => createScriptedBrain(),
  });
  const call = async (method: string, path: string, body?: unknown) => { const reply = await core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null }); return { status: reply.status, json: reply.body as Record<string, unknown> }; };
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).json as unknown as PublicRun;
  const settle = async (id: string) => { for (let i = 0; i < 2000; i++) { const now = await state(id); if (now.status !== "running") return now; await tick(); } throw new Error("끝나지 않았어요"); };
  const token = (runId: string, owner: string) => signLiveToken(KEY, { runId, owner }, Math.floor(clock.at / 1000), 300);

  const A = alias("a"), B = alias("b");
  const idA = String((await call("POST", "/runs", { owner: A, planId: "plan-a", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, allowSave: false })).json.runId);
  const idB = String((await call("POST", "/runs", { owner: B, planId: "plan-b", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, allowSave: false })).json.runId);
  assert.ok(idA.startsWith("run-") && idB.startsWith("run-") && idA !== idB, "두 손님의 작업이 함께 돈다");
  await settle(idA); await settle(idB);

  // (가) 남의 작업에는 붙지 못한다 — 남의 작업 번호로 내 owner 입장권을 만들어도 · 내 입장권을 남의 작업 주소에 써도
  assert.deepEqual(await core.authorizeLive({ path: `/runs/${idB}/live`, token: await token(idB, A), origin: ORIGIN }), { ok: false, status: 401 }, "입장권의 owner 가 작업의 owner 와 다르면 401");
  assert.deepEqual(await core.authorizeLive({ path: `/runs/${idB}/live`, token: await token(idA, A), origin: ORIGIN }), { ok: false, status: 401 }, "내 작업 입장권으로 남의 작업 주소에 붙지 못한다");

  // 각자 자기 입장권으로 붙는다
  const attach = async (id: string, owner: string) => {
    const auth = await core.authorizeLive({ path: `/runs/${id}/live`, token: await token(id, owner), origin: ORIGIN });
    assert.ok(auth.ok, "자기 입장권으로 붙는다");
    const got: Array<{ event: string; data: unknown }> = [];
    const sink: LiveSink = { send: (message) => { got.push(message); }, close: () => {} };
    return { session: core.attach(auth.runId, auth.exp, sink), got };
  };
  const a = await attach(idA, A), b = await attach(idB, B);

  // 두 작업의 브라우저가 화면을 보내고 · 두 손님이 이어 가기를 누른다(상태가 바뀌며 state 가 다시 나간다)
  frameOf.get(A)!({ data: "frame-of-a", width: 412, height: 640 });
  frameOf.get(B)!({ data: "frame-of-b", width: 412, height: 640 });
  a.session.onMessage({ type: "resume" });
  b.session.onMessage({ type: "resume" });
  for (let i = 0; i < 200; i++) await tick();

  // (다) · (라) 각자의 통로에는 자기 작업의 것만
  for (const [label, got, mine, owner, otherId, other] of [["A", a.got, idA, A, idB, B], ["B", b.got, idB, B, idA, A]] as const) {
    const states = got.filter((message) => message.event === "state").map((message) => message.data as PublicRun);
    const frames = got.filter((message) => message.event === "frame").map((message) => (message.data as Frame).data);
    assert.ok(states.length >= 2, `${label}: 상태가 여러 번 갔다(붙을 때 · 이어 간 뒤)`);
    for (const run of states) { assert.equal(run.id, mine, `${label}: 남의 작업 상태가 섞였다`); assert.equal(run.owner, owner, `${label}: 남의 owner 가 섞였다`); }
    assert.deepEqual(frames, [`frame-of-${label.toLowerCase()}`], `${label}: 자기 브라우저 화면만 간다`);
    const text = JSON.stringify(got);
    assert.ok(!text.includes(otherId) && !text.includes(other) && !text.includes(`frame-of-${label === "A" ? "b" : "a"}`), `${label}: 다른 손님의 작업 번호 · 가명 · 화면이 통로 어디에도 없다`);
  }

  // (나) main.ts 는 검사를 지난 auth.runId 로 붙는다(주소에서 다시 읽지 않는다)
  const main = readFileSync(join(new URL("..", import.meta.url).pathname, "scripts/agent-runner/remote/main.ts"), "utf8");
  assert.match(main, /core\.attach\(auth\.runId, auth\.exp,/, "main.ts 가 authorizeLive 가 돌려준 runId 로 붙는다");

  a.session.detach(); b.session.detach();
  await Promise.all([idA, idB].map((id) => call("POST", `/runs/${id}/stop`)));
  console.log("agent-live-isolation: ok");
})().catch((error) => { console.error(error); process.exit(1); });
