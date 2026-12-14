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
 *  10 버튼 대신 글로 답해도 알아듣는다(새 문장 · 저장된 사업과 같은 사업이면 그쪽, 짧은 표 패턴) — 둘 다거나 아무것도 아니면 답이 아니다
 *  11 업종 사전 밖 사업끼리도 묻는다 — 핵심 명사가 하나도 겹치지 않고 이번 말이 사업을 말할 때만
 *  12 같은 사업 표현은 묻지 않는다(잘못 묻기가 더 나쁘다)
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

  await rule("10 글로 답해도 알아듣는다 · 둘 다거나 모르면 답이 아니다", () => {
    const saved = { title: "중고 명품 가방", about: OLD };
    const history = [{ role: "user", text: CAFE }, { role: "assistant", text: switchAsk(saved).question }];
    const cases: Array<[string, "new" | "old" | null]> = [
      ["카페로 할게요", "new"], ["카페요", "new"], ["새로 할게요", "new"], ["새로 시작", "new"], ["처음부터 할래요", "new"],
      ["가방 계속할게요", "old"], ["원래 거요", "old"], ["전에 하던 거", "old"], ["그대로 가방으로 할게요", "old"], ["중고 명품 가방 이어 가기", "old"],
      ["새 사업으로", "new"], ["음 잘 모르겠어요", null], ["카페 말고 가방 계속할게요", null], ["주 손님은 동네 주민이에요", null],
    ];
    for (const [said, want] of cases) assert.equal(switchAnswer(history, said, saved)?.choice ?? null, want, said);
    // 사전 밖 사업끼리도 명사로 알아듣는다
    const dog = { title: "반려견 수제간식" };
    const h2 = [{ role: "user", text: "드론 촬영 대행을 해 보려고요" }, { role: "assistant", text: switchAsk(dog).question }];
    assert.equal(switchAnswer(h2, "드론 쪽으로 갈게요", dog)?.choice, "new");
    assert.equal(switchAnswer(h2, "수제간식 할게요", dog)?.choice, "old");
  });

  await rule("11 업종 사전 밖 사업끼리도 묻는다(명사가 하나도 겹치지 않을 때)", () => {
    const pairs: Array<[string, string]> = [
      ["반려견 수제간식", "중고 명품 가방을 온라인으로 팔아보려고요"],
      ["중고 명품 가방", "반려견 수제간식을 만들어 팔고 싶어요"],
      ["드론 촬영 대행", "동네에서 꽃집을 차리고 싶어요"],
      ["꽃집", "드론 촬영 대행 사업을 시작하려고요"],
      ["수제 캔들 공방", "유튜브 편집 대행을 해 보려고요"],
      ["캠핑카 대여", "어린이 코딩 교실을 열고 싶어요"],
    ];
    for (const [title, sentence] of pairs) assert.equal(switchNeeded({ title }, sentence), true, `${title} ↔ ${sentence}`);
  });

  await rule("12 같은 사업 표현은 묻지 않는다", () => {
    const bag = { title: "중고 명품 가방", about: OLD };
    const dog = { title: "반려견 수제간식", about: "반려견 수제간식을 만들어 팔고 싶어요" };
    const drone = { title: "드론 촬영 대행" };
    const same: Array<[{ title: string; about?: string }, string]> = [
      [bag, "가방 가게 이름 정했어"], [bag, "그 온라인 가게"], [bag, "명품 가방 사진은 어떻게 찍어요?"], [bag, "중고 가방 매입은 어디서 해요?"],
      [bag, "온라인 가게 열려고요"], [bag, "가방 사업 계획서 만들어 줘"], [dog, "간식 가게 이름 정했어요"], [dog, "반려견 간식 포장은 어떻게 해요?"],
      [dog, "강아지 수제간식 팔고 싶어요"], [drone, "드론 촬영 단가는 얼마로 할까요?"], [drone, "촬영 대행 시작하려고요"], [bag, "주 손님은 20대 여성이에요"],
    ];
    for (const [saved, sentence] of same) assert.equal(switchNeeded(saved, sentence), false, `${saved.title} ↔ ${sentence}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-business-switch: all rules passed");
}
void main();
