/*
 * 규칙 시험 — 계획서 한 편이 쓰는 AI 값에는 끝이 있다(2026-12-27 독립 검토 2차).
 *
 * 하루 편 수(rule-plan-free)는 '새로 시작하는 편'만 센다. 한 번 시작한 계획서는 그 뒤로 몫을 쓰지 않아서, 같은 항목을 한꺼번에 여러 번 부르거나 ·
 * 다 쓴 계획서를 1분마다 다시 맡기거나 · 쓰는 동안 답을 바꿔 결과를 버리게 하면 AI 를 끝없이 부를 수 있었다. 길마다 막지 않고 값에 끝을 둔다.
 *  ① 어느 길로 몇 번을 불러도 한 편의 AI 값(어림)은 PLAN_WORK_LIMIT_KRW 를 넘지 않는다 — 동시에 · 되풀이해 · 결과가 버려져도
 *  ② 모두 합친 하루 값은 PLAN_WORK_DAILY_TOTAL_KRW 를 넘지 않는다
 *  ③ 보통 한 편은 넉넉히 끝난다 — 처음 쓰기가 두 번 다 실패해 항목마다 다시 써도
 *  ④ 값이 나가지 않은 실패(크레딧 부족 · 요청 많음 · 서버 오류)는 세지 않는다 — 장애가 지나간 뒤 이어 쓸 수 있다. 끊은 호출은 센다(값이 나갔을 수 있다)
 *  ⑤ 못 읽으면 부르지 않는다
 *  ⑥ 다 쓴 계획서는 다시 맡겨도 작업이 생기지 않고 오늘 몫도 쓰지 않는다
 *  ⑦ 계획서를 쓰는 AI 호출은 모두 이 셈 안에서 부른다 — 새 호출은 여기서 걸린다
 *  ⑧ 다 쓴 까닭이 손님 말로 나가고 약관에도 있다
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import Module from "node:module";
import { join } from "node:path";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const stripComments = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[\s;{}(),])\/\/[^\n]*/g, "$1");
const files = (dir: string): string[] => readdirSync(join(root, dir)).flatMap((name) => { const path = join(dir, name); return statSync(join(root, path)).isDirectory() ? files(path) : /\.tsx?$/.test(path) ? [path] : []; });

Object.assign(process.env, { PERSISTENCE_MODE: "demo-memory", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", ANTHROPIC_API_KEY: "test-key", OPENAI_API_KEY: "" });

/* 로그인 · 작업 서버만 가짜 — 길(route)과 쓰는 함수는 진짜 그대로 돈다 */
const OWNER = `work-end-${Date.now()}`, created: string[] = [];
/** 규칙마다 다른 계정 — 하루 편 수(rule-plan-free)에 먼저 걸리지 않게 */
let user = "user-0";
const internals = Module as unknown as { _load(name: string, ...rest: unknown[]): unknown };
const load = internals._load;
internals._load = function (name: string, ...rest: unknown[]) {
  if (name === "server-only") return {};
  if (name === "@opennextjs/cloudflare") return { getCloudflareContext: async () => ({ env: { PLAN_SECTIONS_WORKFLOW: { create: async ({ id }: { id: string }) => { created.push(id); return { id }; }, get: async (id: string) => ({ id }) } } }) };
  if (/\/lib\/api-auth$/.test(name)) return { ...(load.call(this, name, ...rest) as object), requireGuestIdentity: async () => ({ hash: OWNER, userId: user, email: null }) };
  if (/\/lib\/plan-builder\/access$/.test(name)) return { ...(load.call(this, name, ...rest) as object), resolvePlanAccess: async () => ({ authenticated: true, paid: true, paidBefore: false, userId: user }) };
  return load.call(this, name, ...rest);
};

/* 가짜 AI — 부른 횟수를 센다 */
let calls = 0, answer: () => Response | Promise<Response> = () => ok(), during: () => Promise<void> = async () => {};
const TEXT = `## 우리가 푸는 문제\n\n${"출근길 손님이 줄을 서지 않고 커피를 받아 갑니다. ".repeat(12)}`;
const ok = () => Response.json({ content: [{ type: "text", text: TEXT }], stop_reason: "end_turn", usage: { input_tokens: 900, output_tokens: 400 } });
const refuse = (status: number, type: string) => () => Response.json({ type: "error", error: { type, message: "no" } }, { status });
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  assert.equal(url.hostname, "api.anthropic.com", `바깥으로 나가지 않는다: ${url.hostname}`);
  calls += 1; await during(); return answer();
}) as typeof fetch;
/** 값이 나간 AI 호출 하나가 있었다고 적는다(실제 호출이 끝날 때 남는 기록과 같은 함수) */
const charged = async () => (await import("../lib/llm/usage")).recordLlmUsage("generate", "anthropic", true, { inputTokens: 1, outputTokens: 1 });
const quiet = async <T,>(run: () => Promise<T>): Promise<T> => { const kept = { log: console.log, info: console.info, warn: console.warn, error: console.error }; console.log = console.info = console.warn = console.error = () => {}; try { return await run(); } finally { Object.assign(console, kept); } };

