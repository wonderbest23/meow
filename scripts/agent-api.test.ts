import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { agentChatReply } from "../lib/agent/chat-ask";
import { AGENT_RECIPES } from "../lib/agent/recipes";
import { dailyRunLimit, runnerConfig } from "../lib/agent/remote/config";
import { agentRemoteAvailable, agentRemoteStatus, readAgentRun, remoteRecipe, renewAgentTicket, runnerVault, runnerViewport, startAgentRun, stopAgentRun, answerAgentRun, type AgentDeps, type AgentIdentity, type AgentPlan } from "../lib/agent/remote/service";
import { fitScreen } from "../lib/agent/remote/screen-fit";
import { agentRunKey, cleanSavedRun } from "../lib/agent/remote/storage";
import { AGENT_KEY_HEADER, ownerAlias, verifyLiveToken } from "../lib/agent/remote/token";
import { VAULT_INPUT } from "../lib/agent/vault";
import { WORK_CARD_TEXT } from "../lib/notice/table";

/*
 * 서버 가상 브라우저 작업의 웹 쪽 규칙 — 진짜 AI 비용이 드는 기능이라 문이 먼저다. 작업 서버는 가짜(fetch 대역).
 * 1) 문 걸기: 설정 없음 · 로그인 안 함 · 운영자 아님 · 열리지 않은 일 · 남의 사업 · 하루 상한 → 시작하지 못하고, 작업 서버를 부르지도 않는다
 * 2) 작업 서버로 가는 것: 머리글 x-agent-key + 정해진 일곱 칸뿐(단계 autonomy · 저장 허락 allowSave 포함). owner 는 가명, vault 는 '내 사업 정보' 칸만(개인정보 칸은 자리가 없다)
 * 3) 손님에게 가는 것: 열쇠가 없다. 입장권은 그 작업 · 그 손님 것만 통한다
 * 4) 남의 작업: 조회 · 입장권 · 중지 모두 없는 작업과 똑같이 404
 * 5) 화면: 열쇠 · 작업 서버 주소를 모른다. 부르는 서버는 /api/agent/* 뿐. 기능이 꺼져 있으면 지금 화면 그대로
 * 6) 이 기기에 적어 두는 것은 작업 번호와 그 말뿐 — 모양이 틀리거나 하루가 지나면 버린다
 * 7) 단추가 왜 안 보이는지: /api/agent/status 가 까닭(ok · off · login · not_operator)을 함께 답한다 — 개인정보 없이
 * 8) 작업 서버의 거절: 429 busy · 429 daily_limit 은 그 까닭의 말로, 409 owner_active 는 그 작업에 다시 붙는다
 * 9) 진행 화면: 팝업은 dialog(초점 가두기 · Esc · 뒤로 가기 = 닫기, 닫아도 작업은 계속), 사람이 필요할 때 안내 단계가 보인다
 */
const KEY = "k".repeat(40);
// 모두에게 열기를 닫은 때("0" — 비상 끄기)의 운영자만 문을 본다. 기본(켜짐)에서 손님도 같은 문 · 같은 한도인 것은 scripts/open-to-all.test.ts(2026-12-06 "그냥 오픈")
const ENV = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, OPEN_ALL_TO_SIGNED_IN: "0" };
const OPERATOR: AgentIdentity = { userId: "user-operator", email: "op@example.com", ownerHash: "hash-op" };
const CUSTOMER: AgentIdentity = { userId: "user-customer", email: "someone@example.com", ownerHash: "hash-someone" };
const OTHER_OPERATOR: AgentIdentity = { userId: "user-operator-2", email: "op2@example.com", ownerHash: "hash-op2" };
const coach = { state: { version: "test", messages: [], business: { name: "달빛 반찬" }, fields: [{ key: "offer", value: "수제 반찬 세트" }, { key: "capacity", value: "대표자 혼자 / 하루 60개" }] } };
const PLANS: Record<string, AgentPlan[]> = { "hash-op": [{ id: "plan-1", title: "달빛 반찬", answers: { __business_coach: coach } }], "hash-op2": [{ id: "plan-2", title: "다른 가게", answers: {} }] };

