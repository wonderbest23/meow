import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 일반 규칙: 손님에게 "내일 다시"라고 말하는 모든 거절 줄은 다음 날 경계에서 정말로 다시 차는 한도에서 나온다(2026-12-10 운영 사고).
 *   사고: 대화가 "… 내일 다시 보내 주세요."로 거절됐는데, 그 상한은 계획서 시절(2026-10-09)의 '사업 하나 평생 무료 AI 비용 합'이라
 *        다음 날에도 같은 대화는 영원히 막혔다. 2026-12-07 사장님 결정: 대화는 무료, 하루 한도로 지킨다.
 * 1) 실패 표(lib/talk/fail-table.ts)의 next "tomorrow" 줄 · 줄 글에 '내일'이 든 줄은 모두 아래 HARNESS 에 시험 틀이 있어야 하고,
 *    가짜 시계로 D 날에 한도를 넘긴 요청은 거절, 새 사용 없이 D+1 에는 같은 요청이 통과한다(스위치 켬 · 끔 두 창 모두)
 * 2) 대화 비용 상한은 오늘(대화 하루 한도와 같은 창)의 사용만 센다 — 어제 줄은 세지 않고 오늘 줄은 센다 · 결제로 값을 받는 작업은 여전히 빼고 · 조회 실패는 막지 않는다
 * 3) 계획서 대화(lib/plan-builder/intake-http.ts)의 평생 상한은 그대로 — 이름이 평생(lifetime) · 하루(daily)를 드러내 대화가 평생 상한을 다시 고르지 못한다
 * 4) 거절 줄 — '사업' 없이 쉬운 말, 하루 한도 줄과 같은 말투로 내일 다시 된다고 말한다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const HOUR = 3_600_000, DAY = 24 * HOUR;

