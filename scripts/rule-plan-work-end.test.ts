/*
 * 규칙 시험 — 계획서를 쓰는 AI 값에는 하루의 끝이 있고, 그 끝은 어림이 아니라 실제로 든 돈으로 잰다(2026-12-27 독립 검토 2 · 3차).
 *
 * 하루 편 수(rule-plan-free)는 '새로 시작하는 편'만 센다. 한 번 시작한 계획서는 같은 항목을 한꺼번에 · 다 쓴 뒤 다시 맡기기 · 쓰는 동안 답 바꾸기로 AI 를 끝없이 부를 수 있었고(2차),
 * 일마다 정한 어림값으로 세자 아주 긴 글 하나로 어림의 네 배를 썼으며, 며칠 시작만 해 두면 한 사람이 하루치를 모두 쓸 수 있었다(3차). 길마다 막지 않고 부를 때마다 값을 센다.
 *  ① 어느 길로 몇 번을 · 얼마나 긴 글로 불러도 한 사람의 하루 AI 값은 PLAN_WORK_DAILY_LIMIT_KRW 를 넘지 않는다 — 가짜 AI 가 늘 받을 수 있는 가장 긴 답을 내도
 *  ② 모두 합친 하루 값은 PLAN_WORK_DAILY_TOTAL_KRW 를 넘지 않고, 한 사람이 다 쓰지 못한다. 돈을 낸 계획서는 무료 손님 때문에 멈추지 않는다
 *  ③ 보통 손님은 걸리지 않는다 — 전체 쓰기가 두 번 다 실패해 장마다 다시 쓰는 날에도 한 편은 끝난다
 *  ④ 센 값은 실제 값이다 — 끝나면 잡아 둔 값이 든 값으로 바뀐다. 값이 나가지 않은 실패는 0원, 끊은 호출은 잡아 둔 값 그대로
 *  ⑤ 못 읽으면 부르지 않는다
 *  ⑥ 다 쓴 계획서는 다시 맡겨도 작업이 생기지 않고 오늘 몫도 쓰지 않는다
 *  ⑦ 계획서를 쓰는 AI 는 모두 이 셈 안에서 부른다 — AI 회사를 부르는 자리는 모두 값을 먼저 잡고, 새 입구는 여기서 걸린다
 *  ⑧ 멈춘 까닭이 '고장'이 아니라 손님 말('내일 다시')로 나가고 약관에도 있다
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import Module from "node:module";
import { join } from "node:path";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const stripComments = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[\s;{}(),])\/\/[^\n]*/g, "$1");
const files = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((name) => { const path = join(dir, name); return statSync(join(root, path)).isDirectory() ? files(path) : /\.tsx?$/.test(path) ? [path] : []; });

