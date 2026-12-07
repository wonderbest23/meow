import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { activeRuns } from "../lib/agent/remote/active-runs";
import { AGENT_OPEN_TO_ALL_ENV, AGENT_SCHEDULE_OPEN_TO_ALL_ENV, agentAccess, agentOpenToAll, agentScheduleOpenToAll } from "../lib/agent/remote/access";
import {
  agentEstablishment, agentGate, agentIdentitySaved, agentRemoteStatus, answerAgentRun, readAgentIdentity, readAgentRun, removeAgentIdentity, renewAgentTicket, saveAgentIdentity, startAgentRun, stopAgentRun,
  type AgentDeps, type AgentIdentity, type AgentPlan,
} from "../lib/agent/remote/service";
import { AGENT_KEY_HEADER, ownerAlias, verifyLiveToken } from "../lib/agent/remote/token";
import { listConnections } from "../lib/agent/connections-service";
import { readVaultAccess, VAULT_ACCESS_ENV } from "../lib/agent/vault-access";
import { readVaultActivity } from "../lib/agent/vault-log-api";
import { VAULT_LOG_ENV } from "../lib/agent/vault-log";
import { CONNECTION_SETTINGS_ENV } from "../lib/agent/connection-settings";
import { readConnectionSettingsList } from "../lib/agent/connection-settings-api";
import { DEVICE_BROWSER_ENV } from "../lib/agent/device/protocol";
import { readVaultLogin } from "../lib/agent/vault-login/service";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { checkRateLimit, refundRateLimit } from "../lib/rate-limit";

/*
 * 서버 브라우저 대행을 손님에게 여는 스위치(AGENT_OPEN_TO_ALL) — 운영자 문은 lib/agent/remote/access.ts 한 곳.
 * 1) 스위치 값: 정확히 "1" 만 켜짐("true" · "01" · 빈 값 · 공백 · 없음 = 꺼짐)
 * 2) 꺼짐 = 지금과 똑같다: 손님은 시작 · 상태 · 입장권 · 멈추기 · 답 · 대기열 403, 진행 중 목록 404, 단추 안 보임(not_operator)
 * 3) 켜짐 + 로그인 손님: 시작된다(작업 설명서 · 자유 과제) · 자기 작업의 상태 · 입장권 · 멈추기 · 답 · 진행 중 목록 · 단추 보임
 * 4) 켜져도 로그인 안 하면 401 · 남의 실행 id 는 404(상태 · 입장권 · 멈추기 · 답 전부) · 남의 사업 404 · 손님별 하루 상한 429
 * 5) 켜져도 작업 서버 열쇠 · 주소는 손님에게 가지 않고, 작업 서버에는 가명(owner)만 간다
 * 6) 이번에 열지 않는 것은 켜져도 운영자만: 연결하기 · 답할 때 로그인 저장 · 본인확인 정보 · 금고형 로그인 · 기기 브라우저 · 금고 접근 · 기록 · 연결 설정
 * 7) 정적 규칙: 서버 브라우저 문을 가진 파일은 운영자 판별을 직접 부르지 않고 access.ts 를 지난다 · 스위치 이름은 access.ts 한 곳에서만 읽는다 ·
 *    access.ts 를 가져다 쓰는 파일 · 스위치를 따르는 문(agentRemoteAvailable · agentRemoteStatus · talkRemoteAvailable)을 쓰는 파일은 정해진 목록뿐(다른 기능이 이 스위치로 몰래 열리지 않게)
 * 9) 작업 서버가 시작하지 않은 일은 하루 횟수에 세지 않는다 — 예전 작업 서버(saveOff 없음 → 503) · 연결 안 됨 · 거절 · 줄 섬이면 센 시작을 돌려준다.
 *    시작된 일 · 웹 서버가 먼저 거른 일(하루 상한 · 남의 사업)은 그대로. 운영 연결(lib/agent/remote/server.ts)은 같은 칸을 돌려주고 돌려준 수만큼 한도를 늘려 센다
 * 8) 예약 실행(5분 실행)의 서버 브라우저는 따로 둔 문(scope "schedule") — AGENT_OPEN_TO_ALL 을 켜도 손님 예약 실행은 열리지 않는다.
 *    따로 둔 스위치 AGENT_SCHEDULE_OPEN_TO_ALL(정확히 "1", 기본 꺼짐)만 연다. lib/schedule/server.ts 는 스위치를 따르는 문 목록에 없다
 */
