import assert from "node:assert/strict";
import Module from "node:module";
import { readFileSync } from "node:fs";

/*
 * 손님 길 모의실험 — "운영자가 아닌, 로그인한 보통 손님"이 앱을 처음부터 끝까지 쓰는 길을 운영 설정 그대로 돌린다(2026-12-07).
 *   지금까지 운영 확인은 운영자 계정으로만 했다. 이 시험은 wrangler.jsonc 의 vars 를 그대로 환경으로 넣고(비밀값은 이름만 — 가짜 값),
 *   합성 로그인(syn_uid — lib/synthetic-preview.ts) 손님 syn-c1 · 운영자 syn-op 로 실제 라우트 함수(app/api/…/route.ts)를 부른다.
 *   AI 는 가짜 대본(scripts/synthetic-e2e/fake-anthropic.mjs), 작업 서버는 이 파일 안의 가짜(약속 모양만), 저장은 메모리(PERSISTENCE_MODE=demo-memory).
 *   실제 AI 0 · 실제 결제 0 · 운영 DB 0. .env* 는 읽지 않는다.
 * 칸(각각 '열림/막힘이 의도와 같은가 + 돌려준 값이 말이 되는가'):
 *   a 대화 화면 · API 문      b 그냥 묻기 한 차례        c 사업 첫마디 → 계획서 카드 → 결제 길     d 홈페이지 만들기
 *   e 대신 해 주기(시작 · 상태 · 승인/취소 · 멈춤 · 하루 상한)   f 휴대폰 안 브라우저 · 연결하기 · 본인확인 정보
 *   g 사진 · 파일 보내기 · 올리기 문   h 예약 걸기 · 목록 · 멈춤 · 지우기   i 웹 검색   j 하루 말 수 한도
 *   k 대화 기록 · 기억 · 제안   l 내 설정이 부르는 API   m 운영자 전용으로 남아야 하는 것
 * 통과하는 칸만 넣었다 — 이상한 칸은 PR 설명에 적었다(느슨한 '알려진 실패' 칸을 두지 않는다).
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 12).join("\n     ") : String(error)}`); }
}

// ── 운영 설정 그대로 ──
const vars = (JSON.parse(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "")) as { vars: Record<string, string> }).vars;
const RUNNER = "https://runner.sim.invalid";
const OPERATOR_UID = "syn-op", CUSTOMER_UID = "syn-c1", OTHER_UID = "syn-c2";
/** 비밀값(wrangler secret)으로 켜 둔 것 — 이름만 알고 값은 가짜. 그 밖에 시험이 더하는 것은 합성 로그인 · 메모리 DB 세 값뿐 */
const SECRETS_FAKE = {
  TALK_ENABLED: "1", ANTHROPIC_API_KEY: "sk-ant-sim-fake", HOMEPAGE_EDITOR_PREVIEW_EMAILS: `${OPERATOR_UID}@synthetic.invalid`,
  AUTH_PROJECT_SECRET: "synthetic-preview-only-secret", AGENT_RUNNER_URL: RUNNER, AGENT_RUNNER_KEY: "k".repeat(40),
};
const SIM = { SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory", APP_ENV: "prelaunch", NODE_ENV: "test", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", SYNTHETIC_TALK_DELAY_MS: "0" };
Object.assign(process.env, vars, SECRETS_FAKE, SIM);

// ── 합성 로그인 쿠키(next/headers 흉내) ──
let jar: Record<string, string> = {};
const as = (uid: string | null) => { jar = uid ? { syn_uid: uid } : {}; };
const loader = Module as unknown as { _load: (name: string, parent: unknown, isMain: boolean) => unknown };
const originalLoad = loader._load;
loader._load = function (name, parent, isMain) {
  if (name === "next/headers") return {
    cookies: async () => ({ get: (key: string) => (key in jar ? { name: key, value: jar[key] } : undefined), getAll: () => Object.entries(jar).map(([key, value]) => ({ name: key, value })), has: (key: string) => key in jar, set() {}, delete() {} }),
    headers: async () => new Headers({ host: "oneulstart.com" }),
  };
  const value = originalLoad.call(this, name, parent, isMain);
  // 결제 기록 읽기(lib/payments/plan-orders.ts paidPlanEntitlement)는 DB 가 없으면 '로컬 데모 — 잠그지 않음'이다. 결제 기록이 하나도 없는 운영 손님처럼 보이도록
  // 그 파일이 쓰는 DB 연결만, 켜 둔 동안 '주문 0건'을 돌려주는 가짜로 바꾼다(다른 파일 · 다른 표는 그대로)
  const from = (parent as { filename?: string } | null)?.filename ?? "";
  if (name === "../persistence" && from.endsWith("lib/payments/plan-orders.ts")) {
    const real = value as { getServerSupabase: () => unknown };
    return { ...real, getServerSupabase: () => (noOrders ? NO_ORDERS_CLIENT : real.getServerSupabase()) };
  }
  return value;
};
let noOrders = false;
/** 결제 주문 0건 — select · eq · in · limit 사슬 끝에서 { data: [], error: null } */
const NO_ORDERS_CLIENT = { from: () => { const chain: Record<string, unknown> = {}; for (const key of ["select", "eq", "in", "limit", "order", "neq"]) chain[key] = () => chain; chain.then = (resolve: (value: unknown) => void) => resolve({ data: [], error: null }); return chain; } };