Object.assign(process.env, { PERSISTENCE_MODE: "demo-memory", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", ANTHROPIC_API_KEY: "test-key", OPENAI_API_KEY: "", PLAN_LOCAL_FACTS: "0" });

/* 로그인 · 작업 서버만 가짜 — 길(route) · 쓰는 함수 · 값을 세는 자리는 진짜 그대로 돈다 */
const created: string[] = [];
/** 규칙마다 다른 계정 · 다른 날 — 앞 규칙이 쓴 하루 몫에 걸리지 않게 */
let owner = "owner-0", user = "user-0", shift = 0;
const clock = Date.now.bind(Date);
Date.now = () => clock() + shift;
const internals = Module as unknown as { _load(name: string, ...rest: unknown[]): unknown };
const load = internals._load;
internals._load = function (name: string, ...rest: unknown[]) {
  if (name === "server-only") return {};
  if (name === "@opennextjs/cloudflare") return { getCloudflareContext: async () => ({ env: { PLAN_SECTIONS_WORKFLOW: { create: async ({ id }: { id: string }) => { created.push(id); return { id }; }, get: async (id: string) => ({ id }) } } }) };
  if (/\/lib\/api-auth$/.test(name)) return { ...(load.call(this, name, ...rest) as object), requireGuestIdentity: async () => ({ hash: owner, userId: user, email: null }) };
  if (/\/lib\/plan-builder\/access$/.test(name)) return { ...(load.call(this, name, ...rest) as object), resolvePlanAccess: async () => ({ authenticated: true, paid: true, paidBefore: false, userId: user }) };
  return load.call(this, name, ...rest);
};

/* 가짜 AI — 보낸 글이 길면 입력도 길고(한글 한 글자 = 1토큰), 늘 받을 수 있는 가장 긴 답을 낸 것으로 친다. 나간 돈을 요금표로 센다 */
type Sent = { model: string; max_tokens: number; stream?: boolean; messages: unknown; system: unknown };
let calls = 0, money = 0, answer: (sent: Sent) => Response | Promise<Response> = (sent) => ok(sent), during: () => Promise<void> = async () => {};
let priced: (model: string, input: number, output: number) => number = () => { throw new Error("요금표를 먼저 읽는다"); }, searchPrice: (times: number) => number = () => { throw new Error("요금표를 먼저 읽는다"); };
const TEXT = `## 우리가 푸는 문제\n\n${"출근길 손님이 줄을 서지 않고 커피를 받아 갑니다. ".repeat(12)}`;
const letters = (sent: Sent) => JSON.stringify([sent.messages, sent.system]).length;
const ok = (sent: Sent, output = sent.max_tokens, text = TEXT, search?: { times: number; read: number }) => {
  const usage = { input_tokens: letters(sent) + (search?.read ?? 0), output_tokens: output };
  money += priced(sent.model, usage.input_tokens, output) + (search ? searchPrice(search.times) : 0);
  if (!sent.stream) return Response.json({ content: [{ type: "text", text }], stop_reason: "end_turn", model: sent.model, usage });
  const events = [{ type: "message_start", message: { model: sent.model, usage: { input_tokens: usage.input_tokens, output_tokens: 1 } } }, { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }, { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: output, ...(search ? { server_tool_use: { web_search_requests: search.times } } : {}) } }, { type: "message_stop" }];
  return new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
};
const refuse = (status: number, type: string) => () => Response.json({ type: "error", error: { type, message: "no" } }, { status });
const metered = () => !!(globalThis as unknown as Record<symbol, () => { meter?: unknown } | undefined>)[Symbol.for("oneulstart.llm.usageContext")]?.()?.meter;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  assert.equal(url.hostname, "api.anthropic.com", `바깥으로 나가지 않는다: ${url.hostname}`);
  if (!metered()) loose += 1;
  calls += 1; await during(); return answer(JSON.parse(String(init?.body)) as Sent);
}) as typeof fetch;
/** 셈 밖에서 나간 AI 호출 — 하나라도 있으면 실패 */
let loose = 0;
const quiet = async <T,>(run: () => Promise<T>): Promise<T> => { const kept = { log: console.log, info: console.info, warn: console.warn, error: console.error }; console.log = console.info = console.warn = console.error = () => {}; try { return await run(); } finally { Object.assign(console, kept); } };