type Call = { url: string; method: string; headers: Record<string, string>; body: Record<string, unknown> | null };
function world(overrides: Partial<{ env: Record<string, string | undefined>; limit: number; startStatus: number; startBody: Record<string, unknown> }> = {}) {
  const calls: Call[] = [];
  const runs = new Map<string, { owner: string; stopped: boolean }>();
  const counts = new Map<string, number>();
  const runner: typeof fetch = async (input, init) => {
    const url = String(input), method = init?.method ?? "GET";
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]));
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : null;
    calls.push({ url, method, headers, body });
    const reply = (status: number, json: unknown) => new Response(JSON.stringify(json), { status, headers: { "content-type": "application/json" } });
    if (headers[AGENT_KEY_HEADER] !== KEY) return reply(401, { error: "unauthorized" });
    const path = new URL(url).pathname.split("/").filter(Boolean);
    if (method === "POST" && path.length === 1 && path[0] === "runs") {
      if (overrides.startStatus) { if (typeof overrides.startBody?.runId === "string") runs.set(overrides.startBody.runId, { owner: String(body?.owner), stopped: false }); return reply(overrides.startStatus, overrides.startBody ?? { error: "no" }); }
      const runId = `run-${runs.size + 1}`;
      runs.set(runId, { owner: String(body?.owner), stopped: false });
      return reply(200, { runId });
    }
    const run = runs.get(path[1] ?? "");
    if (!run) return reply(404, { error: "not found" });
    // 작업 서버가 실수로 다른 것을 실어 보내도(vault · 열쇠 같은 것) 손님에게 넘기지 않는지 보려고 일부러 섞는다
    if (method === "GET" && path.length === 2) return reply(200, { id: path[1], owner: run.owner, recipeId: "biz-registration", status: run.stopped ? "stopped" : "running", steps: [{ n: 1, at: 1, by: "agent", text: "사이트를 열었어요", secret: "x" }], handoff: null, result: null, ended: null, startedAt: 1, endedAt: null, vault: { bizName: "새면 안 됨" }, key: KEY });
    if (method === "POST" && path[2] === "stop") { run.stopped = true; return reply(200, { ok: true }); }
    // 승인 요청의 답 — req-1 만 대기 중이고, 한 번 답하면 끝난다(작업 서버의 요청 장부를 흉내 낸다)
    if (method === "POST" && path[2] === "answer") { const key = `${path[1]}:${String(body?.requestId)}`; if (body?.requestId !== "req-1" || counts.get(key)) return reply(409, { ok: false, error: "not_pending" }); counts.set(key, 1); return reply(200, { ok: true }); }
    return reply(404, { error: "not found" });
  };
  const deps: AgentDeps = {
    env: overrides.env ?? ENV, fetch: runner,
    isOperator: (email) => email === "op@example.com" || email === "op2@example.com",
    loadPlan: async (ownerHash, planId) => PLANS[ownerHash]?.find((plan) => plan.id === planId) ?? null,
    countDailyStart: async (userId, limit) => { const next = (counts.get(userId) ?? 0) + 1; counts.set(userId, next); return next <= (overrides.limit ?? limit); },
    now: () => new Date("2026-12-03T03:00:00Z"),
  };
  return { calls, runs, deps };
}
const code = (result: { body: unknown }) => (result.body as { error?: { code?: string } }).error?.code;
const START = { planId: "plan-1", recipeId: "biz-registration" };
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const uncomment = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