// ── 가짜 작업 서버(약속 모양만 — POST /runs · GET /runs/:id · stop · answer · GET /identity) ──
type FakeRun = { owner: string; status: string; request: Record<string, unknown> | null; body: Record<string, unknown> };
const runs = new Map<string, FakeRun>();
function installRunner() {
  const before = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith(RUNNER)) return before(input, init);
    const path = url.slice(RUNNER.length), method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    const json = (status: number, value: unknown) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
    if (path === "/identity") return json(200, { vault: true });
    if (path === "/runs" && method === "POST") {
      const id = `run-${runs.size + 1}`;
      runs.set(id, { owner: String(body.owner), status: "needs_human", body, request: { id: "req-1", kind: "approve", status: "pending", reason: "submit", message: "문의를 보낼까요?", since: Date.now(), screen: false, options: [{ id: "approve", label: "보내기" }, { id: "decline", label: "취소" }], verb: "보내기", site: "example.com/contact" } });
      return json(200, { runId: id, saveOff: body.allowSave !== true });
    }
    if (path === "/runs" && method === "GET") return json(200, { runs: [] });
    const match = path.match(/^\/runs\/([^/]+)(?:\/(\w+))?$/);
    const run = match ? runs.get(match[1]) : undefined;
    if (!match || !run) return json(404, { error: "not found" });
    if (!match[2]) return json(200, { runId: match[1], owner: run.owner, status: run.status, request: run.request, steps: [], goal: run.body.goal ?? "" });
    if (match[2] === "stop") { run.status = "stopped"; run.request = null; return json(200, { ok: true }); }
    if (match[2] === "answer") {
      const ok = run.request?.status === "pending" && run.request.id === body.requestId;
      if (ok) { run.status = (body.answer as { action?: string })?.action === "decline" ? "stopped" : "running"; run.request = null; }
      return json(200, ok ? { ok: true } : { ok: false, error: "not_pending" });
    }
    return json(404, {});
  }) as typeof fetch;
}

