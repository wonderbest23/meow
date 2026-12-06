import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 예약 작업 규칙(자율 채팅) — 실제 AI 0 · 운영 DB 0(메모리 저장소 · 가짜 AI · 가짜 DB). 근거: 저장소 밖 명세 04 의 4절 · 규칙 20~24, 설계 13 의 4-4 · 4-5 · E1~E18 · 6장 SQL.
 *   a) 하는 때        규칙 모양 검사 · 다음 시각(한국 시간 · 매주 · 매달 말일 · 한 번 · 까지)
 *   b) 초안           대화 도구 draft_schedule → 초안(draft) + 확인 카드(실측 선택지 카드 모양) · 이 계정에게 예약이 열렸을 때만(scheduleFor) AI 에게 보인다 · 비밀 모양은 거절
 *   c) 확정은 사람만   AI 도구로는 확정 · 멈춤 · 지우기를 못 한다(E18) — 화면 동작(create/toggle/delete_scheduled_action)만. 두 번 눌러도 한 번
 *   d) 스위치         TALK_SCHEDULE_ENABLED 가 "1" 이 아니면 5분 실행이 저장소도 부르지 않는다
 *   e) 한 번만        같은 예약 · 같은 때를 두 실행기가 동시에 집어도 실행 줄은 하나 · 실행 중에 죽어도 그 때를 다시 집지 않는다
 *   f) 같은 엔진      가짜 AI 로 runTalkTurn 한 차례 → 그 대화에 오늘창업 말(서버 기록) + 실행 줄 + 알림(앱 안 목록 · 메일 줄)
 *   g) 초안 · 멈춤    draft · paused 는 실행 0(E1 · E2) · 겹치면 skipped(E8) · 하루 상한(E16, 알림 하루 한 번) · 운영자(손님에게 여는 스위치가 꺼졌을 때) · 동의가 없으면 건너뜀
 *   h) 자율 단계      서버 브라우저 일은 min(계정, 절차) 단계로 시작(E4) · 24시간(또는 다음 예약 전) 기다림 → expired + 알림 + 작업 멈춤(E7)
 *   i) 비용 상한      걸음 비용이 상한에 닿으면 다음 걸음을 부르지 않고 'stopped' + 알림
 *   j) 알림           끝 · 실패 · 확인 필요 · 멈춤만 · 같은 실행 · 같은 종류 한 통 · '스스로 한 일'을 끄면 끝 · 실패 메일만 끈다 · 밤에는 아침 8시 · 메일에 단추 없음
 *   k) 기록 · 탈퇴    카드 저장 거르기 · 지난 대화 한 줄 · 탈퇴 때 표 7개(순서) · 표가 없으면 0줄 · 그 밖의 오류는 던진다
 *   l) 연결           SQL(설계 13 그대로 · RLS · 서비스 열쇠만) · 운영 상태 '선택' · 5분 실행 걸음 · 동의 표 · API 문(예약은 scheduleFor · 제안 · 넘겨받기는 운영자만)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const { parseRule, nextRunAt, ruleLine, koreaDay } = await import("../lib/schedule/rule");
  const { memoryScheduleStore } = await import("../lib/schedule/store");
  const { draftSchedule, checkDraft, scheduledActions, scheduledAction, scheduledActionRun } = await import("../lib/schedule/service");
  const { runTalkAction } = await import("../lib/schedule/actions");
  const { sweepSchedules, runAutonomy, flushActivityMail, SCHEDULE_RESULT_ID } = await import("../lib/schedule/runner");
  const { memoryActivityStore, memoryNoticeSettings, ACTIVITY_TEXT, buildActivityMail } = await import("../lib/schedule/notices");
  const { scheduledTurn, scheduledTools, SCHEDULED_TOOL_NAMES } = await import("../lib/schedule/turn");
  const { SCHEDULE_TOOLS, scheduleCard } = await import("../lib/schedule/tool");
  const { removeScheduleRows, SCHEDULE_TABLES } = await import("../lib/schedule/delete");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { cleanTalkCard, talkHistory } = await import("../lib/talk/storage");
  const { MemoryTalkHistoryStore, TalkHistory } = await import("../lib/talk/history");
  const { memoryOfferStore } = await import("../lib/suggest/offers");
  type TalkModel = import("../lib/talk/engine").TalkModel;
  type TalkEvent = import("../lib/talk/protocol").TalkEvent;
  type TalkToolContext = import("../lib/talk/tools").TalkToolContext;
  type SweepDeps = import("../lib/schedule/runner").SweepDeps;
  type ScheduleStore = import("../lib/schedule/store").ScheduleStore;

  const OWNER = "owner-sched-1", OTHER = "owner-sched-2";
  // 2026-12-07(월) 08:00 한국 시간 = 2026-12-06T23:00Z
  const MON_8 = new Date("2026-12-06T23:00:00Z");
  const business = { loadPlan: async () => null, save: async () => { throw new Error("no save in schedule tests"); } } as unknown as TalkToolContext["store"];
  type Call = { name: string; input?: Record<string, unknown> };
  const reply = (text: string, calls: Call[] = [], usage: { inputTokens: number; outputTokens: number } | null = null) => ({
    ok: true, text, stopReason: calls.length ? "tool_use" : "end_turn",
    content: [...(text ? [{ type: "text", text }] : []), ...calls.map((call, index) => ({ type: "tool_use", id: `t${index}`, name: call.name, input: call.input ?? {} }))],
    calls: calls.map((call, index) => ({ id: `t${index}`, name: call.name, input: call.input ?? {} })),
    usage: usage ? { ...usage, cacheReadTokens: 0, cacheWriteTokens: 0 } : null,
  }) as Awaited<ReturnType<TalkModel>>;
  const scripted = (steps: Array<Awaited<ReturnType<TalkModel>>>): TalkModel & { calls: number; tools: string[][] } => {
    const model = (async (request: Parameters<TalkModel>[0]) => { model.calls += 1; model.tools.push(request.tools.map((tool) => tool.name)); const next = steps.shift() ?? reply("끝"); if (next.text) request.onText(next.text); return next; }) as TalkModel & { calls: number; tools: string[][] };
    model.calls = 0; model.tools = [];
    return model;
  };

  // ── a) 하는 때 ──
  await rule("a) 규칙 모양 — 매주는 요일, 매달은 날, 시각은 HH:MM(24시간), 한국 시간만", () => {
    assert.ok(parseRule({ freq: "weekly", days: [1], at: "09:00" }).ok);
    assert.ok(!parseRule({ freq: "weekly", at: "09:00" }).ok, "매주인데 요일 없음");
    assert.ok(!parseRule({ freq: "monthly", at: "09:00" }).ok, "매달인데 날 없음");
    assert.ok(!parseRule({ freq: "daily", at: "9:00" }).ok, "한 자리 시");
    assert.ok(!parseRule({ freq: "daily", at: "24:00" }).ok);
    assert.ok(!parseRule({ freq: "daily", at: "09:00", tz: "UTC" }).ok, "다른 시간대");
    assert.ok(!parseRule({ freq: "weekly", days: [0], at: "09:00" }).ok, "요일은 1~7");
    assert.ok(!parseRule({ freq: "daily", at: "09:00", until: "2026-02-30" }).ok, "없는 날짜");
    assert.ok(!parseRule({ freq: "hourly", at: "09:00" }).ok);
  });
  await rule("a) 다음 시각 — 매주 월 9시 · 매달 31일은 말일 · 한 번 · 까지 · 같은 시각은 넣지 않는다", () => {
    const weekly = parseRule({ freq: "weekly", days: [1], at: "09:00" });
    assert.ok(weekly.ok);
    assert.equal(nextRunAt(weekly.rule, MON_8)?.toISOString(), "2026-12-07T00:00:00.000Z", "월요일 8시 → 그날 9시");
    assert.equal(nextRunAt(weekly.rule, new Date("2026-12-07T00:00:00Z"))?.toISOString(), "2026-12-14T00:00:00.000Z", "9시 정각 다음 → 다음 주");
    const monthly = parseRule({ freq: "monthly", monthday: 31, at: "10:30" });
    assert.ok(monthly.ok);
    assert.equal(nextRunAt(monthly.rule, new Date("2027-02-01T00:00:00Z"))?.toISOString(), "2027-02-28T01:30:00.000Z", "2월에는 28일");
    const once = parseRule({ freq: "once", days: [3], at: "15:00" });
    assert.ok(once.ok);
    assert.equal(nextRunAt(once.rule, MON_8)?.toISOString(), "2026-12-09T06:00:00.000Z", "다음 수요일 15시");
    const until = parseRule({ freq: "daily", at: "09:00", until: "2026-12-06" });
    assert.ok(until.ok);
    assert.equal(nextRunAt(until.rule, MON_8), null, "까지가 지났으면 없다");
    assert.equal(ruleLine(weekly.rule), "매주 월 오전 9시");
    assert.equal(koreaDay(MON_8), "2026-12-07", "한국 날짜");
  });

  // ── b) 초안 ──
  await rule("b) 대화 도구 draft_schedule — 초안(draft)만 저장하고 확인 카드(질문 + 예약하기 · 그만두기)를 낸다 · 차례가 끝난다", async () => {
    const store = memoryScheduleStore();
    const events: TalkEvent[] = [];
    const context: TalkToolContext = { ownerHash: OWNER, planId: null, said: ["매주 월요일 9시에 지난주 매출 정리해 줘"], store: business, remoteAvailable: false, now: () => MON_8, emit: (event) => events.push(event),
      schedule: { draft: async (raw) => { const saved = await draftSchedule(store, { ownerHash: OWNER, planId: null, ...raw, autonomy: "ask_irreversible", now: MON_8 }); return saved.ok ? { ok: true, scheduleId: saved.entry.schedule.id, name: saved.entry.playbook.name, line: saved.line } : saved; } } };
    const model = scripted([reply("매주 월요일 9시에 정리할게요.", [{ name: "draft_schedule", input: { name: "주간 매출 정리", task: "지난주 매출 정리해 줘", rule: { freq: "weekly", days: [1], at: "09:00" } } }])]);
    const result = await runTalkTurn({ message: "매주 월요일 9시에 지난주 매출 정리해 줘", history: [], state: "" }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 4 });
    assert.equal(result.reason, "asked", "카드를 내면 차례가 끝난다");
    assert.equal(model.calls, 1);
    const card = events.find((event) => event.type === "card");
    assert.ok(card && card.type === "card" && card.card.kind === "schedule", "예약 확인 카드");
    if (card?.type === "card" && card.card.kind === "schedule") {
      assert.deepEqual(card.card.options.map((option) => option.id), ["confirm", "cancel"]);
      assert.match(card.card.question, /주간 매출 정리/);
    }
    const [entry] = await store.entries(OWNER);
    assert.equal(entry.schedule.status, "draft", "초안");
    assert.equal(entry.playbook.status, "draft");
    assert.equal(entry.schedule.nextRunAt, null, "초안은 다음 시각이 없다(실행 0)");
    assert.deepEqual(entry.playbook.sources.map((source) => source.kind), ["chat"], "대화에서 만든 절차");
    // 손님이 읽는 한 줄 — 조사는 이름의 받침대로(‘…정리’를 · ‘…준비물’을), 둘 다 적거나 틀리지 않는다
    for (const [name, particle] of [["지난주 매출 정리", "를"], ["세금 신고 준비물", "을"]] as const) {
      const turn = { say: [] as string[], question: "", cards: 0 };
      await SCHEDULE_TOOLS[0].run!({ ...context, turn, emit: () => undefined }, { name, task: "정리해 줘", rule: { freq: "daily", at: "08:00" } }, `call-${particle}`);
      assert.ok(turn.say[0]?.includes(`‘${name}’${particle} 하려면`), `${name} → ${particle}: ${turn.say[0]}`);
    }
  });
  await rule("b) 이 계정에게 예약이 열렸을 때만 AI 에게 보인다(운영자 또는 손님에게 여는 스위치 — context.schedule 이 없으면 도구 목록에 없음)", async () => {
    const model = scripted([reply("네")]);
    await runTalkTurn({ message: "안녕", history: [], state: "" }, { model, system: "s", tools: TALK_TOOLS, context: { ownerHash: OWNER, planId: null, said: [], store: business, remoteAvailable: false, now: () => MON_8, emit: () => undefined }, maxSteps: 1 });
    assert.ok(!model.tools[0].includes("draft_schedule"), "준비물이 없으면 도구가 없다");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /schedule: scheduleToolDeps\(identity, agentDeps\.isOperator\(identity\.email\)/, "/api/talk 는 운영자 여부를 넘긴다");
    assert.match(read("lib/schedule/server.ts"), /if \(!scheduleFor\(operator\)\) return undefined;/, "이 계정에게 열리지 않았으면 준비물이 없다");
    const { scheduleFor } = await import("../lib/schedule/config");
    assert.equal(scheduleFor(true, { TALK_SCHEDULE_ENABLED: "1" }), true, "운영자 + 스위치");
    assert.equal(scheduleFor(false, { TALK_SCHEDULE_ENABLED: "1" }), false, "손님에게 여는 스위치가 꺼지면 손님은 없다");
    assert.equal(scheduleFor(false, { TALK_SCHEDULE_ENABLED: "1", TALK_SCHEDULE_OPEN_TO_ALL: "1" }), true, "켜면 손님도");
    assert.equal(scheduleFor(true, { TALK_SCHEDULE_OPEN_TO_ALL: "1" }), false, "예약 스위치가 꺼지면 아무도 없다");
  });
  await rule("b) 저장 전 코드 검사 — 이름 2~30자 · 할 일 · 비밀번호 · 주민번호 · 카드 모양 거절 · 이름이 겹치면 ' 2'", async () => {
    assert.ok(!checkDraft({ name: "a", task: "x", rule: { freq: "daily", at: "09:00" } }).ok);
    assert.ok(!checkDraft({ name: "주민번호 넣기", task: "900101-1234567 로 신청해 줘", rule: { freq: "daily", at: "09:00" } }).ok, "주민번호 모양");
    assert.ok(!checkDraft({ name: "결제", task: "카드 4111 1111 1111 1111 로 결제해 줘", rule: { freq: "daily", at: "09:00" } }).ok, "카드 모양");
    const store = memoryScheduleStore();
    const first = await draftSchedule(store, { ownerHash: OWNER, planId: null, name: "아침 정리", task: "오늘 할 일 정리해 줘", rule: { freq: "daily", at: "08:00" }, autonomy: "ask_irreversible", now: MON_8 });
    const second = await draftSchedule(store, { ownerHash: OWNER, planId: null, name: "아침 정리", task: "오늘 할 일 정리해 줘", rule: { freq: "daily", at: "08:30" }, autonomy: "ask_irreversible", now: MON_8 });
    assert.ok(first.ok && second.ok && first.entry.playbook.name === "아침 정리" && second.entry.playbook.name === "아침 정리 2", "참고 앱처럼 이름 하나로 다루므로 겹치지 않게");
  });

  // ── c) 확정은 사람만 ──
  await rule("c) AI 도구 표에는 확정 · 멈춤 · 지우기 도구가 없다(E18) — 예약 도구는 초안 쓰기 하나", () => {
    const names = TALK_TOOLS.map((tool) => tool.name);
    for (const banned of ["create_scheduled_action", "toggle_scheduled_action", "delete_scheduled_action", "confirm_schedule"]) assert.ok(!names.includes(banned), banned);
    assert.deepEqual(SCHEDULE_TOOLS.map((tool) => tool.name), ["draft_schedule"]);
    assert.match(SCHEDULE_TOOLS[0].description, /cannot confirm/);
  });
  await rule("c) 화면 동작 — create_scheduled_action(이름) → active + 다음 시각, 두 번 눌러도 한 번 · 멈춤 · 다시 켜기 · 지우기 · 남의 것은 못 찾는다", async () => {
    const store = memoryScheduleStore();
    const drafted = await draftSchedule(store, { ownerHash: OWNER, planId: null, name: "주간 매출 정리", task: "지난주 매출 정리해 줘", rule: { freq: "weekly", days: [1], at: "09:00" }, autonomy: "ask_irreversible", now: MON_8 });
    assert.ok(drafted.ok);
    const deps = (owner: string, now = MON_8) => ({ ownerHash: owner, now, scheduleOn: true, suggestOn: false, schedules: () => store, offers: () => memoryOfferStore(), confirmInput: async () => ({ autonomy: "max_auto" as const, route: "n1.route" }) });
    const other = await runTalkAction({ kind: "create_scheduled_action", payload: { name: "주간 매출 정리" } }, deps(OTHER));
    assert.equal(other.status, 404, "남의 예약");
    const made = await runTalkAction({ action_id: "a1", kind: "create_scheduled_action", payload: { name: "주간 매출 정리" } }, deps(OWNER));
    assert.equal(made.status, 200);
    let [entry] = await store.entries(OWNER);
    assert.equal(entry.schedule.status, "active");
    assert.equal(entry.schedule.nextRunAt, "2026-12-07T00:00:00.000Z");
    assert.equal(entry.playbook.autonomy, "max_auto", "확정한 계정의 단계가 절차의 상한");
    assert.equal(entry.playbook.body.route, "n1.route", "메일 받을 계정의 봉인");
    const again = await runTalkAction({ kind: "create_scheduled_action", payload: { name: "주간 매출 정리" } }, deps(OWNER, new Date(MON_8.getTime() + 60_000)));
    assert.equal(again.status, 200);
    [entry] = await store.entries(OWNER);
    assert.equal(entry.schedule.nextRunAt, "2026-12-07T00:00:00.000Z", "두 번 눌러도 그대로");
    assert.deepEqual(Object.keys(await scheduledActions(store, OWNER)), ["active", "paused"], "화면 자료 scheduled-actions 는 두 묶음");
    await runTalkAction({ kind: "toggle_scheduled_action", payload: { name: "주간 매출 정리", paused: true } }, deps(OWNER));
    const lists = await scheduledActions(store, OWNER);
    assert.equal(lists.active.length, 0); assert.equal(lists.paused.length, 1);
    assert.equal(lists.paused[0].nextRunAt, null, "멈추면 다음 시각 없음");
    const resumed = await runTalkAction({ kind: "toggle_scheduled_action", payload: { name: "주간 매출 정리", paused: false } }, deps(OWNER, new Date("2026-12-20T00:00:00Z")));
    assert.equal(resumed.status, 200);
    [entry] = await store.entries(OWNER);
    assert.equal(entry.schedule.nextRunAt, "2026-12-21T00:00:00.000Z", "다시 켜면 지금부터 다음 시각(놓친 때를 몰아서 하지 않는다)");
    assert.equal((await runTalkAction({ kind: "toggle_scheduled_action", payload: { name: "주간 매출 정리" } }, deps(OWNER))).status, 400, "paused 값 없음");
    assert.equal((await runTalkAction({ kind: "delete_scheduled_action", payload: { name: "주간 매출 정리" } }, deps(OWNER))).status, 200);
    assert.equal((await store.entries(OWNER)).length, 0);
    assert.equal((await runTalkAction({ kind: "create_scheduled_action", payload: { name: "주간 매출 정리" } }, { ...deps(OWNER), scheduleOn: false })).status, 404, "스위치가 꺼져 있으면 동작도 없다");
    assert.equal((await runTalkAction({ kind: "run_now", payload: {} }, deps(OWNER))).status, 400, "모르는 동작");
  });

  // ── 5분 실행 준비 ──
  const confirmed = async (store: ScheduleStore, input: { name?: string; rule?: Record<string, unknown>; autonomy?: "ask_all" | "ask_irreversible" | "max_auto"; route?: string | null } = {}) => {
    const drafted = await draftSchedule(store, { ownerHash: OWNER, planId: "plan-1", name: input.name ?? "주간 매출 정리", task: "지난주 매출 정리해 줘", rule: input.rule ?? { freq: "weekly", days: [1], at: "09:00" }, autonomy: input.autonomy ?? "max_auto", now: MON_8 });
    assert.ok(drafted.ok);
    const done = await runTalkAction({ kind: "create_scheduled_action", payload: { id: drafted.entry.schedule.id } }, { ownerHash: OWNER, now: MON_8, scheduleOn: true, suggestOn: false, schedules: () => store, offers: () => memoryOfferStore(), confirmInput: async () => ({ autonomy: input.autonomy ?? "max_auto", route: input.route === undefined ? "n1.route" : input.route }) });
    assert.equal(done.status, 200);
    return drafted.entry.schedule.id;
  };
  const AT_9 = new Date("2026-12-07T00:01:00Z");
  const sweepFor = (store: ScheduleStore, over: Partial<SweepDeps> = {}) => {
    const activity = memoryActivityStore();
    const settings = memoryNoticeSettings();
    const recorded: Array<{ owner: string; planId: string | null; id: string; text: string }> = [];
    const turns: Array<{ autonomy: string }> = [];
    let clock = AT_9;
    const deps: SweepDeps = {
      env: { TALK_SCHEDULE_ENABLED: "1" }, now: () => clock, store, activity, settings,
      identityFor: async () => ({ userId: "u1", email: "op@example.com", operator: true, consented: true }),
      accountAutonomy: async () => "max_auto",
      turn: async ({ autonomy }) => { turns.push({ autonomy }); return { reason: "done", text: "지난주 매출을 정리했어요.", cards: [], costWon: 3, agentRunId: null }; },
      record: async (owner, planId, message) => { recorded.push({ owner, planId, id: message.id, text: message.text }); return true; },
      ...over,
    };
    return { deps, activity, settings, recorded, turns, setClock: (at: Date) => { clock = at; } };
  };

  // ── d) 스위치 ──
  await rule("d) 스위치가 꺼져 있으면 5분 실행은 저장소를 부르지도 않는다(\"1\" 만 켠다)", async () => {
    const trap = new Proxy({}, { get: () => { throw new Error("store touched while off"); } }) as ScheduleStore;
    for (const value of [undefined, "0", "true", ""]) {
      const { deps } = sweepFor(trap, { env: value === undefined ? {} : { TALK_SCHEDULE_ENABLED: value } });
      assert.deepEqual(await sweepSchedules(deps), { off: true });
    }
    const cron = read("lib/plan-builder/section-service.ts");
    assert.match(cron, /step\("talk_schedules", \(\) => sweepTalkSchedules\(\)\)/, "5분 실행의 한 걸음");
    assert.match(read("wrangler.jsonc"), /"crons":\s*\["\*\/5 \* \* \* \*"\]/, "기존 5분 cron");
    assert.match(read("lib/schedule/server.ts"), /export async function sweepTalkSchedules[\s\S]{0,120}if \(!scheduleEnabled\(\)\) return \{ off: true as const \};/, "서버 쪽도 꺼져 있으면 바로 돌아온다");
  });

  // ── e) 한 번만 ──
  await rule("e) 같은 때를 두 실행기가 동시에 집어도 실행 줄은 하나 · 대화 말 하나 · 알림 하나", async () => {
    const store = memoryScheduleStore();
    const id = await confirmed(store);
    const shared = sweepFor(store);
    const [one, two] = await Promise.all([sweepSchedules(shared.deps), sweepSchedules(shared.deps)]);
    const claimed = (one.off ? 0 : one.claimed) + (two.off ? 0 : two.claimed);
    assert.equal(claimed, 1, "한 번만 집는다");
    const runs = await store.runs(OWNER, id, 10);
    assert.equal(runs.length, 1, "실행 줄 하나");
    assert.equal(shared.recorded.length, 1, "대화 말 하나");
    assert.equal(shared.activity.rows.filter((row) => row.kind === "schedule_done").length, 1, "알림 하나");
    // 같은 실행기가 다시 돌아도(5분 뒤) 같은 때는 다시 실행하지 않는다
    shared.setClock(new Date(AT_9.getTime() + 5 * 60_000));
    await sweepSchedules(shared.deps);
    assert.equal((await store.runs(OWNER, id, 10)).length, 1);
    const [entry] = await store.entries(OWNER);
    assert.equal(entry.schedule.nextRunAt, "2026-12-14T00:00:00.000Z", "다음 주로 넘어감");
    assert.equal(entry.schedule.claimedUntil, null, "끝나면 집은 표시를 푼다");
  });
  await rule("e) 읽은 때가 이미 바뀌었으면 집기가 진다(조건 쓰기) · 실행 중에 죽어도 그 때를 다시 집지 않는다", async () => {
    const store = memoryScheduleStore();
    await confirmed(store);
    const [seen] = await store.dueSchedules(AT_9, 5);
    assert.ok(seen);
    const patch = { nextRunAt: "2026-12-14T00:00:00.000Z", lastRunAt: AT_9.toISOString(), claimedUntil: new Date(AT_9.getTime() + 600_000).toISOString() };
    assert.ok(await store.claim(seen, patch), "처음은 이긴다");
    assert.equal(await store.claim(seen, patch), null, "같은 때를 또 집으면 진다");
    const crash = memoryScheduleStore();
    const id = await confirmed(crash);
    const broken = sweepFor(crash, { turn: async () => { throw new Error("worker died"); } });
    await sweepSchedules(broken.deps);
    broken.setClock(new Date(AT_9.getTime() + 15 * 60_000));
    await sweepSchedules(broken.deps);
    const runs = await crash.runs(OWNER, id, 10);
    assert.equal(runs.length, 1, "실패해도 같은 때를 다시 실행하지 않는다");
    assert.equal(runs[0].status, "failed");
    assert.match(read("lib/schedule/store-supabase.ts"), /\.eq\("next_run_at", seen\.nextRunAt\)\.select\("\*"\)\.maybeSingle\(\)/, "DB 도 같은 조건 쓰기");
  });

  // ── f) 같은 엔진 ──
  await rule("f) 같은 대화 엔진(가짜 AI) 한 차례 → 그 대화에 오늘창업 말(서버 기록 · 손님 말이 아닌 줄) + 실행 줄 ok + 알림(앱 안 · 메일 줄)", async () => {
    const store = memoryScheduleStore();
    const id = await confirmed(store);
    const historyStore = new MemoryTalkHistoryStore(() => AT_9.getTime());
    const history = new TalkHistory(historyStore, { now: () => AT_9.getTime(), log: () => undefined });
    const model = scripted([reply("지난주 매출은 기록이 없어 정리할 것이 없었어요.")]);
    const { deps, activity } = sweepFor(store, {
      turn: async ({ playbook, schedule, autonomy }) => scheduledTurn({ playbook, schedule, autonomy }, { model, store: business, now: () => AT_9, maxSteps: 3, costCapWon: 500, costOf: () => 0, work: null }),
      record: async (owner, planId, message) => Boolean(await history.record(owner, planId, { clientMsgId: message.id, role: "assistant", kind: "server", status: "done", text: message.text, cards: message.cards.length ? message.cards : null, choices: null, meta: null, at: new Date(message.at).toISOString() })),
    });
    const swept = await sweepSchedules(deps);
    assert.ok(!swept.off && swept.ran === 1);
    assert.equal(model.calls, 1, "AI 한 걸음");
    assert.deepEqual(model.tools[0].sort(), [...SCHEDULED_TOOL_NAMES].sort(), "정해진 도구만(저장 · 계획서 · 보기 칩 · 예약 초안 없음 — start_work 는 대화와 같이 서버 브라우저가 없으면 '준비하고 있어요')");
    const thread = await history.read(OWNER, "plan-1");
    assert.equal(thread?.messages.length, 1);
    const [message] = thread!.messages;
    assert.equal(message.role, "assistant");
    assert.match(message.text, /정리할 것이 없었어요/);
    const runs = await store.runs(OWNER, id, 5);
    assert.equal(message.id, SCHEDULE_RESULT_ID(runs[0].id), "결과 말 번호 = 실행 줄 번호(다시 적어도 한 줄)");
    assert.equal(runs[0].status, "done");
    assert.deepEqual(runs[0].log.map((item) => item.result), ["ok", "ok"]);
    assert.ok(runs[0].log.every((item) => !/매출은 기록이/.test(item.line)), "실행 기록에는 결과 글을 넣지 않는다");
    const done = activity.rows.find((row) => row.kind === "schedule_done");
    assert.ok(done && done.mailState === "pending", "메일 줄");
    assert.equal(done?.href, "/plan/talk");
  });

  // ── g) 건너뛰기 ──
  await rule("g) 초안 · 멈춘 예약은 실행 0(E1 · E2) · 절차가 확정이 아니면 건너뜀", async () => {
    const store = memoryScheduleStore();
    await draftSchedule(store, { ownerHash: OWNER, planId: null, name: "초안만", task: "할 일 정리해 줘", rule: { freq: "daily", at: "08:00" }, autonomy: "ask_irreversible", now: MON_8 });
    const id = await confirmed(store, { name: "멈춘 것" });
    await store.setState(OWNER, id, { status: "paused", nextRunAt: null, playbookStatus: "paused" }, MON_8);
    const { deps, turns } = sweepFor(store, { now: () => new Date("2026-12-31T00:00:00Z") });
    const swept = await sweepSchedules(deps);
    assert.ok(!swept.off && swept.claimed === 0);
    assert.equal(turns.length, 0);
  });
  await rule("g) 앞 실행이 안 끝났으면 'skipped' + 기록(E8) · 하루 상한이면 'skipped' + 알림 하루 한 번(E16)", async () => {
    const store = memoryScheduleStore();
    const id = await confirmed(store, { rule: { freq: "daily", at: "09:00" } });
    const entry = (await store.entries(OWNER))[0];
    await store.insertRun({ ownerHash: OWNER, playbookId: entry.playbook.id, playbookVersion: 1, scheduleId: id, trigger: "schedule", status: "waiting_human", step: 1, log: [], agentRunId: "run-a", waitingUntil: "2026-12-30T00:00:00.000Z", costWon: 0, errorCode: null, acknowledgedAt: null, startedAt: MON_8.toISOString(), endedAt: null });
    const { deps, turns } = sweepFor(store);
    await sweepSchedules(deps);
    const skipped = (await store.runs(OWNER, id, 5)).find((run) => run.status === "skipped");
    assert.equal(skipped?.errorCode, "overlap");
    assert.match(skipped?.log[0].line ?? "", /앞 실행이 아직 안 끝나/);
    assert.equal(turns.length, 0);

    const capped = memoryScheduleStore();
    await confirmed(capped, { name: "첫째 정리", rule: { freq: "daily", at: "09:00" } });
    await confirmed(capped, { name: "둘째 정리", rule: { freq: "daily", at: "09:00" } });
    await confirmed(capped, { name: "셋째 정리", rule: { freq: "daily", at: "09:00" } });
    const limited = sweepFor(capped, { env: { TALK_SCHEDULE_ENABLED: "1", PLAYBOOK_DAILY_RUN_LIMIT: "1" } });
    await sweepSchedules(limited.deps);
    assert.equal(limited.turns.length, 1, "하루 한 번만 실행");
    assert.equal(limited.activity.rows.filter((row) => row.kind === "schedule_limit").length, 1, "상한 알림은 하루 한 번");
  });
  await rule("g) 운영자가 아니거나(손님에게 여는 스위치가 꺼졌을 때) · 계정을 못 찾거나 · AI 동의가 없으면 AI 를 부르지 않고 건너뜀 · 켜면 손님 예약도 돈다", async () => {
    for (const [identity, code] of [[{ userId: "u", email: "x@example.com", operator: false, consented: true }, "not_operator"], [null, "no_account"], [{ userId: "u", email: "op@example.com", operator: true, consented: false }, "no_consent"]] as const) {
      const store = memoryScheduleStore();
      const id = await confirmed(store);
      const { deps, turns } = sweepFor(store, { identityFor: async () => identity });
      await sweepSchedules(deps);
      assert.equal(turns.length, 0, code);
      assert.equal((await store.runs(OWNER, id, 5))[0]?.errorCode, code);
    }
    // 손님에게 여는 스위치(TALK_SCHEDULE_OPEN_TO_ALL)를 켜면 손님 예약도 돈다 — 동의가 없으면 그래도 건너뜀
    for (const [consented, ran] of [[true, 1], [false, 0]] as const) {
      const store = memoryScheduleStore();
      const id = await confirmed(store);
      const { deps, turns } = sweepFor(store, { env: { TALK_SCHEDULE_ENABLED: "1", TALK_SCHEDULE_OPEN_TO_ALL: "1" }, identityFor: async () => ({ userId: "u", email: "x@example.com", operator: false, consented }) });
      await sweepSchedules(deps);
      assert.equal(turns.length, ran, `손님 · 동의 ${consented}`);
      if (!consented) assert.equal((await store.runs(OWNER, id, 5))[0]?.errorCode, "no_consent");
    }
  });

  // ── h) 자율 단계 · 기다림 ──
  await rule("h) 실행 단계 = min(계정, 절차) · 이상한 값은 '다 물어보기'(E4)", () => {
    assert.equal(runAutonomy("max_auto", "ask_irreversible"), "ask_irreversible");
    assert.equal(runAutonomy("ask_all", "max_auto"), "ask_all");
    assert.equal(runAutonomy("max_auto", "max_auto"), "max_auto");
    assert.equal(runAutonomy("weird", "max_auto"), "ask_all");
  });
  await rule("h) 서버 브라우저 일은 그 단계로 시작 → '진행 중' + 기다림 상한 → 끝나면 done(메일은 작업 알림이 이미 보냄) · 상한이 지나면 expired + 알림 + 작업 멈춤", async () => {
    const store = memoryScheduleStore();
    const id = await confirmed(store, { autonomy: "ask_irreversible" });
    const started: string[] = [];
    const model = scripted([reply("", [{ name: "start_work", input: { goal: "스마트스토어 신규 주문 확인", plan: "주문을 확인할게요.", title: "신규 주문 확인", start_url: "https://sell.example.com/orders" } }])]);
    let phase: "running" | "needs_human" | "done" = "running";
    const stopped: string[] = [];
    const sweep = sweepFor(store, {
      accountAutonomy: async () => "max_auto",
      turn: async ({ playbook, schedule, autonomy }) => scheduledTurn({ playbook, schedule, autonomy }, { model, store: business, now: () => AT_9, maxSteps: 3, costCapWon: 500, costOf: () => 0,
        work: { start: async (_spec, level) => { started.push(level); return { ok: true, runId: "agent-run-1" }; } } }),
      agentPhase: async () => phase,
      stopAgent: async (run) => { stopped.push(run.agentRunId ?? ""); },
    });
    await sweepSchedules(sweep.deps);
    assert.deepEqual(started, ["ask_irreversible"], "계정(최대한) · 절차(어려운 것만) 중 조심스러운 쪽");
    let [run] = await store.runs(OWNER, id, 5);
    assert.equal(run.status, "running");
    assert.equal(run.agentRunId, "agent-run-1");
    assert.ok(run.waitingUntil && Date.parse(run.waitingUntil) - AT_9.getTime() <= 24 * 3600_000, "24시간 안");
    assert.equal(sweep.recorded.length, 1, "일 카드가 대화에 남는다(승인 카드는 그 안에서 뜬다)");
    phase = "needs_human";
    sweep.setClock(new Date(AT_9.getTime() + 5 * 60_000));
    await sweepSchedules(sweep.deps);
    [run] = await store.runs(OWNER, id, 5);
    assert.equal(run.status, "waiting_human");
    assert.equal(sweep.activity.rows.find((row) => row.kind === "schedule_waiting")?.mailState, "none", "사람이 필요하다는 메일은 작업 알림이 보낸다 — 같은 상태는 한 통");
    sweep.setClock(new Date(Date.parse(run.waitingUntil!) + 1));
    await sweepSchedules(sweep.deps);
    [run] = (await store.runs(OWNER, id, 5)).filter((item) => item.agentRunId);
    assert.equal(run.status, "expired");
    assert.deepEqual(stopped, ["agent-run-1"], "작업을 멈춘다");
    assert.equal(sweep.activity.rows.find((row) => row.kind === "schedule_expired")?.mailState, "pending", "멈춤 알림");
    // 끝나는 경우
    const store2 = memoryScheduleStore();
    const id2 = await confirmed(store2);
    const model2 = scripted([reply("", [{ name: "start_work", input: { goal: "주문 확인", plan: "확인할게요.", title: "주문 확인", start_url: "https://sell.example.com/orders" } }])]);
    const sweep2 = sweepFor(store2, { turn: async ({ playbook, schedule, autonomy }) => scheduledTurn({ playbook, schedule, autonomy }, { model: model2, store: business, now: () => AT_9, maxSteps: 3, costCapWon: 500, costOf: () => 0, work: { start: async () => ({ ok: true, runId: "agent-run-2" }) } }), agentPhase: async () => "done" });
    await sweepSchedules(sweep2.deps);
    sweep2.setClock(new Date(AT_9.getTime() + 5 * 60_000));
    await sweepSchedules(sweep2.deps);
    const [finished] = await store2.runs(OWNER, id2, 5);
    assert.equal(finished.status, "done");
    assert.equal(sweep2.activity.rows.find((row) => row.kind === "schedule_done")?.mailState, "none", "끝 메일은 작업 알림이 이미 보냄");
  });

  // ── i) 비용 상한 ──
  await rule("i) 걸음 비용이 상한에 닿으면 다음 걸음을 부르지 않고 'stopped' + 알림", async () => {
    const store = memoryScheduleStore();
    const id = await confirmed(store);
    const model = scripted([reply("사업 정보를 볼게요.", [{ name: "get_business" }]), reply("정리했어요.")]);
    const { deps, activity } = sweepFor(store, { turn: async ({ playbook, schedule, autonomy }) => scheduledTurn({ playbook, schedule, autonomy }, { model, store: business, now: () => AT_9, maxSteps: 4, costCapWon: 100, costOf: () => 150, work: null }) });
    await sweepSchedules(deps);
    assert.equal(model.calls, 1, "상한을 넘긴 뒤에는 AI 를 부르지 않는다");
    const [run] = await store.runs(OWNER, id, 5);
    assert.equal(run.status, "stopped");
    assert.equal(run.errorCode, "cost_cap");
    assert.equal(run.costWon, 150);
    assert.ok(activity.rows.some((row) => row.kind === "schedule_cost"));
  });

  // ── j) 알림 ──
  await rule("j) 알림 글은 서버 표 하나 · 같은 실행 · 같은 종류 한 줄 · '스스로 한 일'을 끄면 끝 · 실패 메일만 끈다 · 밤에는 아침 8시", async () => {
    for (const kind of Object.keys(ACTIVITY_TEXT) as Array<keyof typeof ACTIVITY_TEXT>) assert.ok(ACTIVITY_TEXT[kind].title && ACTIVITY_TEXT[kind].line.includes("{name}"), kind);
    const activity = memoryActivityStore();
    const night = Date.parse("2026-12-07T14:00:00Z"); // 23:00 한국
    const first = await activity.add({ ownerHash: OWNER, kind: "schedule_done", runId: "r1", route: "n1.x", name: "주간 매출 정리", mail: true, now: night });
    const dup = await activity.add({ ownerHash: OWNER, kind: "schedule_done", runId: "r1", route: "n1.x", name: "주간 매출 정리", mail: true, now: night });
    assert.ok(first && dup === null, "같은 실행 · 같은 종류는 한 줄");
    assert.equal(first?.mailAfter, "2026-12-07T23:00:00.000Z", "다음 날 아침 8시(한국)");
    // 설정을 끄면
    const store = memoryScheduleStore();
    await confirmed(store);
    const off = sweepFor(store);
    await off.settings.write(OWNER, { systemOwnedActions: false });
    await sweepSchedules(off.deps);
    assert.equal(off.activity.rows.find((row) => row.kind === "schedule_done")?.mailState, "none", "끝 메일을 보내지 않는다");
    assert.equal(off.activity.rows.length, 1, "앱 안 목록에는 남는다");
    assert.equal(ACTIVITY_TEXT.schedule_expired.owned, false, "멈춤 · 확인 필요는 끌 수 없다");
    assert.equal(ACTIVITY_TEXT.schedule_waiting.owned, false);
    // 봉인이 없으면(비밀값 없음) 메일 줄도 없다
    const noRoute = memoryScheduleStore();
    await confirmed(noRoute, { route: null });
    const sweepNo = sweepFor(noRoute);
    await sweepSchedules(sweepNo.deps);
    assert.equal(sweepNo.activity.rows[0]?.mailState, "none");
  });
  await rule("j) 메일 — 때가 된 줄만 한 번(같은 줄은 메일 회사 쪽에서도 한 번) · 단추 · 결과 내용 없이 제목 · 한 줄 · 우리 주소", async () => {
    const activity = memoryActivityStore();
    const row = await activity.add({ ownerHash: OWNER, kind: "schedule_failed", runId: "r9", route: "n1.y", name: "주간 매출 정리", mail: true, now: Date.parse("2026-12-07T01:00:00Z") });
    const sent: Array<{ key: string; text: string }> = [];
    const deps = { activity, now: () => new Date("2026-12-07T01:05:00Z"), config: { key: "k", from: "noreply@oneulstart.com" }, emailFor: async () => "op@example.com", send: async (payload: { text: string }, _key: string, idem: string) => { sent.push({ key: idem, text: payload.text }); return { ok: true as const }; } };
    assert.deepEqual(await flushActivityMail(deps), { sent: 1, skipped: 0, waiting: 0 });
    assert.deepEqual(await flushActivityMail(deps), { sent: 0, skipped: 0, waiting: 0 }, "두 번 보내지 않는다");
    assert.equal(sent[0].key, `talk-activity/${row!.id}`);
    assert.match(sent[0].text, /확인하기: https:\/\/oneulstart\.com\/plan\/talk/);
    assert.ok(!/승인|결제|approve/i.test(sent[0].text), "알림에서 승인 · 결제하지 않는다");
    const mail = buildActivityMail({ title: "t", line: "l", href: "javascript:alert(1)" }, "a@b.c", "d@e.f");
    assert.match(mail.text, /https:\/\/oneulstart\.com\/plan\/talk/, "우리 주소로만");
    const noTarget = memoryActivityStore();
    await noTarget.add({ ownerHash: OWNER, kind: "schedule_failed", runId: "r10", route: "n1.y", name: "x", mail: true, now: Date.parse("2026-12-07T01:00:00Z") });
    assert.deepEqual(await flushActivityMail({ ...deps, activity: noTarget, emailFor: async () => null }), { sent: 0, skipped: 1, waiting: 0 }, "받을 곳이 없으면 버린다");
  });

  // ── 화면 자료 ──
  await rule("화면 자료 scheduled-action(name) · scheduled-action-run(name, ts) — 그 계정 것만 · 봉인 · 가명은 가지 않는다", async () => {
    const store = memoryScheduleStore();
    await confirmed(store);
    const { deps } = sweepFor(store);
    await sweepSchedules(deps);
    const one = await scheduledAction(store, OWNER, { name: "주간 매출 정리" });
    assert.ok(one && one.runs.length === 1);
    assert.ok(!JSON.stringify(one).includes("n1.route") && !JSON.stringify(one).includes(OWNER), "봉인 · 가명 없음");
    assert.equal(await scheduledAction(store, OTHER, { name: "주간 매출 정리" }), null);
    const run = await scheduledActionRun(store, OWNER, { name: "주간 매출 정리", ts: one!.runs[0].ts });
    assert.equal(run?.run.status, "done");
  });

  // ── k) 기록 · 탈퇴 ──
  await rule("k) 카드 저장 거르기 — 예약 번호 모양 · 보기는 확정 · 그만두기만 · 지난 대화에 '눌러야 확정' 한 줄", () => {
    const card = scheduleCard({ callId: "c1", scheduleId: "00000000-0000-4000-8000-000000000001", name: "주간 매출 정리", line: "매주 월 오전 9시" });
    assert.deepEqual(cleanTalkCard(card), card);
    assert.equal(cleanTalkCard({ ...card, scheduleId: "../x" }), null);
    assert.equal(cleanTalkCard({ ...card, options: [{ id: "run_now", label: "지금" }] }), null);
    const [turn] = talkHistory([{ id: "m1", role: "assistant", text: "", at: 1, cards: [card] }]);
    assert.match(turn.text, /\[예약하기\]를 눌러야 확정/);
  });
  await rule("k) 탈퇴 — 표 7개(실행 기록 → 예약 → 절차 순서) · 표가 없으면 0줄 · 그 밖의 오류는 던진다 · 탈퇴 코드가 부른다", async () => {
    const deleted: string[] = [];
    const fake = (fail: Record<string, string>) => ({ from: (table: string) => ({ delete: () => ({ eq: async (column: string, value: string) => { assert.equal(column, "owner_hash"); assert.equal(value, OWNER); deleted.push(table); return fail[table] ? { error: { code: fail[table] }, count: null } : { error: null, count: 2 }; } }) }) });
    const removed = await removeScheduleRows(fake({ people: "42P01" }) as never, OWNER);
    assert.deepEqual(deleted, [...SCHEDULE_TABLES]);
    assert.ok(deleted.indexOf("playbook_runs") < deleted.indexOf("schedules") && deleted.indexOf("schedules") < deleted.indexOf("playbooks"));
    assert.equal(removed.people, 0); assert.equal(removed.playbooks, 2);
    await assert.rejects(removeScheduleRows(fake({ schedules: "500" }) as never, OWNER), /ACCOUNT_DELETE_FAILED:schedules/);
    assert.match(read("lib/account-delete.ts"), /removeScheduleRows\(supabase, ownerHash\)/);
  });

  // ── l) 연결 ──
  await rule("l) SQL — 설계 13 의 표 그대로(칸 · 상태 · 조건) · 반복 실행 안전 · RLS 켬 · 서비스 열쇠만", () => {
    const sql = read("supabase/migrations/20261206130000_schedules_offers.sql");
    for (const table of ["people", "playbooks", "schedules", "playbook_runs", "talk_activity", "talk_offers", "talk_notice_settings"]) {
      assert.match(sql, new RegExp(`create table if not exists public\\.${table} \\(`), table);
      assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security;`), `${table} RLS`);
    }
    assert.match(sql, /playbook_id uuid not null references public\.playbooks \(id\) on delete cascade/);
    assert.match(sql, /status in \('queued','running','waiting_approval','waiting_human','done','failed','expired','stopped','skipped'\)/);
    assert.match(sql, /trigger in \('schedule','request','retry'\)/);
    assert.match(sql, /create index if not exists schedules_due_idx on public\.schedules \(next_run_at\) where status = 'active';/);
    assert.match(sql, /claimed_until timestamptz/);
    assert.match(sql, /create unique index if not exists talk_activity_run_once on public\.talk_activity \(run_id, kind\)/);
    assert.match(sql, /revoke all on [\s\S]*from public, anon, authenticated;/);
    assert.match(sql, /grant all on [\s\S]*to service_role;/);
    assert.ok(!/drop table|truncate/i.test(sql), "지우는 SQL 없음");
  });
  await rule("l) 운영 상태 — 표가 없어도 스위치가 꺼져 있으면 '선택'(운영 ready 유지) · 동의 표 · API 문(예약은 scheduleFor · 제안 · 넘겨받기는 운영자만)", async () => {
    const { MIGRATION_CHECKS, evaluateMigrations } = await import("../lib/schema-readiness");
    const check = MIGRATION_CHECKS.find((item) => item.file === "20261206130000_schedules_offers.sql");
    assert.ok(check && check.onlyWhen?.env === "TALK_SCHEDULE_ENABLED");
    assert.deepEqual(check?.tables, ["people", "playbooks", "schedules", "playbook_runs", "talk_activity", "talk_offers", "talk_notice_settings"]);
    const missingAll = { table: () => "missing" as const, column: () => "missing" as const, fn: () => "missing" as const };
    const evaluated = evaluateMigrations(missingAll, {}).find((item: { file: string }) => item.file === check!.file) as { status: string } | undefined;
    assert.equal(evaluated?.status, "optional", "꺼져 있으면 선택");
    assert.equal((evaluateMigrations(missingAll, { TALK_SCHEDULE_ENABLED: "1" }).find((item: { file: string }) => item.file === check!.file) as { status: string } | undefined)?.status, "missing", "켜면 필요");
    const { aiConsentRoute, AI_CONSENT_EXEMPT } = await import("../lib/consent/ai-routes");
    assert.ok(aiConsentRoute("/api/talk/offers", "POST"), "제안 만들기는 AI — 동의 먼저");
    for (const path of ["/api/talk/actions", "/api/talk/screen-data", "/api/talk/offers/impressions", "/api/talk/notification-settings"]) assert.ok(AI_CONSENT_EXEMPT.some((item) => item.path === path && item.why.length > 10), path);
    const api = read("lib/schedule/api.ts");
    assert.match(api, /const schedule = scheduleFor\(gate\.operator\), suggest = gate\.operator && suggestEnabled\(\), handoff = gate\.operator && handoffEnabled\(\);/, "예약은 손님에게 여는 스위치를 따르고 제안 · 넘겨받기는 운영자만");
    assert.match(api, /if \(!open\) return \{ ok: false, response: apiFail\(404, "TALK_FEATURE_CLOSED"/, "열리지 않은 기능은 404");
    assert.deepEqual(scheduledTools().map((tool) => tool.name).sort(), [...SCHEDULED_TOOL_NAMES].sort());
  });

  await rule("l) 앱 안 알림 목록은 만들지 않는다(참고 앱에 없음 — 명세 10 의 12-7 실측) · 알림 설정 화면에 '예약한 일 알림' 한 줄(system_owned_actions · 예약이 이 계정에게 열렸을 때)", async () => {
    const { existsSync } = await import("node:fs");
    assert.ok(!existsSync(new URL("../app/api/talk/activity", import.meta.url)), "알림함 길 없음");
    const { SCHEDULE_ACTIONS } = await import("../lib/schedule/actions");
    assert.deepEqual([...SCHEDULE_ACTIONS], ["create_scheduled_action", "toggle_scheduled_action", "delete_scheduled_action"]);
    const page = read("app/plan/my/alerts/page.tsx");
    assert.match(page, /scheduleFor\(gate\.operator\) \? await noticeSettingsServer\(\)\.read\(identity\.ownerHash\)/);
    assert.match(page, /<WorkAlerts initial=\{workAlerts\}>\{scheduleAlerts !== null \? <ScheduleAlertSwitch initial=\{scheduleAlerts\} \/> : null\}<\/WorkAlerts>/, "같은 묶음 안의 한 줄(묶음 사이 간격이 실측대로)");
    const row = read("app/plan/my/ScheduleAlertSwitch.tsx");
    assert.match(row, /className=\{styles\.pill\}/, "같은 화면의 실측 알약 줄 모양");
    assert.match(row, /JSON\.stringify\(\{ system_owned_actions: next \}\)/);
  });

  if (failures.length) { console.log(`\n${failures.length} failing: ${failures.join(" | ")}`); process.exitCode = 1; }
  else console.log("\nall talk-schedules rules pass");
}
void main();