const KEY = "k".repeat(40);
const RUNNER = "https://runner.example";
// 이 파일은 모두에게 열기를 닫았을 때(OPEN_ALL_TO_SIGNED_IN 값 0 — 비상 끄기)의 손님 스위치 AGENT_OPEN_TO_ALL · AGENT_SCHEDULE_OPEN_TO_ALL 을 본다.
// 기본(켜짐)에서 로그인한 계정 모두가 같은 문 · 같은 한도인 것은 scripts/open-to-all.test.ts(2026-12-06 사장님 "운영자 손님을 왜 나누냐고 그냥 오픈하라고")
const BASE = { AGENT_RUNNER_URL: RUNNER, AGENT_RUNNER_KEY: KEY, OPEN_ALL_TO_SIGNED_IN: "0" };
const OFF = { ...BASE }, ON = { ...BASE, [AGENT_OPEN_TO_ALL_ENV]: "1" };
const OPERATOR: AgentIdentity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
const CUSTOMER: AgentIdentity = { userId: "user-c1", email: "c1@example.com", ownerHash: "hash-c1" };
const OTHER: AgentIdentity = { userId: "user-c2", email: "c2@example.com", ownerHash: "hash-c2" };
const PLANS: Record<string, AgentPlan[]> = { "hash-c1": [{ id: "plan-c1", title: "달빛 반찬", answers: {} }], "hash-c2": [{ id: "plan-c2", title: "다른 가게", answers: {} }], "hash-op": [{ id: "plan-op", title: "운영 시험", answers: {} }] };
const isOperator = (email: string | null) => email === "op@example.com";
const RECIPE = (planId: string) => ({ planId, recipeId: "biz-registration" });
const GOAL = { goal: "네이버에서 가게 이름 찾아 줘", startUrl: "https://www.naver.com/" };

type Call = { path: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | null };
/** echo: 작업 서버가 allowSave:false 를 알아듣는가(false = allowSave 를 모르는 예전 작업 서버) */
function world(env: Record<string, string | undefined>, limit = 10, echo = true) {
  const calls: Call[] = [];
  const runs = new Map<string, { owner: string; stopped: boolean }>();
  const counts = new Map<string, number>();
  const refunds: string[] = [];
  /** 작업 서버의 시작 답을 바꾼다(시험마다) — null 이면 위의 기본 가짜 작업 서버 */
  let startReply: null | (() => Response | Promise<Response>) = null;
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(String(input)), method = init?.method ?? "GET";
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]));
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : null;
    calls.push({ path: url.pathname, method, headers, body });
    const reply = (status: number, json: unknown) => new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
    if (headers[AGENT_KEY_HEADER] !== KEY) return reply(401, { error: "unauthorized" });
    const path = url.pathname.split("/").filter(Boolean);
    if (path[0] === "establishment") return reply(404, {});
    if (path[0] !== "runs") return reply(404, {});
    if (path.length === 1 && method === "POST" && startReply) return startReply();
    if (path.length === 1 && method === "POST") { const runId = `run-${runs.size + 1}`; runs.set(runId, { owner: String(body?.owner), stopped: false }); return reply(200, { runId, ...(echo && body?.allowSave === false ? { saveOff: true } : {}) }); }
    if (path.length === 1 && method === "GET") return reply(200, { runs: [...runs].filter(([, run]) => run.owner === headers["x-agent-owner"]).map(([id]) => ({ id, status: "needs_human" })) });
    const run = runs.get(path[1] ?? "");
    if (!run) return reply(404, {});
    if (method === "GET" && path.length === 2) return reply(200, { id: path[1], owner: run.owner, recipeId: "", status: "needs_human", steps: [], handoff: { reason: "login", message: "로그인해 주세요", since: 1, offerSave: true }, result: null, ended: null, startedAt: 1, endedAt: null });
    if (method === "POST" && path[2] === "stop") { run.stopped = true; return reply(200, { ok: true }); }
    if (method === "POST" && path[2] === "answer") return reply(200, { ok: true });
    return reply(404, {});
  };
  const deps: AgentDeps = {
    env, fetch: fetcher, isOperator,
    loadPlan: async (ownerHash, planId) => PLANS[ownerHash]?.find((plan) => plan.id === planId) ?? null,
    countDailyStart: async (userId, max) => { const next = (counts.get(userId) ?? 0) + 1; counts.set(userId, next); return next <= Math.min(limit, max); },
    refundDailyStart: async (userId) => { refunds.push(userId); counts.set(userId, (counts.get(userId) ?? 0) - 1); },
    now: () => new Date("2026-12-05T03:00:00Z"),
  };
  return { calls, runs, deps, fetcher, counts, refunds, onStart: (reply: typeof startReply) => { startReply = reply; } };
}
const runIdOf = (result: { body: unknown }) => (result.body as { runId: string }).runId;
const root = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");
const uncomment = (source: string) => source.replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/([^:"'`])\/\/.*$/gm, "$1");
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    const rel = `${dir}/${name}`;
    if (statSync(join(root, rel)).isDirectory()) walk(rel, out);
    else if (/\.(ts|tsx|mts|mjs|js)$/.test(name)) out.push(rel);
  }
  return out;
}