// ── 요청 도우미 ──
let ip = 0;
const headers = () => ({ "content-type": "application/json", origin: "https://oneulstart.com", host: "oneulstart.com", "cf-connecting-ip": `10.9.${Math.floor(++ip / 250)}.${ip % 250}` });
const req = (path: string, method = "GET", body?: unknown) => new Request(`https://oneulstart.com${path}`, { method, headers: headers(), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const read = async (res: Response | undefined | Promise<Response | undefined>) => { const got = await res; assert.ok(got, "라우트가 답을 돌려준다"); const text = await got.text(); let json: Record<string, unknown> | null = null; try { json = JSON.parse(text); } catch { /* 흐름 */ } return { status: got.status, text, json }; };
type Ev = Record<string, unknown> & { type: string };
const eventsOf = (text: string): Ev[] => text.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Ev);
const P = (id: string) => ({ params: Promise.resolve({ id }) });
let msg = 0;

async function main() {
  await import("./synthetic-e2e/fake-anthropic.mjs" as string);
  installRunner();
  const talk = await import("../app/api/talk/route");
  const send = async (message: string, extra: Record<string, unknown> = {}) => {
    const got = await read(talk.POST(req("/api/talk", "POST", { message, history: [], clientMsgId: `sim-${++msg}`, ...extra })));
    return { ...got, events: got.status === 200 ? eventsOf(got.text) : [] };
  };
  const answerOf = (events: Ev[]) => String(events.filter((event) => event.type === "assistant").at(-1)?.text ?? "");
  const cardsOf = (events: Ev[]) => events.filter((event) => event.type === "card").map((event) => event.card as Record<string, unknown>);
  const { talkPageGate } = await import("../lib/talk/server");
  const { talkOpenToEveryone } = await import("../lib/talk/gate");
  const { agentDeps, agentIdentity } = await import("../lib/agent/remote/server");
  const { accountLimit } = await import("../lib/account-limits");
  const { agentAccess } = await import("../lib/agent/remote/access");

  await rule("0) 운영 설정을 그대로 읽었다 — 모두에게 열기 스위치들이 \"1\"", () => {
    for (const name of ["TALK_OPEN_TO_ALL", "AGENT_OPEN_TO_ALL", "AGENT_SCHEDULE_OPEN_TO_ALL", "TALK_WEB_SEARCH_OPEN_TO_ALL", "TALK_EXTRAS_OPEN", "OPEN_ALL_TO_SIGNED_IN"]) assert.equal(vars[name], "1", name);
    as(CUSTOMER_UID);
    assert.ok(!agentDeps.isOperator(`${CUSTOMER_UID}@synthetic.invalid`), "손님은 운영자 목록에 없다");
    assert.ok(agentDeps.isOperator(`${OPERATOR_UID}@synthetic.invalid`), "운영자 비교용 계정");
  });

  // ── a ──
  await rule("a) 대화 화면 · API 문 — 손님 통과, 비로그인 막힘(401)", async () => {
    as(null);
    for (const got of [await read(talk.POST(req("/api/talk", "POST", { message: "안녕", history: [] }))), await read(talk.GET(req("/api/talk")))]) {
      assert.equal(got.status, 401); assert.equal((got.json?.error as { code?: string })?.code, "ACCOUNT_LOGIN_REQUIRED");
      assert.match(String((got.json?.error as { message?: string })?.message), /로그인/);
    }
    const page = await talkPageGate();
    assert.ok(!page.ok && page.status === 401, "화면 문도 로그인 전에는 401");
    as(CUSTOMER_UID);
    const gate = await talkPageGate();
    assert.ok(gate.ok && gate.sees && !gate.operator, "손님: 화면 문 통과 · 운영자 아님 · 기능은 보임");
    assert.equal(talkOpenToEveryone(), true, "미들웨어도 로그인한 누구나 대화로 보낸다");
    const resume = await read(talk.GET(req("/api/talk")));
    assert.equal(resume.status, 200); assert.deepEqual(resume.json, { business: null, resume: null });
  });

  // ── b ──
  await rule("b) 그냥 묻기 한 차례 — 빈 답 없음 · 오류 없음 · 끝(done) · 기록의 생각 줄이 끝남", async () => {
    as(CUSTOMER_UID);
    const turn = await send("고마워요, 좋은 하루 보내요");
    assert.equal(turn.status, 200);
    assert.ok(answerOf(turn.events).trim().length > 5, "답이 있다");
    assert.ok(!turn.events.some((event) => event.type === "error"), "오류 줄 없음");
    const last = turn.events.at(-1)!;
    assert.equal(last.type, "done"); assert.equal(last.reason, "end");
    const { talkHistoryServer } = await import("../lib/talk/history-server");
    const owner = (await agentIdentity())!.ownerHash;
    const saved = await talkHistoryServer()!.read(owner, null);
    const answer = saved?.messages.filter((row) => row.role === "assistant").at(-1) as { text?: string; thinking?: { end?: string; endedAt?: number } } | undefined;
    assert.ok(answer?.text?.trim(), "기록의 답 글이 빈 글이 아님");
    assert.equal(answer?.thinking?.end, "done", "생각 줄이 진행형으로 남지 않는다(끝 표시)");
    assert.ok(typeof answer?.thinking?.endedAt === "number", "생각 줄 끝난 시각");
  });

  // ── c ──
  let planId = "";
  await rule("c) 사업 첫마디 → 저장 · 되묻기 → '계획서 만들어 줘' → 고르는 계획서 카드 → 산 적 없는 손님도 무료로 열리고(하루 몫), 계획서 결제 길은 닫혀 있다", async () => {
    as(CUSTOMER_UID);
    const first = await send("동네에서 작은 꽃집을 하고 싶어요");
    planId = String(first.events.find((event) => event.type === "plan")?.planId ?? "");
    assert.match(planId, /^plan_/, "사업이 손님 계정에 저장됐다");
    assert.ok(!cardsOf(first.events).some((card) => card.kind === "confirm-plan"), "첫마디에 계획서 카드를 밀어붙이지 않는다");
    assert.match(answerOf(first.events), /[?？]/, "다음에 무엇을 할지 되묻는다");
    const plan = await send("사업계획서 만들어 줘", { planId });
    const card = cardsOf(plan.events).find((item) => item.kind === "confirm-plan");
    assert.ok(card, "계획서 확인 카드");
    assert.equal(card!.planId, planId); assert.equal(card!.optional, true, "고르는 카드(강제 아님)");
    // 결제 기록 0건인 손님(운영처럼) — 메모리 DB 의 '잠그지 않음'을 끈다
    noOrders = true;
    try {
      const { resolvePlanAccess } = await import("../lib/plan-builder/access");
      const access = await resolvePlanAccess(undefined, planId);
      assert.ok(access.authenticated && access.paid && !access.allAccess && !access.paidBefore && !access.hasAnyPaid, "손님: 로그인만 하면 열린다 · 산 적은 없다");
      const queue = await import("../app/api/plan/queue/route");
      const opened = await read(queue.POST(req("/api/plan/queue", "POST", { planId, sections: [{ chapterId: "overview", sectionId: "summary" }] })));
      assert.equal(opened.status, 200, `산 적 없는 손님도 작성이 열린다: ${opened.text.slice(0, 160)}`);
      // 하루 몫 — 이 손님이 오늘 몫을 다 쓰면 429 와 손님이 읽을 한 줄(결제 이야기 없음)
      const { startFreePlan, planLimitResponse } = await import("../lib/plan-builder/free-plan");
      const { PLAN_FREE_DAILY_LIMIT } = await import("../lib/payments/domain");
      for (let index = 0; index < PLAN_FREE_DAILY_LIMIT; index++) assert.deepEqual(await startFreePlan({ userId: "journey-daily", ownerHash: "journey-daily", planId: `daily_${index}` }), { ok: true });
      const over = await startFreePlan({ userId: "journey-daily", ownerHash: "journey-daily", planId: "daily_over", recheckMs: [1] });
      assert.ok(!over.ok && over.reason === "mine");
      const limited = planLimitResponse("mine"); const said = await limited.json() as { code: string; message: string };
      assert.equal(limited.status, 429); assert.equal(said.code, "plan_daily_limit"); assert.ok(/내일 다시/.test(said.message) && !/결제/.test(said.message), said.message);
      const prepare = await import("../app/api/payments/plan/prepare/route");
      const terms = { service: true, privacy: true, aiLimitations: true, refund: true, digitalSupply: true, personalizedDigitalNoRefund: true };
      const noTerms = await read(prepare.POST(req("/api/payments/plan/prepare", "POST", { planId, planType: "startup" })));
      assert.equal(noTerms.status, 400, "필수 약관 동의 없이는 결제 준비가 안 된다"); assert.equal(noTerms.json?.error, "terms_required");
      const closed = await read(prepare.POST(req("/api/payments/plan/prepare", "POST", { planId, planType: "startup", terms })));
      assert.equal(closed.status, 410, "사업계획서는 결제가 열리지 않는다"); assert.equal(closed.json?.error, "product_closed"); assert.match(String(closed.json?.message), /무료/);
      as(null);
      const guest = await read(prepare.POST(req("/api/payments/plan/prepare", "POST", { planId, planType: "startup", product: "domain", terms })));
      assert.equal(guest.status, 401, "로그인 전 결제 준비는 401");
      const guestQueue = await read(queue.POST(req("/api/plan/queue", "POST", { planId, sections: [{ chapterId: "overview", sectionId: "summary" }] })));
      assert.ok([401, 404].includes(guestQueue.status), `로그인 전에는 작성이 시작되지 않는다: ${guestQueue.status}`);
      as(OPERATOR_UID);
      const operator = await resolvePlanAccess(undefined, "any-plan");
      assert.ok(operator.paid && operator.allAccess && operator.paidBefore, "하루 몫과 상관없이 쓰기는 운영자만(같은 결제 기록 0건)");
    } finally { noOrders = false; }
  });

  // ── d ──
  await rule("d) 홈페이지 만들기 — 대화 카드가 홈페이지 화면으로, 화면이 부르는 초안 길이 손님에게 열림(무료)", async () => {
    as(CUSTOMER_UID);
    const turn = await send("홈페이지 만들어 줘", { planId });
    const card = cardsOf(turn.events).find((item) => item.what === "homepage");
    assert.ok(card, "홈페이지 카드");
    assert.equal(card!.href, `/plan/homepage?planId=${planId}`);
    const landing = await import("../app/api/plan/landing/route");
    const made = await read(landing.POST(req("/api/plan/landing", "POST", { planId })));
    assert.equal(made.status, 201, `초안 길: ${made.text.slice(0, 200)}`);
    assert.ok(made.json?.site && made.json?.projectId && made.json?.created === true, "초안 · 프로젝트 새로 만듦");
    assert.equal(made.json?.editable, true, "결제 없이 고칠 수 있다(홈페이지 무료)");
    const again = await read(landing.POST(req("/api/plan/landing", "POST", { planId })));
    assert.equal(again.status, 200, "다시 열면 같은 초안(새로 만들지 않음)"); assert.equal(again.json?.created, false); assert.equal(again.json?.projectId, made.json?.projectId);
    as(OTHER_UID);
    const other = await read(landing.POST(req("/api/plan/landing", "POST", { planId })));
    assert.equal(other.status, 404, "남의 사업 번호로는 열리지 않는다");
  });

  // ── e ──
  const agentRuns = await import("../app/api/agent/runs/route");
  const agentRun = await import("../app/api/agent/runs/[id]/route");
  const agentAnswer = await import("../app/api/agent/runs/[id]/answer/route");
  const agentStop = await import("../app/api/agent/runs/[id]/stop/route");
  await rule("e) 대신 해 주기 — 대화로 시작 · 상태 · 승인 카드 [승인]/[취소] · 멈춤 · 남의 일 404", async () => {
    as(CUSTOMER_UID);
    const status = await read((await import("../app/api/agent/status/route")).GET());
    assert.deepEqual(status.json, { remote: true, why: "ok" }, "대행 단추가 손님에게 보인다");
    const turn = await send("https://example.com 에서 예약 문의 보내 줘", { planId });
    const card = cardsOf(turn.events).find((item) => item.kind === "work");
    assert.ok(card?.runId, "작업 카드에 작업 번호");
    const runId = String(card!.runId);
    assert.equal(runs.get(runId)?.body.startUrl, "https://example.com");
    assert.equal(turn.events.at(-1)?.type, "done");
    const state = await read(agentRun.GET(req(`/api/agent/runs/${runId}`), P(runId)));
    assert.equal(state.status, 200);
    const run = state.json?.run as { status?: string; request?: { kind?: string; status?: string; verb?: string } };
    assert.equal(run.status, "needs_human"); assert.equal(run.request?.kind, "approve"); assert.equal(run.request?.verb, "보내기");
    const approve = await read(agentAnswer.POST(req(`/api/agent/runs/${runId}/answer`, "POST", { requestId: "req-1", answer: { action: "approve" } }), P(runId)));
    assert.deepEqual(approve.json, { ok: true });
    const again = await read(agentAnswer.POST(req(`/api/agent/runs/${runId}/answer`, "POST", { requestId: "req-1", answer: { action: "approve" } }), P(runId)));
    assert.equal(again.status, 409, "같은 카드에 두 번 답하면 두 번 실행되지 않는다");
    const secret = await read(agentAnswer.POST(req(`/api/agent/runs/${runId}/answer`, "POST", { requestId: "req-1", answer: { action: "choose", value: "4111 1111 1111 1111" } }), P(runId)));
    assert.equal(secret.status, 400, "카드 번호 같은 값은 받지 않는다");
    const stop = await read(agentStop.POST(req(`/api/agent/runs/${runId}/stop`, "POST", {}), P(runId)));
    assert.deepEqual(stop.json, { ok: true }); assert.equal(runs.get(runId)?.status, "stopped");
    const direct = await read(agentRuns.POST(req("/api/agent/runs", "POST", { goal: "예약 문의 보내기", startUrl: "https://example.com" })));
    const second = String(direct.json?.runId ?? "");
    assert.match(second, /^run-/);
    const decline = await read(agentAnswer.POST(req(`/api/agent/runs/${second}/answer`, "POST", { requestId: "req-1", answer: { action: "decline" } }), P(second)));
    assert.deepEqual(decline.json, { ok: true }, "[취소]도 같은 길");
    as(OTHER_UID);
    assert.equal((await read(agentRun.GET(req(`/api/agent/runs/${second}`), P(second)))).status, 404, "다른 손님은 남의 일을 못 본다");
    assert.equal((await read(agentStop.POST(req(`/api/agent/runs/${second}/stop`, "POST", {}), P(second)))).status, 404, "남의 일은 못 멈춘다");
    as(null);
    assert.equal((await read(agentRuns.POST(req("/api/agent/runs", "POST", { goal: "x", startUrl: "https://example.com" })))).status, 401, "로그인 전 401");
  });

  await rule("e) 하루 시작 상한 — 손님도 운영자와 같은 60번, 61번째는 429 '내일 다시'", async () => {
    as(CUSTOMER_UID);
    const identity = (await agentIdentity())!;
    const limit = accountLimit("work-starts", agentAccess(identity.email, agentDeps, "limit"));
    assert.equal(limit, 60);
    const { startAgentRun } = await import("../lib/agent/remote/service");
    let started = 0, refused: { status: number; body: unknown } | null = null;
    for (let i = 0; i < 80 && !refused; i++) {
      const result = await startAgentRun(identity, { goal: "영업시간 확인", startUrl: "https://example.com" }, agentDeps);
      if ("runId" in result.body) started++; else refused = result;
    }
    const before = [...runs.values()].filter((run) => run.owner === runs.get("run-1")?.owner).length - started;
    assert.equal(started + before, 60, `하루 60번(앞에서 시작한 ${before}번 포함)`);
    assert.equal(refused?.status, 429);
    const error = (refused!.body as { error: { code: string; message: string } }).error;
    assert.equal(error.code, "AGENT_DAILY_LIMIT"); assert.match(error.message, /내일/);
  });

  // ── f ──
  await rule("f) 휴대폰 안 브라우저 · 연결하기 · 본인확인 정보 — 손님에게 열림, 저장 허락은 운영자와 같다", async () => {
    as(OTHER_UID);
    // 2026-12-08: 앱 안 지금 하는 일의 기본은 서버(대화 안 로그인 카드 먼저 — scripts/login-card-first.test.ts) + QR 등은 휴대폰이 이어받게 phoneNext.
    // 휴대폰 안 브라우저는 서버 브라우저를 막는 사이트(표)에서 손님에게 열린다
    const app = await send("https://example.com 에서 예약 문의 보내 줘", { deviceBrowser: true });
    const appCard = cardsOf(app.events).find((item) => item.kind === "work");
    assert.ok(appCard?.runId, "앱 손님의 일이 시작된다");
    assert.equal(runs.get(String(appCard!.runId))?.body.where, undefined, "열린 사이트는 서버 브라우저(금고 카드가 뜨는 곳)");
    const device = await send("https://www.gov.kr 에서 예약 문의 보내 줘", { deviceBrowser: true });
    const card = cardsOf(device.events).find((item) => item.kind === "work");
    assert.ok(card?.runId, "서버를 막는 사이트는 앱이 부품 있음을 알리면 휴대폰 안 브라우저로 시작");
    assert.equal(runs.get(String(card!.runId))?.body.where, "device");
    const web = await send("https://example.com 에서 예약 문의 보내 줘");
    const webCard = cardsOf(web.events).find((item) => item.kind === "work");
    assert.equal(runs.get(String(webCard?.runId))?.body.where, undefined, "앱이 아니면(웹) 서버 브라우저");
    const connections = await read((await import("../app/api/agent/connections/route")).GET());
    assert.equal(connections.json?.canConnect, true);
    assert.ok((connections.json?.items as unknown[]).length > 3, "연결 목록");
    const connect = await read(agentRuns.POST(req("/api/agent/runs", "POST", { kind: "connect", connectionId: "naver" })));
    const connectRun = runs.get(String(connect.json?.runId));
    assert.equal(connectRun?.body.kind, "connect", "연결하기 시작");
    assert.equal(connectRun?.body.allowSave, true, "로그인 상태 저장 허락(모두에게 열기 — 운영자와 같음)");
    const identity = await read((await import("../app/api/agent/identity/route")).GET());
    assert.deepEqual(identity.json, { saved: false, available: true }, "본인확인 정보 맡기기 열림");
    as(null);
    assert.equal((await read((await import("../app/api/agent/identity/route")).GET())).status, 401);
  });

  // ── g ──
  await rule("g) 사진 · 파일 보내기 — 손님에게 열림, 이상한 첨부는 까닭 한 줄 / 올리기 길은 로그인 필수", async () => {
    as(CUSTOMER_UID);
    const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";
    const photo = await send("이 사진 봐 줘", { attachments: [{ kind: "image", name: "a.png", mediaType: "image/png", data: PNG }] });
    assert.equal(photo.status, 200); assert.match(answerOf(photo.events), /사진 1장/);
    const bad = await send("이 파일", { attachments: [{ kind: "file", name: "a.exe", mediaType: "application/x-msdownload", data: PNG }] });
    assert.equal(bad.status, 400); assert.equal((bad.json?.error as { code?: string }).code, "TALK_BAD_ATTACHMENT");
    const uploads = await import("../app/api/uploads/route");
    as(null);
    const form = new FormData(); form.set("file", new File([Buffer.from(PNG, "base64")], "a.png", { type: "image/png" }));
    assert.equal((await uploads.POST(new Request("https://oneulstart.com/api/uploads", { method: "POST", headers: { "cf-connecting-ip": "10.8.0.1" }, body: form }))).status, 401);
    const { UPLOAD_DAILY_CAPS } = await import("../lib/daily-usage");
    assert.ok(UPLOAD_DAILY_CAPS.free.count > 0 && UPLOAD_DAILY_CAPS.free.count < UPLOAD_DAILY_CAPS.paid.count, "결제 전 손님도 올릴 수 있고(무료 한도), 결제한 계정은 더 많이");
  });

  // ── h ──
  await rule("h) 예약 — 대화로 초안 → [예약하기] → 목록 → 멈춤 → 지우기, 다른 손님에게 안 보임", async () => {
    as(CUSTOMER_UID);
    const turn = await send("매주 월요일 9시에 https://example.com 영업시간 확인해 줘");
    const card = cardsOf(turn.events).find((item) => item.kind === "schedule");
    assert.ok(card?.scheduleId, "예약 초안 카드");
    assert.match(String(card!.line), /매주 월/);
    assert.equal(agentAccess(`${CUSTOMER_UID}@synthetic.invalid`, agentDeps, "schedule"), true, "예약 실행이 여는 서버 브라우저 문도 손님에게 열림(AGENT_SCHEDULE_OPEN_TO_ALL)");
    const actions = await import("../app/api/talk/actions/route");
    const screen = await import("../app/api/talk/screen-data/route");
    const list = async () => (await read(screen.GET(req("/api/talk/screen-data?name=scheduled-actions")))).json as { active: Array<{ id?: string }>; paused: unknown[] };
    assert.equal((await list()).active.length, 0, "확정 전에는 목록에 없다");
    const confirm = await read(actions.POST(req("/api/talk/actions", "POST", { kind: "create_scheduled_action", payload: { id: card!.scheduleId } })));
    assert.equal(confirm.status, 200, confirm.text.slice(0, 200));
    assert.equal((await list()).active.length, 1, "확정하면 목록에");
    const name = String((confirm.json as { entry?: { name?: string } })?.entry?.name ?? (await list()).active[0]?.id ?? "");
    as(OTHER_UID);
    assert.equal((await list()).active.length, 0, "다른 손님 목록에는 없다");
    as(CUSTOMER_UID);
    const pause = await read(actions.POST(req("/api/talk/actions", "POST", { kind: "toggle_scheduled_action", payload: { id: card!.scheduleId, paused: true } })));
    assert.equal(pause.status, 200, pause.text.slice(0, 200));
    assert.equal((await list()).paused.length, 1);
    const remove = await read(actions.POST(req("/api/talk/actions", "POST", { kind: "delete_scheduled_action", payload: { id: card!.scheduleId } })));
    assert.equal(remove.status, 200, remove.text.slice(0, 200));
    const after = await list();
    assert.equal(after.active.length + after.paused.length, 0, `지우면 목록에서 사라진다(${name})`);
  });

  // ── i ──
  await rule("i) 웹 검색 — 손님 차례에도 붙고 답 끝에 출처 · 손님은 하루 30번에서 쓴 만큼 줄어든다", async () => {
    const { talkWebSearchOpen, talkWebSearchMeter } = await import("../lib/talk/web-search-server");
    as(CUSTOMER_UID);
    const turn = await send("주민등록등본 발급 수수료는 얼마야?");
    assert.ok(turn.events.some((event) => event.type === "activity" && event.tool === "web_search"), "웹 검색을 썼다");
    assert.match(answerOf(turn.events), /출처/, "답 끝에 출처");
    assert.equal(talkWebSearchOpen(false), true, "운영자가 아니어도 열림");
    const identity = (await agentIdentity())!;
    const left = await talkWebSearchMeter(identity.userId).remaining();
    assert.ok(left < 30 && left >= 27, `손님은 하루 30번에서 쓴 만큼 줄어든다(남은 ${left})`);
  });

  // ── j ──
  await rule("j) 하루 말 수 — 손님 한도 200(운영자와 같은 값), 다 쓰면 429 + 다시 차는 시각 + 사용량 단추, 다음 날 새벽 4시에 풀림", async () => {
    const { admitTalkTurn } = await import("../lib/talk/service");
    const { talkAdmissionDeps } = await import("../lib/talk/server");
    const { dailyLimitConfig, dailyLimitMeter, memoryDailyUsageStore, DAILY_LIMIT_LINK } = await import("../lib/talk/daily-limit");
    as("syn-limit");
    const identity = (await agentIdentity())!;
    const gateOperator = (await talkPageGate() as { operator: boolean }).operator;
    assert.equal(gateOperator, false);
    assert.equal(accountLimit("talk-turns", gateOperator), 200, "손님 한도 = 200");
    let admitted = 0;
    for (let i = 0; i < 200; i++) if ((await admitTalkTurn(identity, { message: `말 ${i}`, history: [] }, talkAdmissionDeps)).ok) admitted++;
    assert.equal(admitted, 200);
    const over = await read(talk.POST(req("/api/talk", "POST", { message: "하나 더", history: [], clientMsgId: "sim-over" })));
    assert.equal(over.status, 429);
    const error = over.json?.error as { code: string; message: string; link?: { href: string } };
    assert.equal(error.code, "TALK_DAILY_LIMIT");
    assert.match(error.message, /오전 4시에 다시 채워지니/, `다시 차는 때(한국 시각 새벽 4시)가 적혀 있다: ${error.message}`);
    assert.deepEqual(error.link, DAILY_LIMIT_LINK);
    // 다음 날 — 한국 시각 새벽 4시에 창이 바뀐다
    const config = dailyLimitConfig(false)!;
    assert.equal(config.allowance, 200); assert.equal(config.resetHour, 4);
    let now = new Date("2026-12-07T18:30:00Z"); // 한국 12-08 03:30
    const meter = dailyLimitMeter(memoryDailyUsageStore(), { ...config, allowance: 2 }, () => now);
    assert.ok((await meter.admit("u"))!.ok); assert.ok((await meter.admit("u"))!.ok);
    const stop = await meter.admit("u");
    assert.ok(stop && !stop.ok && stop.retryAfterSeconds === 30 * 60, "03:30 에 막히면 30분 뒤(04:00) 다시 찬다");
    now = new Date("2026-12-07T19:00:01Z"); // 한국 12-08 04:00:01
    assert.ok((await meter.admit("u"))!.ok, "04:00 지나면 다시 보낼 수 있다");
  });

  // ── k ──
  await rule("k) 대화 기록 · 기억 · 제안 — 손님에게 열림, 자기 것만", async () => {
    as(CUSTOMER_UID);
    const history = await import("../app/api/talk/history/route");
    const mine = await read(history.GET(req("/api/talk/history")));
    assert.equal(mine.json?.enabled, true);
    assert.ok((mine.json?.messages as unknown[]).length >= 2, "보낸 말과 답이 서버 기록에 있다");
    as(OTHER_UID);
    const theirs = await read(history.GET(req("/api/talk/history")));
    assert.ok(!JSON.stringify(theirs.json).includes("좋은 하루"), "다른 손님에게 내 기록이 보이지 않는다");
    as(CUSTOMER_UID);
    const memories = await read((await import("../app/api/talk/memories/route")).GET(req("/api/talk/memories")));
    assert.equal(memories.status, 200); assert.ok(Array.isArray(memories.json?.items));
    const offers = await read((await import("../app/api/talk/offers/route")).POST(req("/api/talk/offers", "POST", {})));
    assert.equal(offers.status, 200); assert.ok(Array.isArray(offers.json?.offers));
    const { talkMemoryServer } = await import("../lib/talk/memory-server");
    assert.ok(talkMemoryServer({ operator: true }), "기억 문이 켜져 있다(손님 sees = true 로 넘어간다)");
    as(null);
    assert.equal((await read(history.GET(req("/api/talk/history")))).status, 401);
  });

  // ── l ──
  await rule("l) 내 설정이 부르는 API — 결제 내역 · 알림 · 예약 알림 설정 · 로그아웃 · 탈퇴 확인(이메일 다르면 지우지 않음)", async () => {
    as(CUSTOMER_UID);
    const payments = await read((await import("../app/api/auth/payments/route")).GET());
    assert.equal(payments.status, 200, payments.text.slice(0, 200));
    const alerts = await read((await import("../app/api/account/alerts/route")).GET());
    assert.equal(alerts.status, 200); assert.ok("contact" in (alerts.json ?? {}));
    const notices = await read((await import("../app/api/prefs/work-notices/route")).GET());
    assert.equal(notices.status, 200, notices.text.slice(0, 200));
    const settings = await read((await import("../app/api/talk/screen-data/route")).GET(req("/api/talk/screen-data?name=notification_settings")));
    assert.equal(settings.status, 200, settings.text.slice(0, 200));
    const del = await import("../app/api/auth/delete/route");
    const wrong = await read(del.POST(req("/api/auth/delete", "POST", { email: "someone-else@example.com" })));
    assert.equal(wrong.status, 400); assert.equal((wrong.json?.error as { code?: string }).code, "EMAIL_MISMATCH");
    const logout = await read((await import("../app/api/auth/logout/route")).POST());
    assert.equal(logout.status, 200);
    as(null);
    for (const got of [await read((await import("../app/api/auth/payments/route")).GET()), await read(del.POST(req("/api/auth/delete", "POST", { email: "x@example.com" })))]) assert.equal(got.status, 401);
  });

  // ── m ──
  await rule("m) 운영자 전용으로 남는 것 — 손님에게 실제로 막힘(결제 없이 작성 · AI 채우기 · 2단계 인증 · 지우기 선택지 · 공지)", async () => {
    const { projectPlanEntitlement } = await import("../lib/project-ai-access");
    const deps = { paidPlanEntitlement: async () => ({ allAccess: false, planIds: new Set<string>() }), paidHomepagePlanIds: async () => new Set<string>() };
    assert.equal(await projectPlanEntitlement(planId, "user-c", `${CUSTOMER_UID}@synthetic.invalid`, deps as never), "payment_required", "AI 채우기: 손님은 결제 필요");
    assert.equal(await projectPlanEntitlement(planId, "user-o", `${OPERATOR_UID}@synthetic.invalid`, deps as never), "ok", "운영자는 결제 없이");
    const erase = await import("../app/api/account/erase-options/route");
    as(CUSTOMER_UID);
    assert.deepEqual((await read(erase.GET())).json, { talk: false, offers: false }, "손님: 지우기 선택지 없음");
    const announce = await import("../app/api/push/announce/route");
    assert.equal((await read(announce.POST(req("/api/push/announce", "POST", { kind: "notice", title: "t", body: "b", audience: "me" })))).status, 404, "공지 보내기 막힘");
    const { protectionGate } = await import("../lib/account-protection-server");
    const protection = await protectionGate();
    assert.ok(protection instanceof Response && protection.status === 404, "2단계 인증 길은 손님에게 404(운영 vars 에는 ACCOUNT_PROTECTION_ENABLED 가 없어 지금은 누구에게나 닫힘)");
    as(OPERATOR_UID);
    assert.deepEqual((await read(erase.GET())).json, { talk: true, offers: true }, "운영자에게는 선택지가 있다(비교)");
  });

  await rule("시험 묶음에 들어 있다", () => {
    assert.match(readFileSync(new URL("./reliability-tests.mts", import.meta.url), "utf8"), /suites\.push\([^)]*"customer-journey-sim"/);
  });

  loader._load = originalLoad;
  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\ncustomer-journey-sim: 운영 설정 그대로 로그인한 보통 손님의 길 — 통과");
  process.exit(0);
}

void main().catch((error) => { console.error(error); process.exit(1); });