let failed = 0, turn = 0;
async function rule(name: string, run: () => Promise<void> | void) {
  turn += 1; shift = turn * 86_400_000; owner = `owner-${turn}`; user = `user-${turn}`;
  calls = 0; money = 0; loose = 0; answer = ok; during = async () => {}; created.length = 0;
  try { await run(); assert.equal(loose, 0, `셈 밖에서 나간 AI 호출 ${loose}번`); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}

async function main() {
  const price = await import("../lib/payments/domain"), store = await import("../lib/plan-builder/plan-server-store"), cost = await import("../lib/llm/cost"), spend = await import("../lib/llm/spend");
  const service = await import("../lib/plan-builder/section-service"), blueprint = await import("../lib/plan-builder/blueprint"), free = await import("../lib/plan-builder/free-plan");
  const { signBody } = await import("../lib/plan-builder/section-signature"), { completeText } = await import("../lib/llm/complete"), { modelFor } = await import("../lib/llm/models");
  const { memoryDailyUsageStore, kstDay } = await import("../lib/daily-usage"), { COACH_TYPES } = await import("../lib/plan-builder/coach");
  const { SECTION_CONCURRENCY } = await import("../lib/plan-builder/section-waves").catch(() => ({ SECTION_CONCURRENCY: 0 }));
  const { PLAN_WORK_DAILY_LIMIT_KRW: MINE, PLAN_WORK_DAILY_TOTAL_KRW: ALL, PLAN_WORK_NEED_KRW, PLAN_FREE_DAILY_LIMIT, PLAN_FREE_DAILY_TOTAL, PLAN_LIMIT_CODE } = price;
  priced = (model, input, output) => { const usd = cost.rowCostUsd({ kind: null, model, ok: true, input_tokens: input, output_tokens: output, created_at: "" }); assert.ok(usd !== null, `요금표에 없는 모델 ${model}`); return usd * cost.krwPerUsd(); };
  searchPrice = (times) => cost.webSearchCostUsd(times) * cost.krwPerUsd();
  const OLD = "창업 초기 · 사업계획서", KEY = { chapterId: "overview", sectionId: "problem" }, at = "2026-12-01T00:00:00.000Z";
  const targets = blueprint.PLAN_BLUEPRINT.flatMap((chapter) => chapter.sections.map((section) => ({ chapterId: chapter.id, sectionId: section.id })));
  const business = { name: "새벽커피", description: "", role: "", industry: "", region: "", stage: "" };
  const put = async (id: string, options: { written?: boolean; problem?: string } = {}) => {
    const state = await store.loadPlanState(owner);
    const sections = options.written ? Object.fromEntries(targets.map((item) => [`${item.chapterId}/${item.sectionId}`, { markdown: "이미 쓴 글", html: "<p>이미 쓴 글</p>", generatedAt: at }])) : {};
    const plan = { id, title: "새벽커피", planType: OLD, createdAt: at, updatedAt: new Date(Date.now()).toISOString(), sections, answers: { "overview/problem": { problems: [options.problem ?? "출근길 커피"], solutions: ["역 앞 매장"] } } };
    await store.savePlanState(owner, store.normalizeState({ business, activePlanId: id, plans: [...state.plans.filter((item) => item.id !== id), plan] }));
  };
  let seat = 0;
  const post = (path: string, body: unknown) => { seat += 1; return new Request(`https://x.invalid${path}`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `10.${seat >> 16}.${(seat >> 8) & 255}.${seat & 255}` }, body: JSON.stringify(body) }); };
  /** 작업 서버가 부르는 진짜 입구(서명까지) */
  const work = async (operation: string, job: Record<string, unknown>) => {
    const body = JSON.stringify({ operation, job }), stamp = String(Date.now());
    return (await service.handlePlanSectionServiceRequest(new Request("https://x.invalid/__internal/plan-section", { method: "POST", headers: { "x-plan-timestamp": stamp, "x-plan-signature": await signBody("secret", stamp, body) }, body }), { SUPABASE_SERVICE_ROLE_KEY: "secret" }))!;
  };
  const spent = (kind: "plan-work" | "plan-work-all" = "plan-work") => free.defaultFreePlanStore().spent(kind, kind === "plan-work" ? owner : "all", kstDay());
  const config = { provider: "anthropic" as const, apiKey: "test-key", model: modelFor("text") };
  const ask = (letters_ = 2_000) => completeText(config, { system: "", user: "가".repeat(letters_), maxOutputTokens: 4_000, allowFallback: false });

  for (const [size, letters_] of [["보통 글", 40], ["아주 긴 글(15만 자)", 150_000]] as const) await rule(`① 같은 항목을 한꺼번에 여러 번 — ${size}`, async () => {
    const { POST } = await import("../app/api/plan/generate/route"), planId = "same-section";
    await put(planId);
    const body = { planId, ...KEY, planType: OLD, planTitle: "t", answers: { q: "가".repeat(letters_) } };
    const answers = await quiet(() => Promise.all(Array.from({ length: 80 }, () => POST(post("/api/plan/generate", body) as never))));
    assert.ok(calls > 0 && money <= MINE, `AI ${calls}번 · ${Math.round(money)}원`);
    const stopped = answers.find((item) => item.status === 429); assert.ok(stopped, "끝에서 멈춘다");
    const said = await stopped.json() as { code?: string; message?: string };
    assert.equal(said.code, PLAN_LIMIT_CODE); assert.equal(said.message, free.planLimitMessage("today"));
    // 끝날 때까지 하나씩 · 흘려 주는 길로 이어 불러도
    await quiet(async () => { for (let index = 0; index < 80; index++) await (await POST(post("/api/plan/generate", { ...body, stream: true }) as never)).text(); });
    assert.ok(money <= MINE, `이어 부른 뒤 ${Math.round(money)}원`);
  });

  await rule("① 저장된 답이 아주 길 때(작업 서버 길) — 글을 고쳐 가며 되풀이해도", async () => {
    const planId = "thrown-away"; let flip = 0;
    await put(planId, { problem: "가".repeat(120_000) });
    during = async () => {
      const state = await store.loadPlanState(owner), plan = state.plans.find((item) => item.id === planId)!;
      plan.planType = `${OLD} ${flip++}`; plan.updatedAt = new Date(Date.now() + flip).toISOString();
      await store.savePlanState(owner, state);
    };
    const codes: number[] = [];
    await quiet(async () => { for (let index = 0; index < 60; index++) codes.push((await work("generateSection", { ownerHash: owner, planId, ...KEY })).status); });
    assert.ok(calls > 0 && money <= MINE, `AI ${calls}번 · ${Math.round(money)}원`);
    assert.ok(codes.includes(429) && codes.at(-1) === 429, "멈춘 뒤에는 고장(500)이 아니라 429");
  });

  await rule("① 설계도만 되풀이해 불러도", async () => {
    await put("outline-loop");
    await quiet(async () => { for (let index = 0; index < 150; index++) await work("planOutline", { ownerHash: owner, planId: "outline-loop", sections: targets.slice(0, 5) }); });
    assert.ok(calls > 0 && money <= MINE, `AI ${calls}번 · ${Math.round(money)}원`);
  });

  await rule("② 며칠 시작만 해 두었다가 하루에 몰아 써도 한 사람 몫까지 — 다른 손님은 그날도 시작한다", async () => {
    const counter = free.memoryFreePlanStore(memoryDailyUsageStore()), first = Date.now(), plans: string[] = [];
    for (let day = 0; day < 6; day++) for (let index = 0; index < PLAN_FREE_DAILY_LIMIT; index++) { const id = `bank-${day}-${index}`; if ((await free.startFreePlan({ userId: "one", ownerHash: "one", planId: id, store: counter, now: first + day * 86_400_000, recheckMs: [] })).ok) plans.push(id); }
    assert.equal(plans.length, 6 * PLAN_FREE_DAILY_LIMIT);
    shift += 6 * 86_400_000;
    await quiet(async () => { for (const planId of plans) for (let index = 0; index < 40; index++) await free.planMeter({ ownerHash: "one", planId }, { store: counter }).run(() => ask()); });
    assert.ok(money > MINE / 2 && money <= MINE, `${Math.round(money)}원`);
    assert.deepEqual(await free.startFreePlan({ userId: "normal", ownerHash: "normal", planId: "normal", store: counter }), { ok: true });
    assert.deepEqual(await free.startFreePlan({ userId: "one", ownerHash: "one", planId: plans[0]!, store: counter }), { ok: false, reason: "today" });
    assert.ok(ALL >= MINE * 4, "한두 사람이 모두의 몫을 다 쓰지 못한다");
  });

  await rule("② 모두 합친 하루 값 — 계정이 아무리 많아도, 다음 날 다시 찬다 · 돈을 낸 계획서는 멈추지 않는다", async () => {
    const counter = free.memoryFreePlanStore(memoryDailyUsageStore());
    const run = (who: string) => { const meter = free.planMeter({ ownerHash: who, planId: `p-${who}` }, { store: counter }); return meter.run(() => ask()).then((text) => ({ text, refused: meter.refused })); };
    const results = await quiet(() => Promise.all(Array.from({ length: 12 }, async (_, person) => { let last = await run(`o${person}`); for (let index = 0; index < 60 && last.text; index++) last = await run(`o${person}`); return last; })));
    assert.ok(money > ALL / 2 && money <= ALL, `${Math.round(money)}원`);
    assert.ok(results.some((item) => item.refused === "all"));
    // 하루가 다 차면 새 계획서도 더 만들기도 시작하지 않는다 — 시작만 시켜 놓고 못 쓰는 일이 없게
    while ((await counter.spent("plan-work-all", "all", kstDay())) + PLAN_WORK_NEED_KRW.resume <= ALL) await counter.bump("plan-work-all", "all", kstDay(), 1_000_000, 100, null);
    assert.deepEqual(await free.startFreePlan({ userId: "late", ownerHash: "late", planId: "late", store: counter }), { ok: false, reason: "all" });
    assert.deepEqual(await free.startPlanExtra({ userId: "late", ownerHash: "late", store: counter }), { ok: false, reason: "all" });
    // 예전에 산 계획서 — 시작도 되고, 뒤에서 도는 쓰기도 나간다. 그래도 한 사람 몫의 끝은 있다
    assert.deepEqual(await free.startFreePlan({ userId: "paid", ownerHash: "paid", planId: "p-paid", paidBefore: true, store: counter }), { ok: true });
    assert.ok((await quiet(() => run("paid"))).text);
    assert.equal((await quiet(() => run("unpaid"))).refused, "all");
    shift += 86_400_000;
    assert.ok((await quiet(() => run("o0"))).text, "다음 날 다시 쓴다");
  });

  await rule("③ 보통 손님은 걸리지 않는다", () => {
    const most = Math.max(...Object.values(COACH_TYPES).map((type) => blueprint.sectionCountForType(type)));
    assert.ok(most >= 10);
    // 실제 AI 로 잰 값(원) — 2026-12-26 한 편 1,378(동네 값 찾기 447 · 쓰기와 검토 717), 2026-12-25 장마다 쓰던 길 한 장 약 480 · 설계도 약 160
    const worst = 447 + 717 * 2 + 160 * 2 + 480 * (most + 1);
    // 한꺼번에 쓰는 장 넷이 아직 잡고 있는 몫까지
    const section = spend.callCeilingKrw({ model: modelFor("text"), input: ["가".repeat(20_000)], maxOutputTokens: 16_192 }), holding = SECTION_CONCURRENCY * section;
    assert.ok(worst + holding <= MINE, `${worst} + ${holding}원이 드는 날도 한 편은 끝난다`);
    assert.ok(1_378 * PLAN_FREE_DAILY_LIMIT + 4_000 <= MINE, "두 편과 더 만들기");
    assert.ok(1_400 * PLAN_FREE_DAILY_TOTAL + MINE <= ALL, "한 사람이 제 몫을 다 써도 하루 편 수만큼은 나간다");
    // 시작시킨 일은 그 자리에서 멈추지 않는다 — 동네 값 찾기(검색 8번)를 부를 수 있고, 그 뒤 전체 쓰기까지 잡을 수 있다
    const search = spend.callCeilingKrw({ model: modelFor("text"), input: ["가".repeat(3_000)], maxOutputTokens: 6_048, searches: 8 }), whole = spend.callCeilingKrw({ model: modelFor("text"), input: ["가".repeat(12_000)], maxOutputTokens: 28_000 });
    assert.ok(PLAN_WORK_NEED_KRW.start >= search && PLAN_WORK_NEED_KRW.start >= 447 + whole, `${search} · ${447 + whole}`);
    assert.ok(PLAN_WORK_NEED_KRW.resume >= section && PLAN_WORK_NEED_KRW.extra >= section, `${section}`);
  });

  await rule("③ 손님이 가장 많이 쓰는 길(동네 값 찾기 → 전체 쓰기 → 검토)도 셈 안에서 돌고, 시작시킨 만큼만 남아도 끝까지 쓴다", async () => {
    const { emptyCoach } = await import("../lib/plan-builder/coach-job"), { COACH_KEY } = await import("../lib/plan-builder/coach"), { INTAKE_KEY } = await import("../lib/plan-builder/intake-types");
    const { createIntake, applyIntakeAnswer } = await import("../lib/plan-builder/intake-core"), { WHOLE_SYSTEM } = await import("../lib/plan-builder/whole-plan"), { WHOLE_REVIEW_SYSTEM } = await import("../lib/plan-builder/whole-plan-service");
    const coach = emptyCoach(); coach.stage = "startup"; coach.business.stage = "사업 기획";
    const intake = createIntake(coach, "startup", at), planId = "whole", plan = { id: planId, title: "망원동 카페", planType: COACH_TYPES.startup, createdAt: at, updatedAt: at, sections: {}, answers: { [COACH_KEY]: { state: coach }, [INTAKE_KEY]: { state: intake } } as Record<string, unknown> };
    for (const [index, [questionId, value]] of ([["industry", "food_beverage"], ["business", "마포구 망원동 10평 동네 카페"]] as const).entries()) applyIntakeAnswer(plan as never, coach, intake, { action: "answer", revision: coach.revision, requestId: `00000000-0000-4000-8000-00000000000${index}`, questionId, value }, at);
    for (const [key, value] of [["offer", "핸드드립 커피"], ["customer", "동네 주민"], ["price", "4,500원"], ["unitCost", "1,500원"], ["cost", "2,500,000원"], ["budget", "50,000,000원"]]) coach.fields.push({ key, value, basis: "user", quote: value, messageId: "m-test" } as never);
    const sections = blueprint.chaptersForType(plan.planType).flatMap((chapter) => chapter.sections.map((section) => ({ chapterId: chapter.id, sectionId: section.id })));
    for (const item of sections) plan.answers[`${item.chapterId}/${item.sectionId}`] = { note: ["답"] };
    await store.savePlanState(owner, store.normalizeState({ business, activePlanId: planId, plans: [plan] } as never));
    // 2026-12-26 실제 AI 한 편과 비슷한 크기 — 찾기 447원 · 쓰기 506원 · 검토 211원
    const seen: string[] = [], flat = (value: unknown) => JSON.stringify(value);
    answer = (sent) => {
      const system = flat(sent.system), step = system.includes(flat(WHOLE_SYSTEM).slice(1, 80)) ? "쓰기" : system.includes(flat(WHOLE_REVIEW_SYSTEM).slice(1, 80)) ? "검토" : "찾기"; seen.push(step);
      if (step === "찾기") return ok(sent, 2_000, "찾은 값이 없습니다.", { times: 8, read: 45_000 });
      if (step === "검토") return ok(sent, 4_500, JSON.stringify({ edits: [] }));
      return ok(sent, 16_000, sections.map((item) => `@@@ ${item.chapterId}/${item.sectionId}\n## ${item.sectionId}에서 정할 것\n\n이번 주에 확인할 일을 순서대로 적은 본문입니다. 가게 앞에서 직접 세어 봅니다.`).join("\n"));
    };
    process.env.PLAN_LOCAL_FACTS = "1";
    try {
      const counter = free.defaultFreePlanStore(), used = MINE - PLAN_WORK_NEED_KRW.start;
      await counter.bump("plan-work", owner, kstDay(), 1_000_000, used, null);
      assert.deepEqual(await free.startFreePlan({ userId: user, ownerHash: owner, planId }), { ok: true });
      assert.equal((await quiet(() => work("planFacts", { ownerHash: owner, planId }))).status, 200);
      const done = await quiet(() => work("wholePlan", { ownerHash: owner, planId, sections }));
      assert.equal(done.status, 200);
      assert.deepEqual(seen, ["찾기", "쓰기", "검토"]);
      assert.equal(((await done.json()) as { result: { written?: string[] } }).result.written?.length, sections.length, "모든 장을 쓴다");
      const counted = await spent() - used;
      assert.ok(money > 1_000 && counted >= money && counted <= money + seen.length, `센 값 ${counted}원 · 실제 ${money.toFixed(1)}원`);
    } finally { process.env.PLAN_LOCAL_FACTS = "0"; }
  });

  await rule("④ 센 값은 실제 값이다 — 짧게 끝난 호출은 덜 센다", async () => {
    await put("exact"); answer = (sent) => ok(sent, 500);
    const { POST } = await import("../app/api/plan/generate/route");
    for (const stream of [false, true]) {
      const before = await spent(), paid = money;
      await quiet(async () => { const response = await POST(post("/api/plan/generate", { planId: "exact", chapterId: KEY.chapterId, sectionId: stream ? "solution" : KEY.sectionId, planType: OLD, planTitle: "t", answers: { q: "글" }, stream }) as never); await response.text(); });
      if (money === paid) { assert.ok(stream, "AI 를 불렀다"); continue; }
      const counted = await spent() - before, real = money - paid;
      assert.ok(counted >= real && counted <= real + calls, `센 값 ${counted}원 · 실제 ${real.toFixed(1)}원`);
    }
    assert.equal(await spent(), await spent("plan-work-all"));
  });

  await rule("④ 값이 나가지 않은 실패는 0원 — 장애 뒤에 이어 쓴다", async () => {
    const planId = "after-outage";
    await put(planId);
    for (const [status, type] of [[400, "invalid_request_error"], [429, "rate_limit_error"], [500, "api_error"], [529, "overloaded_error"], [401, "authentication_error"]] as const) {
      answer = refuse(status, type);
      await quiet(async () => { for (let index = 0; index < 30; index++) assert.equal((await work("generateSection", { ownerHash: owner, planId, ...KEY })).status, 500); });
    }
    assert.ok(calls >= 150); assert.equal(await spent(), 0);
    answer = ok;
    assert.equal((await quiet(() => work("generateSection", { ownerHash: owner, planId, ...KEY }))).status, 200);
  });

  await rule("④ 답 없이 끊긴 연결 — 바로 끊기면 0원, 한참 쓰다 끊겼으면 잡아 둔 값", async () => {
    await put("lost"); let wait = 0;
    answer = () => { shift += wait; throw new TypeError("fetch failed"); };
    const lose = () => quiet(() => work("generateSection", { ownerHash: owner, planId: "lost", ...KEY }));
    await lose(); assert.ok(calls > 0); assert.equal(await spent(), 0);
    wait = 30_000; await lose(); assert.ok(await spent() > 0, "우리가 값을 모르는 호출을 0원으로 치지 않는다");
  });

  await rule("④ 흘려 받던 글이 끝 표시 없이 끊겨도 받은 만큼만 세지 않는다", async () => {
    answer = (sent) => new Response(`data: ${JSON.stringify({ type: "message_start", message: { model: sent.model, usage: { input_tokens: 10, output_tokens: 1 } } })}\n\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "앞부분" } })}\n\n`, { headers: { "content-type": "text/event-stream" } });
    const { streamText } = await import("../lib/llm/complete"), { streamToolTurn } = await import("../lib/llm/tool-turn");
    const held = spend.callCeilingKrw({ model: config.model, input: [], maxOutputTokens: 4_000 });
    for (const call of [() => streamText(config, { system: "", user: "글", maxOutputTokens: 4_000, allowFallback: false }, () => undefined), () => streamToolTurn(config, { system: "", tools: [], messages: [{ role: "user", content: "글" }], maxOutputTokens: 4_000, kind: "test" })] as Array<() => Promise<unknown>>) {
      const before = await spent(), sent = calls;
      await quiet(() => free.planMeter({ ownerHash: owner, planId: "cut" }).run(call));
      assert.equal(calls, sent + 1); assert.ok(await spent() - before >= held, `${await spent() - before}원 — 잡은 값은 ${held}원 넘게`);
    }
  });

  await rule("④ 끊은 호출은 잡아 둔 값을 센다 — 화면을 닫았다 열며 되풀이해도 끝이 있다", async () => {
    const { POST } = await import("../app/api/plan/generate/route"), planId = "hang-up"; let opened = 0, could = 0;
    await put(planId);
    const kept = globalThis.fetch;
    globalThis.fetch = ((_: unknown, init?: RequestInit) => { const sent = JSON.parse(String(init?.body)) as Sent; opened += 1; could += priced(sent.model, letters(sent), sent.max_tokens); return new Promise((_ok, no) => { const stop = () => no(new DOMException("gone", "AbortError")); if (init?.signal?.aborted) stop(); else init?.signal?.addEventListener("abort", stop); }); }) as typeof fetch;
    try {
      await quiet(async () => {
        for (let index = 0; index < 60; index++) {
          const leave = new AbortController(), request = new Request(post("/api/plan/generate", { planId, ...KEY, planType: OLD, planTitle: "t", answers: { q: "글" }, stream: true }), { signal: leave.signal });
          const response = await POST(request as never); setTimeout(() => leave.abort(), 1); await response.text().catch(() => "");
        }
      });
    } finally { globalThis.fetch = kept; }
    assert.ok(opened > 0 && opened < 60 && could <= MINE, `AI ${opened}번 · 많으면 ${Math.round(could)}원`);
  });

  await rule("⑤ 못 읽으면 부르지 않는다 — 어느 셈이 끊겨도 먼저 잡은 것은 돌려준다", async () => {
    for (const broken of ["plan-work", "plan-work-all"]) for (const how of ["null", "throw"] as const) {
      const base = free.memoryFreePlanStore(memoryDailyUsageStore());
      const flaky: typeof base = { ...base, async bump(kind, ...rest) { if (kind === broken) { if (how === "throw") throw new Error("db"); return null; } return base.bump(kind, ...rest); } };
      const meter = free.planMeter({ ownerHash: "o", planId: "x" }, { store: flaky });
      assert.equal(await quiet(() => meter.run(() => ask())), null);
      assert.equal(meter.refused, "unavailable"); assert.equal(calls, 0);
      assert.equal(await base.spent("plan-work", "o", kstDay()), 0);
    }
  });

  await rule("⑥ 다 쓴 계획서는 다시 맡겨도 작업이 생기지 않고 오늘 몫도 쓰지 않는다", async () => {
    const { POST } = await import("../app/api/plan/queue/route");
    await put("finished", { written: true });
    for (let index = 0; index < 3; index++) {
      const response = await quiet(() => POST(post("/api/plan/queue", { planId: "finished", sections: targets })));
      assert.equal(((await response.json()) as { started: boolean }).started, false);
    }
    assert.deepEqual(created, []);
    assert.equal(await free.defaultFreePlanStore().has("plan-free-doc:finished", user, free.PLAN_STARTED_DAY), false);
    // 못 쓴 항목이 남았으면 그 항목만 맡긴다
    await put("half");
    assert.equal(((await (await quiet(() => POST(post("/api/plan/queue", { planId: "half", sections: [KEY] })))).json()) as { started: boolean }).started, true);
    assert.equal(created.length, 1);
  });

  await rule("⑦ 계획서를 쓰는 AI 는 모두 이 셈 안에서 부른다", () => {
    // AI 회사를 부르는 자리 — 글 AI 는 두 파일뿐이고, 부르기 바로 앞에 값을 잡는다. 나머지는 계획서를 쓰지 않는 일(시장 근거 찾기 · 그림 · 음성)
    const senders = [...files("app"), ...files("lib")].filter((path) => /api\.(?:anthropic|openai)\.com/.test(stripComments(read(path)))).sort();
    assert.deepEqual(senders, ["app/api/brand/logo/route.ts", "lib/artifacts/image.ts", "lib/llm/complete.ts", "lib/llm/tool-turn.ts", "lib/market/openai-research.ts", "lib/openai/session-config.ts"]);
    const complete = stripComments(read("lib/llm/complete.ts")), turnFile = stripComments(read("lib/llm/tool-turn.ts"));
    const sends = [...complete.matchAll(/(?:await|bounded\()\s*(?:completeOnce|streamOnce)\(/g)];
    assert.equal(sends.length, 3);
    for (const match of sends) assert.match(complete.slice(Math.max(0, match.index - 700), match.index), /holdCall\(callSize\(/, "값을 잡지 않고 AI 를 부른다");
    assert.ok(turnFile.indexOf("await holdCall(") > 0 && turnFile.indexOf("await holdCall(") < turnFile.indexOf("await fetch("));
    // 입구 — 작업 서버는 한 곳에서 걸고, 대화를 잇는 일만 뺀다. 새 일은 저절로 셈에 든다
    const background = stripComments(read("lib/plan-builder/section-service.ts"));
    assert.match(background, /UNMETERED = new Set<[^\n(]*>\(\["intake", "completeCoach", "sweepLeadNotifications"\]\)/);
    assert.match(background, /meter \? meter\.run\(\(\) => runServiceOperation\(input, meter\)\)/);
    // 셈에 드는 일은 모두 누구의 어느 계획서인지 들고 온다 — 빠지면 셈 없이 돈다
    const jobs = service.serviceRequestSchema.options.map((option) => ({ name: option.shape.operation.value as string, job: Object.keys(option.shape.job.shape) }));
    assert.ok(jobs.length >= 10);
    for (const { name, job } of jobs) if (name !== "sweepLeadNotifications") assert.ok(job.includes("ownerHash") && job.includes("planId"), `${name}: 계획서 번호가 없다`);
    // 화면에서 바로 부르는 길 — 하나하나 셈 안에서
    const WRITERS = /\b(generateAndSaveSection|generatePlanOutline|findPlanFacts|generateAndSaveWholePlan|generateSection|streamSection|buildSectionOutline|searchLocalFacts|writeWholePlan|buildDeckPlan|generateAndSaveDeck)\(/g, found: string[] = [];
    for (const path of files("app")) {
      if (path === "app/api/dev/synthetic-generate/route.ts") { assert.match(read(path), /if \(!syntheticPreviewEnabled\(\)\) return syntheticPreviewNotFound\(\);/, "미리보기 전용 — 운영에서는 404"); continue; }
      const source = stripComments(read(path));
      for (const match of source.matchAll(WRITERS)) { found.push(path); assert.match(source.slice(Math.max(0, match.index - 40), match.index), /meter\.run\(\(\) =>\s*$/, `${path}: ${match[1]} 를 셈 밖에서 부른다`); }
    }
    assert.deepEqual(found, ["app/api/plan/deck/route.ts", "app/api/plan/generate/route.ts", "app/api/plan/generate/route.ts", "app/api/plan/generate/route.ts"]);
    const kit = stripComments(read("app/api/plan/marketing-kit/route.ts"));
    assert.equal((kit.match(/completeJson\(/g) ?? []).length, 1); assert.match(kit, /await meter\.run\(\(\) => completeJson\(/);
  });

  await rule("⑧ 멈춘 까닭 — '내일 다시', 고장 알림은 가지 않고, 약관에도 있다", async () => {
    const response = free.planLimitResponse("today"), message = free.planLimitMessage("today");
    assert.equal(response.status, 429); assert.equal(((await response.json()) as { code: string }).code, PLAN_LIMIT_CODE);
    assert.match(message, /내일 다시/); assert.doesNotMatch(message, /결제|유료|구매|원\b/);
    // 작업 서버 — 몫이 찬 것은 실패 기록(사장님 알림의 원천)에 남기지 않는다
    const { setLlmUsageListener } = await import("../lib/llm/usage"), noted: string[] = [];
    await put("used"); await free.defaultFreePlanStore().bump("plan-work", owner, kstDay(), 1_000_000, MINE, null);
    setLlmUsageListener((entry) => { noted.push(entry.kind); });
    try { assert.equal((await quiet(() => work("generateSection", { ownerHash: owner, planId: "used", ...KEY }))).status, 429); } finally { setLlmUsageListener(null); }
    assert.deepEqual(noted, []); assert.equal(calls, 0);
    // 시작 단추에서 바로 알려 준다 — 작업을 걸어 놓고 몇 분 뒤 멈추지 않게
    assert.deepEqual(await free.startFreePlan({ userId: user, ownerHash: owner, planId: "used" }), { ok: false, reason: "today" });
    assert.deepEqual(await free.startPlanExtra({ userId: user, ownerHash: owner }), { ok: false, reason: "today" });
    const legal = await import("../lib/platform-legal/domain");
    assert.match(JSON.stringify(legal.createLegalDocument("terms", legal.defaultPlatformLegalSettings)), /하루에 쓸 수 있는 AI 작업의 양에도 한도가 있어/);
  });

  if (failed) { console.log(`\n${failed}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("\nrule-plan-work-end: 계획서를 쓰는 AI 값에는 하루의 끝이 있고, 실제로 든 돈으로 잰다");
}
void main();
