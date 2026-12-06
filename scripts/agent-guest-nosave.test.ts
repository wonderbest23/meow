import assert from "node:assert/strict";
import { AGENT_KEY_HEADER, signLiveToken } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FULL_VAULT, TEST_RECIPE, testSite } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type CoreDeps, type LiveSink, type PublicRun } from "./agent-runner/remote/core";

/*
 * 손님 실행은 저장 금지 — 작업 서버(scripts/agent-runner/remote/core.ts)가 실행 내내 지킨다(웹 서버만 막으면 손님이 실시간 연결로 우회한다).
 * 웹 서버가 POST /runs 에 allowSave:false 를 실으면(운영자가 아닌 손님 — lib/agent/remote/service.ts) 그 실행은:
 *   1) 상태(GET · 실시간 state · 보관한 요약)에 offerSave:true 가 없다
 *   2) 실시간 연결로 {type:"resume", saveLogin:true} · {type:"answer", …, saveLogin:true} 를 보내도, POST /runs/:id/answer 로 보내도 금고에 아무것도 안 생긴다
 *   3) 금고형 로그인 카드(request.vault)가 안 뜬다
 *   4) 연결하기(로그인 상태 저장이 목적)는 시작하지 않는다
 *   5) 시작 답 · 409 owner_active 답에 saveOff:true — 웹 서버가 이것을 보고서야 손님 실행을 넘긴다(예전 작업 서버면 멈춘다)
 *   6) 실시간 길(resume · answer) · POST answer 의 막음(!live.saveOff) 자체 — 엔진에 넘기는 saveLogin 이 false 다.
 *      금고가 안 붙어 있어 (2) 만으로는 막음이 빠져도 초록이다(두 겹 가운데 한 겹만 남는다) — 그래서 엔진에 닿는 값을 직접 본다
 * 운영자(allowSave:true · 표시 없음 = 예전 웹 서버)는 예전과 똑같이 저장된다.
 */
const KEY = `runner-key-${"k".repeat(40)}`;
const ORIGIN = "https://oneulstart.com";
const alias = (name: string) => `nosave-${name}`.padEnd(32, "x");
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

async function world(extra: Partial<CoreDeps> = {}) {
  const read = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: ORIGIN });
  assert.ok(read.ok);
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  const clock = { at: Date.parse("2026-12-05T03:00:00Z") };
  const core = new RunnerCore({
    config: read.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: () => clock.at,
    schedule: () => () => {},
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async () => ({ driver: testSite({ host: "apply.test" }), dispose: async () => {} }),
    createBrain: () => createScriptedBrain(),
    sealedFor: (owner) => vault.forCustomer(owner),
    ...extra,
  });
  const call = async (method: string, path: string, body?: unknown) => { const reply = await core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null }); return { status: reply.status, json: reply.body as Record<string, unknown> }; };
  const start = (owner: string, more: Record<string, unknown> = {}) => call("POST", "/runs", { owner, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, ...more });
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).json as unknown as PublicRun;
  const settle = async (id: string, before?: PublicRun) => { for (let i = 0; i < 2000; i++) { const now = await state(id); if (now.status !== "running" && (!before || now.request?.id !== before.request?.id || now.status !== before.status)) return now; await tick(); } throw new Error("끝나지 않았어요"); };
  /** 손님 기기처럼 입장권으로 실시간 연결에 붙는다 */
  const attach = async (id: string, owner: string) => {
    const token = await signLiveToken(KEY, { runId: id, owner }, Math.floor(clock.at / 1000), 300);
    const auth = await core.authorizeLive({ path: `/runs/${id}/live`, token, origin: ORIGIN });
    assert.ok(auth.ok, "자기 입장권으로 붙는다");
    const got: Array<{ event: string; data: unknown }> = [];
    const out: LiveSink = { send: (message) => { got.push(message); }, close: () => {} };
    return { session: core.attach(id, auth.exp, out), got };
  };
  /** 엔진(AgentRun)에 실제로 넘어가는 saveLogin 을 적는다 — 금고가 없어 저장이 안 되는 것과 별개로, 막음(!live.saveOff)이 살아 있는지 본다 */
  const spy = (id: string) => {
    const lives = (core as unknown as { live: Map<string, { run: { resume(o?: { saveLogin?: boolean }): Promise<unknown>; answer(r: string, a: unknown, o?: { saveLogin?: boolean }): Promise<unknown> } }> }).live;
    const run = lives.get(id)?.run;
    assert.ok(run, "도는 실행");
    const seen: Array<{ via: "resume" | "answer"; saveLogin: boolean | undefined }> = [];
    const resume = run.resume.bind(run), answer = run.answer.bind(run);
    run.resume = (options) => { seen.push({ via: "resume", saveLogin: options?.saveLogin }); return resume(options); };
    // resume 은 안에서 answer 를 다시 부른다 — 첫 줄이 바깥 길(실시간 · POST)이 넘긴 값이다
    run.answer = (requestId, value, options) => { seen.push({ via: "answer", saveLogin: options?.saveLogin }); return answer(requestId, value, options); };
    return seen;
  };
  return { core, vault, call, start, state, settle, attach, spy };
}

