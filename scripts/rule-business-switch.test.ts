import assert from "node:assert/strict";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 저장된 사업이 있는데 손님이 다른 사업을 말하면 한 번 묻는다 — 답하기 전에는 옛 사업에 적지 않고 계획서도 만들지 않는다(2026-12-13 사장님 결정).
 * 운영 마지막 점검: '중고 명품 가방'이 저장된 계정에서 '마포구에서 작은 카페 차리고 싶어' → 계획서가 가방으로 만들어져 가방 이름으로 모음함에 들어갔고,
 *   카페 사실('동네 주민')이 가방 사업에 섞였다. 뒤이어 지역을 말하지 않은 세탁소 손님의 세무사 비교에 앞 대화의 '마포구'가 실렸다.
 * 칸(표 data/talk/business-switch.json · lib/talk/business-switch.ts):
 *   1 저장된 A + 다른 사업 문장(save_facts) → 보기 칩 둘 · 물음 글 · 차례 끝 · 옛 사업에 사실 없음
 *   2 저장된 A + 다른 사업 문장(make_plan) → 계획서 카드 없음 · 같은 물음
 *   3 물었는데 답하지 않고 다른 말 → 그 사이에도 적지 않는다(다시 묻는다)
 *   4 [새 사업으로] → 코드가 새 사업을 만든다 · 그 차례 사실은 새 사업에
 *   5 [○○ 이어 가기] → 저장된 사업 그대로 · 다시 묻지 않고 적는다
 *   6 같은 사업 문장 → 묻지 않는다 · 7 저장된 사업 없음 → 묻지 않는다(사업을 만든다)
 *   8 한 사업의 지역은 다른 사업에 쓰지 않는다(가격 찾기 · 신청서 미리 채우기)
 *   9 지난 차례가 이 물음이면 엔진이 '서비스가 쓴 배경' 글로 본다(wrote)
 * 2026-12-13 구조(사장님: 낱말 땜질 말고 구조로) — AI 가 읽고 판단(save_facts business_relation · switch_choice), 코드가 따지고 실행(lib/talk/tools.ts businessSwitchStep 한 문):
 *  10 other 라도 손님 말에 없는 사업이면 묻지 않음 · 11 사전이 같다면 묻지 않음(거부권) · 12 사전 밖 업종끼리도 other 면 묻는다
 *  13 same 이면 사전이 다르다고 해도 묻지 않음 · 14 unsure 면 카드 없이 원래 사업 · 15 이상한 값은 무시(값 없음 → 예전 판단)
 *  16 글 답 new → 새 사업을 만들고 그 사업으로 · 17 old → 그대로 · 18 unsure → 한 번 더(이름 넣은 물음), 두 번이면 원래 사업 · 19 이상한 값 → 다시 묻기
 *  20 보기 글 정확 일치만 AI 없이 · 21 앞서 말한 사업이면 이름 넣어 묻고 그 말로 만든다 · 22 이미 물은 사업은 다시 묻지 않음
 *  23 첫마디 문보다 먼저 · 24 첫마디 문을 지나도 글 답은 본체가 · 25 운영 계획서 도구도 같은 문 · 26 상태 줄 · 27 엔진 한 차례 · 28 두 길이 같은 함수 · 29 물음 없는 switch_choice 무시 · 30 표에 답 정규식 없음
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const { loadBusiness, startBusiness } = await import("../lib/talk/business");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { settleSwitch, switchAsk, switchAnswer, switchNeeded, businessSaid } = await import("../lib/talk/business-switch");
  const { regionPlan } = await import("../lib/providers/tools");
  const { matchService } = await import("../lib/providers/services");
  const { currentRegion } = await import("../lib/apply/tool");
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const store = {
    async loadPlan(ownerHash: string, planId: string) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash: string, command: Parameters<typeof saveIntakeCommand>[1]) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const tool = (name: string) => TALK_TOOLS.find((item) => item.name === name)!;
  const OLD = "중고 명품 가방을 온라인으로 팔아보려고요";
  const CAFE = "마포구에서 작은 카페 차리고 싶어";
  const CAFE_FACT = { key: "customer", value: "동네 주민", quote: "동네 주민" };
  async function owner(name: string) {
    const started = await startBusiness(store as never, name, OLD);
    assert.ok(started.ok, "옛 사업을 만든다");
    return started.ok ? started.business.planId : "";
  }
  function ctx(name: string, planId: string | null, message: string, extra: Partial<TalkToolContext> = {}) {
    const events: Array<{ type: string; [key: string]: unknown }> = [];
    const turn = { say: [] as string[], question: "", cards: 0, message, owed: undefined as (() => string) | undefined };
    const context = { ownerHash: name, planId, said: [message], store, remoteAvailable: false, now: () => new Date("2026-12-13T08:00:00Z"), emit: (event: { type: string }) => events.push(event), turn, ...extra } as unknown as TalkToolContext;
    return { context, events, turn };
  }
  const known = async (name: string, planId: string) => JSON.stringify((await loadBusiness(store as never, name, planId))!.business.known);

  await rule("1 저장된 사업 + 다른 사업 문장(save_facts) → 보기 칩 둘 · 물음 · 차례 끝 · 옛 사업에 사실 없음", async () => {
    const name = "owner-switch-1", planId = await owner(name), before = await known(name, planId);
    const { context, events, turn } = ctx(name, planId, `${CAFE} 동네 주민이 주 손님이에요`);
    const result = await tool("save_facts").run!(context, { business: CAFE, facts: [CAFE_FACT] }, "c1") as Record<string, unknown>;
    const choices = events.find((event) => event.type === "choices") as { options?: string[] } | undefined;
    assert.ok(choices, `보기 칩: ${JSON.stringify(events)}`);
    assert.equal(choices!.options![0], "새 사업으로");
    assert.match(choices!.options![1]!, /이어 가기$/);
    assert.match(turn.owed?.() ?? "", /새 사업으로 시작할까요, 원래 사업\(.+\)으로 이어 갈까요\?/);
    assert.equal((tool("save_facts").ends as (out: unknown) => boolean)(result), true, "차례가 끝난다");
    assert.deepEqual(result.saved, []);
    assert.equal(await known(name, planId), before, "옛 사업에 카페 사실이 없다");
    assert.equal(events.filter((event) => event.type === "plan").length, 0, "사업을 바꾸지 않았다");
  });

  await rule("1b 사업 문장 없이 사실만 넘겨도 이번 말이 다른 사업이면 묻는다", async () => {
    const name = "owner-switch-1b", planId = await owner(name), before = await known(name, planId);
    const { context, events } = ctx(name, planId, `${CAFE} 동네 주민이 주 손님이에요`);
    await tool("save_facts").run!(context, { facts: [CAFE_FACT] }, "c1");
    assert.ok(events.some((event) => event.type === "choices"));
    assert.equal(await known(name, planId), before);
  });

  await rule("2 저장된 사업 + 다른 사업 문장(make_plan) → 계획서 카드 없음 · 같은 물음", async () => {
    const name = "owner-switch-2", planId = await owner(name);
    const { context, events } = ctx(name, planId, `${CAFE} 사업계획서 만들어 줘`);
    const result = await tool("make_plan").run!(context, {}, "c2");
    assert.equal(events.filter((event) => event.type === "card").length, 0, `카드 없음: ${JSON.stringify(events)}`);
    assert.ok(events.some((event) => event.type === "choices"));
    assert.equal((tool("make_plan").ends as (out: unknown) => boolean)(result), true);
  });

  await rule("3 물었는데 답하지 않고 다른 말 → 적지 않고 다시 묻는다", async () => {
    const name = "owner-switch-3", planId = await owner(name), before = await known(name, planId);
    const ask = switchAsk({ title: "중고 명품 가방" }).question;
    const history = [{ role: "user", text: CAFE }, { role: "assistant", text: ask }];
    const { context, events } = ctx(name, planId, "주 손님은 동네 주민이에요", { history });
    await tool("save_facts").run!(context, { facts: [CAFE_FACT] }, "c3");
    assert.ok(events.some((event) => event.type === "choices"));
    assert.equal(await known(name, planId), before);
    const plan = ctx(name, planId, "계획서 만들어 줘", { history });
    await tool("make_plan").run!(plan.context, {}, "c3b");
    assert.equal(plan.events.filter((event) => event.type === "card").length, 0, "계획서 카드 없음");
  });

  await rule("4 [새 사업으로] → 코드가 새 사업을 만든다 · 사실은 새 사업에 · 옛 사업은 그대로", async () => {
    const name = "owner-switch-4", planId = await owner(name), before = await known(name, planId);
    const ask = switchAsk({ title: "중고 명품 가방" });
    const history = [{ role: "user", text: CAFE }, { role: "assistant", text: ask.question }];
    assert.deepEqual(switchAnswer(history, ask.options[0]!), { choice: "new", sentence: CAFE });
    const settled = await settleSwitch({ history, message: ask.options[0]!, planId }, (sentence) => startBusiness(store as never, name, sentence) as never);
    assert.equal(settled?.choice, "new");
    assert.notEqual(settled!.planId, planId, "새 사업 번호");
    const { context, events } = ctx(name, settled!.planId, "주 손님은 동네 주민이에요", { history, businessSwitch: "new", said: [CAFE, ask.options[0]!, "주 손님은 동네 주민이에요"] });
    const result = await tool("save_facts").run!(context, { facts: [{ key: "customer", value: "동네 주민", quote: "동네 주민" }] }, "c4") as Record<string, unknown>;
    assert.equal(events.filter((event) => event.type === "choices").length, 0, "다시 묻지 않는다");
    assert.equal(result.business_switch, undefined);
    assert.equal(await known(name, planId), before, "옛 사업 그대로");
    assert.match(await known(name, settled!.planId), /카페/, "새 사업은 카페");
  });

  await rule("5 [○○ 이어 가기] → 저장된 사업 그대로 · 다시 묻지 않는다", async () => {
    const name = "owner-switch-5", planId = await owner(name);
    const ask = switchAsk({ title: "중고 명품 가방" });
    const history = [{ role: "user", text: CAFE }, { role: "assistant", text: ask.question }];
    let started = 0;
    const settled = await settleSwitch({ history, message: ask.options[1]!, planId }, async () => { started++; return { ok: false }; });
    assert.deepEqual(settled, { choice: "old", planId });
    assert.equal(started, 0, "새 사업을 만들지 않는다");
    const { context, events } = ctx(name, planId, ask.options[1]!, { history, businessSwitch: "old" });
    await tool("make_plan").run!(context, {}, "c5");
    assert.equal(events.filter((event) => event.type === "choices").length, 0);
  });

  await rule("6 같은 사업 문장 → 묻지 않는다 · 7 저장된 사업 없음 → 묻지 않고 사업을 만든다", async () => {
    const name = "owner-switch-6", planId = await owner(name);
    const same = ctx(name, planId, "중고 명품 가방은 20대 여성이 주 손님이에요");
    await tool("save_facts").run!(same.context, { business: "중고 명품 가방", facts: [{ key: "customer", value: "20대 여성", quote: "20대 여성" }] }, "c6");
    assert.equal(same.events.filter((event) => event.type === "choices").length, 0);
    const none = ctx("owner-switch-7", null, CAFE);
    await tool("save_facts").run!(none.context, { business: CAFE }, "c7");
    assert.equal(none.events.filter((event) => event.type === "choices").length, 0);
    assert.equal(none.events.filter((event) => event.type === "plan").length, 1, "사업을 만든다");
    assert.equal(switchAnswer([], "새 사업으로"), null, "물음이 없으면 답도 아니다");
    assert.equal(await settleSwitch({ history: [], message: "새 사업으로", planId: null }, async () => ({ ok: false })), null);
  });

  await rule("8 한 사업의 지역은 다른 사업에 쓰지 않는다(가격 찾기 · 신청서)", () => {
    const said = [CAFE, "동네 주민이 주 손님이에요", "세탁소 하려고요", "세무사 비교해 줘"];
    assert.deepEqual(businessSaid(said), said.slice(2));
    const row = matchService("세무사");
    if (row.regional) assert.equal(regionPlan(row, "", said).region, "", "세탁소 세무사 비교에 마포구 없음");
    assert.equal(currentRegion(said), "", "신청서 지역 칸에 마포구 없음");
    // 같은 사업 안에서는 앞 말의 지역을 그대로 쓴다(바뀐 것 없음)
    const one = [CAFE, "세무사 비교해 줘"];
    assert.deepEqual(businessSaid(one), one);
    if (row.regional) assert.match(regionPlan(row, "", one).region, /마포/);
  });

  await rule("9 지난 차례가 이 물음이면 서비스가 쓴 글(wrote)", () => {
    assert.equal(tool("save_facts").wrote?.(switchAsk({ title: "중고 명품 가방" }).question), true);
    assert.equal(tool("save_facts").wrote?.("가방 사업 이야기를 이어 갈게요."), false);
  });

  // ── 2026-12-13 구조: AI 가 읽고 판단(business_relation · switch_choice), 코드가 따지고 실행(businessSwitchStep 한 문) ──
  const { pendingSwitch, switchPendingState, switchAsked } = await import("../lib/talk/business-switch");
  const { planOptionalTools } = await import("../lib/talk/plan-optional");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const optional = (hadBusiness = true) => planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: true, needs: false, hadBusiness });
  const optTool = (name: string) => optional().find((item) => item.name === name)!;
  const DOG = "반려견 수제간식을 만들어 팔고 싶어요";
  const DRONE = "드론 촬영 대행을 해 보려고요";
  async function ownerOf(name: string, sentence: string) {
    const started = await startBusiness(store as never, name, sentence);
    assert.ok(started.ok, "저장된 사업을 만든다");
    return started.ok ? started.business.planId : "";
  }
  const choicesOf = (events: Array<{ type: string; [key: string]: unknown }>) => events.filter((event) => event.type === "choices") as unknown as Array<{ options: string[] }>;
  const plansOf = (events: Array<{ type: string; [key: string]: unknown }>) => events.filter((event) => event.type === "plan") as unknown as Array<{ planId: string; title: string }>;
  const askedFor = (saved = "중고 명품 가방", sentence = CAFE) => [{ role: "user", text: sentence }, { role: "assistant", text: switchAsk({ title: saved }).question }];

  await rule("10 AI 가 other 라 해도 그 사업 문장이 손님 말에 없으면 묻지 않고 · 적지 않는다(다시 넘기라는 메모)", async () => {
    const name = "owner-switch-10", planId = await owner(name), before = await known(name, planId);
    const { context, events } = ctx(name, planId, "가방 사진은 어떻게 찍어요?");
    const result = await tool("save_facts").run!(context, { business: "작은 카페", business_relation: "other", facts: [{ key: "customer", value: "20대", quote: "20대" }] }, "c10") as Record<string, unknown>;
    assert.equal(choicesOf(events).length, 0, "보기 칩 없음");
    assert.equal(result.business_switch, undefined);
    assert.match(String(result.error ?? ""), /founder's own words/, "다시 넘기라는 메모");
    assert.equal(await known(name, planId), before, "아무것도 적지 않는다");
  });

  await rule("11 사전 거부권 — AI 가 other 라 해도 사전이 저장된 사업과 같은 사업이라고 하면 묻지 않는다", async () => {
    const name = "owner-switch-11", planId = await owner(name);
    for (const [message, business] of [["명품 가방 사진은 어떻게 찍어요?", "명품 가방"], ["중고 명품 가방 가게 이름은 루프로 할래요", "중고 명품 가방 가게"]] as const) {
      const { context, events } = ctx(name, planId, message);
      const result = await tool("save_facts").run!(context, { business, business_relation: "other" }, "c11") as Record<string, unknown>;
      assert.equal(choicesOf(events).length, 0, `보기 칩 없음: ${message}`);
      assert.notEqual(result.business_switch, "asked", message);
    }
  });

  await rule("12 사전 밖 업종끼리도 AI 가 other(손님 말 그대로)면 묻는다 — 반려견 수제간식 ↔ 드론 촬영 대행", async () => {
    const name = "owner-switch-12", planId = await ownerOf(name, DOG), before = await known(name, planId);
    const { context, events, turn } = ctx(name, planId, DRONE);
    assert.equal(switchNeeded({ title: "반려견 수제간식" }, DRONE), false, "사전만으로는 모른다(예전 판단)");
    const result = await tool("save_facts").run!(context, { business: "드론 촬영 대행", business_relation: "other" }, "c12") as Record<string, unknown>;
    assert.equal(choicesOf(events).length, 1, "보기 칩");
    assert.equal(choicesOf(events)[0]!.options[0], "새 사업으로");
    assert.match(turn.owed?.() ?? "", /^새 사업으로 시작할까요, 원래 사업\(.+\)으로 이어 갈까요\?$/, "물음 바로 앞 말이 새 사업이면 이름 없는 물음");
    assert.equal((tool("save_facts").ends as (out: unknown) => boolean)(result), true, "차례가 끝난다");
    assert.equal(await known(name, planId), before, "옛 사업에 적지 않는다");
  });

  await rule("13 AI 가 same 이면 사전이 다르다고 해도 묻지 않는다(잘못 묻기가 더 나쁘다) · 사실은 저장된 사업에", async () => {
    const name = "owner-switch-13", planId = await owner(name);
    const message = "가방 매입은 카페 같은 데서 만나서 해요";
    const { context, events } = ctx(name, planId, message);
    await tool("save_facts").run!(context, { business_relation: "same", facts: [{ key: "customer", value: "직장인", quote: "만나서 해요" }] }, "c13");
    assert.equal(choicesOf(events).length, 0);
    assert.equal(context.planId, planId, "저장된 사업 그대로");
  });

  await rule("14 AI 가 unsure 면 카드 없이 원래 사업으로 간다 · 계획서 도구도 사전 판단을 다시 하지 않는다", async () => {
    const name = "owner-switch-14", planId = await owner(name);
    const message = `${CAFE} 동네 주민이 주 손님이에요`;
    const { context, events } = ctx(name, planId, message);
    const result = await tool("save_facts").run!(context, { business_relation: "unsure", facts: [CAFE_FACT] }, "c14") as Record<string, unknown>;
    assert.equal(choicesOf(events).length, 0, "보기 칩 없음");
    assert.ok(Array.isArray(result.saved), "원래 사업으로 저장 길");
    assert.equal(context.planId, planId);
    await tool("make_plan").run!(context, {}, "c14b");
    assert.equal(choicesOf(events).length, 0, "같은 차례 계획서 도구가 사전으로 다시 묻지 않는다");
  });

  await rule("15 이상한 판단 값은 무시한다(없는 것으로) — 사전 밖 업종이면 묻지 않고, 사전이 다르다면 예전처럼 묻는다", async () => {
    const dogOwner = "owner-switch-15a", dogPlan = await ownerOf(dogOwner, DOG);
    const odd = ctx(dogOwner, dogPlan, DRONE);
    await tool("save_facts").run!(odd.context, { business: "드론 촬영 대행", business_relation: "different" }, "c15");
    assert.equal(choicesOf(odd.events).length, 0, "'different' 는 표에 없는 값");
    const bagOwner = "owner-switch-15b", bagPlan = await owner(bagOwner);
    const legacy = ctx(bagOwner, bagPlan, CAFE);
    await tool("save_facts").run!(legacy.context, { business: CAFE, business_relation: 3 }, "c15b");
    assert.equal(choicesOf(legacy.events).length, 1, "값이 없으면 예전 판단(카페 ↔ 가방)");
  });

  await rule("16 글 답 switch_choice new → 그 차례에 새 사업을 만들고 그 사업으로 잇는다 · 사실은 새 사업에 · 옛 사업 그대로", async () => {
    const name = "owner-switch-16", planId = await owner(name), before = await known(name, planId);
    const history = askedFor();
    const message = "카페로 할게요 손님은 동네 주민이에요";
    const { context, events } = ctx(name, planId, message, { history, said: [CAFE, message] });
    const result = await tool("save_facts").run!(context, { switch_choice: "new", facts: [CAFE_FACT] }, "c16") as Record<string, unknown>;
    assert.equal(choicesOf(events).length, 0, "다시 묻지 않는다");
    assert.equal(plansOf(events).length, 1, "새 사업으로 바뀐다(plan 사건)");
    assert.notEqual(context.planId, planId, "지금 사업 번호가 새 사업");
    assert.equal(context.businessSwitch, "new");
    assert.equal(result.business_switch, "new");
    assert.equal(await known(name, planId), before, "옛 사업 그대로");
    const fresh = await loadBusiness(store as never, name, context.planId);
    assert.equal(fresh?.business.about, CAFE, "새 사업 문장은 물음을 낳은 손님 말");
    assert.match(JSON.stringify(fresh?.business.known), /동네 주민/, "사실은 새 사업에");
  });

  await rule("17 글 답 switch_choice old → 저장된 사업 그대로 · 새 사업 없음 · 사실은 저장된 사업에", async () => {
    const name = "owner-switch-17", planId = await owner(name);
    const history = askedFor();
    const message = "가방 계속할게요 손님은 20대 여성이에요";
    const { context, events } = ctx(name, planId, message, { history, said: [CAFE, message] });
    const result = await tool("save_facts").run!(context, { switch_choice: "old", facts: [{ key: "customer", value: "20대 여성", quote: "20대 여성" }] }, "c17") as Record<string, unknown>;
    assert.equal(choicesOf(events).length, 0);
    assert.equal(plansOf(events).length, 0, "새 사업을 만들지 않는다");
    assert.equal(context.planId, planId);
    assert.equal(result.business_switch, "old");
    assert.match(await known(name, planId), /20대 여성/);
  });

  await rule("18 글 답 unsure → 한 번 더 묻는다(새 사업 이름을 넣은 물음) · 두 번 물었으면 더 묻지 않고 원래 사업", async () => {
    const name = "owner-switch-18", planId = await owner(name), before = await known(name, planId);
    const first = askedFor();
    const again = ctx(name, planId, "음 둘 다?", { history: first, said: [CAFE, "음 둘 다?"] });
    await tool("save_facts").run!(again.context, { switch_choice: "unsure" }, "c18");
    assert.equal(choicesOf(again.events).length, 1, "한 번 더 묻는다");
    const second = again.turn.owed?.() ?? "";
    assert.ok(switchAsked(second), `물음 글: ${second}`);
    assert.match(second, /새 사업\(마포구에서 작은 카페…\)으로 시작할까요/, "다시 묻는 물음에는 새 사업 이름");
    assert.equal(await known(name, planId), before);
    const history = [...first, { role: "user", text: "음 둘 다?" }, { role: "assistant", text: second }];
    assert.equal(pendingSwitch(history)?.sentence, CAFE, "이름으로 새 사업 문장을 다시 찾는다");
    assert.equal(pendingSwitch(history)?.asks, 2);
    const third = ctx(name, planId, "모르겠어요", { history, said: [CAFE, "음 둘 다?", "모르겠어요"] });
    const result = await tool("save_facts").run!(third.context, { switch_choice: "unsure" }, "c18b") as Record<string, unknown>;
    assert.equal(choicesOf(third.events).length, 0, "세 번째는 묻지 않는다(무한 반복 막기)");
    assert.equal(third.context.businessSwitch, "old", "원래 사업");
    assert.equal(third.context.planId, planId);
    assert.match(String(result.note ?? ""), /asked twice/);
  });

  await rule("19 물음 뒤 이상한 switch_choice · 값 없음 → 고른 것으로 보지 않고 한 번 더 묻는다", async () => {
    const name = "owner-switch-19", planId = await owner(name);
    const { context, events } = ctx(name, planId, "둘 다 할래요", { history: askedFor(), said: [CAFE, "둘 다 할래요"] });
    await tool("save_facts").run!(context, { switch_choice: "both" }, "c19");
    assert.equal(choicesOf(events).length, 1);
    assert.equal(plansOf(events).length, 0, "새 사업을 만들지 않는다");
  });

  await rule("20 보기 글과 정확히 같은 답만 코드가 받는다(AI 없이) — 글로 한 답은 AI 몫", async () => {
    const history = askedFor();
    assert.equal(switchAnswer(history, "새 사업으로")?.choice, "new");
    assert.equal(switchAnswer(history, " 새 사업으로. ")?.choice, "new", "띄어쓰기 · 문장부호만 다름");
    assert.equal(switchAnswer(history, "중고 명품 가방 이어 가기")?.choice, "old");
    for (const said of ["새 사업으로 할게요", "카페로 할게요", "원래 사업", "기존 거요", "가방 이어 가요", "아까 거요"]) assert.equal(switchAnswer(history, said), null, said);
    let started = 0;
    const settled = await settleSwitch({ history, message: "카페로 할게요", planId: "p-20" }, async () => { started++; return { ok: false }; });
    assert.equal(settled, null, "글 답은 버튼 길에서 아무것도 바꾸지 않는다");
    assert.equal(started, 0);
  });

  await rule("21 앞서 말한 사업(이번 말이 아님)을 AI 가 other 로 넘기면 새 사업 이름을 넣어 묻고 · [새 사업으로] 는 그 말로 사업을 만든다", async () => {
    const name = "owner-switch-21", planId = await ownerOf(name, DOG);
    const history = [{ role: "user", text: DRONE }, { role: "assistant", text: "드론 촬영 대행을 해 보시려는군요.\n1. 주로 어떤 촬영인가요? (행사 · 부동산 · 광고)" }];
    const message = "기업 행사 위주로요";
    const { context, events, turn } = ctx(name, planId, message, { history, said: [DRONE, message] });
    await tool("save_facts").run!(context, { business: "드론 촬영 대행", business_relation: "other", facts: [{ key: "customer", value: "기업", quote: "기업 행사" }] }, "c21");
    assert.equal(choicesOf(events).length, 1, "묻는다");
    const question = turn.owed?.() ?? "";
    assert.match(question, /^새 사업\(드론 촬영 대행\)으로 시작할까요, 원래 사업\(.+\)으로 이어 갈까요\?$/);
    const asked = [...history, { role: "user", text: message }, { role: "assistant", text: question }];
    const made: string[] = [];
    const settled = await settleSwitch({ history: asked, message: "새 사업으로", planId }, async (sentence) => { made.push(sentence); return startBusiness(store as never, name, sentence) as never; });
    assert.equal(settled?.choice, "new");
    assert.deepEqual(made, [DRONE], "물음 바로 앞 말('기업 행사 위주로요')이 아니라 드론 문장");
    assert.match(switchPendingState(asked), /새 사업: "드론 촬영 대행을 해 보려고요"/);
  });

  await rule("22 그 사업 문장 뒤에 이미 물었으면(손님이 답함) 다시 묻지 않는다", async () => {
    const name = "owner-switch-22", planId = await owner(name);
    const history = [...askedFor(), { role: "user", text: "중고 명품 가방 이어 가기" }, { role: "assistant", text: "네, 가방 이야기를 이어 갈게요." }];
    const { context, events } = ctx(name, planId, "사진은 어떻게 찍어요?", { history, said: [CAFE, "중고 명품 가방 이어 가기", "사진은 어떻게 찍어요?"] });
    await tool("save_facts").run!(context, { business: CAFE, business_relation: "other" }, "c22");
    assert.equal(choicesOf(events).length, 0);
  });

  await rule("23 첫마디 문(운영 기본 도구) — 저장된 사업이 다르고 AI 가 other 면 첫마디보다 먼저 묻는다 · 판단 값이 없으면 첫마디 그대로", async () => {
    const name = "owner-switch-23", planId = await ownerOf(name, DOG);
    const asked = ctx(name, planId, DRONE);
    const out = await optTool("save_facts").run!(asked.context, { business: DRONE, business_relation: "other" }, "c23") as Record<string, unknown>;
    assert.equal(out.business_switch, "asked");
    assert.equal(choicesOf(asked.events).length, 1);
    assert.notEqual((asked.turn as { opening?: boolean }).opening, true, "첫마디 차례가 아니다");
    const plain = ctx(name, planId, DRONE);
    const opening = await optTool("save_facts").run!(plain.context, { business: DRONE }, "c23b") as Record<string, unknown>;
    assert.equal(opening.opening, true, "판단 값이 없으면 예전 첫마디 그대로");
    assert.equal(choicesOf(plain.events).length, 0);
  });

  await rule("24 첫마디 문 — 물음 뒤 글 답(switch_choice new)에 사업 문장을 함께 넘겨도 본체의 한 문이 받는다", async () => {
    const name = "owner-switch-24", planId = await ownerOf(name, DOG);
    const history = askedFor("반려견 수제간식", DRONE);
    const message = "드론으로 해 볼게요";
    const { context, events } = ctx(name, planId, message, { history, said: [DRONE, message] });
    const out = await optTool("save_facts").run!(context, { business: "드론", switch_choice: "new" }, "c24") as Record<string, unknown>;
    assert.equal(out.business_switch, "new");
    assert.equal(plansOf(events).length, 1);
    assert.equal((await loadBusiness(store as never, name, context.planId))?.business.about, DRONE);
  });

  await rule("25 운영 계획서 도구(옵션) — AI 가 other 면 계획서 카드 대신 묻고, same 이면 묻지 않는다", async () => {
    const name = "owner-switch-25", planId = await ownerOf(name, DOG);
    const message = "드론 촬영 대행 사업계획서 만들어 줘";
    const other = ctx(name, planId, message);
    const result = await optTool("make_plan").run!(other.context, { business_relation: "other", business: "드론 촬영 대행" }, "c25");
    assert.equal(other.events.filter((event) => event.type === "card").length, 0, "계획서 카드 없음");
    assert.equal(choicesOf(other.events).length, 1);
    assert.equal((optTool("make_plan").ends as (out: unknown) => boolean)(result), true);
    const same = ctx(name, planId, "간식 사업계획서 만들어 줘");
    await optTool("make_plan").run!(same.context, { business_relation: "same" }, "c25b");
    assert.equal(choicesOf(same.events).length, 0, "같은 사업이면 묻지 않는다");
  });

  await rule("26 상태 줄 — 물음 뒤 보기를 누르지 않은 차례에만 '물어 둔 것'(새 · 원래)과 switch_choice 안내, 물음 글은 이름 넣은 것도 서비스가 쓴 글(wrote)", () => {
    const line = switchPendingState(askedFor());
    assert.match(line, /^\[사업 바꾸기 물음 — 손님 답을 기다림\] 새 사업: "마포구에서 작은 카페 차리고 싶어" \/ 원래 사업: "중고 명품 가방"/);
    assert.match(line, /switch_choice/);
    assert.equal(switchPendingState([{ role: "user", text: CAFE }, { role: "assistant", text: "카페 이야기를 해 볼게요." }]), "");
    assert.equal(switchPendingState([]), "");
    const named = switchAsk({ title: "반려견 수제간식" }, "드론 촬영 대행").question;
    assert.equal(tool("save_facts").wrote?.(named), true);
  });

  await rule("27 엔진 한 차례 — AI 가 글을 쓰고 other 로 저장 도구를 부르면 확정 답은 물음 한 문장 · 보기 칩 둘 · 더 부르지 않는다", async () => {
    const name = "owner-switch-27", planId = await ownerOf(name, DOG);
    const events: Array<{ type: string; [key: string]: unknown }> = [];
    const context = { ownerHash: name, planId, said: [DRONE], history: [], store, remoteAvailable: false, now: () => new Date("2026-12-13T08:00:00Z"), emit: (event: { type: string }) => events.push(event) } as unknown as TalkToolContext;
    let calls = 0;
    const model = async (request: { onText(chunk: string): void }) => {
      calls++;
      request.onText("드론 촬영 대행을 해 보시려는군요.\n1. 주로 어떤 촬영인가요? (행사 · 부동산 · 광고)");
      return { ok: true as const, content: [], text: "", calls: [{ id: "t1", name: "save_facts", input: { business: DRONE, business_relation: "other" } }], stopReason: "tool_use", usage: null };
    };
    await runTalkTurn({ message: DRONE, history: [], state: "[상태]" }, { model: model as never, system: "s", tools: optional(), context, maxSteps: 4 });
    const final = events.findLast((event) => event.type === "assistant") as { text: string } | undefined;
    assert.equal(calls, 1, "AI 를 다시 부르지 않는다");
    assert.match(final?.text ?? "", /^새 사업으로 시작할까요, 원래 사업\(.+\)으로 이어 갈까요\?$/, `확정 답: ${JSON.stringify(final?.text)}`);
    assert.deepEqual((events.find((event) => event.type === "choices") as { options?: string[] } | undefined)?.options?.[0], "새 사업으로");
  });

  await rule("28 버튼 길과 글 답 길은 같은 함수(takeSwitch → startBusiness)로 같은 새 사업을 만든다", async () => {
    const name = "owner-switch-28", planId = await owner(name);
    const history = askedFor();
    const byButton = await settleSwitch({ history, message: "새 사업으로", planId }, (sentence) => startBusiness(store as never, name, sentence) as never);
    const { context } = ctx(name, planId, "카페요", { history, said: [CAFE, "카페요"] });
    await tool("save_facts").run!(context, { switch_choice: "new" }, "c28");
    const button = await loadBusiness(store as never, name, byButton!.planId), text = await loadBusiness(store as never, name, context.planId);
    assert.equal(button?.business.about, text?.business.about, "같은 사업 문장");
    assert.equal(button?.business.title, text?.business.title, "같은 이름");
  });

  await rule("29 물음이 없는데 switch_choice 만 오면 무시한다 · 저장된 사업이 없으면 판단 값이 있어도 묻지 않는다", async () => {
    const name = "owner-switch-29", planId = await owner(name);
    const stray = ctx(name, planId, "새로 할게요");
    await tool("save_facts").run!(stray.context, { switch_choice: "new" }, "c29");
    assert.equal(plansOf(stray.events).length, 0, "새 사업을 만들지 않는다");
    assert.equal(stray.context.planId, planId);
    const none = ctx("owner-switch-29b", null, CAFE);
    await tool("save_facts").run!(none.context, { business: CAFE, business_relation: "other" }, "c29b");
    assert.equal(choicesOf(none.events).length, 0, "저장된 사업 없음 → 묻지 않고 만든다");
    assert.equal(plansOf(none.events).length, 1);
  });

  await rule("30 표 — 답 정규식(newAnswer · oldAnswer)은 없다: 버튼 글 정확 일치만 코드, 판단은 AI", async () => {
    const raw = (await import("../data/talk/business-switch.json")).default as Record<string, unknown>;
    assert.equal(raw.newAnswer, undefined);
    assert.equal(raw.oldAnswer, undefined);
    const schema = (tool("save_facts").input_schema as { properties: Record<string, { enum?: string[] }> }).properties;
    assert.deepEqual(schema.business_relation?.enum, ["same", "other", "unsure"]);
    assert.deepEqual(schema.switch_choice?.enum, ["new", "old", "unsure"]);
  });

  // ── 2026-12-13 실제 AI 40칸 1회차 o2 · o15: AI 가 save_facts 없이 첫마디 질문만 쓰고 끝냄 → 판단 값도 문도 돌지 않았다(운영에서도 같은 일) ──
  // 안전망 한 곳(엔진 마무리 → save_facts 의 missed): 저장 도구 · 계획서 도구를 부르지 않고 끝났고 · 답이 첫마디 질문이고 · 이번 말이 사업을 말하고(statesBusiness) ·
  //   사전이 저장된 사업과 다르다고 확실히 알 때만(둘 다 종류 있음 · 겹침 없음) 그 질문 대신 바꾸기 물음. 사전이 모르면 아무것도 하지 않는다
  type Scripted = { text?: string; calls?: Array<{ id: string; name: string; input: Record<string, unknown> }> };
  async function engineTurn(name: string, saved: string | null, message: string, steps: Scripted[], history: Array<{ role: string; text: string }> = []) {
    const planId = saved ? await ownerOf(name, saved) : null;
    const before = planId ? await known(name, planId) : "";
    const events: Array<{ type: string; [key: string]: unknown }> = [];
    const context = { ownerHash: name, planId, said: [...history.filter((item) => item.role === "user").map((item) => item.text), message], history, store, remoteAvailable: false, now: () => new Date("2026-12-13T08:00:00Z"), emit: (event: { type: string }) => events.push(event) } as unknown as TalkToolContext;
    let calls = 0;
    const model = async (request: { onText(chunk: string): void }) => {
      const step = steps[calls++] ?? {};
      if (step.text) request.onText(step.text);
      return { ok: true as const, content: [], text: step.text ?? "", calls: step.calls ?? [], stopReason: step.calls?.length ? "tool_use" : "end_turn", usage: null };
    };
    await runTalkTurn({ message, history: history as never, state: "[상태]" }, { model: model as never, system: "s", tools: optional(Boolean(saved)), context, maxSteps: 4, nextSay: true });
    const final = (events.findLast((event) => event.type === "assistant") as { text: string } | undefined)?.text ?? "";
    return { final, events, calls, context, planId, oldKept: planId ? (await known(name, planId)) === before : true };
  }
  const FLOWER = "동네에 작은 꽃집을 열고 싶어요", POTTERY = "수제 도자기 그릇을 만들어 팔아 볼까 해요";
  const FLOWER_OPEN = "동네에 작은 꽃집을 열고 싶으시군요.\n1. 어떤 꽃집을 생각하세요? (생화 소매 · 꽃 구독 · 화환)\n2. 주로 어떤 손님을 생각하세요? (동네 주민 · 근처 직장인 · 선물 손님)";
  const POTTERY_OPEN = "수제 도자기 그릇을 만들어 파는 사업을 해 보고 싶으신 거군요.\n1. 손님은 어디서 만나실 생각인가요? (온라인 · 공방 판매 · 플리마켓)\n2. 어떤 그릇을 주로 만드실 건가요? (식기 · 화분 · 소품)";
  const SAVED_OPEN = "말씀하신 사업 잘 들었어요.\n1. 어디에서 하실 생각인가요?\n2. 주로 어떤 손님을 생각하세요?";
  const SWITCH_LINE = /^새 사업으로 시작할까요, 원래 사업\(.+\)으로 이어 갈까요\?$/;

  await rule("31 안전망 — 도구 없이 첫마디 질문만 쓰고 끝나도(o2 드론 → 꽃집 · o15 유튜브 편집 → 도자기) 사전이 확실히 다르면 그 질문 대신 바꾸기 물음 · 보기 칩 · AI 한 번 · 옛 사업 그대로", async () => {
    for (const [index, saved, message, open] of [[1, DRONE, FLOWER, FLOWER_OPEN], [2, "유튜브 영상 편집 대행을 하고 있어요", POTTERY, POTTERY_OPEN]] as const) {
      const got = await engineTurn(`owner-switch-31-${index}`, saved, message, [{ text: open }], [{ role: "user", text: saved }, { role: "assistant", text: SAVED_OPEN }]);
      assert.equal(got.calls, 1, "AI 를 다시 부르지 않는다");
      assert.match(got.final, SWITCH_LINE, `확정 답(첫마디 질문을 거둠): ${JSON.stringify(got.final)}`);
      assert.equal(choicesOf(got.events)[0]?.options[0], "새 사업으로");
      assert.equal(got.context.planId, got.planId, "사업을 바꾸지 않는다(답을 기다림)");
      assert.ok(got.oldKept, "옛 사업에 적지 않는다");
      assert.equal(got.events.filter((event) => event.type === "next").length, 0, "다음 말 칩을 겹쳐 내지 않는다");
    }
  });

  await rule("32 안전망 — 다음 말 제안(suggest_next)만 함께 불러도 같다(도구 표의 저장 도구는 부르지 않음)", async () => {
    const got = await engineTurn("owner-switch-32", DRONE, FLOWER, [{ text: FLOWER_OPEN, calls: [{ id: "n1", name: "suggest_next", input: { says: ["생화 소매요"] } }] }], [{ role: "user", text: DRONE }, { role: "assistant", text: SAVED_OPEN }]);
    assert.match(got.final, SWITCH_LINE, `확정 답: ${JSON.stringify(got.final)}`);
    assert.equal(choicesOf(got.events).length, 1);
  });

  await rule("33 안전망은 사전이 모르면 아무것도 하지 않는다(반려견 수제간식 → 드론 촬영 대행) · 저장된 사업이 없으면 · 물음 뒤 차례면 · 계획서 도구를 불렀으면 그대로", async () => {
    const unknownPair = await engineTurn("owner-switch-33a", DOG, DRONE, [{ text: "드론 촬영 대행을 해 보시려는군요.\n1. 주로 어떤 촬영인가요? (행사 · 부동산 · 광고)" }]);
    assert.equal(choicesOf(unknownPair.events).length, 0, "사전이 모른다 — 묻지 않는다");
    assert.match(unknownPair.final, /드론 촬영 대행/, "AI 답 그대로");
    const none = await engineTurn("owner-switch-33b", null, FLOWER, [{ text: FLOWER_OPEN }]);
    assert.equal(choicesOf(none.events).length, 0, "저장된 사업 없음");
    const pendingHistory = [{ role: "user", text: DRONE }, { role: "assistant", text: SAVED_OPEN }, { role: "user", text: FLOWER }, { role: "assistant", text: switchAsk({ title: "드론 촬영 대행" }).question }];
    const pending = await engineTurn("owner-switch-33c", DRONE, "꽃집을 열고 싶다니까요", [{ text: FLOWER_OPEN }], pendingHistory);
    assert.equal(choicesOf(pending.events).length, 0, "물음 뒤 차례는 안전망이 다시 묻지 않는다(되풀이 없음 — 글 답은 AI 의 switch_choice 몫)");
    const plan = await engineTurn("owner-switch-33d", DRONE, `${FLOWER} 계획서도 만들어 줘`, [{ calls: [{ id: "p1", name: "make_plan", input: { business_relation: "same" } }] }, { text: FLOWER_OPEN }]);
    assert.equal(choicesOf(plan.events).length, 0, "계획서 도구가 판단 값을 받았다 — 안전망은 다시 보지 않는다");
  });

  await rule("34 안전망은 같은 사업 말을 잘못 묻지 않는다 — 사전이 다르다고 잘못 보는 말(s3 '판매는 강남 쪽에서 직거래도 하려고요')도 답이 첫마디 질문이 아니면 · 물음 말이면 그대로", async () => {
    const BAG = "중고 명품 가방을 온라인으로 팔아보려고요", S3 = "판매는 강남 쪽에서 직거래도 하려고요";
    assert.equal(switchNeeded({ title: BAG }, S3), true, "사전은 이 말을 다른 사업으로 잘못 본다");
    const words = await engineTurn("owner-switch-34a", BAG, S3, [{ text: "강남 직거래는 안전한 장소에서 만나고, 정품 확인서를 함께 보여 주시면 좋아요." }], [{ role: "user", text: BAG }, { role: "assistant", text: SAVED_OPEN }]);
    assert.equal(choicesOf(words.events).length, 0, "답이 첫마디 질문이 아니면 묻지 않는다");
    const question = await engineTurn("owner-switch-34b", "마포구에서 작은 카페 차리고 싶어", "원두는 어디서 사는 게 좋아요?", [{ text: "원두는 로스터리와 직접 거래하는 게 좋아요.\n1. 하루에 몇 잔 정도 생각하세요? (50잔 · 100잔 · 200잔)" }]);
    assert.equal(choicesOf(question.events).length, 0, "사업을 말하지 않은 물음");
  });

  await rule("35 지침 — 저장된 사업이 있고 다른 사업 첫마디면 첫마디 질문보다 먼저 save_facts(business_relation)를 부르라고 첫마디 규칙(biz-start)에 적혀 있다", async () => {
    const { GENERAL_BUSINESS_SPECIAL } = await import("../lib/talk/prompt");
    const start = GENERAL_BUSINESS_SPECIAL.find((item) => item.id === "biz-start")?.text ?? "";
    assert.match(start, /business is already saved[^.]*different business[^.]*call save_facts first[^.]*business_relation "other"/);
    const missed = (tool("save_facts") as { missed?: unknown }).missed;
    assert.equal(typeof missed, "function", "저장 도구에 안전망(missed)이 있다");
    assert.equal((optTool("save_facts") as { missed?: unknown }).missed, missed, "운영 기본 도구(첫마디 문)도 같은 안전망");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-business-switch: all rules passed");
}
void main();
