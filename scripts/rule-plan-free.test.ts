/*
 * 규칙 시험 — 사업계획서는 누구에게나 무료다(2026-12-27 사장님: "계획서 자체가 무료로 나오는 게 맞겠네, 100명 한정이 아니라").
 *
 * 무료라는 약속과 AI 값에 끝이 있다는 약속을 같이 지킨다. 돈(한 편 약 1,400원)이 걸려 있어 동시에 눌러도, 중간에 끊겨도, DB 를 못 읽어도 지켜져야 한다.
 *  ① 한 계정이 사업 여러 개로 동시에 눌러도 하루 PLAN_FREE_DAILY_LIMIT 편 — 다음 날 다시 채워진다
 *  ② 여러 사람이 동시에 눌러도 하루 꼭 PLAN_FREE_DAILY_TOTAL 편 — 못 받은 사람의 자리는 돌려준다
 *  ③ 한 편은 한 번만 센다 — 두 번 누르기 · 이어 쓰기 · 다음 날 이어 쓰기는 몫을 더 쓰지 않는다
 *  ④ 지우고 새로 만들어도 오늘 몫은 돌아오지 않는다(문서가 아니라 날짜로 센다) — 지운 번호를 되살려도 몫 없이 다시 쓰지 못한다
 *  ⑤ 못 읽으면 시작하지 않는다 · 어느 걸음에서 끊겨도 정한 편수를 넘지 않는다
 *  ⑥ 예전에 산 계획서는 몫과 상관없이 쓴다
 *  ⑦ 더 만드는 AI 일(홍보 키트 · 발표자료 · 제안서 · 문서 맞추기)도 하루 몫이 있다
 *  ⑧ AI 로 쓰는 서버 길은 모두 이 셈을 지난다 — 새 길이 생기면 표에 이름을 적어야 통과한다
 *  ⑨ 살 수 없다 — 웹 · 앱 어디서도 계획서 주문이 만들어지지 않는다. 결제 화면으로 가는 링크는 파는 상품 이름을 단다
 *  ⑩ 손님이 읽는 글 어디에도 계획서를 결제 · 유료 · 값과 잇는 문장이 없다(예전 주문 이야기만 예외)
 *  ⑪ 편수는 가격표 한 곳(lib/payments/domain.ts)에서만 — 화면 · 약관 · 도움말에 숫자를 글자로 적지 않는다
 *  ⑫ 몫이 찬 까닭이 화면까지 간다 — 작업실 · 대화 카드 어디서도 '실패'로 가리지 않는다
 *  ⑬ 손님을 막는 한도는 약관에도 있다(한 사람 몫 · 하루 전체 몫) · 내려받기는 요청 제한을 지난다
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { memoryDailyUsageStore, type DailyUsageKind, type DailyUsageStore } from "../lib/daily-usage";
import { PACKAGE_AMOUNT, PLAN_EXTRA_DAILY_LIMIT, PLAN_EXTRA_DAILY_TOTAL, PLAN_FREE_DAILY_LIMIT, PLAN_FREE_DAILY_TOTAL, PLAN_LIMIT_CODE } from "../lib/payments/domain";
import { memoryFreePlanStore, planLimitMessage, planLimitResponse, retireFreePlan, startFreePlan as start, startPlanExtra, supabaseFreePlanStore, type FreePlanStore } from "../lib/plan-builder/free-plan";

const root = process.cwd();
const read = (path: string) => readFileSync(join(root, path), "utf8");
const stripComments = (source: string) => source.replace(/\{\/\*[\s\S]*?\*\/\}/g, " ").replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[\s;{}(),])\/\/[^\n]*/g, "$1");
/** 자리가 없을 때 다시 보는 기다림만 짧게(제품 기본 0.15 · 0.35초) — 셈은 그대로 */
const startFreePlan = (input: Omit<Parameters<typeof start>[0], "ownerHash">) => start({ recheckMs: [5, 20], ownerHash: `hash-${input.userId}`, ...input });
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const DAY = Date.parse("2027-01-10T03:00:00Z"), NEXT = DAY + 86_400_000;

