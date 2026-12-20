import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";
import type { StartupNotice } from "../lib/startup-info/domain";
import type { StartupProfile } from "../lib/startup-info/match";
import type { StartupInfoResult } from "../lib/startup-info/service";

/*
 * 규칙: 대화에서 '받을 수 있는 지원사업'을 물으면 공공 공고 자료(K-Startup · 기업마당 — 이미 운영에서 받고 있다)를 손님 조건으로 코드가 가려 답한다.
 *   조건은 한 번 말하면 서버(손님의 사업 저장 줄 — plan_states jsonb 의 칸 하나)에 남아 다음 대화에서 다시 묻지 않는다(2026-12-19 사장님 "한 번 설정하면 사업별로 알아서 · 핀테크 앱처럼 받을 수 있는 것을 찾아 줘").
 * 칸(가짜 AI 대본 · 가짜 공고 · 메모리 저장 — 실제 AI · 실제 바깥 호출 · 운영 DB 0):
 *   1) 조건은 손님에게서만 — 입력은 정해 둔 값(StartupProfile 칸 + 혜택 종류)뿐 · 모르는 값은 버린다 · 손님이 말하지 않은 지역 · 나이 · 해당 사항(청년 · 장애인 …)은 버린다 · 설명이 '짐작 금지'를 말한다
 *      지역은 저장된 사업 정보의 지역 칸이 시 · 도 하나로 읽힐 때만 코드가 채운다
 *   2) 한 번 설정 — 넘긴 조건은 저장된 조건에 합쳐 저장 · 다음 부름에 조건이 없으면 저장된 조건 · 바꾼 조건은 덮는다 · 상태 덩어리에 저장된 조건이 실린다
 *      저장 칸: 옛 줄(칸 없음)도 읽힌다 · 이상한 값은 버린다 · 화면이 보낸 상태 저장 · 사업 지우기가 그 칸을 지우거나 바꾸지 않는다
 *   2c) 사람 조건(나이 · 청년 · 여성 · 장애인 같은 해당 사항)은 그 차례에만 쓰고 서버에 저장하지 않는다 — 도구도, 저장 길도, 읽는 길도 뺀다. 무엇을 적어 뒀는지 손님 글에 그대로
 *       (2026-12-19 독립 대조: 장애 여부 같은 민감한 정보가 서버 저장 줄에 남았다 · 해당 사항 하나를 더 말하면 앞서 저장된 것이 사라졌다)
 *   2d) 손님이 조건을 지워 달라고 하면 지운다 — 이번 말에 지우라는 낱말이 있을 때만(AI 짐작으로 지우지 않는다) · 코드가 한 줄을 쓰고 차례가 끝난다
 *   3) 빈 조건이면 공고를 늘어놓지 않는다 — 가벼운 질문 둘(지역 · 사업 상태)을 하라는 결과 · 카드 · 코드 글 없음
 *   4) 결과는 코드가 — 맞는 공고 먼저 · 마감 가까운 순 · 상한 · 줄마다 제목 · 마감 · 누구 · 공식 주소 · 건수 한 줄. 맞는 공고가 없으면 그렇게 말하고 확인할 공고를 이유와 함께. 조건이 다른 공고는 없다
 *      글을 모두 코드가 쓴다(narrated) — AI 가 도구 앞에 쓴 글은 거두고 차례가 끝난다(AI 를 다시 부르지 않는다)
 *   5) 정직한 실패 — 스위치 · 열쇠가 없으면 도구가 AI 에게 가지 않는다 · 못 받으면 쉬운 한 줄(주소 · 열쇠 · 오류 글 없음)
 *   6) 손님 글에 도구 이름 · 영문 낱말 없음
 *   7) 예시 공고(가짜 엔진)는 실제 공고처럼 말하지 않는다
 *   8) 읽기만 — 일 시작 · 신청 · 제출이 없다(소스 고정)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const step = (calls: ToolTurnResult["calls"] = []): ToolTurnResult => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
const NOW = new Date("2026-12-19T03:00:00Z");
const day = (offset: number) => new Date(Date.parse("2026-12-19T00:00:00Z") + offset * 86_400_000).toISOString().slice(0, 10);
const notice = (id: string, over: Partial<StartupNotice> = {}): StartupNotice => ({
  id, source: "kstartup", title: `${id} 창업 지원 공고`, org: "창업진흥원", region: "서울", field: "사업화", target: "일반인, 일반기업", stages: ["예비 창업"], stageYears: [],
  startDate: day(-10), endDate: day(10), summary: "사업화 자금을 지원해요.", url: `https://www.k-startup.go.kr/notice/${id}`, ...over,
});
/* 서울 · 예비 창업 손님에게 — fit 여섯(마감 순서를 섞어서) · 지역이 다른 K-Startup 공고(out) · 지역 칸이 없는 공고(check) · 기관을 뽑는 공고 */
const NOTICES: StartupNotice[] = [
  notice("가", { endDate: day(20) }), notice("나", { endDate: day(3) }), notice("다", { endDate: null }), notice("라", { endDate: day(1) }),
  notice("마", { endDate: day(9) }), notice("바", { endDate: day(5) }),
  notice("부산공고", { region: "부산", endDate: day(0) }),
  notice("지역모름", { region: "", endDate: day(2) }),
  notice("운영", { title: "창업 프로그램 주관기관 모집", endDate: day(2) }),
];
/* 맞는 공고가 없는 목록 — 모두 지역 확인이 필요하거나 다른 지역 */
const NO_FIT: StartupNotice[] = [notice("확인1", { region: "", endDate: day(8) }), notice("확인2", { region: "", endDate: day(4) }), notice("다른", { region: "대구", endDate: day(1) })];
const LATIN = /[A-Za-z_]/;

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS, readyTools } = await import("../lib/talk/tools");
  const { THINKING_TOOL_WORDS } = await import("../lib/talk/thinking");
  const talk = await import("../lib/startup-info/talk");
  const { FIND_SUPPORT, supportFinderTool, supportProfileState, SUPPORT_SHOW_MAX } = talk;
  const store = await import("../lib/plan-builder/plan-server-store");

  /** 저장소 가짜 — 메모리 한 칸(실제 저장 줄의 칸 규칙은 2b · 2c 에서 저장소 모듈로) */
  function memoryProfiles(initial: StartupProfile = {}, businessRegion = "") {
    const box = { profile: initial, saves: 0 };
    return { box, port: { load: async () => ({ profile: box.profile, businessRegion }), save: async (_owner: string, profile: StartupProfile) => { box.profile = profile; box.saves += 1; return true; } } };
  }
  const live = (notices: StartupNotice[], sample = false) => async (): Promise<StartupInfoResult> => ({ ok: true, notices, fetchedAt: NOW.toISOString(), sources: ["kstartup"], sample });
  function contextOf(said: string[], events: TalkEvent[]): TalkToolContext {
    return { ownerHash: "rule-support", planId: null, said, store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => NOW, emit: (event: TalkEvent) => events.push(event), turn: { say: [], question: "", cards: 0, tail: [] } } as TalkToolContext;
  }
  async function call(tool: TalkTool, said: string[], input: Record<string, unknown>) {
    const events: TalkEvent[] = [];
    const context = contextOf(said, events);
    const out = await tool.run!(context, input, "call-1") as Record<string, unknown>;
    const cards = events.filter((event): event is Extract<TalkEvent, { type: "card" }> => event.type === "card").map((event) => event.card);
    return { out, cards, tail: (context.turn?.tail ?? []).join(" "), say: (context.turn?.say ?? []).join(" ") };
  }
  const compareOf = (cards: Array<Extract<TalkEvent, { type: "card" }>["card"]>) => { const card = cards[0]; assert.ok(card && card.kind === "compare", "공고 목록은 이미 있는 비교 카드로"); return (card as Extract<typeof card, { kind: "compare" }>).compare; };

  await rule("0) 도구 표 — 이름 하나 · ready · 생각 덩어리 한 줄 · TALK_TOOLS 에 들어 있다", () => {
    assert.equal(FIND_SUPPORT, "find_support_programs");
    const listed = TALK_TOOLS.find((tool) => tool.name === FIND_SUPPORT);
    assert.ok(listed && listed.status === "ready" && listed.run, "TALK_TOOLS 에 ready 로");
    assert.ok(THINKING_TOOL_WORDS[FIND_SUPPORT], "생각 덩어리 한 줄");
    assert.ok(!LATIN.test(THINKING_TOOL_WORDS[FIND_SUPPORT]!));
  });

  await rule("1) 조건은 손님에게서만 — 정해 둔 값만 받고, 모르는 값 · 손님이 말하지 않은 지역 · 나이는 버린다", async () => {
    const tool = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles().port });
    const schema = tool.input_schema as { properties: Record<string, { enum?: unknown[]; type?: string; items?: { enum?: unknown[] } }> };
    for (const key of ["stage", "region", "industry", "entity", "small"]) assert.ok(Array.isArray(schema.properties[key]?.enum), `${key} 는 정해 둔 값`);
    assert.ok(Array.isArray(schema.properties.traits?.items?.enum), "해당 사항은 정해 둔 값 목록");
    assert.ok(Array.isArray(schema.properties.benefit?.enum), "혜택 종류는 정해 둔 값");
    assert.equal(schema.properties.age?.type, "integer");
    assert.deepEqual(Object.keys(schema.properties).sort(), ["age", "benefit", "entity", "forget", "industry", "region", "small", "stage", "traits"]);
    assert.match(tool.description, /never guess/i, "설명이 짐작 금지를 말한다");
    // 모르는 값은 버린다 · 손님이 말하지 않은 지역(부산)과 나이(41)는 버린다
    const { box, port } = memoryProfiles();
    const guarded = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: port });
    const out = await call(guarded, ["서울에서 예비 창업 준비 중이에요. 받을 수 있는 지원사업 찾아 줘"], { region: "부산", stage: "pre", age: 41, industry: "rocket", traits: ["youth", "alien"] });
    assert.equal(box.profile.region, undefined, "말하지 않은 지역은 저장하지 않는다");
    assert.equal(box.profile.age, undefined, "말하지 않은 나이는 저장하지 않는다");
    assert.equal(box.profile.industry, undefined, "모르는 업종 값은 버린다");
    assert.equal(box.profile.traits, undefined, "해당 사항은 저장하지 않는다");
    assert.equal(box.profile.stage, "pre");
    assert.ok(Array.isArray(out.out.not_from_founder) && (out.out.not_from_founder as string[]).includes("region"), "버린 조건을 AI 에게 알린다");
    assert.ok((out.out.not_from_founder as string[]).includes("traits"), "손님이 말하지 않은 해당 사항(청년)은 버리고 알린다");
    assert.doesNotMatch(String(out.out.conditions), /청년/, "말하지 않은 해당 사항으로 가리지 않는다");
    // 손님이 말한 지역 · 나이(긴 이름도)는 받는다
    const said = memoryProfiles();
    await call(supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: said.port }), ["충청북도 청주에서 카페를 열려고 해요. 저는 34살이에요"], { region: "충북", age: 34 });
    assert.equal(said.box.profile.region, "충북");
    assert.equal(said.box.profile.age, undefined, "나이는 그 차례에만 쓰고 저장하지 않는다(2c)");
  });

  await rule("1b) 지역은 저장된 사업 정보의 지역 칸이 시 · 도 하나로 읽힐 때만 코드가 채운다(저장하지 않고 이번에만)", async () => {
    const { box, port } = memoryProfiles({}, "서울특별시 마포구");
    const out = await call(supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: port }), ["받을 수 있는 지원사업 찾아 줘"], {});
    assert.equal(out.out.status, "shown", "사업 정보의 지역만으로도 가린다");
    assert.equal(box.saves, 0, "사업 정보에서 읽은 지역은 조건으로 저장하지 않는다");
    const none = memoryProfiles({}, "온라인");
    const empty = await call(supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: none.port }), ["받을 수 있는 지원사업 찾아 줘"], {});
    assert.equal(empty.out.status, "need_conditions", "시 · 도로 읽히지 않으면 채우지 않는다");
  });

  await rule("2) 한 번 설정 — 넘긴 조건 저장 · 다음 부름은 저장된 조건으로 · 바꾼 조건은 덮는다 · 상태 덩어리에 실린다", async () => {
    const { box, port } = memoryProfiles();
    const tool = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: port });
    const first = await call(tool, ["서울에서 예비 창업 준비 중이에요"], { region: "서울", stage: "pre" });
    assert.deepEqual(box.profile, { stage: "pre", region: "서울" });
    assert.match(first.tail, /사업 조건\(서울 · 예비 창업\)은 적어 뒀어요\. 다음에는 다시 묻지 않을게요\./, "무엇을 적어 뒀는지 그대로 한 번 알린다");
    const again = await call(tool, ["지원사업 또 찾아 줘"], {});
    assert.equal(again.out.status, "shown", "조건 없이 불러도 저장된 조건으로");
    assert.equal(box.saves, 1, "바뀐 것이 없으면 다시 저장하지 않는다");
    assert.doesNotMatch(again.tail, /적어 뒀어요/, "새로 저장한 것이 없으면 저장 말이 없다");
    await call(tool, ["이제 부산으로 옮겼어요"], { region: "부산" });
    assert.deepEqual(box.profile, { stage: "pre", region: "부산" }, "바꾼 조건은 덮고 나머지는 그대로");
    const state = supportProfileState(box.profile, "");
    assert.match(state, /부산/); assert.match(state, /예비 창업/);
    assert.match(state, /never ask/i, "다시 묻지 말라는 줄");
    assert.equal(supportProfileState({}, ""), "", "빈 조건이면 상태 줄도 없다");
    // 상태 덩어리를 /api/talk 이 붙인다(소스 고정)
    const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
    assert.match(route, /supportStateLine\(/, "대화 길이 상태 덩어리에 조건 줄을 붙인다");
  });

  await rule("2b) 저장 칸 — 옛 줄도 읽힌다 · 이상한 값은 버린다 · 화면 저장 · 사업 지우기가 그 칸을 바꾸지 않는다 · 서버 쓰기 길로만 바뀐다", async () => {
    assert.equal(store.normalizeState({}).supportProfile, undefined, "칸 없는 옛 줄");
    assert.deepEqual(store.normalizeState({ supportProfile: { region: "서울", stage: "y99", age: "많음", hack: 1 } } as never).supportProfile, { region: "서울" }, "모르는 값은 버린다");
    assert.equal(store.normalizeState({ supportProfile: "서울" } as never).supportProfile, undefined);
    const owner = "rule-support-owner";
    const at = "2026-12-19T00:00:00.000Z";
    await store.savePlanState(owner, store.normalizeState({ plans: [{ id: "p1", title: "꽃집", planType: "x", createdAt: at, updatedAt: at, sections: {}, answers: {} }, { id: "p2", title: "빵집", planType: "x", createdAt: at, updatedAt: at, sections: {}, answers: {} }], activePlanId: "p1" }));
    await store.saveSupportProfile(owner, { region: "서울", stage: "pre" });
    assert.deepEqual((await store.loadPlanState(owner)).supportProfile, { stage: "pre", region: "서울" });
    // 화면이 보낸 상태(조건 칸 없음 · 다른 값)로 저장해도 서버 값 그대로
    await store.savePlanState(owner, store.normalizeState({ plans: [{ id: "p1", title: "꽃집 2", planType: "x", createdAt: at, updatedAt: "2026-12-19T01:00:00.000Z", sections: {}, answers: {} }] }));
    await store.savePlanState(owner, store.normalizeState({ supportProfile: { region: "제주" }, plans: [] } as never));
    assert.deepEqual((await store.loadPlanState(owner)).supportProfile, { stage: "pre", region: "서울" }, "화면 저장은 조건을 바꾸지 못한다");
    await store.deletePlanById(owner, "p2");
    const after = await store.loadPlanState(owner);
    assert.deepEqual(after.supportProfile, { stage: "pre", region: "서울" }, "사업 지우기가 조건을 지우지 않는다");
    assert.equal(after.plans.find((plan) => plan.id === "p1")?.title, "꽃집 2", "조건 쓰기 길이 사업을 되돌리지 않는다");
    await store.saveSupportProfile(owner, {});
    assert.equal((await store.loadPlanState(owner)).supportProfile, undefined, "빈 조건이면 칸을 지운다");
    assert.equal((await store.loadPlanState(owner)).plans.length, 1);
    // 마이그레이션 없음 — 이 일로 새 표 · 새 칸을 만들지 않는다
    const source = readFileSync(new URL("../lib/plan-builder/plan-server-store.ts", import.meta.url), "utf8");
    assert.match(source, /saveSupportProfile/);
  });

  await rule("2c) 사람 조건(나이 · 해당 사항)은 그 차례에만 — 도구도 저장 길도 읽는 길도 서버에 두지 않는다 · 저장 말은 적어 둔 사업 조건만 말한다", async () => {
    const { box, port } = memoryProfiles();
    const tool = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: port });
    const first = await call(tool, ["서울에서 예비 창업 준비 중인 청년이고 장애인이에요. 29살이에요"], { region: "서울", stage: "pre", age: 29, traits: ["youth", "disabled"] });
    assert.deepEqual(box.profile, { stage: "pre", region: "서울" }, "저장된 것은 사업 조건뿐");
    assert.match(String(first.out.conditions), /청년/, "이번 차례에는 말한 해당 사항으로 가린다"); assert.match(String(first.out.conditions), /장애인/); assert.match(String(first.out.conditions), /29/);
    assert.match(first.tail, /사업 조건\(서울 · 예비 창업\)은 적어 뒀어요/, "저장 말에 사람 조건이 없다");
    assert.doesNotMatch(first.tail.split("적어 뒀어요")[0].split("사업 조건(")[1] ?? "", /청년|장애인|29/, "적어 뒀다는 괄호 안에 사람 조건이 없다");
    // 사람 조건만 새로 말한 차례 — 저장하지 않고 저장 말도 없다
    const second = await call(tool, ["저 여성 창업자예요"], { traits: ["women"] });
    assert.equal(box.saves, 1, "사람 조건만으로는 저장하지 않는다"); assert.doesNotMatch(second.tail, /적어 뒀어요/);
    assert.match(String(second.out.conditions), /여성/); assert.doesNotMatch(String(second.out.conditions), /청년|장애인/, "앞 차례의 사람 조건은 남아 있지 않다(이번에 말한 것만)");
    // 저장 길 · 읽는 길 — 넘겨도, 옛 줄에 들어 있어도 서버 칸에는 사업 조건만
    const owner = "rule-support-personal";
    await store.saveSupportProfile(owner, { region: "서울", age: 29, traits: ["disabled", "women"] });
    assert.deepEqual((await store.loadPlanState(owner)).supportProfile, { region: "서울" }, "저장 길이 사람 조건을 뺀다");
    assert.deepEqual(store.normalizeState({ supportProfile: { stage: "pre", age: 41, traits: ["disabled"] } } as never).supportProfile, { stage: "pre" }, "읽는 길도 뺀다");
    await store.saveSupportProfile(owner, { age: 29, traits: ["youth"] });
    assert.equal((await store.loadPlanState(owner)).supportProfile, undefined, "사람 조건뿐이면 칸을 두지 않는다");
    // 상태 덩어리 — 사람 조건은 저장되지 않으니 이번 대화에서 말했으면 다시 넘기라고 AI 에게
    assert.match(supportProfileState({ region: "서울" }, ""), /never saved/i);
  });

  await rule("2d) 조건 지우기 — 손님의 이번 말에 지우라는 낱말이 있을 때만 지운다 · 코드가 한 줄 쓰고 차례가 끝난다", async () => {
    const { box, port } = memoryProfiles({ region: "서울", stage: "pre" });
    const tool = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: port });
    // AI 가 지어낸 지우기 — 손님 말에 그 낱말이 없으면 지우지 않고 평소대로 찾는다
    const guessed = await call(tool, ["지원사업 찾아 줘"], { forget: true });
    assert.deepEqual(box.profile, { region: "서울", stage: "pre" }, "지우지 않는다"); assert.equal(guessed.out.status, "shown");
    const cleared = await call(tool, ["적어 둔 지원사업 조건 지워 줘"], { forget: true });
    assert.deepEqual(box.profile, {}, "저장된 조건을 지운다"); assert.equal(cleared.out.status, "cleared"); assert.equal(cleared.out.narrated, true);
    assert.equal(cleared.tail, "적어 둔 지원사업 조건을 지웠어요."); assert.equal(cleared.cards.length, 0);
    assert.equal(typeof tool.ends === "function" ? tool.ends(cleared.out) : tool.ends, true, "지운 차례는 거기서 끝난다");
    const again = await call(tool, ["지원사업 찾아 줘"], {});
    assert.equal(again.out.status, "need_conditions", "지운 뒤에는 다시 가볍게 묻는다");
  });

  await rule("3) 빈 조건이면 공고를 늘어놓지 않는다 — 가벼운 질문 둘(지역 · 사업 상태) · 카드 · 코드 글 없음", async () => {
    const tool = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles().port });
    const out = await call(tool, ["받을 수 있는 지원사업 찾아 줘"], {});
    assert.equal(out.out.status, "need_conditions");
    assert.equal(out.cards.length, 0);
    assert.equal(out.tail, ""); assert.equal(out.say, "");
    assert.notEqual(out.out.narrated, true, "질문은 AI 가 쓴다");
    assert.match(String(out.out.note), /at most two/i);
    assert.match(String(out.out.note), /시·도|region/i); assert.match(String(out.out.note), /예비 창업|stage/i);
    assert.ok(!JSON.stringify(out.out).includes("공고"), "공고 제목을 싣지 않는다");
  });

  await rule("3b) 엔진 — 조건을 물어야 하는 차례(need_conditions)의 답은 도구 뒤에 쓴 물음: '찾아볼게요.' 한 줄만 남기고 닫지 않는다(약속 글은 거두고 한 번 더) · 도구 뒤에 물었으면 다시 부르지 않는다", async () => {
    // 2026-12-20 #955 를 main(#956 — 조회 도구는 도구 표 informs)에 맞추며 찾은 틈: 이 갈래는 코드가 글을 쓰지 않고(narrated 아님) 차례도 닫지 않는데 조회 표시가 없어 도구 앞 약속 글이 답으로 남았다
    const ASK = "어느 시·도에서 하시나요? 사업자등록 전인지도 알려 주세요.";
    // 운영처럼 — 차례 끝은 다음 말 제안(suggest_next)만 부르는 걸음(lib/talk/next-say.ts · 엔진은 그 걸음에서 '답 없는 차례'를 본다)
    const next = { id: "n1", name: "suggest_next", input: { says: ["서울에서 해요", "아직 사업자등록 전이에요", "3년 됐어요"] } };
    async function run(script: Array<{ text?: string; calls?: ToolTurnResult["calls"] }>) {
      const events: TalkEvent[] = [];
      const tool = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles().port });
      const tools = [...TALK_TOOLS.filter((item) => item.name !== FIND_SUPPORT), tool];
      const context = { ...contextOf(["받을 수 있는 지원사업 찾아 줘"], events), turn: undefined } as TalkToolContext;
      let calls = 0;
      const model: TalkModel = async (request) => { const given = script[calls++] ?? {}; if (given.text) request.onText(given.text); return step(request.textOnly === true ? [] : given.calls ?? []); };
      await runTalkTurn({ message: "받을 수 있는 지원사업 찾아 줘", history: [], state: "[상태]" }, { nextSay: true, model, system: "s", tools, context, maxSteps: 4 });
      const final = [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
      return { calls, final, cards: events.filter((event) => event.type === "card").length };
    }
    const promised = await run([{ text: "받을 수 있는 지원사업을 찾아볼게요.", calls: [{ id: "c1", name: FIND_SUPPORT, input: {} }] }, { calls: [next] }, { text: ASK, calls: [next] }]);
    assert.equal(promised.calls, 3, "약속 글 + 조건 없음 → 글 없이 끝나면 한 번 더 부른다");
    assert.equal(promised.final, ASK, "확정 답은 도구 뒤에 쓴 물음(약속 글이 남지 않는다)");
    assert.equal(promised.cards, 0, "공고 카드 없음");
    const asked = await run([{ calls: [{ id: "c1", name: FIND_SUPPORT, input: {} }] }, { text: ASK, calls: [next] }]);
    assert.equal(asked.calls, 2, "도구 뒤에 물었으면 다시 부르지 않는다"); assert.equal(asked.final, ASK);
    // 조회 표시는 이 갈래에만 — 코드가 글을 다 쓰는 갈래(보임 · 없음 · 못 받음 · 지움)는 narrated 라 엔진이 보지 않는다(4c)
    const informs = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles().port }).informs;
    assert.equal(typeof informs, "function", "결과에 따라 다르다(함수)");
    const check = informs as (result: unknown) => boolean;
    assert.equal(check({ status: "need_conditions" }), true);
    for (const status of ["shown", "none", "unavailable", "cleared"]) assert.equal(check({ status, narrated: true }), false, status);
  });

  await rule("3c) 손님이 조건을 말하면 바로 다시 찾는다 — 묻는 질문에 답했거나 목록을 본 뒤 조건을 더하거나 바꾸면 되묻지 않는다(도구 설명 · 결과 쪽지가 그 말을 한다)", async () => {
    // 2026-12-20 운영 앱: '서울이에요' → 공고 카드 → '아직 사업자등록 전이에요'에 AI 가 '등록 전 단계에 맞는 공고만 다시 골라 드릴까요?'라고 되물었다(손님이 한 번 더 눌러야 했다)
    const tool = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles({ region: "서울" }).port });
    const words = `${tool.when} ${tool.description}`;
    assert.match(words, /answers? (?:your|a) (?:condition )?question|gives or changes a (?:support )?condition/i, "조건을 말하거나 바꾸는 때도 이 도구의 때다");
    assert.match(words, /right away/i); assert.match(words, /never ask whether/i, "다시 찾을지 묻지 않는다");
    // 목록을 보인 결과 쪽지도 — 다음 말에 조건이 오면 바로 다시
    const shown = await call(tool, ["지원사업 찾아 줘"], {});
    assert.equal(shown.out.status, "shown");
    assert.match(String(shown.out.note), /call this tool again right away/i); assert.match(String(shown.out.note), /never ask whether/i);
    // 조건을 물은 결과 쪽지도 같다
    const asked = await call(supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles().port }), ["지원사업 찾아 줘"], {});
    assert.match(String(asked.out.note), /call this tool again/i);
  });

  await rule("4) 결과는 코드가 — 맞는 공고 먼저 · 마감 가까운 순 · 상한 · 제목 · 마감 · 누구 · 공식 주소 · 건수 한 줄 · 조건이 다른 공고 없음", async () => {
    const tool = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles({ region: "서울", stage: "pre" }).port });
    const out = await call(tool, ["받을 수 있는 지원사업 찾아 줘"], {});
    assert.equal(out.out.status, "shown"); assert.equal(out.out.narrated, true);
    const compare = compareOf(out.cards);
    assert.equal(compare.items.length, SUPPORT_SHOW_MAX, "상한");
    assert.ok(SUPPORT_SHOW_MAX <= 5);
    assert.deepEqual(compare.items.map((item) => item.name.split(" ")[0]), ["라", "나", "바", "마", "가"], "맞는 공고만 · 마감 가까운 순(마감일 없는 공고는 뒤)");
    for (const item of compare.items) {
      assert.match(item.url, /^https:\/\/www\.k-startup\.go\.kr\/notice\//, "공고의 공식 주소");
      assert.match(item.sub, /마감/, `마감: ${item.sub}`);
      assert.match(item.sub, /누구나/, `누구: ${item.sub}`);
    }
    assert.ok(!compare.items.some((item) => /부산공고|지역모름|주관기관/.test(item.name)), "맞는 공고가 있으면 확인 · 다른 공고는 카드에 없다");
    assert.match(out.tail, /맞는 공고 6건 · 확인이 필요한 공고 1건/, out.tail);
    assert.match(out.tail, /원문/, "자격은 원문에서");
    // 카드에 담을 수 없는 공고(주소가 비교 카드 한도보다 길다)는 건수에도 넣지 않는다 — 글의 '담았어요'와 카드 줄 수가 어긋나지 않는다(독립 대조 4)
    const long = `https://www.k-startup.go.kr/notice/${"가".repeat(600)}`;
    const one = await call(supportFinderTool({ available: () => true, snapshot: live([notice("긴주소", { url: long }), notice("보통", { endDate: day(4) })]), profiles: memoryProfiles({ region: "서울", stage: "pre" }).port }), ["지원사업 찾아 줘"], {});
    assert.equal(compareOf(one.cards).items.length, 1); assert.match(one.tail, /맞는 공고 1건/, one.tail);
    const onlyLong = await call(supportFinderTool({ available: () => true, snapshot: live([notice("긴주소", { url: long })]), profiles: memoryProfiles({ region: "서울", stage: "pre" }).port }), ["지원사업 찾아 줘"], {});
    assert.equal(onlyLong.cards.length, 0); assert.doesNotMatch(onlyLong.tail, /담았어요/, "카드가 없으면 담았다고 말하지 않는다");
    // AI 결과에는 제목 · 주소를 싣지 않는다(AI 가 옮겨 쓰지 않게)
    assert.ok(!/https?:|k-startup/.test(JSON.stringify(out.out)), "AI 결과에 주소 없음");
    assert.match(String(out.out.note), /turn ends/i);
    // 혜택 종류로 거르기 — 맞는 낱말이 없는 공고는 빠진다
    const loan = await call(tool, ["융자 받을 수 있는 공고 찾아 줘"], { benefit: "loan" });
    assert.equal(loan.out.status, "none"); assert.equal(loan.cards.length, 0);
    assert.match(loan.tail, /맞는 공고도, 확인이 필요한 공고도 지금은 없어요/);
  });

  await rule("4b) 맞는 공고가 없으면 그렇게 말하고 확인할 공고를 이유와 함께(마감 가까운 순) · 조건이 다른 공고 없음", async () => {
    const tool = supportFinderTool({ available: () => true, snapshot: live(NO_FIT), profiles: memoryProfiles({ region: "서울", stage: "pre" }).port });
    const out = await call(tool, ["받을 수 있는 지원사업 찾아 줘"], {});
    assert.equal(out.out.status, "shown");
    const compare = compareOf(out.cards);
    assert.deepEqual(compare.items.map((item) => item.name.split(" ")[0]), ["확인2", "확인1"]);
    for (const item of compare.items) assert.match(item.sub, /지역 확인이 필요해요/, item.sub);
    assert.match(out.tail, /맞는 공고 0건 · 확인이 필요한 공고 2건/);
    assert.match(out.tail, /딱 맞는 공고는 지금 없어/);
    assert.ok(!compare.items.some((item) => item.name.startsWith("다른")), "조건이 다른 공고는 보이지 않는다");
  });

  await rule("4c) 엔진 — 글은 코드가 모두 쓴다: AI 의 도구 앞 글은 거두고, AI 를 다시 부르지 않는다", async () => {
    const events: TalkEvent[] = [];
    const tool = supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles({ region: "서울", stage: "pre" }).port });
    const tools = [...TALK_TOOLS.filter((item) => item.name !== FIND_SUPPORT), tool];
    const context = { ...contextOf(["받을 수 있는 지원사업 찾아 줘"], events), turn: undefined } as TalkToolContext;
    let calls = 0;
    const model: TalkModel = async (request) => { calls += 1; if (calls === 1) { request.onText("지원사업을 찾아볼게요."); return step([{ id: "c1", name: FIND_SUPPORT, input: {} }]); } request.onText("덧붙이는 말"); return step(); };
    await runTalkTurn({ message: "받을 수 있는 지원사업 찾아 줘", history: [], state: "[상태]" }, { model, system: "s", tools, context, maxSteps: 4 });
    const final = [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
    assert.equal(calls, 1, "결과를 보여 준 뒤 AI 를 다시 부르지 않는다");
    assert.doesNotMatch(final, /찾아볼게요|덧붙이는 말/, final);
    assert.match(final, /맞는 공고 6건/, final);
    assert.ok(events.some((event) => event.type === "card" && event.card.kind === "compare"));
  });

  await rule("4d) 지역을 모르면 다른 지역 공고를 '맞는 공고'로 세지 않는다 — 전국 공고만 맞는 공고 · 지역 공고는 확인할 공고(줄에 그 지역 이름) · 지역을 알려 달라는 한 줄", async () => {
    // 2026-12-20 독립 대조: 사업 상태만 말한 손님에게 서울 공고 여섯을 '내 조건에 맞는 지원사업'으로 보였다(카드 줄에 지역도 없었다)
    const WITH_NATIONAL = [...NOTICES, notice("전국공고", { region: "전국", org: "중소벤처기업부", endDate: day(4) }), notice("시청공고", { region: "전국", org: "부산광역시", endDate: day(6) })];
    const both = await call(supportFinderTool({ available: () => true, snapshot: live(WITH_NATIONAL), profiles: memoryProfiles({ stage: "pre" }).port }), ["지원사업 찾아 줘"], {});
    assert.equal(both.out.fit, 1, "맞는 공고는 지자체가 아닌 전국 공고 하나");
    assert.deepEqual(compareOf(both.cards).items.map((item) => item.name), ["전국공고 창업 지원 공고"]);
    assert.match(both.tail, /맞는 공고 1건/); assert.match(both.tail, /시·도를 알려 주시면/, "지역을 알려 달라는 한 줄");
    // 전국 공고가 없으면 — 확인할 공고로, 줄마다 그 공고의 지역
    const only = await call(supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles({ stage: "pre" }).port }), ["지원사업 찾아 줘"], {});
    assert.equal(only.out.fit, 0, "지역을 모르면 서울 공고는 맞는 공고가 아니다");
    const compare = compareOf(only.cards);
    assert.match(compare.title, /확인이 필요한/);
    assert.ok(compare.items.length > 0);
    for (const item of compare.items) assert.match(item.sub ?? "", /(서울|부산) 공고예요|지역 확인이 필요해요/, `${item.name}: ${item.sub}`);
    assert.ok(compare.items.some((item) => /서울 공고예요/.test(item.sub ?? "")), "지역을 아는 공고는 그 이름을 줄에");
    // 지역을 알면 예전 그대로(4 · 4c) — 지역 한 줄도 없다
    const known = await call(supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles({ region: "서울", stage: "pre" }).port }), ["지원사업 찾아 줘"], {});
    assert.equal(known.out.fit, 6); assert.doesNotMatch(known.tail, /시·도를 알려 주시면/);
    // 사업 정보의 지역 칸으로 지역을 채운 차례도 '아는' 차례다
    const filled = await call(supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles({ stage: "pre" }, "서울시 마포구").port }), ["지원사업 찾아 줘"], {});
    assert.equal(filled.out.fit, 6); assert.doesNotMatch(filled.tail, /시·도를 알려 주시면/);
  });

  await rule("4e) 마감이 지난 공고는 세지도 보이지도 않는다 — 받아 둔 목록이 자정을 넘겨도(오늘 마감은 그대로) · 마감 한 마디가 지난 날을 '오늘 마감'이라 하지 않는다", async () => {
    // 2026-12-20 독립 대조 2차: 공고 목록은 6시간 받아 두고 받을 때만 지난 공고를 덜어 낸다 — 23시에 받은 목록을 새벽 1시에 쓰면 어제 마감된 공고가 '오늘 마감'으로 맨 위에 섰다
    const STALE = [...NOTICES, notice("어제마감", { endDate: day(-1) }), notice("사흘전마감", { endDate: day(-3) })];
    const out = await call(supportFinderTool({ available: () => true, snapshot: live(STALE), profiles: memoryProfiles({ region: "서울", stage: "pre" }).port }), ["지원사업 찾아 줘"], {});
    assert.equal(out.out.fit, 6, "지난 공고는 세지 않는다");
    const names = compareOf(out.cards).items.map((item) => item.name);
    assert.ok(!names.some((name) => /어제마감|사흘전마감/.test(name)), names.join(", "));
    const pick = talk.pickSupport(STALE, { region: "서울", stage: "pre" }, day(0));
    assert.ok(!pick.shown.some(({ notice: shown }) => /마감 창업/.test(shown.title)), "고르는 함수에서 덜어 낸다");
    // 확인할 공고 쪽(맞는 공고가 없을 때)도 같다
    const checkOnly = talk.pickSupport([notice("어제확인", { region: "", endDate: day(-1) }), notice("오늘확인", { region: "", endDate: day(0) })], { region: "서울" }, day(0));
    assert.deepEqual(checkOnly.shown.map(({ notice: shown }) => shown.id), ["오늘확인"]); assert.equal(checkOnly.check, 1);
    assert.match(talk.deadlineText(day(0), day(0)), /오늘/);
    assert.doesNotMatch(talk.deadlineText(day(-1), day(0)), /오늘/, "지난 날은 오늘 마감이 아니다");
  });

  await rule("1c) 나이는 손님 말에 나이로 적혔을 때만 — '○세 · ○살 · 나이 ○ · 만 ○' · 매출 · 자본금 · 날짜의 숫자는 나이가 아니다", () => {
    for (const line of ["저는 34살이에요", "대표 나이는 34", "만 34세예요", "34세 대표입니다", "나이: 34", "나이가 34예요"]) assert.equal(talk.profileFromInput({ age: 34 }, [line]).profile.age, 34, line);
    for (const line of ["자본금 34만 원이에요", "매출이 34백만 원", "12월 34일", "직원 34명", "34평 가게", "창업한 지 만 34개월", "만 34년 됐어요"]) {
      const out = talk.profileFromInput({ age: 34 }, [line]);
      assert.equal(out.profile.age, undefined, line); assert.ok(out.dropped.includes("age"), line);
    }
    // 2026-12-20 독립 대조 3차: 금액의 '만' 뒤 숫자 · 사람 수 · 세대 수도 나이가 아니다
    for (const [line, age] of [["월 5만 20개 팔아요", 20], ["직원 만 40명", 40], ["자본금 3천만 30평 매장", 30], ["34세대 아파트 상가", 34], ["매출 만 20회", 20]] as const) {
      assert.equal(talk.profileFromInput({ age }, [line]).profile.age, undefined, line);
    }
    for (const [line, age] of [["나이 만 34", 34], ["만34세", 34], ["올해 만 41살", 41]] as const) assert.equal(talk.profileFromInput({ age }, [line]).profile.age, age, line);
  });

  await rule("6b) 조건 한 마디의 낱말은 혼자 읽혀도 조건이다 — 모든 칸 · 모든 값(목록 화면에만 맞는 '아직 없음' · '그 밖' · '선택 안 함' 없음)", async () => {
    const { MATCH_STAGES, MATCH_INDUSTRIES, MATCH_ENTITIES, MATCH_TRAITS, MATCH_REGIONS } = await import("../lib/startup-info/match");
    const words: string[] = [
      ...MATCH_STAGES.map((stage) => talk.profileWords({ stage })), ...MATCH_INDUSTRIES.map((industry) => talk.profileWords({ industry })),
      ...MATCH_ENTITIES.map((entity) => talk.profileWords({ entity })), ...MATCH_TRAITS.map((trait) => talk.profileWords({ traits: [trait] })),
      ...MATCH_REGIONS.map((region) => talk.profileWords({ region })), talk.profileWords({ small: "yes" }), talk.profileWords({ small: "no" }), talk.profileWords({ age: 34 }),
    ];
    for (const word of words) {
      assert.ok(word.trim(), "빈 낱말 없음");
      assert.ok(!/^(아직 없음|그 밖|선택 안 함|없음|기타)$/.test(word), `혼자 읽히지 않는 낱말: ${word}`);
      assert.ok(!LATIN.test(word), word);
    }
    assert.equal(new Set(words).size, words.length, "값마다 다른 낱말");
    // 저장했다는 말에서도 — 손님이 '아직 없음 조건'을 읽지 않는다
    assert.doesNotMatch(talk.savedSay(talk.profileWords({ stage: "pre", entity: "none", industry: "general" })), /아직 없음|그 밖[^의]/);
  });

  await rule("2e) 손님으로 적어 둔 조건은 로그인해 계정으로 옮길 때 따라간다(계정에 조건이 없을 때) · 계정에 조건이 있으면 계정 것", async () => {
    const at = "2026-12-19T00:00:00.000Z";
    const plan = (id: string) => ({ id, title: id, planType: "x", createdAt: at, updatedAt: at, sections: {}, answers: {} });
    await store.savePlanState("rule-support-guest-a", store.normalizeState({ plans: [plan("g1")], activePlanId: "g1" }));
    await store.saveSupportProfile("rule-support-guest-a", { region: "부산", stage: "pre" });
    assert.equal(await store.claimGuestPlanState("rule-support-guest-a", "rule-support-account-a"), "claimed");
    assert.deepEqual((await store.loadPlanState("rule-support-account-a")).supportProfile, { stage: "pre", region: "부산" }, "계정에 조건이 없으면 손님 때 조건이 따라간다");
    await store.savePlanState("rule-support-account-b", store.normalizeState({ plans: [plan("a1")], activePlanId: "a1" }));
    await store.saveSupportProfile("rule-support-account-b", { region: "서울", stage: "y1" });
    await store.savePlanState("rule-support-guest-b", store.normalizeState({ plans: [plan("g2")], activePlanId: "g2" }));
    await store.saveSupportProfile("rule-support-guest-b", { region: "부산", stage: "pre" });
    assert.equal(await store.claimGuestPlanState("rule-support-guest-b", "rule-support-account-b"), "claimed");
    assert.deepEqual((await store.loadPlanState("rule-support-account-b")).supportProfile, { stage: "y1", region: "서울" }, "계정 조건이 있으면 계정 것");
    // 화면이 보낸 상태로는 여전히 바뀌지 않는다(2b) — 옮기기만 손님 줄의 서버 값을 읽는다
    await store.savePlanState("rule-support-account-b", store.normalizeState({ supportProfile: { region: "제주" }, plans: [] } as never));
    assert.deepEqual((await store.loadPlanState("rule-support-account-b")).supportProfile, { stage: "y1", region: "서울" });
  });

  await rule("5) 정직한 실패 — 꺼지면 도구가 AI 에게 가지 않는다 · 못 받으면 쉬운 한 줄(주소 · 열쇠 · 오류 글 없음)", async () => {
    const off = supportFinderTool({ available: () => false, snapshot: live(NOTICES), profiles: memoryProfiles().port });
    const context = contextOf([], []);
    assert.equal(readyTools([off], context).length, 0, "스위치 · 열쇠가 없으면 주지 않는다");
    // 기본 도구는 운영 설정 한 곳(startupInfoAvailable)을 본다 — 스위치 꺼짐 · 열쇠 없음이면 빠진다
    const listed = TALK_TOOLS.find((tool) => tool.name === FIND_SUPPORT)!;
    const saved = { ...process.env };
    try {
      for (const key of ["STARTUP_INFO_ENABLED", "DATA_GO_KR_SERVICE_KEY", "BIZINFO_API_KEY", "STARTUP_INFO_ENGINE", "SYNTHETIC_AUTH"]) delete process.env[key];
      assert.equal(listed.available?.(context), false, "꺼짐");
      process.env.STARTUP_INFO_ENABLED = "1";
      assert.equal(listed.available?.(context), false, "열쇠 없음");
      process.env.DATA_GO_KR_SERVICE_KEY = "test-key-value";
      assert.equal(listed.available?.(context), true, "스위치 + 열쇠");
    } finally { for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); }
    const SECRET = "SECRET-KEY-123";
    for (const snapshot of [async (): Promise<StartupInfoResult> => ({ ok: false }), async (): Promise<StartupInfoResult> => { throw new Error(`https://apis.data.go.kr/x?serviceKey=${SECRET}`); }, async () => null]) {
      const tool = supportFinderTool({ available: () => true, snapshot, profiles: memoryProfiles({ region: "서울" }).port });
      const out = await call(tool, ["지원사업 찾아 줘"], {});
      assert.equal(out.out.status, "unavailable");
      assert.equal(out.tail, "지원사업 공고를 지금은 불러오지 못했어요. 잠시 뒤에 다시 물어봐 주세요.");
      assert.equal(out.cards.length, 0);
      const all = JSON.stringify(out);
      assert.ok(!all.includes(SECRET) && !/https?:|serviceKey|Error|stack/.test(all), `새는 글 없음: ${all}`);
    }
  });

  await rule("6) 손님 글(코드 줄 · 카드 제목 · 설명 · 줄 아래 글)에 도구 이름 · 영문 낱말이 없다", async () => {
    const outs = [
      await call(supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles().port }), ["서울 예비 창업, 청년이고 34살, 식당이에요"], { region: "서울", stage: "pre", traits: ["youth"], age: 34, industry: "food_beverage", entity: "personal", small: "yes", benefit: "rnd" }),
      await call(supportFinderTool({ available: () => true, snapshot: live(NOTICES), profiles: memoryProfiles({ region: "서울", stage: "pre" }).port }), ["찾아 줘"], {}),
      await call(supportFinderTool({ available: () => true, snapshot: live(NO_FIT), profiles: memoryProfiles({ region: "서울", stage: "pre" }).port }), ["찾아 줘"], {}),
    ];
    for (const out of outs) {
      const lines = [out.tail, out.say, ...out.cards.flatMap((card) => card.kind === "compare" ? [card.title, card.line, card.compare.title, card.compare.line, card.compare.after ?? "", ...card.compare.items.flatMap((item) => [item.sub, item.source ?? ""])] : [])];
      for (const line of lines) assert.ok(!LATIN.test(line), `영문 · 도구 이름: ${line}`);
    }
    const state = supportProfileState({ region: "서울", industry: "food_beverage", traits: ["youth"] }, "");
    assert.match(state, /음식 · 식품/, "상태 줄의 조건도 쉬운 이름으로");
  });

  await rule("7) 예시 공고(가짜 엔진)는 실제 공고처럼 말하지 않는다", async () => {
    const { fakeStartupNotices } = await import("../lib/startup-info/fake");
    const tool = supportFinderTool({ available: () => true, snapshot: live(fakeStartupNotices(NOW), true), profiles: memoryProfiles({ region: "서울", stage: "pre" }).port });
    const out = await call(tool, ["지원사업 찾아 줘"], {});
    assert.match(out.tail, /^화면 확인용 예시 공고예요\. 실제 공고가 아니에요\./, out.tail);
    for (const card of out.cards) if (card.kind === "compare") assert.match(card.compare.title, /예시/, "카드 제목에도 예시");
    assert.equal(out.out.sample, true);
  });

  await rule("8) 읽기만 — 일 시작 · 신청 카드 · 바깥 호출 · 제출이 없다(소스 고정)", () => {
    const source = readFileSync(new URL("../lib/startup-info/talk.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!/\.work\b|work\?\.|start_work|applyCard|apply_request|\bfetch\(|submit/i.test(source), "읽기만");
  });

  if (failed) { console.log(`${failed} rule(s) failed`); process.exit(1); }
}
void main();