/** 상태 어디에도 '로그인 저장 제안'이 없다 */
const noOffer = (label: string, value: unknown) => assert.ok(!/"offerSave":true/.test(JSON.stringify(value)), `${label}: offerSave:true 가 나갔다 — ${JSON.stringify(value).slice(0, 300)}`);

(async () => {
  // ── 1) · 2) 손님: 실시간 연결의 resume(saveLogin) — 금고 0줄 · 상태에 offerSave 없음 ──
  {
    const w = await world();
    const guest = alias("guest-resume");
    const made = await w.start(guest, { allowSave: false });
    assert.equal(made.status, 200);
    assert.equal(made.json.saveOff, true, "저장 금지 실행이라는 것을 시작 답에 싣는다(웹 서버가 확인)");
    const id = String(made.json.runId);
    const waiting = await w.settle(id);
    assert.equal(waiting.handoff?.reason, "login", "로그인 화면에서 손님에게 넘긴다");
    assert.equal(waiting.handoff?.offerSave, false, "손님 실행에는 로그인 저장 제안이 없다");
    noOffer("GET 상태", waiting);
    const { session, got } = await w.attach(id, guest);
    noOffer("실시간 state", got);
    const seen = w.spy(id);
    session.onMessage({ type: "resume", saveLogin: true });
    assert.deepEqual(seen[0], { via: "resume", saveLogin: false }, "6) 실시간 resume 의 saveLogin:true 를 엔진에 false 로 넘긴다(막음 !live.saveOff)");
    const next = await w.settle(id, waiting);
    assert.notEqual(next.request?.id, waiting.request?.id, "이어 가기는 된다");
    assert.equal((await w.vault.refs(guest)).length, 0, "손님이 실시간 연결로 saveLogin:true 를 보내도 금고에 아무것도 안 생긴다");
    noOffer("실시간 state(전체)", got);
    noOffer("보관한 요약", await w.state(id));
    // 409 owner_active 에도 같은 표시
    const again = await w.start(guest, { allowSave: false });
    assert.equal(again.status, 409); assert.equal(again.json.saveOff, true, "다시 붙을 때도 저장 금지 실행인지 알린다");
  }

  // ── 2) 손님: 실시간 연결의 answer(saveLogin) ──
  {
    const w = await world();
    const guest = alias("guest-answer");
    const id = String((await w.start(guest, { allowSave: false })).json.runId);
    const waiting = await w.settle(id);
    assert.ok(waiting.request?.id, "대기 중인 카드가 있다");
    assert.equal(waiting.request?.offerSave, undefined, "카드에도 저장 제안이 없다");
    const { session } = await w.attach(id, guest);
    const seen = w.spy(id);
    session.onMessage({ type: "answer", requestId: waiting.request!.id, answer: { action: "done" }, saveLogin: true });
    assert.deepEqual(seen[0], { via: "answer", saveLogin: false }, "6) 실시간 answer 의 saveLogin:true 를 엔진에 false 로 넘긴다(막음 !live.saveOff)");
    await w.settle(id, waiting);
    assert.equal((await w.vault.refs(guest)).length, 0, "answer 로 보내도 금고에 아무것도 안 생긴다");
  }

  // ── 2) 손님: 서버끼리 POST /runs/:id/answer(saveLogin) — 웹 서버가 실수로 넘겨도 ──
  {
    const w = await world();
    const guest = alias("guest-http");
    const id = String((await w.start(guest, { allowSave: false })).json.runId);
    const waiting = await w.settle(id);
    const seen = w.spy(id);
    assert.deepEqual((await w.call("POST", `/runs/${id}/answer`, { requestId: waiting.request!.id, answer: { action: "done" }, saveLogin: true })).json, { ok: true });
    assert.deepEqual(seen[0], { via: "answer", saveLogin: false }, "6) POST answer 의 saveLogin:true 를 엔진에 false 로 넘긴다(막음 !live.saveOff)");
    await w.settle(id, waiting);
    assert.equal((await w.vault.refs(guest)).length, 0, "POST answer 로 보내도 금고에 아무것도 안 생긴다");
  }

  // ── 운영자: 예전과 똑같이 저장된다(allowSave:true · 표시 없음 = 예전 웹 서버) ──
  for (const more of [{ allowSave: true }, {}]) {
    const w = await world();
    const op = alias(`op-${Object.keys(more).length}`);
    const made = await w.start(op, more);
    assert.equal(made.json.saveOff, undefined, "운영자 실행에는 저장 금지 표시가 없다");
    const id = String(made.json.runId);
    const waiting = await w.settle(id);
    assert.equal(waiting.handoff?.offerSave, true, `운영자에게는 로그인 저장 제안이 그대로(${JSON.stringify(more)})`);
    const { session, got } = await w.attach(id, op);
    assert.ok(/"offerSave":true/.test(JSON.stringify(got)), "운영자의 실시간 state 에는 저장 제안이 간다");
    const seen = w.spy(id);
    session.onMessage({ type: "resume", saveLogin: true });
    assert.deepEqual(seen[0], { via: "resume", saveLogin: true }, `운영자의 동의는 엔진에 그대로 간다(${JSON.stringify(more)}) — 막음이 늘 false 로 바꾸는 것은 아니다`);
    await w.settle(id, waiting);
    assert.equal((await w.vault.refs(op)).length, 1, `운영자가 동의하면 예전처럼 저장된다(${JSON.stringify(more)})`);
  }

  // ── 3) 금고형 로그인 카드 — 운영자에게만 ──
  {
    const w = await world({ saveVaultItem: async () => ({ ok: true, saved: [] }) as never });
    const op = alias("op-vault"), guest = alias("guest-vault");
    const opRun = await w.settle(String((await w.start(op, { allowSave: true })).json.runId));
    assert.ok(opRun.request?.vault, "운영자에게는 금고형 로그인 카드가 예전처럼 뜬다");
    const guestRun = await w.settle(String((await w.start(guest, { allowSave: false })).json.runId));
    assert.equal(guestRun.request?.vault, undefined, "손님에게는 금고형 로그인 카드(아이디 · 비밀번호 넣기)가 안 뜬다 — 넣어도 저장할 길이 없는 막다른 카드");
    assert.equal(guestRun.request?.kind, "login", "대신 화면에서 직접 로그인하도록 넘긴다");
    noOffer("손님 금고 스위치 켜짐", guestRun);
  }

  // ── 4) 연결하기는 저장 금지 실행으로 시작하지 않는다 ──
  {
    const w = await world();
    const refused = await w.start(alias("guest-connect"), { kind: "connect", connectionId: "naver", allowSave: false });
    assert.equal(refused.status, 400, "로그인 상태 저장이 목적인 연결하기는 손님 실행으로 열지 않는다");
    assert.equal(w.core.activeCount, 0);
  }

  console.log("agent-guest-nosave: ok");
})().catch((error) => { console.error(error); process.exit(1); });