/** 실제 DB 처럼 부를 때마다 다른 요청이 끼어드는 저장소 — 한 번의 올리기만 한 문장이다 */
function slowStore(): FreePlanStore & { used(kind: string): number } {
  const base = memoryFreePlanStore(memoryDailyUsageStore()), counts = new Map<string, number>();
  const move = (kind: string, by: number) => counts.set(kind, (counts.get(kind) ?? 0) + by);
  return {
    used: (kind) => counts.get(kind) ?? 0,
    async has(...args) { await tick(); const out = await base.has(...args); await tick(); return out; },
    async spent(...args) { await tick(); return base.spent(...args); },
    async bump(...args) { await tick(); const out = await base.bump(...args); if (out !== null && out > 0) move(args[0], 1); await tick(); return out; },
    async release(...args) { await tick(); await base.release(...args); move(args[0], -1); await tick(); },
  };
}

function files(dir: string, keep: (path: string) => boolean): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const path = join(dir, name);
    return statSync(join(root, path)).isDirectory() ? files(path, keep) : keep(path) ? [relative(root, join(root, path))] : [];
  });
}

let failed = 0;
async function rule(name: string, run: () => Promise<void> | void) {
  try { await run(); console.log(`ok   ${name}`); } catch (error) { failed += 1; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}

async function main() {
  await rule("① 한 계정이 사업 스무 개로 동시에 눌러도 하루 몫만 — 다음 날 다시 채워진다", async () => {
    assert.ok(Number.isInteger(PLAN_FREE_DAILY_LIMIT) && PLAN_FREE_DAILY_LIMIT > 0 && PLAN_FREE_DAILY_LIMIT <= PLAN_FREE_DAILY_TOTAL);
    const store = slowStore();
    const results = await Promise.all(Array.from({ length: 20 }, (_, index) => startFreePlan({ userId: "u1", planId: `plan_${index}`, store, now: DAY })));
    assert.equal(results.filter((item) => item.ok).length, PLAN_FREE_DAILY_LIMIT);
    assert.ok(results.filter((item) => !item.ok).every((item) => !item.ok && item.reason === "mine"));
    assert.equal(store.used("plan-free-all"), PLAN_FREE_DAILY_LIMIT, "모두 합친 수도 나간 만큼만");
    assert.deepEqual(await startFreePlan({ userId: "u1", planId: "plan_new", store, now: DAY }), { ok: false, reason: "mine" });
    assert.deepEqual(await startFreePlan({ userId: "u1", planId: "plan_new", store, now: NEXT }), { ok: true }, "다음 날에는 다시 된다");
  });

  await rule("② 하루 전체 몫을 넘는 사람이 동시에 눌러도 꼭 그만큼 — 못 받은 사람의 자리는 돌려준다", async () => {
    const store = slowStore(), people = PLAN_FREE_DAILY_TOTAL + 23;
    const results = await Promise.all(Array.from({ length: people }, (_, index) => startFreePlan({ userId: `p${index}`, planId: `plan_${index}`, store, now: DAY })));
    assert.equal(results.filter((item) => item.ok).length, PLAN_FREE_DAILY_TOTAL);
    assert.ok(results.filter((item) => !item.ok).every((item) => !item.ok && item.reason === "all"));
    assert.equal(store.used("plan-free-all"), PLAN_FREE_DAILY_TOTAL);
    assert.equal(store.used("plan-free"), PLAN_FREE_DAILY_TOTAL, "못 받은 계정의 몫은 돌아왔다");
    const loser = results.findIndex((item) => !item.ok);
    for (let index = 0; index < PLAN_FREE_DAILY_LIMIT; index++) assert.deepEqual(await startFreePlan({ userId: `p${loser}`, planId: `again_${index}`, store, now: NEXT }), { ok: true });
  });

  await rule("③ 한 편은 한 번만 센다 — 동시에 여러 번 · 이어 쓰기 · 다음 날 이어 쓰기", async () => {
    const store = slowStore();
    const results = await Promise.all(Array.from({ length: 6 }, () => startFreePlan({ userId: "u3", planId: "plan_a", store, now: DAY })));
    assert.ok(results.every((item) => item.ok), "항목마다 따로 온 같은 계획서의 요청이 '다 썼다'로 막히지 않는다");
    assert.equal(store.used("plan-free"), 1, "겹친 요청의 몫은 돌려준다");
    assert.equal(store.used("plan-free-all"), 1);
    for (const now of [DAY, DAY, NEXT]) assert.deepEqual(await startFreePlan({ userId: "u3", planId: "plan_a", store, now }), { ok: true });
    assert.equal(store.used("plan-free"), 1);
    // 오늘 몫을 다 쓴 뒤에도 이미 시작한 계획서는 이어 쓴다
    for (let index = 0; index < PLAN_FREE_DAILY_LIMIT; index++) await startFreePlan({ userId: "u3", planId: `fill_${index}`, store, now: DAY });
    assert.deepEqual(await startFreePlan({ userId: "u3", planId: "plan_b", store, now: DAY }), { ok: false, reason: "mine" });
    assert.deepEqual(await startFreePlan({ userId: "u3", planId: "plan_a", store, now: DAY }), { ok: true });
    // 마지막 남은 한 편을 거의 동시에 두 번 눌러도, 먼저 시작된 계획서면 '다 썼다'고 하지 않는다
    const last = slowStore();
    for (let index = 1; index < PLAN_FREE_DAILY_LIMIT; index++) await startFreePlan({ userId: "u4", planId: `fill_${index}`, store: last, now: DAY });
    const first = startFreePlan({ userId: "u4", planId: "last", store: last, now: DAY });
    await tick();
    const both = await Promise.all([first, startFreePlan({ userId: "u4", planId: "last", store: last, now: DAY })]);
    assert.deepEqual(both, [{ ok: true }, { ok: true }]);
    assert.equal(last.used("plan-free"), PLAN_FREE_DAILY_LIMIT);
    // 남의 계획서 번호를 들고 와도 내 것으로 시작된 것이 아니다 — 표시는 계정마다
    assert.deepEqual(await startFreePlan({ userId: "stranger", planId: "plan_a", store, now: DAY }), { ok: true });
    assert.equal(store.used("plan-free"), PLAN_FREE_DAILY_LIMIT + 1, "다른 계정은 자기 몫을 쓴다");
  });

  await rule("④ 지우고 새로 만들어도 오늘 몫은 돌아오지 않는다", async () => {
    process.env.PERSISTENCE_MODE = "demo-memory";
    const saved = await import("../lib/plan-builder/plan-server-store");
    const store = slowStore(), owner = `owner-${Date.now()}`, at = new Date().toISOString();
    const business = { name: "동네 빵집", description: "", role: "", industry: "", region: "", stage: "" };
    let started = 0;
    for (let index = 0; index < PLAN_FREE_DAILY_LIMIT + 3; index++) {
      const id = `round-${index}`;
      await saved.savePlanState(owner, { business, plans: [{ id, title: id, planType: "창업 초기 · 사업계획서", createdAt: at, updatedAt: at, answers: {}, sections: { "overview/summary": { markdown: "본문", html: "<p>본문</p>", generatedAt: at } } }], activePlanId: id });
      if ((await startFreePlan({ userId: "u5", planId: id, store, now: DAY })).ok) started += 1;
      await saved.deletePlanById(owner, id);
    }
    assert.equal(started, PLAN_FREE_DAILY_LIMIT);
  });

  await rule("④-2 지운 번호를 되살려도 몫 없이 다시 쓰지 못한다 — 지운 목록을 가득 채워 밀어내도", async () => {
    process.env.PERSISTENCE_MODE = "demo-memory";
    const saved = await import("../lib/plan-builder/plan-server-store");
    const store = slowStore(), owner = `revive-${Date.now()}`, at = new Date().toISOString(), userId = "u5b";
    const business = { name: "동네 빵집", description: "", role: "", industry: "", region: "", stage: "" };
    const put = (id: string) => saved.savePlanState(owner, { business, plans: [{ id, title: id, planType: "창업 초기 · 사업계획서", createdAt: at, updatedAt: at, answers: {}, sections: {} }], activePlanId: id });
    const drop = (id: string) => saved.deletePlanById(owner, id, () => retireFreePlan({ userId, planId: id, store }));
    const there = async (id: string) => (await saved.loadRawPlanState(owner)).plans.some((plan) => plan.id === id);
    await put("again");
    assert.deepEqual(await startFreePlan({ userId, planId: "again", store, now: DAY }), { ok: true });
    await drop("again");
    for (let index = 0; index < 220; index++) await drop(`none-${index}`);
    await put("again");
    assert.equal(await there("again"), true, "시험 전제: 지운 목록에서 밀려난 번호는 다시 만들어진다");
    for (const now of [DAY, NEXT]) assert.deepEqual(await startFreePlan({ userId, planId: "again", store, now }), { ok: false, reason: "gone" });
    assert.equal(store.used("plan-free"), 1, "막힌 시작은 몫도 쓰지 않는다");
    assert.equal(store.used("plan-free-gone:none-0"), 0, "없는 번호를 지우면 표시도 남기지 않는다");
    // 지우기와 쓰기 시작이 겹쳐도 — 되살린 뒤에는 시작되지 않는다
    await put("race");
    await Promise.all([startFreePlan({ userId, planId: "race", store, now: NEXT }), drop("race")]);
    assert.deepEqual(await startFreePlan({ userId, planId: "race", store, now: NEXT }), { ok: false, reason: "gone" });
    // 표시하지 못하면 지우지 않는다(화면이 다시 지운다)
    await put("keep");
    const broken: FreePlanStore = { ...store, async bump() { return null; } };
    await assert.rejects(saved.deletePlanById(owner, "keep", () => retireFreePlan({ userId, planId: "keep", store: broken })));
    assert.equal(await there("keep"), true);
    // 다른 계정의 같은 번호는 상관없다
    assert.deepEqual(await startFreePlan({ userId: "someone", planId: "again", store, now: DAY }), { ok: true });
    // 사업을 지우는 길은 모두 이 표시를 남긴다
    const callers = files("app", (path) => /\.tsx?$/.test(path)).concat(files("lib", (path) => /\.tsx?$/.test(path))).filter((path) => path !== "lib/plan-builder/plan-server-store.ts" && /deletePlanById\(/.test(stripComments(read(path))));
    assert.ok(callers.length > 0);
    for (const path of callers) for (const call of stripComments(read(path)).matchAll(/deletePlanById\(([^\n]*)/g)) assert.match(call[1]!, /retireFreePlan\(/, `${path}: 지우기 앞에 표시를 남긴다`);
    const store_ = stripComments(read("lib/plan-builder/plan-server-store.ts"));
    const body = store_.slice(store_.indexOf("export async function deletePlanById("), store_.indexOf("export async function saveSupportProfile("));
    assert.equal(body.match(/await beforeRemove\?\.\(\)/g)?.length, 3, "지우기 길 셋(계정 연결 · 데모 · 예전 저장) 모두 저장 앞에서 부른다");
    const gone = planLimitResponse("gone"); assert.equal(gone.status, 410); assert.doesNotMatch(planLimitMessage("gone"), /결제|유료|구매/);
  });

  await rule("⑤ 못 읽으면 시작하지 않는다 · 어느 걸음에서 끊겨도 정한 편수를 넘지 않는다", async () => {
    const steps: Array<string | "has" | "spent"> = ["has", "spent", "plan-free", "plan-free-all", "plan-free-doc:x"];
    for (const step of steps) for (const how of ["null", "throw"] as const) {
      const base = slowStore();
      let broken = true;
      const flaky: FreePlanStore = {
        async has(...args) { if (broken && step === "has") throw new Error("db"); return base.has(...args); },
        async spent(...args) { if (broken && step === "spent") throw new Error("db"); return base.spent(...args); },
        async bump(kind: DailyUsageKind, ...rest) { if (broken && kind === step) { if (how === "throw") throw new Error("db"); return null; } return base.bump(kind, ...rest); },
        release: (...args) => base.release(...args),
      };
      const label = `${step} · ${how}`;
      assert.deepEqual(await startFreePlan({ userId: "u6", planId: "x", store: flaky, now: DAY }), { ok: false, reason: "unavailable" }, label);
      assert.equal(base.used("plan-free"), 0, `${label}: 잡은 몫을 돌려준다`);
      assert.equal(base.used("plan-free-all"), 0, `${label}: 전체 몫도 돌려준다`);
      broken = false;
      let started = 0;
      for (let index = 0; index < PLAN_FREE_DAILY_LIMIT + 4; index++) if ((await startFreePlan({ userId: "u6", planId: `y${index}`, store: flaky, now: DAY })).ok) started += 1;
      assert.equal(started, PLAN_FREE_DAILY_LIMIT, `${label}: 고쳐진 뒤 꼭 하루 몫`);
    }
    // 돌려주기까지 실패해도 넘치지 않는다(덜 나갈 뿐)
    const base = slowStore();
    const noRelease: FreePlanStore = { has: base.has, spent: base.spent, bump: base.bump, async release() { throw new Error("db"); } };
    const results = await Promise.all(Array.from({ length: PLAN_FREE_DAILY_TOTAL + 10 }, (_, index) => startFreePlan({ userId: `r${index}`, planId: `r${index}`, store: noRelease, now: DAY })));
    assert.equal(results.filter((item) => item.ok).length, PLAN_FREE_DAILY_TOTAL);
    // DB 답이 오류면 '없음'이 아니라 실패로 읽는다
    const query = { select: () => query, eq: () => query, then: (done: (value: unknown) => unknown) => Promise.resolve({ data: null, error: { code: "57014" } }).then(done) } as never;
    const client = { from: () => query, rpc: async () => ({ data: 1, error: null }) } as unknown as Parameters<typeof supabaseFreePlanStore>[0];
    assert.deepEqual(await startFreePlan({ userId: "u7", planId: "x", store: supabaseFreePlanStore(client), now: DAY }), { ok: false, reason: "unavailable" });
    assert.deepEqual(await startFreePlan({ userId: "", planId: "x", store: slowStore(), now: DAY }), { ok: false, reason: "unavailable" }, "누구인지 모르면 시작하지 않는다");
  });

  await rule("⑥ 예전에 산 계획서는 몫과 상관없이 쓴다 — 오늘 몫도 쓰지 않는다", async () => {
    const store = slowStore();
    for (let index = 0; index < PLAN_FREE_DAILY_LIMIT + 3; index++) assert.deepEqual(await startFreePlan({ userId: "u8", planId: `bought_${index}`, paidBefore: true, store, now: DAY }), { ok: true });
    assert.equal(store.used("plan-free"), 0);
    const access = stripComments(read("lib/plan-builder/access.ts"));
    assert.match(access, /paidBefore: allAccess \|\| \(planId \? ent\.planIds\.has\(planId\) : false\)/, "이 계획서를 정말 샀을 때만");
    for (const path of ["app/api/plan/chat/route.ts", "app/api/plan/generate/route.ts", "app/api/plan/queue/route.ts"]) assert.match(stripComments(read(path)), /startFreePlan\(\{ userId: access\.userId \?\? "", ownerHash(?:: identity\.hash)?, planId: \w+\.id, paidBefore: access\.paidBefore \}\)/, `${path}: 로그인한 손님 · 저장된 계획서 · 산 기록을 서버가 읽은 값으로`);
  });

  await rule("⑦ 더 만드는 AI 일도 하루 몫 — 한 계정 · 모두 합쳐", async () => {
    const mine = slowStore() as DailyUsageStore;
    const own = await Promise.all(Array.from({ length: PLAN_EXTRA_DAILY_LIMIT + 5 }, () => startPlanExtra({ userId: "u9", store: mine, now: DAY })));
    assert.equal(own.filter((item) => item.ok).length, PLAN_EXTRA_DAILY_LIMIT);
    const all = slowStore() as DailyUsageStore;
    const everyone = await Promise.all(Array.from({ length: PLAN_EXTRA_DAILY_TOTAL + 9 }, (_, index) => startPlanExtra({ userId: `e${index}`, store: all, now: DAY })));
    assert.equal(everyone.filter((item) => item.ok).length, PLAN_EXTRA_DAILY_TOTAL);
  });

  await rule("⑧ AI 로 쓰는 서버 길은 모두 하루 몫이나 요청 제한을 지난다 — 새 길은 표에 적어야 통과", () => {
    const FULL = ["app/api/plan/chat/route.ts", "app/api/plan/generate/route.ts", "app/api/plan/queue/route.ts"];
    const EXTRA = ["app/api/plan/artifact-updates/route.ts", "app/api/plan/deck/route.ts", "app/api/plan/marketing-kit/route.ts", "app/api/plan/proposal/route.ts"];
    /** 계획서를 쓰지 않는 짧은 AI 일 — 무료가 되기 전부터 무료였고 요청 제한이 있다 */
    const SMALL = ["analyze", "chat/comment", "chat/read", "chat/reply-suggestion", "chat/suggestions", "chat/understand", "market-research", "questions/next", "review", "suggest"].map((name) => `app/api/plan/${name}/route.ts`);
    /** AI 를 부르지 않고 진행 상태만 읽는다 */
    const READ_ONLY = ["app/api/plan/generation/route.ts"];
    const AI = /LLMConfig|generateSection|streamSection|[wW]orkflow|messages\.create|lib\/llm/;
    const found = files("app/api/plan", (path) => path.endsWith("route.ts")).filter((path) => AI.test(stripComments(read(path)))).sort();
    assert.deepEqual(found, [...FULL, ...EXTRA, ...SMALL, ...READ_ONLY].sort(), "AI 를 부르는 길이 늘거나 줄었다 — 어떤 몫을 지나는지 정하고 표에 적는다");
    for (const path of FULL) assert.match(stripComments(read(path)), /await startFreePlan\(/, `${path}: 계획서 쓰기 앞에 하루 몫`);
    for (const path of EXTRA) assert.match(stripComments(read(path)), /await startPlanExtra\(/, `${path}: 더 만들기 앞에 하루 몫`);
    for (const path of SMALL) assert.match(stripComments(read(path)), /enforceRateLimit\(/, `${path}: 요청 제한`);
    assert.doesNotMatch(stripComments(read(READ_ONLY[0]!)), /\.create\(|LLMConfig/, "상태 읽기 길은 AI 일을 만들지 않는다");
    // 몫은 AI 를 부르기 앞에서 잡는다
    const before = (path: string, call: RegExp) => { const body = stripComments(read(path)).replace(/^import [^\n]*\n/gm, ""); const start = body.indexOf("await startFreePlan("), at = body.slice(start).search(call); assert.ok(start > 0 && at > 0 && !call.test(body.slice(0, start).split("export async function POST")[1] ?? ""), `${path}: 몫을 잡기 전에 AI 를 부른다`); };
    before("app/api/plan/generate/route.ts", /await (?:generateAndSaveSection|generateSection|streamSection)\(/);
    before("app/api/plan/queue/route.ts", /workflow\.create\(/);
    // 몫이 찼을 때 — 화면이 읽는 모양 · 손님 말
    for (const reason of ["mine", "all"] as const) { const response = planLimitResponse(reason); assert.equal(response.status, 429); assert.match(planLimitMessage(reason), /내일 다시/); assert.doesNotMatch(planLimitMessage(reason), /결제|유료|구매/); }
    assert.equal(planLimitResponse("unavailable").status, 503);
    assert.equal(PLAN_LIMIT_CODE, "plan_daily_limit");
  });

  await rule("⑨ 계획서는 살 수 없다 — 웹 · 앱 주문 길이 닫혔고, 결제 화면 링크는 파는 상품을 단다", async () => {
    const orders = await import("../lib/payments/plan-orders");
    const sold = orders.SELLABLE_PRODUCTS as readonly string[];
    assert.ok(!sold.includes("plan"), "파는 상품 목록에 계획서가 없다");
    const { POST } = await import("../app/api/payments/iap/start/route");
    const app = await POST(); const said = await app.json() as { error: string; message: string };
    assert.equal(app.status, 410); assert.equal(said.error, "product_closed"); assert.match(said.message, /무료/);
    assert.match(stripComments(read("app/api/payments/plan/prepare/route.ts")), /if \(!body\.product \|\| body\.product === "plan"\) return NextResponse\.json\(\{ error: "product_closed"/, "상품을 안 적은 옛 화면도 닫힌다");
    for (const path of files("app", (path) => /\.tsx?$/.test(path)).concat(files("components", (path) => /\.tsx?$/.test(path)))) {
      const source = stripComments(read(path));
      for (const match of source.matchAll(/["`]\/plan\/pay\?[^"`]*["`]/g)) {
        // 이어 붙이는 앞부분(planQuery)은 그 파일이 늘 상품을 붙인다
        if (path === "components/landing-domain-connector.tsx") { assert.ok((source.match(/\$\{planQuery\}/g) ?? []).length === (source.match(/\$\{planQuery\}&product=(?:domain|domain-purchase)/g) ?? []).length, path); continue; }
        // 결제 화면 안에서 로그인 갔다 오는 길 — 들어온 주소 그대로(파는 상품이 아니면 화면이 먼저 돌려보낸다)
        // 결제 결과의 다시 시도 — 바로 위에서 파는 상품 이름만 남긴 값
        if (/^`\/plan\/pay\?product=\$\{sellable\}/.test(match[0])) { assert.ok(source.includes(`const sellable = ${sold.map((name) => `product === "${name}"`).join(" || ")} ? product : null;`), `${path}: 다시 시도 링크가 파는 상품만 받지 않는다`); continue; }
        if (path === "app/plan/pay/PlanCheckout.tsx" && match[0] === "`/plan/pay?${params.toString()}`") continue;
        const product = match[0].match(/product=([\w-]+)/)?.[1];
        assert.ok(product && sold.includes(product), `${path}: 결제 링크에 파는 상품이 없다 — ${match[0]}`);
      }
      assert.doesNotMatch(source, /nativePurchase|payments\/iap\/start/, `${path}: 앱 스토어 결제창을 부르지 않는다`);
    }
  });

  await rule("⑩ 손님이 읽는 글 — 계획서를 결제 · 유료 · 값과 잇는 문장이 없다", () => {
    // 예전 주문 이야기(환불 · 내역 · 삭제 경고)와 '결제 없이 · 무료' 문장은 사실이라 둔다
    const PAST = /예전에|이미 결제한|환불|결제 내역|결제 없이|무료/;
    // 사업 이야기 속 숫자(재료비 2,000원)와 손님의 '구매 이유'는 계획서의 값이 아니다 — 계획서 바로 뒤에 붙은 값만 본다
    const TIED = /결제|유료|구매(?! ?이유)|PACKAGE_AMOUNT|계획서(?: ?(?:한 편|1편|하나|전체|작성))?(?:은|는|이|가|에|를)? ?[\d,]+ ?원/;
    /** 옛 관리자 · 옛 작업실 · 주문을 다루는 서버 코드 — 손님 글이 아니거나 예전 주문을 읽는 자리 */
    const SKIP = /^(?:app\/admin\/|app\/legacy-|app\/dev\/|app\/api\/admin\/|lib\/payments\/|lib\/admin\/|lib\/rules\/|lib\/access\/|lib\/schema-readiness\.ts$|data\/talk\/card-said-where\.json$)|\.test\.|^lib\/plan-builder\/(?:sample|industry-|business-launch|section-|local-facts|plan-|intake-core|cashflow|whole-plan|proposal-blueprint|coach-)/;
    const hits: string[] = [];
    const targets = [...files("app", (path) => /\.tsx?$/.test(path)), ...files("components", (path) => /\.tsx?$/.test(path)), ...files("lib", (path) => /\.tsx?$/.test(path)), ...files("data/talk", (path) => path.endsWith(".json"))].filter((path) => !SKIP.test(path));
    assert.ok(targets.length > 900 && targets.includes("lib/support-chat/faq.ts") && targets.includes("lib/platform-legal/domain.ts") && targets.includes("app/plan/talk/TalkCards.tsx"), `볼 파일이 줄었다(${targets.length})`);
    for (const path of targets) for (const line of stripComments(read(path)).split("\n")) {
      if (!/계획서/.test(line)) continue;
      for (const sentence of line.split(/(?<=[.!?。])\s|["`<>]|<br/)) {
        if (/계획서/.test(sentence) && TIED.test(sentence) && !PAST.test(sentence)) hits.push(`${path}: ${sentence.trim().slice(0, 140)}`);
      }
    }
    assert.deepEqual(hits, []);
    // 값(예전 판매가)을 그리는 화면이 없다 — 옛 작업실(legacy)만 예전 주문 값을 읽는다
    const priced = targets.filter((path) => /^(?:app|components|lib\/(?:talk|support-chat|platform-legal|marketing))\//.test(path) && !path.startsWith("app/api/") && /\bPACKAGE_AMOUNT\b/.test(stripComments(read(path))));
    assert.deepEqual(priced, []);
    assert.ok(PACKAGE_AMOUNT > 0, "예전 주문을 읽는 값은 남아 있다");
  });

  await rule("⑪ 편수는 가격표 한 곳에서만 — '하루 N편'을 글자로 적지 않는다", () => {
    const hits = [...files("app", (path) => /\.tsx?$/.test(path)), ...files("components", (path) => /\.tsx?$/.test(path)), ...files("lib", (path) => /\.tsx?$/.test(path)), ...files("data/talk", (path) => path.endsWith(".json"))]
      .filter((path) => path !== "lib/payments/domain.ts" && !path.startsWith("app/dev/"))
      .filter((path) => /하루(?:에)?\s?\d+\s?편/.test(stripComments(read(path))));
    assert.deepEqual(hits, []);
    for (const path of ["lib/support-chat/faq.ts", "lib/platform-legal/domain.ts", "components/intro-site/intro-site.tsx"]) assert.match(read(path), /\bPLAN_FREE_DAILY_LIMIT\b/, `${path}: 상수로 적는다`);
  });

  await rule("⑫ 몫이 찬 까닭이 화면까지 간다 — '다시 시도'로 가리지 않고, 만드는 화면마다 서버의 한 줄을 읽는다", () => {
    const intake = stripComments(read("app/plan/chat/BusinessIntake.tsx"));
    const refused = intake.slice(intake.indexOf("if (!response.ok || data?.login) {"));
    const limit = refused.indexOf('pending.command.action === "prepare" && (data?.code === PLAN_LIMIT_CODE || data?.code === PLAN_USED_CODE) && data.message');
    assert.ok(limit > 0 && limit < refused.indexOf('setStatus(aiUnavailable'), "실패로 띄우기 전에 가른다");
    const branch = refused.slice(limit, refused.indexOf("return;", limit));
    assert.match(branch, /setPrepareFailed\(false\); setPrepareLimitNote\(data\.message\);/); assert.doesNotMatch(branch, /"failed"/);
    assert.match(intake, /const prepareNote = prepareLoginNote \?\? \(prepareLimitNote \|\| null\);/);
    assert.equal(intake.split("note={prepareNote}").length - 1, intake.split("<NextStepAction ").length - 1, "만들기 단추마다 까닭 한 줄을 넘긴다");
    // 대화 카드도 — '못 만듦 · 다시 만들기'가 아니라 까닭 한 줄과 [만들기] 그대로
    const card = stripComments(read("app/plan/talk/TalkCards.tsx"));
    const told = card.indexOf('if (started.body.code === PLAN_LIMIT_CODE && started.body.message) return set({ step: "limit", line: started.body.message });');
    assert.ok(told > 0 && told < card.indexOf("return failed(started.status >= 500"), "실패로 띄우기 전에 가른다");
    assert.equal((JSON.parse(read("data/talk/card-text.json")) as { status: Record<string, Record<string, string>> }).status["confirm-plan"]!.limit, "내일 가능");
    // 몫을 세는 서버 길(⑤)을 부르는 화면은 서버가 준 까닭을 읽는다
    const counted = files("app/api/plan", (path) => path.endsWith("route.ts")).filter((path) => /\bstart(?:FreePlan|PlanExtra)\(/.test(stripComments(read(path)))).map((path) => `/${path.slice(4, -"/route.ts".length)}`);
    assert.ok(counted.length >= 7, counted.join(" "));
    const callers = [...files("app", (path) => /\.tsx?$/.test(path) && !path.startsWith("app/api/") && !path.startsWith("app/dev/")), ...files("components", (path) => /\.tsx?$/.test(path)), ...files("lib", (path) => /\.tsx?$/.test(path))]
      .filter((path) => counted.some((url) => new RegExp(`fetch\\(["\`]${url}["\`?][^;]*method: "POST"`, "s").test(stripComments(read(path)))));
    assert.ok(callers.length >= 6, callers.join(" "));
    assert.deepEqual(callers.filter((path) => !/\bmessage\b|apiMessage\(/.test(stripComments(read(path)).replace(/setMessage/g, ""))), []);
  });

  await rule("⑬ 정한 한도는 약관에도 있다 — 한 사람 몫과 하루 전체 몫 · 내려받기는 요청 제한을 지난다", async () => {
    const legal = await import("../lib/platform-legal/domain");
    const terms = JSON.stringify(legal.createLegalDocument("terms", legal.defaultPlatformLegalSettings));
    assert.match(terms, new RegExp(`한 사람당 하루 ${PLAN_FREE_DAILY_LIMIT}편까지이며, 하루에 작성할 수 있는 전체 편수가 다 차면 다음 날`));
    assert.match(stripComments(read("app/api/plan/document/route.ts")), /enforceRateLimit\("plan-document"/);
    assert.match(stripComments(read("app/plan/document/PlanDocumentBody.tsx")), /failure\.message \|\| failure\.error\?\.message/, "요청 제한에 걸린 까닭이 화면까지 간다");
  });

  if (failed) { console.log(`\n${failed}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("\nrule-plan-free: 사업계획서는 누구에게나 무료 · 하루 몫은 동시에 눌러도 지켜진다");
}
void main();
