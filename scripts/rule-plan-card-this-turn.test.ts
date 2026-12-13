import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkCard, TalkEvent, TalkHistoryTurn } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 손님이 계획서를 원하는 차례에는 그 차례에 계획서 카드가 나온다 — "앞에서 띄운 카드를 누르라"는 답으로 대신하지 않는다.
 * 2026-12-13 운영(저장된 사업 '수제간식'이 있는 계정): "카페 창업 사업계획서 만들어 줘" → 사업 바꾸기 물음 → [새 사업으로] →
 *   AI 말풍선 "나머지 값은 제가 임시로 정해 두었고, 나중에 바꿀 수 있어요." / "계획서 카드는 앞에서 이미 띄웠어요. 그 카드를 눌러 주시면 이어서 만들어요." — 근처 어디에도 카드가 없었다.
 *   ☰ › 사업계획서("사업계획서 만들어 줘")를 누르자 그제야 카드가 떴다.
 * 까닭(코드): ① '이미 권했다 · 거절했다'를 대화 전체에서 셌다 — 앞 사업(수제간식) 때 띄운 카드가 새 사업(카페)의 계획서를 '이미 권함'으로 막았다(make_plan refused "already offered").
 *   ② 사업 바꾸기 물음은 계획서 부탁을 가로막고 묻는데, 답한 차례('새 사업으로')는 계획서를 원하는 말로 보지 않았다 — 물음이 멈춘 부탁이 이어지지 않았다.
 *   ③ AI 가 카드 없이 "앞에서 띄운 카드를 누르라"고 말해도 코드가 그대로 냈다.
 * 칸(가짜 AI · 실제 AI 0원 · /api/talk 와 같은 연결 — 보기 칩 답은 settleSwitch, 상태는 planOfferState(지난 대화, 이번 말, 지금 사업)):
 *   1 [새 사업으로](버튼) 차례 — AI 가 make_plan 을 부르면 새 사업의 카드 · 앞 사업 때 띄운 카드가 있어도
 *   2 [새 사업으로] 차례 — AI 가 make_plan 을 부르지 않고 "앞에서 띄웠어요 · 그 카드를 눌러"만 써도 코드가 카드를 낸다 · '앞에서 띄웠다' 문장은 남지 않는다
 *   3 글 답("카페로 할게요" → save_facts switch_choice new) 차례 — 같은 차례에 새 사업의 카드(앞 사업 카드가 있어도)
 *   4 직접 말함("사업계획서 만들어 줘") · 권유 뒤 '응' — AI 가 카드 대신 "앞에서 띄운 카드를 눌러"라고만 써도 카드가 나온다
 *   5 '이미 권했다 · 거절했다'는 지금 사업에만 — 새 사업으로 바꾸면 새로 센다 · 원래 사업을 고르면 그대로 남는다
 *   6 카드를 낼 수 없는 차례(거절 뒤 원하지 않음)에는 '앞에서 띄운 계획서 카드' 같은 말이 답에 남지 않는다
 *   7 원하지도 · 가리키지도 않은 차례에는 카드를 억지로 내지 않는다 · 계획서가 아닌 부탁으로 물었던 사업 바꾸기 답에도
 *   8 사업 바꾸기 물음이 기다리는 동안(글 답을 AI 가 고르지 않음)에는 카드 대신 다시 묻는다
 *   9 /api/talk 이 지금 사업을 planOfferState 에 넘긴다
 *  10 카드 이야기가 아닌 '카드'(카드 매출 · 카드와 현금)는 그대로 — 계획서 질문 차례에도 카드를 억지로 내지 않고 글도 고치지 않는다
 * 고친 곳: lib/talk/plan-optional.ts(planOfferState 세 번째 값 · planRequested · make_plan 의 settle) · lib/talk/business-switch.ts businessSince · lib/talk/engine.ts settle · 표 data/talk/plan-card.json
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const { loadBusiness, startBusiness, talkStateHead } = await import("../lib/talk/business");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { settleSwitch, switchAsk } = await import("../lib/talk/business-switch");
  const { planOfferState, planOptionalTools } = await import("../lib/talk/plan-optional");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const store = {
    async loadPlan(ownerHash: string, planId: string) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash: string, command: Parameters<typeof saveIntakeCommand>[1]) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };

  const SNACK = "반려견 수제간식을 만들어 팔고 싶어요";
  const CAFE_PLAN = "카페 창업 사업계획서 만들어 줘";
  const DRONE = "드론 촬영 대행을 해 보려고요";
  /** 앞 사업 때 화면에 띄운 계획서 카드 — 기기 기록이 AI 에게 보내는 한 줄(lib/talk/storage.ts talkHistory) */
  const OLD_CARD = "수제간식 계획서를 만들 수 있어요.\n(화면에 보여 준 카드: 사업계획서 만들기 확인)";
  /** 운영에서 본 답 그대로 */
  const SEEN = "나머지 값은 제가 임시로 정해 두었고, 나중에 바꿀 수 있어요.\n\n계획서 카드는 앞에서 이미 띄웠어요. 그 카드를 눌러 주시면 이어서 만들어요.";
  const EARLIER_CLAIM = /앞에서 이미 띄웠|위에 띄운|앞에서 띄워 드렸/;

  type Step = { text?: string; calls?: Array<{ id: string; name: string; input: Record<string, unknown> }> };
  const isPlanCard = (card: TalkCard) => card.kind === "confirm-plan" || (card.kind === "result" && card.what === "plan");

  async function ownerOf(name: string, sentence = SNACK) {
    const started = await startBusiness(store as never, name, sentence);
    assert.ok(started.ok, "저장된 사업을 만든다");
    return started.ok ? started.business.planId : "";
  }

  /** /api/talk 과 같은 연결로 한 차례 — 보기 칩 답(settleSwitch) → 지금 사업 → planOfferState(지난 대화, 이번 말, 지금 사업) → 옵션 도구 → 엔진 */
  async function turn(name: string, planId: string | null, history: TalkHistoryTurn[], message: string, steps: Step[]) {
    const events: TalkEvent[] = [];
    const saved = await loadBusiness(store as never, name, planId);
    const switched = await settleSwitch({ history, message, planId: saved?.business.planId ?? null }, (sentence) => startBusiness(store as never, name, sentence) as never);
    const current = switched?.choice === "new" ? await loadBusiness(store as never, name, switched.planId) : saved;
    const context = {
      ownerHash: name, planId: current?.business.planId ?? null, ...(switched ? { businessSwitch: switched.choice } : {}),
      said: [...history.filter((item) => item.role === "user").map((item) => item.text), message], history,
      store, remoteAvailable: false, now: () => new Date("2026-12-13T08:00:00Z"), emit: (event: TalkEvent) => events.push(event),
    } as unknown as TalkToolContext;
    const offer = planOfferState(history, message, current?.business ?? null);
    const tools = planOptionalTools(TALK_TOOLS, { ...offer, hadBusiness: Boolean(current) });
    let calls = 0;
    const model = async (request: { onText(chunk: string): void }) => {
      const step = steps[calls++] ?? {};
      if (step.text) request.onText(step.text);
      return { ok: true as const, content: [], text: step.text ?? "", calls: step.calls ?? [], stopReason: step.calls?.length ? "tool_use" : "end_turn", usage: null };
    };
    const state = talkStateHead(current?.business ?? null, { planOn: offer.asked });
    await runTalkTurn({ message, history, state }, { model: model as never, system: "s", tools, context, maxSteps: 4 });
    const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
    const final = (events.findLast((event) => event.type === "assistant") as { text: string } | undefined)?.text ?? "";
    const choices = events.filter((event) => event.type === "choices");
    return { cards, planCards: cards.filter(isPlanCard), final, choices, context, current, offer };
  }
  const asked = (saved = "수제간식") => switchAsk({ title: saved }).question;
  const call = (name: string, input: Record<string, unknown> = {}) => ({ calls: [{ id: `${name}-1`, name, input }] });

  await rule("1 [새 사업으로](버튼) 차례 — AI 가 make_plan 을 부르면 새 사업의 계획서 카드(앞 사업 때 띄운 카드가 있어도)", async () => {
    for (const [label, before] of [["앞 기록 없음", []], ["앞 사업 카드 있음", [{ role: "user", text: SNACK }, { role: "assistant", text: OLD_CARD }]]] as const) {
      const name = `owner-pct-1-${label}`, planId = await ownerOf(name);
      const history: TalkHistoryTurn[] = [...before, { role: "user", text: CAFE_PLAN }, { role: "assistant", text: asked() }];
      const got = await turn(name, planId, history, "새 사업으로", [call("make_plan"), { text: "카페 창업으로 새로 시작할게요." }]);
      assert.notEqual(got.context.planId, planId, `${label}: 새 사업으로 바뀐다`);
      assert.equal(got.planCards.length, 1, `${label}: 계획서 카드가 이 차례에 — ${JSON.stringify(got.cards)} / ${got.final}`);
      assert.equal((got.planCards[0] as { planId?: string }).planId, got.context.planId, `${label}: 카드는 새 사업(카페)의 것`);
    }
  });

  await rule("2 [새 사업으로] 차례 — AI 가 카드 없이 '앞에서 띄웠어요 · 그 카드를 눌러'만 써도 코드가 카드를 낸다 · '앞에서 띄웠다' 문장은 남지 않는다", async () => {
    for (const [label, before] of [["앞 기록 없음", []], ["앞 사업 카드 있음", [{ role: "user", text: SNACK }, { role: "assistant", text: OLD_CARD }]]] as const) {
      const name = `owner-pct-2-${label}`, planId = await ownerOf(name);
      const history: TalkHistoryTurn[] = [...before, { role: "user", text: CAFE_PLAN }, { role: "assistant", text: asked() }];
      const got = await turn(name, planId, history, "새 사업으로", [{ text: SEEN }]);
      assert.equal(got.planCards.length, 1, `${label}: 카드가 이 차례에 — ${got.final}`);
      assert.equal((got.planCards[0] as { planId?: string }).planId, got.context.planId, `${label}: 새 사업의 카드`);
      assert.doesNotMatch(got.final, EARLIER_CLAIM, `${label}: 화면에 없던 카드를 '앞에서 띄웠다'고 하지 않는다 — ${got.final}`);
      assert.match(got.final, /그 카드를 눌러/, `${label}: 맞는 말(카드를 누르면 만든다)은 남는다 — ${got.final}`);
    }
    // 아무 말 없이(카드 이야기도 없이) 끝내도 — 물음이 멈춘 계획서 부탁은 답한 차례에 이어진다
    const name = "owner-pct-2-plain", planId = await ownerOf(name);
    const plain = await turn(name, planId, [{ role: "user", text: CAFE_PLAN }, { role: "assistant", text: asked() }], "새 사업으로", [{ text: "카페 창업으로 새로 시작할게요." }]);
    assert.equal(plain.planCards.length, 1, `멈춘 부탁이 이어진다 — ${plain.final}`);
  });

  await rule("3 글 답('카페로 할게요' → save_facts switch_choice new) 차례 — 같은 차례에 새 사업의 카드(앞 사업 카드가 있어도)", async () => {
    for (const [label, before] of [["앞 기록 없음", []], ["앞 사업 카드 있음", [{ role: "user", text: SNACK }, { role: "assistant", text: OLD_CARD }]]] as const) {
      const name = `owner-pct-3-${label}`, planId = await ownerOf(name);
      const history: TalkHistoryTurn[] = [...before, { role: "user", text: CAFE_PLAN }, { role: "assistant", text: asked() }];
      const viaTool = await turn(name, planId, history, "카페로 할게요", [call("save_facts", { switch_choice: "new" }), call("make_plan"), { text: "카페 창업으로 시작할게요." }]);
      assert.notEqual(viaTool.context.planId, planId, `${label}: 새 사업`);
      assert.equal(viaTool.planCards.length, 1, `${label}: make_plan 을 부르면 카드 — ${JSON.stringify(viaTool.cards)} / ${viaTool.final}`);
      assert.equal((viaTool.planCards[0] as { planId?: string }).planId, viaTool.context.planId);
      const name2 = `owner-pct-3b-${label}`, planId2 = await ownerOf(name2);
      const viaWords = await turn(name2, planId2, history, "카페로 할게요", [call("save_facts", { switch_choice: "new" }), { text: "계획서 카드는 앞에서 이미 띄웠어요. 그 카드를 눌러 주세요." }]);
      assert.equal(viaWords.planCards.length, 1, `${label}: 말로만 가리켜도 카드 — ${viaWords.final}`);
      assert.doesNotMatch(viaWords.final, EARLIER_CLAIM, `${label}: ${viaWords.final}`);
    }
  });

  await rule("4 직접 말함 · 권유 뒤 '응' — AI 가 카드 대신 '앞에서 띄운 카드를 눌러'라고만 써도 이 차례에 카드가 나온다", async () => {
    const name = "owner-pct-4", planId = await ownerOf(name);
    const before: TalkHistoryTurn[] = [{ role: "user", text: SNACK }, { role: "assistant", text: OLD_CARD }, { role: "user", text: "가게 이름 추천해 줘" }, { role: "assistant", text: "멍멍상회는 어때요?" }];
    const direct = await turn(name, planId, before, "사업계획서 만들어 줘", [{ text: "계획서 카드는 앞에서 이미 띄웠어요. 그 카드를 눌러 주시면 이어서 만들어요." }]);
    assert.equal(direct.planCards.length, 1, `직접 말함 — ${direct.final}`);
    assert.doesNotMatch(direct.final, EARLIER_CLAIM, direct.final);
    const called = await turn(name, planId, before, "사업계획서 만들어 줘", [call("make_plan"), { text: "지금까지 이야기한 내용으로 만들 수 있어요." }]);
    assert.equal(called.planCards.length, 1, "도구를 부르면 그대로 카드 하나(겹치지 않는다)");
    const offered: TalkHistoryTurn[] = [{ role: "user", text: SNACK }, { role: "assistant", text: "좋아요. 마음에 드시면 이걸로 계획서를 만들어 드릴까요?" }];
    const yes = await turn(name, planId, offered, "응", [{ text: "위에 띄운 카드를 눌러 주세요." }]);
    assert.equal(yes.planCards.length, 1, `권유 뒤 '응' — ${yes.final}`);
    assert.doesNotMatch(yes.final, EARLIER_CLAIM, yes.final);
    assert.ok(yes.final.trim(), "가리키던 문장을 빼서 글이 비면 표의 한 줄(빈 답 없음)");
    const silent = await turn(name, planId, before, "사업계획서 만들어 줘", [{}]);
    assert.equal(silent.planCards.length, 1, "AI 가 아무 말도 도구도 없이 끝내도 카드");
    assert.ok(silent.final.trim(), "카드 앞 한 줄(빈 답 없음)");
  });

  await rule("5 '이미 권했다 · 거절했다'는 지금 사업에만 — 새 사업으로 바꾸면 새로 세고, 원래 사업을 고르면 그대로", async () => {
    const name = "owner-pct-5", planId = await ownerOf(name);
    const history: TalkHistoryTurn[] = [
      { role: "user", text: SNACK }, { role: "assistant", text: OLD_CARD }, { role: "user", text: "계획서는 괜찮아요" }, { role: "assistant", text: "알겠어요." },
      { role: "user", text: "카페 창업도 해 볼까 해요" }, { role: "assistant", text: asked() },
    ];
    const settled = await settleSwitch({ history, message: "새 사업으로", planId }, (sentence) => startBusiness(store as never, name, sentence) as never);
    const fresh = await loadBusiness(store as never, name, settled!.planId);
    const after: TalkHistoryTurn[] = [...history, { role: "user", text: "새 사업으로" }, { role: "assistant", text: "카페 창업으로 새로 시작할게요." }];
    const state = planOfferState;
    const now = state(after, "손님은 동네 주민이에요", fresh!.business);
    assert.equal(now.offered, false, "새 사업(카페)에는 아직 권하지 않았다");
    assert.equal(now.declined, false, "새 사업(카페)은 거절하지 않았다");
    const answerTurn = state(history, "새 사업으로", fresh!.business);
    assert.equal(answerTurn.offered, false, "답한 차례에도 새 사업으로 센다");
    const old = await loadBusiness(store as never, name, planId);
    const kept = state([...history, { role: "user", text: "수제간식 이어 가기" }, { role: "assistant", text: "네, 수제간식 이야기를 이어 갈게요." }], "손님은 견주예요", old!.business);
    assert.equal(kept.offered, true, "원래 사업을 고르면 권한 기록이 남는다");
    assert.equal(kept.declined, true, "원래 사업을 고르면 거절 기록이 남는다");
    assert.equal(state(history, "새 사업으로").offered, true, "지금 사업을 모르면 예전처럼 대화 전체(기존 호출 그대로)");
  });

  await rule("6 카드를 낼 수 없는 차례(거절 뒤 원하지 않음) — '앞에서 띄운 계획서 카드' 같은 말이 답에 남지 않는다 · 카드도 없다", async () => {
    const name = "owner-pct-6", planId = await ownerOf(name);
    const history: TalkHistoryTurn[] = [{ role: "user", text: SNACK }, { role: "assistant", text: OLD_CARD }, { role: "user", text: "계획서는 괜찮아요" }, { role: "assistant", text: "알겠어요. 다른 걸 도와 드릴게요." }];
    const got = await turn(name, planId, history, "가게 이름 추천해 줘", [{ text: "멍멍상회는 어때요?\n\n계획서 카드는 앞에서 띄워 드렸으니 필요하면 그 카드를 눌러 주세요." }]);
    assert.equal(got.planCards.length, 0, "거절했고 다시 원하지 않았다 — 카드를 억지로 내지 않는다");
    assert.doesNotMatch(got.final, /계획서 카드|그 카드/, `화면에 없는 카드를 가리키는 문장이 없다 — ${got.final}`);
    assert.match(got.final, /멍멍상회/, "나머지 답은 그대로");
  });

  await rule("7 원하지도 · 가리키지도 않은 차례에는 카드를 억지로 내지 않는다 — 계획서가 아닌 부탁으로 물었던 사업 바꾸기 답에도", async () => {
    const name = "owner-pct-7", planId = await ownerOf(name);
    const plain = await turn(name, planId, [{ role: "user", text: SNACK }, { role: "assistant", text: "좋아요." }], "가게 이름 추천해 줘", [{ text: "멍멍상회는 어때요?" }]);
    assert.equal(plain.planCards.length, 0, plain.final);
    // 계획서를 묻기만 하는 말(방법 · 양식)은 만들어 달라는 말이 아니다 — AI 가 카드를 가리키지 않으면 억지로 내지 않는다
    for (const how of ["사업계획서 어떻게 써?", "사업계획서 양식이 뭐야?"]) {
      const asked = await turn(name, planId, [{ role: "user", text: SNACK }, { role: "assistant", text: "좋아요." }], how, [{ text: "보통 사업 개요, 시장, 손님, 돈 계획 순서로 써요." }]);
      assert.equal(asked.planCards.length, 0, `${how} — ${asked.final}`);
    }
    const name2 = "owner-pct-7b", planId2 = await ownerOf(name2);
    const drone = await turn(name2, planId2, [{ role: "user", text: DRONE }, { role: "assistant", text: asked() }], "새 사업으로", [{ text: "드론 촬영 대행으로 새로 시작할게요." }]);
    assert.notEqual(drone.context.planId, planId2, "새 사업");
    assert.equal(drone.planCards.length, 0, `계획서를 부탁하지 않았다 — ${drone.final}`);
  });

  await rule("8 사업 바꾸기 물음을 기다리는 동안 — 글 답을 AI 가 고르지 않으면 카드 대신 다시 묻는다(옛 사업 카드를 내지 않는다)", async () => {
    const name = "owner-pct-8", planId = await ownerOf(name);
    const got = await turn(name, planId, [{ role: "user", text: CAFE_PLAN }, { role: "assistant", text: asked() }], "음 잘 모르겠어요", [{ text: "계획서 카드를 눌러 주세요." }]);
    assert.equal(got.planCards.length, 0, `카드 없음 — ${JSON.stringify(got.cards)}`);
    assert.equal(got.context.planId, planId, "사업을 바꾸지 않았다");
    assert.equal(got.choices.length, 1, "다시 묻는다(보기 칩)");
  });

  await rule("10 카드 이야기가 아닌 '카드'(카드 매출 · 카드와 현금)는 그대로 — 계획서 질문 차례에도 카드를 억지로 내지 않고 글도 고치지 않는다", async () => {
    const name = "owner-pct-10", planId = await ownerOf(name);
    const reply = "네, 카드 매출도 따로 적어요. 계획서에는 매출을 카드와 현금으로 나눠 적으면 돼요.";
    const got = await turn(name, planId, [{ role: "user", text: SNACK }, { role: "assistant", text: "좋아요." }], "사업계획서 쓸 때 카드 매출도 적어야 해?", [{ text: reply }]);
    assert.equal(got.planCards.length, 0, got.final);
    assert.equal(got.final, reply, `글은 그대로 — ${got.final}`);
  });

  await rule("9 /api/talk 이 지금 사업을 planOfferState 에 넘긴다", () => {
    const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
    assert.match(route, /planOfferState\(turn\.history, turn\.message, current\?\.business \?\? null\)/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-plan-card-this-turn: all rules passed");
}
void main();