let failed = 0;
async function rule(name: string, run: () => Promise<void> | void) {
  calls = 0; user = `user-${name}`; answer = ok; during = async () => {}; created.length = 0;
  try { await run(); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}

async function main() {
  const price = await import("../lib/payments/domain"), store = await import("../lib/plan-builder/plan-server-store");
  const service = await import("../lib/plan-builder/section-service"), blueprint = await import("../lib/plan-builder/blueprint"), free = await import("../lib/plan-builder/free-plan");
  const { memoryDailyUsageStore } = await import("../lib/daily-usage"), { COACH_TYPES } = await import("../lib/plan-builder/coach");
  const { PLAN_WORK_KRW, PLAN_WORK_LIMIT_KRW, PLAN_WORK_DAILY_TOTAL_KRW, PLAN_FREE_DAILY_TOTAL } = price;
  const OLD = "창업 초기 · 사업계획서", KEY = { chapterId: "overview", sectionId: "problem" }, at = "2026-12-01T00:00:00.000Z";
  const targets = blueprint.PLAN_BLUEPRINT.flatMap((chapter) => chapter.sections.map((section) => ({ chapterId: chapter.id, sectionId: section.id })));
  const business = { name: "새벽커피", description: "", role: "", industry: "", region: "", stage: "" };
  const put = async (id: string, written = false) => {
    const state = await store.loadPlanState(OWNER);
    const sections = written ? Object.fromEntries(targets.map((item) => [`${item.chapterId}/${item.sectionId}`, { markdown: "이미 쓴 글", html: "<p>이미 쓴 글</p>", generatedAt: at }])) : {};
    const plan = { id, title: "새벽커피", planType: OLD, createdAt: at, updatedAt: new Date().toISOString(), sections, answers: { "overview/problem": { problems: ["출근길 커피"], solutions: ["역 앞 매장"] } } };
    await store.savePlanState(OWNER, store.normalizeState({ business, activePlanId: id, plans: [...state.plans.filter((item) => item.id !== id), plan] }));
  };
  /** 이 일을 한 편이 가장 많이 할 수 있는 번 수 */
  const most = (krw: number) => Math.floor(PLAN_WORK_LIMIT_KRW / krw);
  const post = (path: string, body: unknown, ip: number) => new Request(`https://x.invalid${path}`, { method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": `10.0.${ip >> 8}.${ip & 255}` }, body: JSON.stringify(body) });

  await rule("① 같은 항목을 한꺼번에 여러 번(generate) — 부른 만큼 세고, 끝에서 멈춘다", async () => {
    const { POST } = await import("../app/api/plan/generate/route"), planId = "same-section";
    await put(planId);
    const many = most(PLAN_WORK_KRW.oldSection) + 40, body = { planId, ...KEY, planType: OLD, planTitle: "t", answers: { q: "글" } };
    const answers = await quiet(() => Promise.all(Array.from({ length: many }, (_, index) => POST(post("/api/plan/generate", body, index) as never))));
    assert.ok(calls > 0 && calls <= most(PLAN_WORK_KRW.oldSection), `AI ${calls}번 — 많아야 ${most(PLAN_WORK_KRW.oldSection)}번`);
    const stopped = answers.filter((item) => item.status !== 200);
    assert.ok(stopped.length >= 40);
    const said = await stopped[0]!.json() as { code?: string; message?: string };
    assert.equal(said.code, "plan_work_used"); assert.equal(said.message, free.planLimitMessage("work"));
    // 흘려 주는 길도 같은 셈 — 이미 다 쓴 계획서는 글을 흘리기 앞에서 멈춘다
    const before = calls, stream = await quiet(() => POST(post("/api/plan/generate", { ...body, stream: true }, 999) as never));
    assert.notEqual(stream.status, 200); assert.equal(calls, before);
  });

  await rule("① 쓰는 동안 답이 바뀌어 결과가 버려져도(항목 서비스) — 되풀이에 끝이 있다", async () => {
    const planId = "thrown-away"; let flip = 0;
    await put(planId);
    during = async () => {
      const state = await store.loadPlanState(OWNER), plan = state.plans.find((item) => item.id === planId)!;
      plan.planType = `${OLD} ${flip++}`; plan.updatedAt = new Date(Date.now() + flip).toISOString();
      await store.savePlanState(OWNER, state);
    };
    let thrown = 0;
    await quiet(async () => { for (let index = 0; index < most(PLAN_WORK_KRW.oldSection) + 30; index++) await service.generateAndSaveSection({ ownerHash: OWNER, planId, ...KEY }).catch(() => { thrown += 1; }); });
    assert.ok(calls > 0 && calls <= most(PLAN_WORK_KRW.oldSection), `AI ${calls}번`);
    assert.ok(thrown >= 30);
  });

  await rule("① 설계도만 되풀이해 불러도 끝이 있다", async () => {
    const planId = "outline-loop";
    await put(planId);
    await quiet(async () => { for (let index = 0; index < most(PLAN_WORK_KRW.outline) + 30; index++) await service.generatePlanOutline({ ownerHash: OWNER, planId, sections: targets.slice(0, 5) }).catch(() => undefined); });
    // 설계도 한 번 = AI 많아야 두 번(형식이 틀리면 한 번 더)
    assert.ok(calls > 0 && calls <= most(PLAN_WORK_KRW.outline) * 2, `AI ${calls}번`);
  });

  await rule("② 모두 합친 하루 값 — 계정 · 계획서가 아무리 많아도, 다음 날 다시 찬다", async () => {
    const counter = free.memoryFreePlanStore(memoryDailyUsageStore()), day = Date.parse("2027-01-10T03:00:00Z"); let spent = 0;
    const take = (index: number, now = day) => free.withPlanWork({ ownerHash: `o${index}`, planId: `p${index}` }, "whole", async () => { spent += PLAN_WORK_KRW.whole; await charged(); return true; }, { store: counter, now }).catch((error: unknown) => (error as { reason?: string }).reason);
    const out = await Promise.all(Array.from({ length: Math.ceil(PLAN_WORK_DAILY_TOTAL_KRW / PLAN_WORK_KRW.whole) + 20 }, (_, index) => take(index)));
    assert.ok(spent > 0 && spent <= PLAN_WORK_DAILY_TOTAL_KRW, `${spent}원`);
    assert.ok(out.filter((item) => item === "all").length >= 20);
    // 하루가 다 차면 새 계획서도 시작하지 않고 '내일 다시' — 시작만 시켜 놓고 못 쓰는 일이 없게
    assert.deepEqual(await free.startFreePlan({ userId: "late", ownerHash: "late", planId: "late", store: counter, now: day }), { ok: false, reason: "all" });
    assert.equal(await take(9_999, day + 86_400_000), true);
    // 못 받은 계획서의 몫은 돌아왔다
    assert.equal(await counter.spent("plan-work:p9998", "o9998", free.PLAN_STARTED_DAY), 0);
  });

  await rule("③ 보통 한 편은 넉넉히 끝난다 — 전체 쓰기가 두 번 다 실패해 항목마다 써도 · 하루 전체 편 수도", () => {
    const most_ = Math.max(...Object.values(COACH_TYPES).map((type) => blueprint.sectionCountForType(type)));
    assert.ok(most_ >= 10);
    const worst = PLAN_WORK_KRW.facts + PLAN_WORK_KRW.whole * 2 + PLAN_WORK_KRW.outline * 2 + PLAN_WORK_KRW.section * (most_ + 2);
    assert.ok(worst <= PLAN_WORK_LIMIT_KRW, `${worst}원이 드는 날도 끝난다`);
    assert.ok(PLAN_WORK_KRW.oldSection * 25 + PLAN_WORK_KRW.outline <= PLAN_WORK_LIMIT_KRW, "예전 종류(25항목)도 끝난다");
    assert.ok((PLAN_WORK_KRW.facts + PLAN_WORK_KRW.whole) * PLAN_FREE_DAILY_TOTAL <= PLAN_WORK_DAILY_TOTAL_KRW, "하루 편 수만큼은 하루 값 안에서 쓴다");
  });

  await rule("④ 값이 나가지 않은 실패는 세지 않는다 — 장애 뒤에 이어 쓴다", async () => {
    const planId = "after-outage";
    await put(planId);
    for (const [status, type] of [[400, "invalid_request_error"], [429, "rate_limit_error"], [500, "api_error"], [529, "overloaded_error"], [401, "authentication_error"]] as const) {
      answer = refuse(status, type);
      await quiet(async () => { for (let index = 0; index < most(PLAN_WORK_KRW.oldSection) + 5; index++) await service.generateAndSaveSection({ ownerHash: OWNER, planId, ...KEY }).catch(() => undefined); });
    }
    answer = ok;
    assert.deepEqual(await quiet(() => service.generateAndSaveSection({ ownerHash: OWNER, planId, ...KEY })), { ok: true });
  });

  await rule("④ 끊은 호출은 센다 — 화면을 닫았다 열며 되풀이해도 끝이 있다", async () => {
    const { POST } = await import("../app/api/plan/generate/route"), planId = "hang-up"; let opened = 0;
    await put(planId);
    const kept = globalThis.fetch;
    globalThis.fetch = ((_: unknown, init?: RequestInit) => { opened += 1; return new Promise((_ok, no) => { const stop = () => no(new DOMException("gone", "AbortError")); if (init?.signal?.aborted) stop(); else init?.signal?.addEventListener("abort", stop); }); }) as typeof fetch;
    try {
      await quiet(async () => {
        for (let index = 0; index < most(PLAN_WORK_KRW.oldSection) + 20; index++) {
          const leave = new AbortController(), request = new Request(post("/api/plan/generate", { planId, ...KEY, planType: OLD, planTitle: "t", answers: { q: "글" }, stream: true }, 2_000 + index), { signal: leave.signal });
          const response = await POST(request as never); setTimeout(() => leave.abort(), 1); await response.text().catch(() => "");
        }
      });
    } finally { globalThis.fetch = kept; }
    assert.ok(opened > 0 && opened <= most(PLAN_WORK_KRW.oldSection), `AI ${opened}번`);
  });

  await rule("⑤ 못 읽으면 부르지 않는다 — 어느 셈이 끊겨도 먼저 잡은 것은 돌려준다", async () => {
    for (const broken of ["plan-work:x", "plan-work-all"]) for (const how of ["null", "throw"] as const) {
      const base = free.memoryFreePlanStore(memoryDailyUsageStore());
      const flaky: typeof base = { ...base, async bump(kind, ...rest) { if (kind === broken) { if (how === "throw") throw new Error("db"); return null; } return base.bump(kind, ...rest); } };
      let ran = false;
      await assert.rejects(free.withPlanWork({ ownerHash: "o", planId: "x" }, "section", async () => { ran = true; }, { store: flaky }), (error: unknown) => (error as { reason?: string }).reason === "unavailable");
      assert.equal(ran, false);
      assert.equal(await base.spent("plan-work:x", "o", free.PLAN_STARTED_DAY), 0);
    }
  });

  await rule("⑥ 다 쓴 계획서는 다시 맡겨도 작업이 생기지 않고 오늘 몫도 쓰지 않는다", async () => {
    const { POST } = await import("../app/api/plan/queue/route");
    await put("finished", true);
    for (let index = 0; index < 3; index++) {
      const response = await quiet(() => POST(post("/api/plan/queue", { planId: "finished", sections: targets }, 3_000 + index)));
      assert.equal(((await response.json()) as { started: boolean }).started, false);
    }
    assert.deepEqual(created, []);
    assert.equal(await free.defaultFreePlanStore().has("plan-free-doc:finished", user, free.PLAN_STARTED_DAY), false);
    // 못 쓴 항목이 남았으면 그 항목만 맡긴다
    await put("half");
    assert.equal(((await (await quiet(() => POST(post("/api/plan/queue", { planId: "half", sections: [KEY] }, 3_100)))).json()) as { started: boolean }).started, true);
    assert.equal(created.length, 1);
  });

  await rule("⑦ 계획서를 쓰는 AI 호출은 모두 이 셈 안에서 부른다", () => {
    const WRITERS = /\b(generateSection|streamSection|buildSectionOutline|searchLocalFacts|writeWholePlan)\(/g, found: string[] = [];
    for (const path of [...files("app"), ...files("lib")]) {
      const source = stripComments(read(path));
      for (const match of source.matchAll(WRITERS)) {
        if (/function\s+$/.test(source.slice(0, match.index))) continue;
        found.push(path);
        assert.match(source.slice(Math.max(0, match.index! - 160), match.index), /(?:withPlanWork\([^;]*|work\.run\()\(\) =>\s*$/, `${path}: ${match[1]} 를 셈 밖에서 부른다`);
      }
    }
    assert.deepEqual([...new Set(found)].sort(), ["app/api/plan/generate/route.ts", "lib/plan-builder/section-service.ts", "lib/plan-builder/whole-plan-service.ts"]);
    assert.equal(found.length, 6);
  });

  await rule("⑧ 다 쓴 까닭 — 손님 말 · 다시 시도로 가리지 않고 · 약관에도 있다", async () => {
    const response = free.planLimitResponse("work"), message = free.planLimitMessage("work");
    assert.equal(response.status, 422, "409 는 화면이 '다른 곳에서 바뀜'으로 읽어 잠근다");
    assert.match(message, /새 사업/); assert.doesNotMatch(message, /내일|결제|유료|구매|원\b/);
    // 다 쓴 계획서는 시작 단추에서 바로 알려 준다 — 작업을 걸어 놓고 몇 분 뒤 실패하지 않게
    const counter = free.memoryFreePlanStore(memoryDailyUsageStore());
    for (let index = 0; index < most(PLAN_WORK_KRW.section); index++) await free.withPlanWork({ ownerHash: "o", planId: "used" }, "section", async () => { await charged(); }, { store: counter });
    assert.deepEqual(await free.startFreePlan({ userId: "u", ownerHash: "o", planId: "used", store: counter }), { ok: false, reason: "work" });
    assert.deepEqual(await free.startFreePlan({ userId: "u", ownerHash: "o", planId: "used", paidBefore: true, store: counter }), { ok: false, reason: "work" });
    for (const path of ["app/api/plan/chat/route.ts", "app/api/plan/generate/route.ts", "app/api/plan/queue/route.ts"]) assert.match(stripComments(read(path)), /startFreePlan\(\{[^}]*ownerHash/, `${path}: 남은 값을 보고 시작한다`);
    const legal = await import("../lib/platform-legal/domain");
    assert.match(JSON.stringify(legal.createLegalDocument("terms", legal.defaultPlatformLegalSettings)), /한 편을 쓰는 데 쓰는 AI 작업에도 한도가 있어/);
  });

  if (failed) { console.log(`\n${failed}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("\nrule-plan-work-end: 계획서 한 편 · 하루 전체가 쓰는 AI 값에 끝이 있다");
}
void main();