async function main() {
  const { TALK_FAIL_TABLE, TALK_FAIL_KINDS, customerLine } = await import("../lib/talk/fail-table");
  const { TALK_MESSAGES } = await import("../lib/talk/protocol");
  const { admitTalkTurn } = await import("../lib/talk/service");
  const { dailyLimitMeter, memoryDailyUsageStore, dailyWindow, talkDayWindow } = await import("../lib/talk/daily-limit");
  const { usageWindow } = await import("../lib/prefs/usage");
  const { talkPlanCapReached } = await import("../lib/talk/plan-cap");
  const cap = await import("../lib/llm/plan-cost-cap");
  type UsageRow = import("../lib/llm/cost").UsageRow;

  // Opus 5.5 입력 100만 토큰 = $4 ≈ 5,600원(1,400원/달러 기준) — 다섯 줄이면 상한(20,000원)을 넘는다
  const row = (createdAt: number, kind = "talk", input = 1_000_000): UsageRow => ({ kind, model: "claude-opus-5-5", ok: true, input_tokens: input, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, created_at: new Date(createdAt).toISOString() });
  const overCap = (at: number, kind = "talk") => Array.from({ length: 6 }, (_, i) => row(at + i * 1000, kind));
  // 가짜 저장소 — 날짜로 거르지 않고 모든 줄을 돌려준다(거르기는 코드가 해야 한다)
  const loaderOf = (rows: UsageRow[]) => async () => rows;
  const ENVS: Array<[string, Record<string, string>]> = [["하루 한도 켬(새벽 4시 창)", { TALK_DAILY_LIMIT_ENABLED: "1" }], ["하루 한도 끔(공유 카운터 창)", {}]];
  // D = 한국 시각 오후 3시(어느 창이든 창 가운데)
  const D = Date.UTC(2026, 11, 10, 6, 0, 0);

  const identity = { userId: "u1", email: "c@example.com", ownerHash: "h1" };
  const body = { message: "안녕하세요", history: [], planId: "thread_1" };
  const admitWith = (env: Record<string, string>, now: number, rows: UsageRow[]) => admitTalkTurn(identity, body, {
    env: { TALK_ENABLED: "1", ...env }, isOperator: () => false, modelReady: () => true,
    planCapReached: (planId) => talkPlanCapReached(planId, { now: () => new Date(now), env, load: loaderOf(rows) }),
    countDailyTurn: async () => true, now: () => now,
  });

  type Harness = (env: Record<string, string>) => Promise<{ refusedAtD: { ok: boolean; code?: string }; acceptedAtNext: { ok: boolean; code?: string } }>;
  const HARNESS: Partial<Record<(typeof TALK_FAIL_KINDS)[number], Harness>> = {
    // 대화 비용 상한 — D 날 사용으로 거절, D+1 에는 새 사용 없이 통과
    plan_cap: async (env) => {
      const rows = overCap(D - HOUR);
      const refused = await admitWith(env, D, rows);
      const next = await admitWith(env, D + DAY, rows);
      return { refusedAtD: refused.ok ? { ok: true } : { ok: false, code: refused.code }, acceptedAtNext: next.ok ? { ok: true } : { ok: false, code: next.code } };
    },
    // 하루 말 수 — 한도 1 을 D 날에 다 쓰면 거절, D+1 에는 통과
    daily_limit: async () => {
      let clock = D;
      const meter = dailyLimitMeter(memoryDailyUsageStore(), { allowance: 1, resetHour: 4 }, () => new Date(clock));
      await meter.admit("u1");
      const refused = await meter.admit("u1");
      clock = D + DAY;
      const next = await meter.admit("u1");
      return { refusedAtD: { ok: Boolean(refused?.ok), code: refused?.ok ? undefined : "TALK_DAILY_LIMIT" }, acceptedAtNext: { ok: Boolean(next?.ok) } };
    },
  };

  await rule("1) '내일 다시' 줄은 모두 시험 틀이 있고, D 날 한도를 넘긴 요청은 거절 · 새 사용 없이 D+1 에는 통과", async () => {
    const promises = TALK_FAIL_KINDS.filter((kind) => TALK_FAIL_TABLE[kind].next === "tomorrow" || /내일/.test(TALK_FAIL_TABLE[kind].line));
    assert.ok(promises.includes("plan_cap"), "대화 비용 상한 줄은 내일을 약속한다");
    for (const kind of promises) {
      const harness = HARNESS[kind];
      assert.ok(harness, `'${kind}' 줄이 내일을 약속하는데 다음 날 다시 차는지 보는 시험 틀이 없다 — HARNESS 에 더할 것`);
      for (const [label, env] of ENVS) {
        const { refusedAtD, acceptedAtNext } = await harness(env);
        assert.ok(!refusedAtD.ok && refusedAtD.code && TALK_FAIL_TABLE[kind].codes.includes(refusedAtD.code), `${kind} · ${label}: D 날 한도를 넘기면 거절(${JSON.stringify(refusedAtD)})`);
        assert.ok(acceptedAtNext.ok, `${kind} · ${label}: 새 사용 없이 D+1 에는 통과해야 한다 — '내일 다시'가 거짓말이 된다(${JSON.stringify(acceptedAtNext)})`);
      }
    }
  });

  await rule("2) 대화 비용 상한은 오늘(대화 하루 한도와 같은 창)의 사용만 — 어제 줄 안 셈 · 오늘 줄 셈 · 결제 작업 뺌 · 조회 실패는 막지 않음", async () => {
    for (const [label, env] of ENVS) {
      const window = talkDayWindow(new Date(D), env);
      // 같은 창 — 하루 말 수가 쓰는 창과 같다(모든 '내일'이 같은 때를 말한다)
      assert.deepEqual(window, env.TALK_DAILY_LIMIT_ENABLED === "1" ? dailyWindow(new Date(D), 4) : usageWindow(new Date(D)), `${label}: 창이 하루 말 수 창과 같다`);
      const at = (rows: UsageRow[]) => talkPlanCapReached("thread_1", { now: () => new Date(D), env, load: loaderOf(rows) });
      assert.equal(await at(overCap(window.start.getTime() - DAY)), false, `${label}: 어제 줄은 세지 않는다`);
      assert.equal(await at(overCap(window.start.getTime() - 60_000)), false, `${label}: 창 시작 1분 전 줄도 세지 않는다`);
      assert.equal(await at(overCap(window.start.getTime())), true, `${label}: 창 시작부터의 줄은 센다`);
      assert.equal(await at(overCap(D - HOUR)), true, `${label}: 오늘 줄이 상한을 넘으면 막는다`);
      assert.equal(await at([...overCap(window.start.getTime() - DAY), row(D - HOUR)]), false, `${label}: 어제 많이 쓰고 오늘 조금이면 막지 않는다`);
      assert.equal(await at(overCap(D - HOUR, "generate")), false, `${label}: 결제로 값을 받는 작업은 여전히 빼고 센다`);
      assert.equal(await talkPlanCapReached("thread_1", { now: () => new Date(D), env, load: async () => null }), false, `${label}: 조회 실패(null)는 막지 않는다`);
      assert.equal(await talkPlanCapReached("thread_1", { now: () => new Date(D), env, load: async () => { throw new Error("db down"); } }), false, `${label}: 조회 오류는 막지 않는다`);
      assert.equal(await talkPlanCapReached(undefined, { now: () => new Date(D), env, load: loaderOf(overCap(D - HOUR)) }), false, `${label}: 대화 번호가 없으면 막지 않는다`);
    }
    // 저장소 조회도 오늘 창부터만 읽는다(가져오는 양을 줄이고, 거르기와 같은 기준)
    let since: Date | undefined;
    await cap.planDailyFreeAiCapReached("thread_1", new Date(D - HOUR), async (_id, from) => { since = from; return []; });
    assert.equal(since?.getTime(), D - HOUR, "하루 상한은 창 시작 시각을 저장소에 넘긴다");
  });

  await rule("3) 계획서 대화의 평생 상한은 그대로 — 이름이 평생 · 하루를 드러내고, 대화는 평생 상한을 쓰지 않는다", async () => {
    assert.equal(cap.PLAN_FREE_AI_CAP_KRW, 20_000, "상한 금액은 한 곳");
    const old = overCap(D - 30 * DAY);
    assert.equal(await cap.planLifetimeFreeAiCapReached("plan_1", loaderOf(old)), true, "평생 상한: 오래전 줄도 센다(예전과 같다)");
    assert.equal(await cap.planLifetimeFreeAiCapReached("plan_1", loaderOf(overCap(D, "generate"))), false, "평생 상한: 결제 작업은 뺀다");
    assert.equal(await cap.planLifetimeFreeAiCapReached(undefined), false, "평생 상한: 사업이 없으면 막지 않는다");
    assert.equal(await cap.planLifetimeFreeAiCapReached("plan-without-store"), false, "평생 상한: 저장소가 없으면 막지 않는다");
    assert.equal(await cap.planLifetimeFreeAiCapReached("plan_1", async () => null), false, "평생 상한: 조회 실패는 막지 않는다");
    assert.ok(!("planFreeAiCapReached" in cap), "이름이 평생인지 하루인지 드러나지 않는 상한 함수는 없다");
    const intake = read("lib/plan-builder/intake-http.ts");
    assert.ok(/planLifetimeFreeAiCapReached\(command\.planId\)/.test(intake) && /PLAN_FREE_AI_CAP_MESSAGE/.test(intake), "계획서 대화는 평생 상한과 그 문구 그대로");
    assert.ok(!/내일/.test(cap.PLAN_FREE_AI_CAP_MESSAGE), "평생 상한 문구는 내일을 약속하지 않는다");
    const talkServer = read("lib/talk/server.ts");
    assert.ok(/talkPlanCapReached\(/.test(talkServer) && !/planLifetime/.test(talkServer), "대화 길은 하루 상한(talkPlanCapReached)만 쓴다");
    assert.ok(!/planLifetime/.test(read("lib/talk/plan-cap.ts")), "대화 상한 모듈은 평생 상한을 부르지 않는다");
    assert.ok(!/20_?000/.test(read("lib/talk/plan-cap.ts")), "대화 상한 금액을 따로 적지 않는다");
  });

  await rule("4) 거절 줄 — '사업' 없이 쉬운 말 · 하루 한도 줄과 같은 말투 · 내일 다시 된다고 말함", () => {
    const line = TALK_MESSAGES.planCap;
    assert.ok(!/사업/.test(line), "손님은 일반 대화에서 사업을 고른 적이 없다");
    assert.ok(/오늘/.test(line) && /내일 다시/.test(line), "오늘 다 썼고 내일 다시 된다");
    assert.ok(customerLine(line), "손님 줄 모양(해요체 · 영어 · 코드 없음)");
    assert.ok(!/죄송|미안/.test(line), "사과 문장 없음");
    assert.ok(line.endsWith("내일 다시 채워지니 그때 보내 주세요.") && TALK_MESSAGES.dailyLimit.endsWith("내일 다시 채워지니 그때 보내 주세요."), "하루 한도 줄과 같은 끝맺음");
    assert.notEqual(line, TALK_MESSAGES.dailyLimit, "두 한도의 줄은 서로 다르다(화면이 종류를 가린다)");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; }
  else console.log("\nrule-tomorrow-resets: all rules passed");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