(async () => {
  // 설정 — 주소와 열쇠가 둘 다 있고 모양이 맞을 때만 켜진다
  assert.equal(runnerConfig({}), null);
  assert.equal(runnerConfig({ AGENT_RUNNER_URL: "https://runner.example" }), null, "열쇠 없음");
  assert.equal(runnerConfig({ AGENT_RUNNER_KEY: KEY }), null, "주소 없음");
  assert.equal(runnerConfig({ AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: "short" }), null, "짧은 열쇠");
  assert.equal(runnerConfig({ AGENT_RUNNER_URL: "http://runner.example", AGENT_RUNNER_KEY: KEY }), null, "https 가 아닌 바깥 주소");
  assert.equal(runnerConfig({ AGENT_RUNNER_URL: "http://127.0.0.1:60242", AGENT_RUNNER_KEY: KEY, NODE_ENV: "production" }), null, "운영 빌드는 내 컴퓨터 주소를 받지 않는다");
  assert.equal(runnerConfig({ AGENT_RUNNER_URL: "https://user:pw@runner.example", AGENT_RUNNER_KEY: KEY }), null, "주소에 비밀값을 넣지 않는다");
  assert.equal(runnerConfig({ AGENT_RUNNER_URL: "not a url", AGENT_RUNNER_KEY: KEY }), null);
  assert.deepEqual(runnerConfig({ AGENT_RUNNER_URL: "https://runner.example/", AGENT_RUNNER_KEY: KEY }), { url: "https://runner.example", key: KEY, liveBase: "wss://runner.example" });
  assert.equal(runnerConfig({ AGENT_RUNNER_URL: "http://127.0.0.1:60242", AGENT_RUNNER_KEY: KEY, NODE_ENV: "development" })?.liveBase, "ws://127.0.0.1:60242");
  assert.equal(dailyRunLimit({}), 10); assert.equal(dailyRunLimit({ AGENT_DAILY_RUN_LIMIT: "3" }), 3); assert.equal(dailyRunLimit({ AGENT_DAILY_RUN_LIMIT: "0" }), 0);
  assert.equal(dailyRunLimit({ AGENT_DAILY_RUN_LIMIT: "많이" }), 10); assert.equal(dailyRunLimit({ AGENT_DAILY_RUN_LIMIT: "-1" }), 10); assert.equal(dailyRunLimit({ AGENT_DAILY_RUN_LIMIT: "999" }), 100);

  // 1) 문 걸기 — 어느 문에서 막혀도 작업 서버를 부르지 않는다
  {
    const off = world({ env: {} });
    for (const call of [startAgentRun(OPERATOR, START, off.deps), readAgentRun(OPERATOR, "run-1", off.deps), renewAgentTicket(OPERATOR, "run-1", off.deps), stopAgentRun(OPERATOR, "run-1", off.deps)]) {
      const result = await call; assert.equal(result.status, 503, "기능이 꺼져 있다"); assert.equal(code(result), "AGENT_NOT_READY");
    }
    assert.equal(agentRemoteAvailable(OPERATOR, off.deps), false);
    assert.equal(off.calls.length, 0);

    const on = world();
    assert.equal(agentRemoteAvailable(OPERATOR, on.deps), true);
    assert.equal(agentRemoteAvailable(CUSTOMER, on.deps), false, "운영자가 아니면 단추가 보이지 않는다");
    assert.equal(agentRemoteAvailable(null, on.deps), false);
    // 7) 단추가 왜 안 보이는지 — 까닭 네 가지, 개인정보 없음
    assert.deepEqual(agentRemoteStatus(OPERATOR, on.deps), { remote: true, why: "ok" });
    assert.deepEqual(agentRemoteStatus(OPERATOR, off.deps), { remote: false, why: "off" }, "주소 · 열쇠가 없다");
    assert.deepEqual(agentRemoteStatus(null, off.deps), { remote: false, why: "off" }, "꺼져 있으면 로그인 여부보다 먼저");
    assert.deepEqual(agentRemoteStatus(null, on.deps), { remote: false, why: "login" });
    assert.deepEqual(agentRemoteStatus(CUSTOMER, on.deps), { remote: false, why: "not_operator" });
    for (const who of [OPERATOR, CUSTOMER, null]) { const told = JSON.stringify(agentRemoteStatus(who, on.deps)); assert.ok(!/@|user-|hash-/.test(told), `상태 응답에 계정 정보: ${told}`); assert.deepEqual(Object.keys(agentRemoteStatus(who, on.deps)).sort(), ["remote", "why"]); }
    const statusRoute = uncomment(read("../app/api/agent/status/route.ts"));
    assert.match(statusRoute, /const \{ remote, why \} = agentRemoteStatus\(await agentIdentity\(\), agentDeps\);/); assert.match(statusRoute, /NextResponse\.json\(\{ remote, why \},/, "상태 응답은 두 칸뿐");
    assert.equal((await startAgentRun(null, START, on.deps)).status, 401, "로그인 안 함");
    for (const call of [startAgentRun(CUSTOMER, START, on.deps), readAgentRun(CUSTOMER, "run-1", on.deps), renewAgentTicket(CUSTOMER, "run-1", on.deps), stopAgentRun(CUSTOMER, "run-1", on.deps)]) {
      const result = await call; assert.equal(result.status, 403, "운영자 계정이 아니다"); assert.equal(code(result), "AGENT_NOT_OPEN");
    }
    assert.equal((await startAgentRun(OPERATOR, { planId: "plan-2", recipeId: "biz-registration" }, on.deps)).status, 404, "남의 사업");
    assert.equal((await startAgentRun(OPERATOR, { planId: "없는-사업", recipeId: "biz-registration" }, on.deps)).status, 404);
    for (const bad of [{ recipeId: "biz-registration" }, { planId: 7, recipeId: "biz-registration" }, { planId: "", recipeId: "biz-registration" }, null, "x", []]) assert.ok([400, 404].includes((await startAgentRun(OPERATOR, bad, on.deps)).status), "모양이 틀린 요청");
    // 열린(ready) 일이면서 화면 방식(screen)일 때만 — 일이 늘어도 같은 규칙
    for (const recipe of AGENT_RECIPES) {
      const open = recipe.status === "ready" && recipe.mode === "screen";
      assert.equal(Boolean(remoteRecipe(recipe.id)), open, `${recipe.id}: 서버 진행은 열린 화면 방식 일만`);
      if (!open) { const result = await startAgentRun(OPERATOR, { planId: "plan-1", recipeId: recipe.id }, on.deps); assert.equal(result.status, 400, `${recipe.id}: 열리지 않은 일`); assert.equal(code(result), "AGENT_RECIPE_CLOSED"); }
    }
    assert.equal((await startAgentRun(OPERATOR, { planId: "plan-1", recipeId: "없는-일" }, on.deps)).status, 400);
    assert.equal(on.calls.length, 0, "문에서 막힌 요청은 작업 서버로 가지 않는다");

    // 하루 상한 — 운영자라도
    const capped = world({ limit: 2 });
    assert.equal((await startAgentRun(OPERATOR, START, capped.deps)).status, 200);
    assert.equal((await startAgentRun(OPERATOR, START, capped.deps)).status, 200);
    const third = await startAgentRun(OPERATOR, START, capped.deps);
    assert.equal(third.status, 429, "하루 상한"); assert.equal(code(third), "AGENT_DAILY_LIMIT");
    assert.equal(capped.calls.length, 2, "상한을 넘은 시작은 작업 서버로 가지 않는다");
    const zero = world({ env: { ...ENV, AGENT_DAILY_RUN_LIMIT: "0" } });
    assert.equal((await startAgentRun(OPERATOR, START, zero.deps)).status, 429, "상한 0 이면 아무도 시작하지 못한다");
    // 8) 작업 서버가 스스로 거절하면 까닭에 맞는 말로 · 작업 서버가 안 되면 502
    const message = (result: { body: unknown }) => (result.body as { error?: { message?: string } }).error?.message ?? "";
    const busy = await startAgentRun(OPERATOR, START, world({ startStatus: 429, startBody: { reason: "busy" } }).deps);
    assert.equal(busy.status, 429); assert.equal(code(busy), "AGENT_BUSY"); assert.match(message(busy), /^지금 다른 작업이 돌고 있어요\. 잠시 뒤 다시 눌러 주세요/);
    const daily = await startAgentRun(OPERATOR, START, world({ startStatus: 429, startBody: { reason: "daily_limit" } }).deps);
    assert.equal(daily.status, 429); assert.equal(code(daily), "AGENT_DAILY_LIMIT"); assert.match(message(daily), /^오늘은 더 시작할 수 없어요/);
    assert.equal(code(await startAgentRun(OPERATOR, START, world({ startStatus: 429 }).deps)), "AGENT_DAILY_LIMIT", "까닭을 모르는 429 는 하루 상한으로");
    // 이 손님의 작업이 이미 돌고 있으면(409 owner_active) 새로 만들지 않고 그 작업에 다시 붙는다 — 입장권은 그 작업 · 이 손님 것
    const activeWorld = world({ startStatus: 409, startBody: { reason: "owner_active", runId: "run-active-1" } });
    const active = await startAgentRun(OPERATOR, START, activeWorld.deps);
    assert.equal(active.status, 200, "돌고 있는 작업에 다시 붙는다");
    // 준비된 게시물은 손님의 다른 일에 붙지 않는다(그 일은 이 사진 · 이 글을 모른다) — 시작하지 않았다고 답한다. 몸통의 post 는 읽지 않는다
    const GOAL = { goal: "인스타그램에 준비된 게시물 올리기", startUrl: "https://www.instagram.com/" }, POST = { photos: ["https://files.example/storage/v1/object/public/landing-images/u/a.jpg"], caption: "글" };
    const otherWorld = world({ startStatus: 409, startBody: { reason: "owner_active", runId: "run-active-1" } });
    const refused = await startAgentRun(OPERATOR, GOAL, otherWorld.deps, { post: POST });
    assert.equal(refused.status, 409); assert.equal(code(refused), "AGENT_OTHER_RUNNING");
    assert.deepEqual((otherWorld.calls.at(-1)?.body as { post?: unknown }).post, POST, "서버 코드가 넘긴 준비된 게시물만 작업 서버로 간다");
    // 사진을 못 받았다는 답(502 post_files)은 '시작하지 않았다'가 분명하다 — 답을 못 받은 502 와 다른 이름
    const noFiles = await startAgentRun(OPERATOR, GOAL, world({ startStatus: 502, startBody: { error: "post_files" } }).deps, { post: POST });
    assert.equal(noFiles.status, 503); assert.equal(code(noFiles), "AGENT_POST_FILES");
    // 작업 서버가 준비된 게시물을 알아들었다는 표시(post:true)가 없으면 멈추고 시작 안 함 — 예전 판이 자유 과제로 돌리지 않게
    const oldRunner = world();
    const old = await startAgentRun(OPERATOR, GOAL, oldRunner.deps, { post: POST });
    assert.equal(old.status, 503);
    assert.ok(oldRunner.calls.some((call) => /\/runs\/run-1\/stop$/.test(call.url)), "시작된 일을 멈춘다");
    assert.equal((await startAgentRun(OPERATOR, GOAL, world({ startStatus: 200, startBody: { runId: "run-new-1", post: true } }).deps, { post: POST })).status, 200);
    // 대기열 스위치가 켜져 있어도 준비된 게시물은 작업 서버를 한 번만 부른다(다시 부른 답 409 를 '시작 안 함'으로 읽으면 두 번 올라간다) — 보통 일은 다시 부른다
    const startsOf = (w: ReturnType<typeof world>) => w.calls.filter((call) => call.method === "POST" && /\/runs$/.test(call.url)).length;
    const queueEnv = { ...ENV, AGENT_QUEUE_ENABLED: "1" }, restarting = { startStatus: 503, startBody: { error: "shutting_down" } };
    const qPlain = world({ env: queueEnv, ...restarting }); await startAgentRun(OPERATOR, GOAL, qPlain.deps);
    assert.ok(startsOf(qPlain) > 1, "보통 일은 다시 부른다");
    const qPost = world({ env: queueEnv, ...restarting }); await startAgentRun(OPERATOR, GOAL, qPost.deps, { post: POST });
    assert.equal(startsOf(qPost), 1);
    const plainWorld = world();
    await startAgentRun(OPERATOR, { ...GOAL, post: POST }, plainWorld.deps);
    assert.equal("post" in (plainWorld.calls.at(-1)?.body as object), false, "손님 몸통의 post 는 작업 서버로 가지 않는다");
    assert.equal((await startAgentRun(OPERATOR, START, world().deps, { post: POST })).status, 400, "준비된 게시물은 자유 과제에만");
    const attached = active.body as { runId: string; live: { url: string; token: string } };
    assert.equal(attached.runId, "run-active-1"); assert.equal(attached.live.url, "wss://runner.example/runs/run-active-1/live");
    assert.deepEqual(await verifyLiveToken(KEY, attached.live.token, { runId: "run-active-1" }).then((claims) => claims?.owner), await ownerAlias(KEY, OPERATOR.userId));
    for (const bad of [{ reason: "owner_active" }, { reason: "owner_active", runId: "../x" }, { reason: "다른 까닭", runId: "run-1" }, {}]) assert.equal((await startAgentRun(OPERATOR, START, world({ startStatus: 409, startBody: bad }).deps)).status, 502, `409 인데 붙을 작업이 없다: ${JSON.stringify(bad)}`);
    assert.equal((await startAgentRun(OPERATOR, START, world({ startStatus: 500 }).deps)).status, 502);
    const broken = world(); broken.deps.fetch = async () => { throw new Error("network"); };
    assert.equal((await startAgentRun(OPERATOR, START, broken.deps)).status, 502);
  }

  // 2) 작업 서버로 가는 것 · 3) 손님에게 가는 것
  const w = world();
  const typed = { address: " 서울 마포구 시험로 12 ", taxType: "간이과세", premises: "castle", openDate: "2027-13-45", rrn: "900101-1234567", phone: "010-1234-5678", email: "op@example.com", name: "홍길동", bizName: "가".repeat(500) };
  const started = await startAgentRun(OPERATOR, { ...START, typed, viewport: { width: 9999, height: 10 }, owner: "남의-가명", vault: { rrn: "900101-1234567" }, extra: "x" }, w.deps);
  assert.equal(started.status, 200);
  const { runId, live } = started.body as { runId: string; live: { url: string; token: string } };
  assert.deepEqual(Object.keys(started.body).sort(), ["live", "runId"]);
  assert.equal(live.url, `wss://runner.example/runs/${runId}/live`, "손님 기기는 작업 서버에 직접 붙는다");
  const sent = w.calls[0];
  assert.equal(sent.url, "https://runner.example/runs"); assert.equal(sent.method, "POST");
  assert.equal(sent.headers[AGENT_KEY_HEADER], KEY, "작업 서버로 가는 요청에는 열쇠 머리글이 붙는다");
  assert.deepEqual(Object.keys(sent.body!).sort(), ["allowSave", "autonomy", "owner", "planId", "recipeId", "vault", "viewport"], "작업 서버로 보내는 칸은 일곱 개뿐(단계 autonomy — scripts/agent-autonomy.test.ts · 저장 허락 allowSave — scripts/agent-guest-nosave.test.ts)");
  assert.equal(sent.body!.allowSave, true, "운영자 실행은 예전처럼 저장할 수 있다");
  assert.equal(sent.body!.autonomy, "ask_irreversible", "단계를 읽지 못하면 기본 단계");
  const alias = await ownerAlias(KEY, OPERATOR.userId);
  assert.equal(sent.body!.owner, alias, "owner 는 가명");
  assert.match(alias, /^[A-Za-z0-9_-]{32}$/);
  assert.notEqual(alias, await ownerAlias(KEY, OTHER_OPERATOR.userId)); assert.notEqual(alias, await ownerAlias("x".repeat(40), OPERATOR.userId));
  assert.deepEqual(sent.body!.viewport, { width: 480, height: 480 }, "화면 크기는 휴대폰 범위 안으로");
  assert.deepEqual(runnerViewport(null), { width: 412, height: 640 });
  const vault = sent.body!.vault as Record<string, string>;
  for (const name of Object.keys(vault)) assert.ok(name in VAULT_INPUT, `vault 에 '내 사업 정보' 밖의 칸: ${name}`);
  assert.deepEqual(vault, { bizName: "가".repeat(200), brandName: "달빛 반찬", industry: "반찬·도시락 가게", items: "수제 반찬 세트", address: "서울 마포구 시험로 12", taxType: "간이과세", premises: "home", openDate: "2026-12-03", employees: "0명(혼자)" }, "준비 화면과 같은 값 — 계획에서 알아서 채운 값(짐작 포함, 개업일은 한국 시간의 오늘) + 손님이 고친 값(정해진 칸 · 모양만)");
  const wire = JSON.stringify(sent.body);
  for (const leak of [OPERATOR.userId, OPERATOR.email!, OPERATOR.ownerHash, "900101", "010-1234", "홍길동", "남의-가명", KEY]) assert.ok(!wire.includes(leak), `작업 서버로 개인정보 · 계정 정보가 갔다: ${leak}`);
  assert.deepEqual(runnerVault({ id: "p", title: "", answers: {} }, { rrn: "1", phone: "2" }, new Date("2026-12-02T15:00:00Z")), { premises: "home", openDate: "2026-12-03", taxType: "간이과세" }, "모르는 칸은 버린다 — 이름 없는 계획에서 상호 · 주소를 지어내지 않는다");
  assert.equal(runnerVault({ id: "p", title: "가", answers: {} }, { openDate: "2027-01-05", taxType: "일반과세" }).openDate, "2027-01-05", "손님이 고친 값이 짐작보다 먼저");
  assert.match(uncomment(read("../lib/agent/remote/service.ts")), /withTyped\(autoVault\(plan, koreaToday\(now\)\), cleanTyped\(typed\)\)/, "서버 작업에도 준비 화면과 같은 채우기 함수를 쓴다");
  assert.match(uncomment(read("../app/plan/agent/use-agent-plan.ts")), /withTyped\(autoVault\(plan, koreaToday\(\)\), typed\)/, "준비 화면도 같은 함수");
  assert.ok(!JSON.stringify(started.body).includes(KEY), "손님 응답에 열쇠가 없다");
  assert.deepEqual(await verifyLiveToken(KEY, live.token, { runId }).then((claims) => claims && { runId: claims.runId, owner: claims.owner }), { runId, owner: alias }, "입장권은 그 작업 · 그 손님 것");
  assert.equal(await verifyLiveToken(KEY, live.token, { runId: "run-999" }), null, "다른 작업에는 통하지 않는다");

  // 조회 · 새 입장권 · 중지 — 내 작업
  const mine = await readAgentRun(OPERATOR, runId, w.deps);
  assert.equal(mine.status, 200);
  const shown = JSON.stringify(mine.body);
  assert.ok(!shown.includes(KEY) && !shown.includes("새면 안 됨") && !shown.includes(alias) && !shown.includes("secret"), "상태는 아는 칸만 고른다 — 열쇠 · 사업 정보 · 가명 · 모르는 칸이 손님에게 가지 않는다");
  assert.deepEqual((mine.body as { run: { status: string; steps: unknown[] } }).run.steps, [{ n: 1, at: 1, by: "agent", text: "사이트를 열었어요" }]);
  const renewed = await renewAgentTicket(OPERATOR, runId, w.deps);
  assert.equal(renewed.status, 200);
  const again = (renewed.body as { live: { url: string; token: string } }).live;
  assert.equal((await verifyLiveToken(KEY, again.token, { runId }))?.owner, alias);
  assert.ok(!JSON.stringify(renewed.body).includes(KEY));
  for (const call of w.calls) assert.equal(call.headers[AGENT_KEY_HEADER], KEY, `${call.method} ${call.url}: 열쇠 머리글`);

  // 4) 남의 작업 — 다른 운영자 계정이어도 조회 · 입장권 · 중지 모두 404, 작업은 멈추지 않는다
  for (const call of [readAgentRun(OTHER_OPERATOR, runId, w.deps), renewAgentTicket(OTHER_OPERATOR, runId, w.deps), stopAgentRun(OTHER_OPERATOR, runId, w.deps)]) {
    const result = await call; assert.equal(result.status, 404, "남의 작업"); assert.equal(code(result), "AGENT_RUN_NOT_FOUND"); assert.ok(!JSON.stringify(result.body).includes("live"));
  }
  assert.equal(w.runs.get(runId)!.stopped, false, "남이 중지하지 못한다");
  // 승인 요청의 답(한 길) — 남의 작업에는 닿지 않고, 비밀번호 · 카드 · 주민등록번호처럼 생긴 값은 작업 서버로 가지 않고, 대기 중인 요청에만 한 번 먹는다
  const answerCalls = () => w.calls.filter((call) => call.url.endsWith("/answer"));
  const other = await answerAgentRun(OTHER_OPERATOR, runId, { requestId: "req-1", answer: { action: "approve" } }, w.deps);
  assert.equal(other.status, 404, "남의 작업의 요청에는 답하지 못한다"); assert.equal(answerCalls().length, 0);
  for (const bad of [{ requestId: "req-1", answer: { action: "choose", value: "4111 1111 1111 1111" } }, { requestId: "req-1", answer: { action: "done", value: "900101-1234567" } }, { requestId: "req-1", answer: { action: "nope" } }, { requestId: "../x", answer: { action: "done" } }, { requestId: "req-1" }, null]) {
    const result = await answerAgentRun(OPERATOR, runId, bad, w.deps);
    assert.equal(result.status, 400, `받지 않는 답: ${JSON.stringify(bad)}`); assert.equal(code(result), "AGENT_BAD_ANSWER");
  }
  assert.equal(answerCalls().length, 0, "받지 않는 답은 작업 서버로 가지 않는다");
  assert.deepEqual((await answerAgentRun(OPERATOR, runId, { requestId: "req-1", answer: { action: "approve", extra: "x" }, saveLogin: "yes" }, w.deps)).body, { ok: true });
  assert.deepEqual(answerCalls().at(-1)!.body, { requestId: "req-1", answer: { action: "approve" }, saveLogin: false }, "아는 칸만 넘긴다");
  const twice = await answerAgentRun(OPERATOR, runId, { requestId: "req-1", answer: { action: "approve" } }, w.deps);
  assert.equal(twice.status, 409, "같은 요청에 두 번 답하지 못한다"); assert.equal(code(twice), "AGENT_REQUEST_NOT_PENDING");
  assert.equal(code(await answerAgentRun(OPERATOR, runId, { requestId: "req-2", answer: { action: "done" } }, w.deps)), "AGENT_REQUEST_NOT_PENDING", "대기 중이 아닌 요청");
  for (const bad of ["run-999", "../runs", "a b", "", "가".repeat(10), 7, null]) assert.equal((await readAgentRun(OPERATOR, bad, w.deps)).status, 404, `없는 작업 · 모양이 틀린 번호: ${String(bad)}`);
  assert.equal((await stopAgentRun(OPERATOR, runId, w.deps)).status, 200);
  assert.equal(w.runs.get(runId)!.stopped, true);

  // 5) 화면 — 열쇠 · 작업 서버 주소를 모른다. 부르는 서버는 /api/agent/* 뿐
  const clientFiles = ["../components/agent-connect.tsx", "../app/plan/my/apps/AppsScreen.tsx", "../app/plan/my/apps/[id]/AppDetail.tsx", "../components/agent-remote.tsx", "../components/agent-run-card.tsx", "../lib/agent/remote/live.ts", "../lib/agent/remote/storage.ts", "../app/plan/chat/intake-ui/AgentTurn.tsx", "../app/plan/agent/AgentTask.tsx", "../app/plan/agent/AgentSummary.tsx", "../app/plan/agent/use-agent-plan.ts", "../lib/agent/guide.ts", "../lib/agent/vault.ts"];
  for (const path of clientFiles) {
    const source = uncomment(read(path));
    assert.doesNotMatch(source, /AGENT_RUNNER|x-agent-key|AGENT_KEY_HEADER|signLiveToken|ownerAlias|remote\/(?:token|config|service|server)"/, `${path}: 손님 기기 코드가 열쇠 쪽 코드를 가져다 쓴다`);
    for (const [, api] of source.matchAll(/["'`](\/api\/[^"'`$]*)/g)) assert.ok(api.startsWith("/api/agent/"), `${path}: /api/agent 밖의 서버를 부른다 — ${api}`);
  }
  const liveSource = uncomment(read("../lib/agent/remote/live.ts"));
  assert.match(liveSource, /`\$\{api\}\/token`/, "끊기면 새 입장권을 받는다"); assert.match(liveSource, /\[401, 403, 404, 503\]\.includes\(res\.status\)/, "문이 닫혔으면 다시 붙지 않는다");
  assert.doesNotMatch(liveSource, /localStorage|sessionStorage|console\./, "실시간 연결은 손님 입력 · 화면을 저장 · 기록하지 않는다");
  for (const path of readdirSync(new URL("../app/api/agent", import.meta.url), { recursive: true }).map(String).filter((name) => name.endsWith("route.ts"))) {
    const source = uncomment(read(`../app/api/agent/${path}`));
    assert.doesNotMatch(source, /process\.env|AGENT_RUNNER|requireGuestIdentity|console\./, `${path}: 문 걸기는 lib/agent/remote 한 곳에서 — 손님 쿠키로는 열지 않는다`);
    // 금고 API · 사용 기록은 서버끼리의 길이다 — 손님 로그인이 아니라 머리글 x-agent-key 로 잠근다(규칙은 scripts/agent-vault-api.test.ts · agent-vault-log.test.ts)
    if (path.startsWith("vault/")) { assert.match(source, /key: request\.headers\.get\(AGENT_KEY_HEADER\)/, `${path}: 서버끼리 열쇠로 잠근다`); assert.match(source, /vault(?:Log)?Api\(/, `${path}: 금고 API · 사용 기록 길 한 곳`); assert.doesNotMatch(source, /agentIdentity|getAuthenticatedUser/, `${path}: 손님 로그인으로 열지 않는다`); continue; }
    // 작업 상태 알림도 서버끼리의 길이다 — 작업 서버만 부른다(머리글 x-agent-key · 규칙은 scripts/notify-work-wired.test.ts)
    if (path.replace(/\\/g, "/").endsWith("/event/route.ts")) { assert.match(source, /key: request\.headers\.get\(AGENT_KEY_HEADER\)/, `${path}: 서버끼리 열쇠로 잠근다`); assert.match(source, /handleRunEvent\(/); assert.doesNotMatch(source, /agentIdentity|getAuthenticatedUser/, `${path}: 손님 로그인으로 열지 않는다`); continue; }
    assert.match(source, /agentIdentity\(\)/, `${path}: 로그인한 계정으로 답한다`);
    if (/export async function (POST|DELETE|PUT)/.test(source)) assert.match(source, /crossSiteBlocked\(request\)/, `${path}: 다른 사이트의 화면이 부르지 못한다`);
  }
  const server = uncomment(read("../lib/agent/remote/server.ts"));
  assert.match(server, /isOperator: \(email\) => isEditorPreviewAccount\(email\)/, "운영자 판별은 기존 운영자 계정 목록 한 곳");
  for (const path of ["../lib/agent/remote/service.ts", "../lib/agent/remote/server.ts", "../lib/agent/remote/config.ts"]) assert.doesNotMatch(uncomment(read(path)), /console\./, `${path}: 열쇠 · 사업 정보가 로그에 남지 않게 기록하지 않는다`);
  // 기능이 꺼져 있으면(기본) 지금 화면 그대로 — 단추 자리는 서버가 '된다'고 답했을 때만 바뀐다
  const slot = uncomment(read("../components/agent-remote.tsx"));
  assert.match(slot, /const \[available, setAvailable\] = useState\(false\);/, "답을 받기 전에는 꺼진 것으로 본다");
  assert.match(slot, /if \(!run\.enabled\) return <>\{children\}<\/>;/, "꺼져 있으면 넘겨받은 것(지금의 단추)을 그대로 그린다");
  assert.equal(slot.match(/<AppButton /g)?.length, 1, "한 상태에 단추 하나");
  assert.match(slot, />시작하기<\/AppButton>/, "채팅의 시작 단추");
  assert.match(slot, /defaultOpen=\{attached\?\.opened\}/, "시작을 누르면 팝업이 바로 뜬다 — 다시 붙은 작업은 작은 카드로만");
  assert.match(slot, /setAttached\(\{ runId: body\.runId, ticket: body\.live, opened: true \}\)/);
  assert.match(slot, /current \?\? \{ runId: saved\.runId, ticket: null, opened: false \}/, "화면을 새로 열면 작은 카드로 다시 붙는다");

  // 9) 진행 화면 — 팝업은 dialog, 닫아도 작업은 계속, 사람이 필요할 때 안내 단계
  const card = uncomment(read("../components/agent-run-card.tsx"));
  assert.match(card, /<dialog ref=\{dialog\} role="dialog" aria-modal="true" aria-labelledby=\{titleId\}/, "팝업은 dialog 역할 · 이름이 붙어 있다");
  assert.match(card, /node\.showModal\(\)/, "showModal — 초점을 팝업 안에 가두고 뒤 화면을 막는다");
  assert.match(card, /onCancel=\{\(event\) => \{ event\.preventDefault\(\); close\(\); \}\}/, "Esc = 닫기");
  assert.match(card, /window\.addEventListener\("popstate", onPop\)/, "뒤로 가기 = 닫기"); assert.match(card, /window\.history\.pushState\(/);
  const closeBody = card.slice(card.indexOf("const close = useCallback"), card.indexOf("const measure"));
  assert.ok(closeBody.includes("setOpen(false)") && !/\.stop\(|live\.close\(|link\.current/.test(closeBody), "닫기는 팝업만 닫는다 — 작업 · 연결은 그대로");
  assert.match(card, /const guide = approve \? \{[^;]*\} : request\?\.kind === "otp" \? OTP_GUIDE : waiting && state\?\.handoff \? handoffGuide\(recipe, state\.handoff\.reason\) : null;/, "사람이 필요할 때 까닭별 안내");
  assert.match(card, /<ol className=\{styles\.guideSteps\}>\{guide\.steps\.map\(/, "안내는 번호 붙은 단계로 보인다");
  assert.match(card, /\{HANDOFF_PRIVACY\}/, "넣는 글자를 저장하지 않는다는 한 줄");
  assert.match(card, />화면 보기<\/AppButton>/, "닫으면 작은 카드에 [화면 보기]"); assert.match(card, /waiting \? WORK_CARD_TEXT\.waitingLine :/, "사람이 필요하면 작은 카드가 그렇게 말한다(글은 알림 자료 표)"); assert.equal(WORK_CARD_TEXT.waitingLine, "직접 하실 차례예요");
  assert.match(card, /앱을 닫아도 이어져요/);
  assert.doesNotMatch(card, /localStorage|sessionStorage|console\./, "카드는 손님 입력 · 화면을 저장 · 기록하지 않는다");
  for (const text of [...card.matchAll(/>([^<>{}]*[가-힣][^<>{}]*)</g), ...card.matchAll(/"([^"\n]*[가-힣][^"\n]*)"/g)].map((match) => match[1])) assert.doesNotMatch(text, /금고|vault|recipe|handoff|설명서|습니다|합니다/i, `카드의 글: ${text}`);
  // 누른 자리는 그림 상자 안의 0~1 비율 — 줄여 보여 줘도 같은 자리
  assert.match(card, /x: Math\.min\(Math\.max\(\(event\.clientX - box\.left\) \/ box\.width, 0\), 1\), y: Math\.min\(Math\.max\(\(event\.clientY - box\.top\) \/ box\.height, 0\), 1\)/);
  assert.match(card, /const box = \(image\.current \?\? event\.currentTarget\)\.getBoundingClientRect\(\);/, "비율은 그림(테두리 안쪽) 기준으로 잰다");
  assert.deepEqual(fitScreen({ width: 412, height: 640 }, { width: 343, height: 420 }), { width: 270, height: 420 }, "세로가 모자라면 세로에 맞춘다");
  assert.deepEqual(fitScreen({ width: 1200, height: 800 }, { width: 343, height: 420 }), { width: 343, height: 228 }, "넓은 창(홈택스 간편인증)은 폭에 맞춰 줄인다 — 옆으로 넘치지 않는다");
  assert.deepEqual(fitScreen({ width: 412, height: 640 }, { width: 343, height: 420 }, 200), { width: 200, height: 310 }, "진행 중에는 작은 화면");
  assert.deepEqual(fitScreen({ width: 300, height: 300 }, { width: 2000, height: 2000 }), { width: 450, height: 450 }, "키우는 것은 1.5배까지");
  assert.deepEqual(fitScreen({ width: 0, height: 0 }, { width: 343, height: 420 }), { width: 0, height: 0 });
  for (const [frame, room] of [[{ width: 412, height: 640 }, { width: 343, height: 420 }], [{ width: 1200, height: 800 }, { width: 343, height: 420 }], [{ width: 480, height: 900 }, { width: 672, height: 560 }]] as const) {
    const size = fitScreen(frame, room);
    assert.ok(size.width <= room.width && size.height <= room.height, "자리를 넘지 않는다");
    assert.ok(Math.abs(size.width / size.height - frame.width / frame.height) < 0.02, "가로세로 비율이 그대로라 비율 좌표가 맞는다");
  }
  const ready = agentChatReply("사업자등록 해 줘", "plan-1");
  assert.deepEqual(ready?.remote, { planId: "plan-1", recipeId: "biz-registration", title: "사업자등록" }, "열린 화면 방식 일에만 서버 진행 자리가 붙는다");
  assert.equal(agentChatReply("부가세 신고 해 줘", "plan-1")?.remote, null, "준비 중인 일에는 붙지 않는다");
  for (const recipe of AGENT_RECIPES) assert.ok(!/금고|vault|recipe|작업 서버 열쇠/i.test(recipe.title));

  // 6) 이 기기에 적어 두는 것
  assert.equal(agentRunKey("p1"), "oneulstart.agent.run.p1");
  const now = 1_800_000_000_000;
  const turn = { id: "t1", said: "사업자등록 해 줘", text: "사업자등록에 넣을 내용을 준비해 뒀어요.", at: now - 1000, after: null, action: { label: "넣을 내용 보기", href: "/plan/agent/biz-registration?planId=p1" }, remote: { planId: "p1", recipeId: "biz-registration", title: "사업자등록" } };
  assert.deepEqual(cleanSavedRun({ runId: "run-1", recipeId: "biz-registration", at: now - 1000, turn, token: "x", key: KEY }, "p1", now), { runId: "run-1", recipeId: "biz-registration", at: now - 1000, turn }, "아는 칸만 남긴다");
  assert.equal(cleanSavedRun({ runId: "run-1", recipeId: "biz-registration", at: now - 25 * 60 * 60 * 1000 }, "p1", now), null, "하루가 지난 기록");
  assert.equal(cleanSavedRun({ runId: "../x", recipeId: "biz-registration", at: now }, "p1", now), null, "모양이 틀린 작업 번호");
  assert.equal(cleanSavedRun({ runId: "run-1", recipeId: "biz-registration", at: now, turn: { ...turn, remote: { ...turn.remote, planId: "p2" } } }, "p1", now)?.turn, undefined, "다른 사업의 말은 되살리지 않는다");
  assert.equal(cleanSavedRun({ runId: "run-1", recipeId: "biz-registration", at: now, turn: { ...turn, action: { label: "x", href: "https://evil.example" } } }, "p1", now)?.turn?.action, null, "바깥 주소 단추는 버린다");
  for (const bad of [null, "x", [], {}, { runId: 1 }]) assert.equal(cleanSavedRun(bad, "p1", now), null);

  // 운영(Cloudflare Workers)에서 도는 호출 규칙 — fetch 의 redirect: "error" 는 Workers 가 받지 않아 호출 전에 오류가 난다(2026-12-04 운영에서 [시작하기]가 작업 서버에 닿지도 못하고 "지금은 시작하지 못했어요"). 이 Mac 의 시험은 Node 라 통과했다.
  {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((name) => { const path = `${dir}/${name}`; return statSync(path).isDirectory() ? walk(path) : /\.(ts|tsx)$/.test(name) ? [path] : []; });
    const root = new URL("..", import.meta.url).pathname.replace(/\/$/, "");
    const bad = [...walk(`${root}/lib`), ...walk(`${root}/app`)].filter((path) => /redirect:\s*["']error["']/.test(readFileSync(path, "utf8"))).map((path) => path.slice(root.length + 1));
    assert.deepEqual(bad, [], `redirect: "error" 는 운영에서 오류가 난다 — "manual" 로 받고 3xx 를 실패로 본다: ${bad.join(", ")}`);
  }

  console.log("agent-api ok");
})().catch((error) => { console.error(error); process.exit(1); });