(async () => {
  // ── 1) 스위치 값 — 정확히 "1" 만 ──
  {
    assert.equal(agentOpenToAll({}), false, "기본은 꺼짐");
    for (const value of ["true", "01", "", " ", " 1", "1 ", "yes", "on", "0", "TRUE"]) assert.equal(agentOpenToAll({ [AGENT_OPEN_TO_ALL_ENV]: value }), false, `"1" 이 아니면 꺼짐(${JSON.stringify(value)})`);
    assert.equal(agentOpenToAll({ [AGENT_OPEN_TO_ALL_ENV]: "1" }), true);
    for (const value of ["true", "01", ""]) {
      const w = world({ ...BASE, [AGENT_OPEN_TO_ALL_ENV]: value });
      assert.equal((await startAgentRun(CUSTOMER, RECIPE("plan-c1"), w.deps)).status, 403, `스위치 값 ${JSON.stringify(value)} 는 꺼짐 — 손님 403`);
      assert.deepEqual(agentRemoteStatus(CUSTOMER, w.deps), { remote: false, why: "not_operator" });
    }
    // 운영자는 스위치와 상관없이 · 손님은 remote 문만
    assert.equal(agentAccess("op@example.com", { env: OFF, isOperator }), true);
    assert.equal(agentAccess("op@example.com", { env: OFF, isOperator }, "operator"), true);
    assert.equal(agentAccess("c1@example.com", { env: OFF, isOperator }), false);
    assert.equal(agentAccess("c1@example.com", { env: ON, isOperator }), true);
    assert.equal(agentAccess("c1@example.com", { env: ON, isOperator }, "operator"), false, "operator 문은 스위치를 모른다");
  }

  // ── 2) 꺼짐 = 지금과 똑같다 ──
  {
    const op = world(OFF);
    const mine = await startAgentRun(OPERATOR, RECIPE("plan-op"), op.deps);
    assert.equal(mine.status, 200, "운영자는 예전처럼 시작");
    const w = world({ ...OFF, AGENT_QUEUE_ENABLED: "1" });
    for (const call of [startAgentRun(CUSTOMER, RECIPE("plan-c1"), w.deps), startAgentRun(CUSTOMER, GOAL, w.deps), readAgentRun(CUSTOMER, "run-1", w.deps), renewAgentTicket(CUSTOMER, "run-1", w.deps), stopAgentRun(CUSTOMER, "run-1", w.deps), answerAgentRun(CUSTOMER, "run-1", { requestId: "req-1", answer: { action: "approve" } }, w.deps), agentEstablishment(CUSTOMER, w.deps)]) {
      const result = await call;
      assert.equal(result.status, 403, "꺼짐이면 손님 403");
      assert.equal((result.body as { error: { code: string } }).error.code, "AGENT_NOT_OPEN");
    }
    assert.equal(w.calls.length, 0, "꺼짐이면 손님 요청은 작업 서버를 부르지 않는다");
    assert.deepEqual(agentRemoteStatus(CUSTOMER, w.deps), { remote: false, why: "not_operator" }, "단추 안 보임");
    assert.equal((await activeRuns(CUSTOMER, w.deps, w.fetcher)).status, 404, "진행 중 목록도 닫힘");
    assert.deepEqual(agentRemoteStatus(OPERATOR, w.deps), { remote: true, why: "ok" });
  }

  // ── 3) 켜짐 + 로그인 손님 = 시작된다 ──
  const w = world(ON);
  const ownerC = await ownerAlias(KEY, CUSTOMER.userId);
  {
    assert.deepEqual(agentRemoteStatus(CUSTOMER, w.deps), { remote: true, why: "ok" }, "단추 보임");
    const started = await startAgentRun(CUSTOMER, RECIPE("plan-c1"), w.deps);
    assert.equal(started.status, 200, "작업 설명서로 시작");
    const free = await startAgentRun(CUSTOMER, GOAL, w.deps);
    assert.equal(free.status, 200, "자유 과제로 시작");
    const runId = runIdOf(started);
    // 작업 서버에는 가명만 · 손님 계정 번호 · 이메일은 가지 않는다
    for (const call of w.calls.filter((item) => item.method === "POST" && item.path === "/runs")) {
      assert.equal(call.body?.owner, ownerC, "owner 는 가명");
      const sent = JSON.stringify(call.body);
      assert.ok(!sent.includes(CUSTOMER.userId) && !sent.includes(CUSTOMER.email!) && !sent.includes(CUSTOMER.ownerHash), `작업 서버로 계정 정보: ${sent}`);
    }
    // 손님 실행은 저장 금지 표시를 싣는다 — 작업 서버가 그 실행 내내 금고 없이 · saveLogin 무시(scripts/agent-guest-nosave.test.ts)
    for (const call of w.calls.filter((item) => item.method === "POST" && item.path === "/runs")) assert.equal(call.body?.allowSave, false, "손님 실행은 allowSave:false");
    // allowSave 를 모르는 예전 작업 서버 — 손님 실행을 저장이 열린 채 넘기지 않고 멈춘다
    const old = world(ON, 10, false);
    const refused = await startAgentRun(CUSTOMER, GOAL, old.deps);
    assert.equal(refused.status, 503, "예전 작업 서버면 손님 실행은 준비 중");
    assert.equal([...old.runs.values()][0]?.stopped, true, "이미 시작된 그 실행은 멈춘다");
    assert.equal((await startAgentRun(OPERATOR, GOAL, old.deps)).status, 200, "운영자는 예전 작업 서버에서도 그대로");
    assert.equal(old.calls.filter((item) => item.path === "/runs").at(-1)?.body?.allowSave, true, "운영자 실행은 allowSave:true");
    // 손님에게 가는 것 — 열쇠 · 작업 서버 https 주소 없음, 입장권은 그 작업 · 그 손님 것
    const told = JSON.stringify(started.body);
    assert.ok(!told.includes(KEY) && !told.includes(RUNNER), `손님에게 열쇠 · 주소: ${told}`);
    const live = (started.body as { live: { token: string } }).live;
    assert.equal((await verifyLiveToken(KEY, live.token, { runId }))?.owner, ownerC, "입장권은 그 손님(가명) · 그 작업");
    assert.equal(await verifyLiveToken(KEY, live.token, { runId: runIdOf(free) }), null, "다른 작업에는 통하지 않는다");
    // 자기 작업 — 상태 · 입장권 · 답 · 멈추기 · 진행 중 목록
    const state = await readAgentRun(CUSTOMER, runId, w.deps);
    assert.equal(state.status, 200);
    assert.equal((state.body as { run: { handoff: { offerSave: boolean } } }).run.handoff.offerSave, false, "손님에게는 로그인 저장 제안을 보이지 않는다(연결하기는 운영자만)");
    const ticket = await renewAgentTicket(CUSTOMER, runId, w.deps);
    assert.equal(ticket.status, 200);
    assert.ok(!JSON.stringify(ticket.body).includes(KEY), "새 입장권에도 열쇠 없음");
    assert.equal((await answerAgentRun(CUSTOMER, runId, { requestId: "req-1", answer: { action: "approve" }, saveLogin: true }, w.deps)).status, 200, "넘겨받기 답");
    const answered = w.calls.filter((item) => item.path.endsWith("/answer")).at(-1);
    assert.equal(answered?.body?.saveLogin, false, "손님이 saveLogin 을 보내도 로그인 저장은 하지 않는다");
    const list = await activeRuns(CUSTOMER, w.deps, w.fetcher);
    assert.equal(list.status, 200);
    assert.deepEqual((list.body as { runs: Array<{ id: string }> }).runs.map((run) => run.id).sort(), [runId, runIdOf(free)].sort(), "진행 중 목록은 자기 작업만");
    assert.equal((await agentEstablishment(CUSTOMER, world({ ...ON, AGENT_QUEUE_ENABLED: "1" }).deps)).status, 200, "대기열 상태도 같은 문");
    assert.equal((await stopAgentRun(CUSTOMER, runId, w.deps)).status, 200, "멈추기");
    // 운영자의 로그인 저장 제안은 그대로
    const opRun = await startAgentRun(OPERATOR, RECIPE("plan-op"), w.deps);
    assert.equal(((await readAgentRun(OPERATOR, runIdOf(opRun), w.deps)).body as { run: { handoff: { offerSave: boolean } } }).run.handoff.offerSave, true, "운영자는 예전처럼");
    await answerAgentRun(OPERATOR, runIdOf(opRun), { requestId: "req-1", answer: { action: "approve" }, saveLogin: true }, w.deps);
    assert.equal(w.calls.filter((item) => item.path.endsWith("/answer")).at(-1)?.body?.saveLogin, true, "운영자의 로그인 저장은 예전처럼");
  }

  // ── 4) 켜져도 지켜지는 것 — 로그인 401 · 남의 실행 · 남의 사업 404 · 손님별 상한 429 ──
  {
    for (const call of [startAgentRun(null, GOAL, w.deps), readAgentRun(null, "run-1", w.deps), renewAgentTicket(null, "run-1", w.deps), stopAgentRun(null, "run-1", w.deps), answerAgentRun(null, "run-1", { requestId: "req-1", answer: { action: "approve" } }, w.deps)]) assert.equal((await call).status, 401, "켜져도 로그인 안 하면 401");
    assert.deepEqual(agentRemoteStatus(null, w.deps), { remote: false, why: "login" });
    assert.equal((await activeRuns(null, w.deps, w.fetcher)).status, 401);
    const theirs = runIdOf(await startAgentRun(OTHER, RECIPE("plan-c2"), w.deps));
    const opRun = runIdOf(await startAgentRun(OPERATOR, RECIPE("plan-op"), w.deps));
    for (const id of [theirs, opRun]) {
      for (const call of [readAgentRun(CUSTOMER, id, w.deps), renewAgentTicket(CUSTOMER, id, w.deps), stopAgentRun(CUSTOMER, id, w.deps), answerAgentRun(CUSTOMER, id, { requestId: "req-1", answer: { action: "approve" } }, w.deps)]) {
        const result = await call;
        assert.equal(result.status, 404, `켜져도 남의 실행 ${id} 는 404`);
        assert.equal((result.body as { error: { code: string } }).error.code, "AGENT_RUN_NOT_FOUND");
      }
    }
    assert.equal(w.runs.get(theirs)?.stopped, false, "남의 작업은 멈추지 않는다");
    assert.equal((await startAgentRun(CUSTOMER, RECIPE("plan-c2"), w.deps)).status, 404, "남의 사업");
    assert.equal((await startAgentRun(CUSTOMER, { ...GOAL, planId: "plan-op" }, w.deps)).status, 404, "남의 사업(자유 과제)");
    // 손님별 하루 상한 — 한 손님이 다 써도 다른 손님은 시작된다
    const capped = world(ON, 2);
    assert.equal((await startAgentRun(CUSTOMER, GOAL, capped.deps)).status, 200);
    assert.equal((await startAgentRun(CUSTOMER, GOAL, capped.deps)).status, 200);
    const third = await startAgentRun(CUSTOMER, GOAL, capped.deps);
    assert.equal(third.status, 429, "켜져도 손님별 상한");
    assert.equal((third.body as { error: { code: string } }).error.code, "AGENT_DAILY_LIMIT");
    assert.equal((await startAgentRun(OTHER, GOAL, capped.deps)).status, 200, "상한은 손님마다 따로");
    const zero = world({ ...ON, AGENT_DAILY_RUN_LIMIT: "0" });
    assert.equal((await startAgentRun(CUSTOMER, GOAL, zero.deps)).status, 429, "상한 0 이면 손님도 못 연다");
    assert.equal((await startAgentRun(CUSTOMER, GOAL, world({ [AGENT_OPEN_TO_ALL_ENV]: "1" }).deps)).status, 503, "작업 서버 설정이 없으면 스위치를 켜도 준비 중");
  }

  // ── 5) 이번에 열지 않는 것 — 켜져도 운영자만 ──
  {
    const vault = new MemorySealedStore();
    const open = { ...world({ ...ON, [DEVICE_BROWSER_ENV]: "1" }).deps, vaultStore: () => vault };
    // 연결하기(로그인 상태 저장)
    assert.equal((await startAgentRun(CUSTOMER, { kind: "connect", connectionId: "naver" }, open)).status, 403, "연결하기는 운영자만");
    assert.equal((await startAgentRun(OPERATOR, { kind: "connect", connectionId: "naver" }, open)).status, 200, "운영자 연결하기는 그대로");
    const listed = await listConnections(CUSTOMER, { env: ON, isOperator, vault });
    assert.equal((listed.body as { canConnect: boolean }).canConnect, false, "손님 연결 목록에는 [연결] 단추가 없다");
    assert.equal(((await listConnections(OPERATOR, { env: ON, isOperator, vault })).body as { canConnect: boolean }).canConnect, true);
    // 기기 브라우저
    assert.equal((await startAgentRun(CUSTOMER, { ...GOAL, where: "device" }, open)).status, 403, "기기 브라우저는 운영자만");
    // 본인확인 정보(금고)
    assert.equal((await saveAgentIdentity(CUSTOMER, { identity: { name: "홍길동", birth: "19900101", phone: "01012345678" } }, open)).status, 403, "본인확인 정보 맡기기는 운영자만");
    assert.equal((await readAgentIdentity(CUSTOMER, open)).status, 403);
    assert.equal((await removeAgentIdentity(CUSTOMER, open)).status, 403);
    assert.equal(await agentIdentitySaved(CUSTOMER, open), false);
    // 금고형 로그인 — 바깥에 내준 문(agentGate)은 운영자 문
    const gated = await agentGate(CUSTOMER, open);
    assert.ok("status" in gated && gated.status === 403, "agentGate 는 운영자 문");
    assert.equal((await readVaultLogin(CUSTOMER, { ...open, env: { ...open.env, AGENT_VAULT_LOGIN_ENABLED: "1" } })).status, 403, "금고형 로그인은 운영자만");
    // 금고 접근 · 기록 · 연결 설정
    assert.equal((await readVaultAccess(CUSTOMER, { env: { ...ON, [VAULT_ACCESS_ENV]: "1" }, isOperator, store: {} as never })).status, 404, "금고 접근은 운영자만");
    assert.equal((await readVaultActivity(CUSTOMER, null, { env: { ...ON, [VAULT_LOG_ENV]: "1" }, isOperator, store: {} as never })).status, 404, "금고 기록은 운영자만");
    assert.equal((await readConnectionSettingsList(CUSTOMER, { env: { ...ON, [CONNECTION_SETTINGS_ENV]: "1" }, isOperator, store: {} as never })).status, 404, "연결 설정은 운영자만");
  }

  // ── 9) 시작하지 못한 일은 하루 횟수에 세지 않는다 ──
  {
    // 예전 작업 서버(allowSave 를 모른다 → 답에 saveOff 없음): 손님 시작은 503 · 그 실행은 멈추고 · 센 시작은 돌려준다
    const old = world(ON, 1, false);
    const refused = await startAgentRun(CUSTOMER, GOAL, old.deps);
    assert.equal(refused.status, 503, "예전 작업 서버면 손님 실행을 넘기지 않는다");
    assert.ok(old.calls.some((call) => call.path.endsWith("/stop")), "그 실행은 멈춘다");
    assert.deepEqual(old.refunds, [CUSTOMER.userId], "시작하지 못한 일의 횟수를 돌려준다");
    assert.equal(old.counts.get(CUSTOMER.userId), 0, "하루 횟수가 그대로다");
    // 같은 날 · 상한 1 — 작업 서버를 새로 올린 뒤 다시 누르면 시작된다(앞의 실패가 하루 한 번을 먹지 않았다)
    const fresh = world(ON, 1);
    fresh.counts.set(CUSTOMER.userId, old.counts.get(CUSTOMER.userId)!);
    assert.equal((await startAgentRun(CUSTOMER, GOAL, fresh.deps)).status, 200, "실패한 시작 뒤에도 오늘 한 번은 남아 있다");
    assert.deepEqual(fresh.refunds, [], "시작된 일은 돌려주지 않는다");
    assert.equal((await startAgentRun(CUSTOMER, GOAL, fresh.deps)).status, 429, "시작된 일은 센다 — 상한은 그대로");
    assert.deepEqual(fresh.refunds, [], "웹 서버가 먼저 거른 하루 상한은 돌려주지 않는다(세지 못한 것)");
    // 작업 서버의 다른 거절 · 연결 안 됨 · 줄 섬도 시작하지 않은 일이다
    const cases: Array<[string, () => Response | Promise<Response>, number, Record<string, string>?]> = [
      ["연결 안 됨", () => { throw new Error("down"); }, 502],
      ["작업 서버 바쁨", () => Response.json({ reason: "busy" }, { status: 429 }), 429],
      ["작업 서버 하루 상한", () => Response.json({ reason: "daily_limit" }, { status: 429 }), 429],
      ["작업 서버가 받지 않은 시작", () => Response.json({ error: "bad_start" }, { status: 400 }), 400],
      ["금고 꺼짐", () => Response.json({ error: "vault_off" }, { status: 503 }), 503],
      ["이상한 답", () => Response.json({ runId: "../x" }, { status: 200 }), 502],
      ["줄 섬(대기열)", () => Response.json({ reason: "busy", pollAfterS: 3 }, { status: 429 }), 429, { AGENT_QUEUE_ENABLED: "1" }],
    ];
    for (const [label, reply, status, more] of cases) {
      const w = world({ ...ON, ...more }, 1);
      w.onStart(reply);
      assert.equal((await startAgentRun(CUSTOMER, GOAL, { ...w.deps, sleep: async () => {} })).status, status, label);
      assert.deepEqual(w.refunds, [CUSTOMER.userId], `${label}: 센 시작을 돌려준다`);
      assert.equal(w.counts.get(CUSTOMER.userId), 0, `${label}: 하루 횟수가 그대로다`);
    }
    // 웹 서버가 먼저 거른 일(남의 사업 · 열 수 없는 주소)은 세지도 돌려주지도 않는다
    const early = world(ON, 1);
    assert.equal((await startAgentRun(CUSTOMER, RECIPE("plan-c2"), early.deps)).status, 404);
    assert.equal((await startAgentRun(CUSTOMER, { goal: "x", startUrl: "http://10.0.0.1/" }, early.deps)).status, 400);
    assert.deepEqual([early.counts.get(CUSTOMER.userId), early.refunds], [undefined, []], "세기 전에 거른 일은 그대로");
    // 운영 연결 — 같은 칸('agent-run-daily')을 돌려주고, 돌려준 수만큼 한도를 늘려 센다(대화 하루 횟수와 같은 방식 · lib/rate-limit.ts)
    const server = uncomment(read("lib/agent/remote/server.ts"));
    assert.match(server, /async refundDailyStart\(userId\) \{\s*await refundRateLimit\(AGENT_DAILY_BUCKET, userId, \{ windowMs: DAY_MS \}\);/, "운영 연결이 센 시작을 돌려준다");
    assert.match(server, /const back = await rateLimitRefunds\(AGENT_DAILY_BUCKET, userId, \{ windowMs: DAY_MS \}\);\s*return \(await checkRateLimit\(AGENT_DAILY_BUCKET, userId, \{ limit: limit \+ back, windowMs: DAY_MS \}\)\)\.ok;/, "돌려준 수만큼 한도를 늘려 센다(공유 카운터)");
    // 이 서버 메모리 카운터(공유 카운터가 없을 때)로 한 바퀴 — 세고 · 돌려주고 · 다시 센다
    const user = `refund-${Date.now()}`;
    assert.equal((await checkRateLimit("agent-run-daily", user, { limit: 1, windowMs: 86_400_000 })).ok, true);
    await refundRateLimit("agent-run-daily", user, { windowMs: 86_400_000 });
    assert.equal((await checkRateLimit("agent-run-daily", user, { limit: 1, windowMs: 86_400_000 })).ok, true, "돌려준 뒤 다시 하나 쓸 수 있다");
    assert.equal((await checkRateLimit("agent-run-daily", user, { limit: 1, windowMs: 86_400_000 })).ok, false, "상한은 그대로");
  }

  // ── 8) 예약 실행의 서버 브라우저 — AGENT_OPEN_TO_ALL 을 켜도 손님에게 열리지 않는다(따로 둔 스위치만) ──
  {
    assert.equal(agentScheduleOpenToAll({}), false, "예약 스위치 기본은 꺼짐");
    for (const value of ["true", "01", "", " 1", "yes"]) assert.equal(agentScheduleOpenToAll({ [AGENT_SCHEDULE_OPEN_TO_ALL_ENV]: value }), false, `"1" 이 아니면 꺼짐(${JSON.stringify(value)})`);
    assert.equal(agentAccess("c1@example.com", { env: ON, isOperator }, "schedule"), false, "손님에게 여는 스위치를 켜도 예약 실행 문은 닫혀 있다");
    assert.deepEqual(agentRemoteStatus(CUSTOMER, { env: ON, isOperator }, "schedule"), { remote: false, why: "not_operator" }, "예약 실행이 보는 문(lib/schedule/server.ts) — 손님은 서버 브라우저 일을 받지 못한다");
    assert.deepEqual(agentRemoteStatus(OPERATOR, { env: OFF, isOperator }, "schedule"), { remote: true, why: "ok" }, "운영자 예약 실행은 그대로");
    assert.deepEqual(agentRemoteStatus(OPERATOR, { env: ON, isOperator }, "schedule"), { remote: true, why: "ok" });
    assert.equal(agentAccess("c1@example.com", { env: { ...OFF, [AGENT_SCHEDULE_OPEN_TO_ALL_ENV]: "1" }, isOperator }, "schedule"), true, "따로 둔 스위치만 예약 실행 문을 연다");
    assert.equal(agentAccess("c1@example.com", { env: { ...OFF, [AGENT_SCHEDULE_OPEN_TO_ALL_ENV]: "1" }, isOperator }), false, "예약 스위치는 손님 직접 시작(remote)을 열지 않는다");
    assert.equal(agentAccess("c1@example.com", { env: { ...OFF, [AGENT_SCHEDULE_OPEN_TO_ALL_ENV]: "1" }, isOperator }, "operator"), false, "예약 스위치는 운영자 문을 열지 않는다");
    const schedule = uncomment(read("lib/schedule/server.ts"));
    assert.match(schedule, /const remote = agentRemoteStatus\(agent, agentDeps, "schedule"\)\.remote;/, "예약 실행은 scope \"schedule\" 문을 지난다");
    assert.ok(!/\bagentRemoteAvailable\b|\btalkRemoteAvailable\b|\bagentRemoteStatus\s*\(/.test(schedule.replace(/agentRemoteStatus\(agent, agentDeps, "schedule"\)/g, "")), "예약 실행이 스위치(AGENT_OPEN_TO_ALL)를 따르는 문을 쓴다");
  }

  // ── 6) 정적 규칙 — 서버 브라우저의 운영자 문은 access.ts 한 곳 ──
  {
    const code = ["app", "lib", "components"].flatMap((dir) => walk(dir));
    // (가) 스위치 이름 · 스위치 함수는 access.ts 에서만 읽는다(다른 곳에 같은 판단을 복사하지 않는다)
    for (const file of code) {
      if (file === "lib/agent/remote/access.ts") continue;
      const source = uncomment(read(file));
      assert.ok(!source.includes(`"${AGENT_OPEN_TO_ALL_ENV}"`) && !source.includes(`'${AGENT_OPEN_TO_ALL_ENV}'`) && !/env\.AGENT_OPEN_TO_ALL\b|\[AGENT_OPEN_TO_ALL_ENV\]/.test(source), `${file}: 스위치를 직접 읽는다 — lib/agent/remote/access.ts 의 agentAccess 를 쓰세요`);
      assert.ok(!/\bagentOpenToAll\s*\(/.test(source), `${file}: agentOpenToAll 을 직접 부른다 — agentAccess(문 한 곳)를 쓰세요`);
      assert.ok(!source.includes(`"${AGENT_SCHEDULE_OPEN_TO_ALL_ENV}"`) && !source.includes(`'${AGENT_SCHEDULE_OPEN_TO_ALL_ENV}'`) && !/env\.AGENT_SCHEDULE_OPEN_TO_ALL\b|\[AGENT_SCHEDULE_OPEN_TO_ALL_ENV\]/.test(source), `${file}: 예약 스위치를 직접 읽는다 — agentAccess(scope "schedule")를 쓰세요`);
      assert.ok(!/\bagentScheduleOpenToAll\s*\(/.test(source), `${file}: agentScheduleOpenToAll 을 직접 부른다 — agentAccess(문 한 곳)를 쓰세요`);
    }
    // (나) access.ts 를 가져다 쓰는 파일은 서버 브라우저 문뿐 — 다른 기능(서류 · 결과물 · 전화 · 예약 · 기억 · 금고 …)이 이 스위치로 열리지 않게
    const ALLOWED = new Set(["lib/agent/remote/service.ts", "lib/agent/remote/active-runs.ts"]);
    // 운영자 칸(scope "operator")만 쓰는 문 — AGENT_OPEN_TO_ALL 로는 열리지 않고 모두에게 열기(OPEN_ALL_TO_SIGNED_IN, scripts/open-all-signed-in.test.ts)로만 열린다(2026-12-06)
    const OPERATOR_SCOPE_ONLY = new Set(["lib/agent/connection-settings-api.ts", "lib/agent/vault-log-api.ts", "lib/agent/vault-access.ts", "lib/agent/vault-phone/service.ts", "lib/agent/vault-phone/transfer.ts"]);
    for (const file of code) {
      if (file === "lib/agent/remote/access.ts") continue;
      const imports = /from\s+["'][^"']*remote\/access["']/.test(read(file)) || (file.startsWith("lib/agent/remote/") && /from\s+["']\.\/access["']/.test(read(file)));
      if (!imports) continue;
      if (OPERATOR_SCOPE_ONLY.has(file)) {
        const calls = uncomment(read(file)).match(/\bagentAccess\([^)]*\)/g) ?? [];
        assert.ok(calls.length > 0 && calls.every((call) => /, "operator"\)$/.test(call)), `${file}: 운영자 칸("operator")만 써야 한다 — AGENT_OPEN_TO_ALL 로 열리면 안 된다: ${calls.join(" · ")}`);
        const env = { AGENT_OPEN_TO_ALL: "1", AGENT_SCHEDULE_OPEN_TO_ALL: "1", OPEN_ALL_TO_SIGNED_IN: "0" }; // 모두에게 열기를 닫았을 때
        assert.equal(agentAccess(CUSTOMER.email, { env, isOperator: (email) => email === OPERATOR.email }, "operator"), false, "대행 스위치 둘로는 운영자 칸이 열리지 않는다");
        continue;
      }
      assert.ok(ALLOWED.has(file), `${file}: access.ts 를 새로 가져다 쓴다 — 손님에게 여는 범위가 넓어진다. 정말 열 일이면 이 목록과 시험을 같이 고치세요`);
    }
    // (다) 서버 브라우저 문을 가진 파일은 운영자 판별을 직접 부르지 않는다
    const DOORS = ["lib/agent/remote/service.ts", "lib/agent/remote/active-runs.ts", "lib/agent/remote/session-ready.ts", "lib/agent/remote/token.ts", "lib/agent/connections-service.ts", "lib/talk/server.ts", ...walk("app/api/agent/runs"), ...walk("app/api/agent/status"), ...walk("app/api/agent/session")];
    for (const file of DOORS) {
      const source = uncomment(read(file));
      assert.ok(!/\.isOperator\s*\(|\bisEditorPreviewAccount\s*\(/.test(source), `${file}: 운영자 판별을 직접 부른다 — lib/agent/remote/access.ts 의 agentAccess(scope)를 지나세요`);
    }
    // (라) 문이 실제로 그 함수를 지난다
    const service = uncomment(read("lib/agent/remote/service.ts"));
    assert.match(service, /if \(!agentAccess\(identity\.email, deps, scope\)\) return NOT_OPEN\(\);/, "gate 가 agentAccess 를 지난다");
    assert.match(service, /!agentAccess\(identity\.email, deps, scope\) \? "not_operator"/, "agentRemoteStatus 가 agentAccess 를 지난다");
    assert.match(uncomment(read("lib/agent/remote/active-runs.ts")), /!agentAccess\(identity\.email, deps\)/, "진행 중 목록이 agentAccess 를 지난다");
    assert.match(uncomment(read("lib/talk/server.ts")), /export const talkRemoteAvailable = \(identity: TalkIdentity\) => agentRemoteStatus\(identity, agentDeps\)\.remote;/, "대화의 start_work 판단 = agentRemoteStatus");
    assert.match(uncomment(read("lib/agent/connections-service.ts")), /agentRemoteStatus\(identity, deps, "operator"\)/, "연결하기 단추는 운영자 문");
    // (마) 스위치를 따르는 문(agentRemoteAvailable · scope 없는 agentRemoteStatus · talkRemoteAvailable)을 쓰는 곳은 정해진 목록뿐 —
    //     다른 기능(서류 · 결과물 · 전화 · 예약 · 기억 · 금고 …)이 이 함수로 문을 걸면 스위치를 켤 때 손님에게 같이 열린다. 운영자 일이면 scope "operator" 를 넘기세요
    //     예약 실행(lib/schedule/server.ts)은 이 목록에 없다 — 따로 둔 문 agentRemoteStatus(…, "schedule") 만 쓴다(8)
    const REMOTE_USERS = new Set(["lib/agent/remote/service.ts", "app/api/agent/status/route.ts", "lib/talk/server.ts", "app/api/talk/route.ts", "app/api/talk/actions/route.ts"]);
    for (const file of code) {
      const source = uncomment(read(file)).replace(/agentRemoteStatus\([^()]*,\s*"(operator|schedule)"\)/g, "");
      // 가져오기 줄은 빼고 본다 — 운영자 문(scope "operator")만 가져다 쓰는 파일은 괜찮다. 남은 이름이 있으면(부르기 · 넘기기) 목록에 있어야 한다
      if (/\b(agentRemoteAvailable|agentRemoteStatus|talkRemoteAvailable)\b/.test(source.replace(/^import[\s\S]*?from\s+["'][^"']+["'];?$/gm, ""))) assert.ok(REMOTE_USERS.has(file), `${file}: 스위치(AGENT_OPEN_TO_ALL)를 따르는 문을 새로 쓴다 — 손님에게 여는 범위가 넓어진다. 운영자 일이면 agentRemoteStatus(identity, deps, "operator"), 정말 손님에게 열 일이면 이 목록과 시험을 같이 고치세요`);
    }
    // 본인확인 정보 네 함수는 운영자 문
    for (const name of ["agentIdentitySaved", "readAgentIdentity", "saveAgentIdentity", "removeAgentIdentity"]) {
      const start = service.indexOf(`export async function ${name}`);
      const body = service.slice(start, service.indexOf("\n}\n", start));
      assert.match(body, /gate\(identity, deps, "operator"\)/, `${name}: 운영자 문이 아니다`);
    }
  }
  console.log("agent-open-switch: ok");
})().catch((error) => { console.error(error); process.exit(1); });
