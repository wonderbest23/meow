import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult, TurnMessage } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 손님이 어떤 사업을 처음 말한 차례(그 대화의 둘째 · 셋째 다른 사업도, 저장된 사업이 있든 없든)는 첫마디 모양 — 되짚기 + 가벼운 질문 둘까지 + 건너뛰어도 된다는 한 줄 —
 *   이고, 그 차례는 짐작한 · 저장한 값을 알리지 않고 할 일 목록을 권하지 않는다. 도구 없이 · 도구 먼저 · 글 먼저 뒤 도구 · 도구 결과 뒤 이어 쓰기 어느 길에서도.
 * 2026-12-11 손님 대화 점검 19차 2(운영 33a1a29e, iOS 앱): 꽃집 첫마디(모양 맞음) 다음 말 '중고 명품 가방을 온라인으로 팔아보려고요'의 답이
 *   "중고 명품 가방을 온라인으로 파는 일이시군요. 고객이나 가격 같은 나머지는 제가 먼저 짐작해서 적어 두었고, 언제든 바꿀 수 있어요." /
 *   "지금 바로 할 수 있는 일은 두 가지예요. 1. … 2. …" / "어느 쪽부터 할까요?" — 질문 둘이 없고, 화면에 없는 '적어 둔 것'을 가리켰다.
 *   그 글은 지침 business 줄(lib/talk/prompt.ts GENERAL_BUSINESS)의 '사업을 저장한 뒤 그 차례에 나머지는 짐작이고 언제든 바꿀 수 있다고 말하고, 할 수 있는 일
 *   한두 가지를 권하고 어느 쪽부터 할지 물어라' 그대로다 — 저장 도구(save_facts)를 부른 차례에는 그 줄이 첫마디 규칙(biz-start)을 이겼고,
 *   도구 결과는 짐작 줄(guessed_by_service)과 '나머지는 제가 먼저 정해 둘게요' 말을 들고 왔다. 18차의 같은 말은 글을 쓴 뒤 도구를 불러 답을 다시 썼다(#863).
 * 칸: 첫 사업(저장된 사업 없음) · 둘째 다른 사업(저장된 사업이 다름) · 저장된 사업과 같음(앞 답이 다른 사업이면 첫마디 — 23차 2 · 앞 답이 같은 사업 첫마디면 아님) · 손님이 자세히 말함(첫마디 아님 — 예전 그대로) · 물음(첫마디 아님)
 *   × 길: 도구 없음 · 글 먼저 뒤 도구 · 도구 먼저 · 도구 결과 뒤 이어 쓰기(짐작 문장 · 할 일 목록)
 * 가짜 AI 대본 · 메모리 저장소만(실제 AI 0원 · 운영 DB 없음)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const FIRST = "동네에 작은 꽃집을 열고 싶어요";
const SECOND = "중고 명품 가방을 온라인으로 팔아보려고요";
const THIRD = "성인 대상 영어 회화 스터디룸을 하려고 해요";
const DETAIL = "망원동에 꽃집을 열고 싶어요. 예산은 3천만 원이고 직장인 손님을 생각해요";
const ASK = "유튜브 편집 일을 하는데 사업자를 내야 할지 모르겠어요";
// 첫마디 모양 답(되짚기 + 번호 질문 둘)
const SHAPE = "중고 명품 가방을 온라인으로 파시려는군요.\n1. 어디서 팔 생각이신가요? (스마트스토어 · 중고 거래 앱 · 인스타그램)\n2. 가방은 어떻게 구하실 건가요? (개인에게 매입 · 도매 업체 · 위탁 판매)";
// 운영 19차 2 의 답 그대로(저장 뒤 business 줄 — 짐작 알림 + 할 일 두 가지)
const WRAP = "중고 명품 가방을 온라인으로 파는 일이시군요. 고객이나 가격 같은 나머지는 제가 먼저 짐작해서 적어 두었고, 언제든 바꿀 수 있어요.\n\n지금 바로 할 수 있는 일은 두 가지예요.\n1. 인스타그램에 올릴 상품 소개 문구와 이미지 만들기\n2. 비슷한 중고 명품 온라인 가게의 가격과 판매 방식 찾아보기\n\n어느 쪽부터 할까요?";
const GUESS_TALK = /짐작|적어\s*(?:두었|뒀|둘)|정해\s*(?:두|둘)|언제든\s*바꿀/;

type Step = { text?: string; calls?: ToolTurnResult["calls"] };
const result = (step: Step): ToolTurnResult => ({ ok: true, content: [], text: step.text ?? "", calls: step.calls ?? [], stopReason: step.calls?.length ? "tool_use" : "end_turn", usage: null });

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { LIGHT_SKIP } = await import("../lib/talk/light-questions");
  const { startBusiness, loadBusiness } = await import("../lib/talk/business");
  const { TALK_RULES } = await import("../lib/talk/prompt");
  const { planOptionalTools } = await import("../lib/talk/plan-optional");
  // 운영 기본 도구(범용 비서 — 계획서 옵션, app/api/talk/route.ts 와 같은 길). 옛 '계획서 먼저'(TALK_PLAN_FORCED=1)는 맨 아래 16
  const tools = (hadBusiness: boolean) => planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: false, hadBusiness });
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const gate = await import("../lib/talk/biz-opening").catch(() => null);
  const store = {
    async loadPlan(ownerHash: string, planId: string) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash: string, command: Parameters<typeof saveIntakeCommand>[1]) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  } as unknown as TalkToolContext["store"];
  let owners = 0;
  /** 저장된 사업을 하나 만든 주인(없으면 사업 없는 주인) */
  async function owner(saved?: string): Promise<{ ownerHash: string; planId: string | null }> {
    const ownerHash = `rule-opening-${++owners}`;
    if (!saved) return { ownerHash, planId: null };
    const started = await startBusiness(store, ownerHash, saved);
    assert.ok(started.ok, "저장된 사업을 만든다");
    return { ownerHash, planId: started.ok ? started.business.planId : null };
  }
  /** 한 차례를 돌린다 — 확정 답 · AI 부른 수 · 각 걸음에 AI 가 받은 마지막 블록 · 도구가 돌린 결과 · 차례 기록 */
  async function turn(message: string, steps: Step[], options: { saved?: string; history?: Array<{ role: "user" | "assistant"; text: string }> } = {}) {
    const who = await owner(options.saved);
    const history = options.history ?? [];
    const events: TalkEvent[] = [];
    const context = { ownerHash: who.ownerHash, planId: who.planId, said: [...history.filter((item) => item.role === "user").map((item) => item.text), message], history, store, remoteAvailable: false, now: () => new Date("2026-12-11T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
    const seen: TurnMessage[][] = [];
    let at = 0;
    const model: TalkModel = async (request) => {
      seen.push(request.messages.map((item) => ({ ...item })));
      const step = steps[at++] ?? {};
      if (step.text) request.onText(step.text);
      return result(step);
    };
    await runTalkTurn({ message, history, state: "[상태]" }, { model, system: "s", tools: tools(Boolean(who.planId)), context, maxSteps: 6 });
    const final = events.findLast((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant");
    assert.ok(final, "확정 답이 없다");
    const toolResults = seen.slice(1).map((messages) => JSON.stringify(messages.at(-1)?.content ?? ""));
    return { text: final.text, calls: at, toolResults, context, before: who.planId };
  }
  const save = (input: Record<string, unknown>, id = "c1") => [{ id, name: "save_facts", input }];
  /** 첫마디 모양 — 되짚기 + 건너뛰기 한 줄 + 질문 줄 하나 · 둘, 저장 · 짐작 말 없음, 할 일 목록 없음 */
  const assertOpening = (text: string, where: string) => {
    assert.ok(text.includes(`${LIGHT_SKIP}\n\n1. `), `${where}: 첫마디 모양이 아니다 — ${JSON.stringify(text)}`);
    assert.doesNotMatch(text, GUESS_TALK, `${where}: 저장 · 짐작을 알린다 — ${JSON.stringify(text)}`);
    assert.doesNotMatch(text, /할 수 있는 일|어느 쪽부터/, `${where}: 할 일 목록을 권한다 — ${JSON.stringify(text)}`);
  };

  // ── 1. 코드가 정하는 한 곳: 이번 차례가 이 사업의 첫마디인가 ──
  await rule("1) 첫마디를 정하는 한 곳(lib/talk/biz-opening.ts businessOpening)이 있다", () => {
    assert.ok(gate && typeof gate.businessOpening === "function", "lib/talk/biz-opening.ts businessOpening 이 없다");
  });
  await rule("2) 칸 — 첫 사업 · 둘째 다른 사업 · 셋째 다른 사업 · 저장된 사업과 같은 사업(앞 답이 다른 사업)은 첫마디 / 앞 답이 같은 사업 첫마디 · 자세히 말함 · 물음 · 앞 차례 말을 옮긴 저장은 첫마디 아님", () => {
    const opening = gate!.businessOpening;
    // 2026-12-11 점검 23차 2: '이미 물었다'는 저장된 사업이 아니라 바로 앞 답(asked)이 같은 사업 종류의 첫마디일 때만(scripts/rule-reply-about-this-business.test.ts)
    const FLOWER_OPENING = "동네에 작은 꽃집을 열고 싶으시군요. 건너뛰셔도 돼요.\n\n1. 손님은 누구인가요? (동네 주민 · 근처 직장인 · 선물 손님)\n2. 어떻게 팔고 싶으세요? (가게 판매 · 꽃 구독 · 배달)";
    assert.equal(opening({ message: FIRST, business: FIRST }), true, "첫 사업");
    assert.equal(opening({ message: SECOND, business: SECOND, asked: FLOWER_OPENING }), true, "둘째 다른 사업(앞 답이 꽃집 첫마디)");
    assert.equal(opening({ message: THIRD, business: "성인 대상 영어 회화 스터디룸", asked: SHAPE }), true, "셋째 다른 사업 · 문장 일부만 넘김");
    assert.equal(opening({ message: SECOND, business: SECOND, asked: FLOWER_OPENING }), true, "저장된 사업과 같아도 앞 답이 다른 사업이면 첫마디(23차 2)");
    assert.equal(opening({ message: SECOND, business: SECOND, asked: SHAPE }), false, "앞 답이 같은 사업 첫마디 — 이미 물음");
    assert.equal(opening({ message: DETAIL, business: DETAIL }), false, "자세히 말함(두 문장 · 숫자)");
    assert.equal(opening({ message: "망원동에 예산 3천만 원으로 꽃집을 열고 싶어요", business: "꽃집" }), false, "자세히 말함(숫자)");
    assert.equal(opening({ message: ASK, business: "유튜브 편집" }), false, "물음");
    assert.equal(opening({ message: "동네 주민이랑 꽃다발 위주로 하려고요", business: FIRST }), false, "앞 차례 말을 옮긴 저장(답한 뒤)");
    assert.equal(opening({ message: "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요", business: "알바생" }), false, "부탁(뜻을 밝힌 말로 끝나지 않음)");
  });

  // ── 2. 저장 도구(save_facts) — 첫마디 차례에는 저장 · 짐작을 말하지 않는다 ──
  const direct = async (message: string, input: Record<string, unknown>, saved?: string, base = false, history: Array<{ role: "user" | "assistant"; text: string }> = []) => {
    const who = await owner(saved);
    const tool = (base ? TALK_TOOLS : tools(Boolean(who.planId))).find((item) => item.name === "save_facts")!;
    const say: string[] = [];
    const context = { ownerHash: who.ownerHash, planId: who.planId, said: [message], history, store, remoteAvailable: false, now: () => new Date("2026-12-11T03:00:00Z"), emit: () => {}, turn: { message, say, question: "", cards: 0 } } as unknown as TalkToolContext;
    const out = await tool.run!(context, input, "t1") as Record<string, unknown>;
    return { out, say: say.filter(Boolean), context, before: who.planId };
  };
  await rule("3) 첫 사업(저장된 사업 없음) — 손님 말 그대로 조용히 만들고, '적어 뒀어요' · 짐작 줄 · 저장한 줄 없음, 첫마디 모양 한 줄만", async () => {
    const got = await direct(FIRST, { business: FIRST });
    assert.ok(got.context.planId, "사업은 만든다(손님 말 그대로)");
    assert.deepEqual(got.say, [], `손님에게 저장 · 짐작 말: ${JSON.stringify(got.say)}`);
    assert.doesNotMatch(JSON.stringify(got.out), /guessed_by_service|주요 고객|해결할 문제/, `AI 에게 짐작 줄: ${JSON.stringify(got.out)}`);
    assert.deepEqual(got.out.saved, []);
    assert.match(String(got.out.note ?? ""), /first line about this business/);
    assert.match(String(got.out.note ?? ""), /Do not mention/);
    assert.equal((got.context.turn as { opening?: boolean }).opening, true, "차례에 첫마디 표시");
  });
  await rule("4) 둘째 다른 사업(꽃집이 저장됨) — 새 사업의 사실을 옛 사업에 넣지 않고, 저장 · 짐작 말 없음", async () => {
    const got = await direct(SECOND, { business: SECOND, facts: [{ key: "product", value: "중고 명품 가방", quote: "중고 명품 가방" }, { key: "channel", value: "온라인", quote: "온라인으로" }] }, FIRST);
    const after = await loadBusiness(store, got.context.ownerHash, got.before);
    assert.ok(after && !after.business.known.some((row) => /명품|온라인으로/.test(row.value)), `옛 꽃집 사업에 새 사업 값이 들어갔다: ${JSON.stringify(after?.business.known)}`);
    assert.deepEqual(got.say, [], `손님에게 저장 말: ${JSON.stringify(got.say)}`);
    assert.doesNotMatch(JSON.stringify(got.out), /guessed_by_service|꽃/, `AI 에게 옛 사업 줄 · 짐작 줄: ${JSON.stringify(got.out)}`);
    assert.equal(got.context.planId, got.before, "저장된 사업을 바꾸지 않는다");
  });
  await rule("5) 저장된 사업과 같은 사업 — 앞 답이 그 사업 첫마디가 아니면 첫마디(23차 2: 첫마디 메모 · 저장된 사업 그대로) / 앞 답이 그 사업 첫마디면 첫마디 아님(저장한 것 없음 메모)", async () => {
    const got = await direct(SECOND, { business: SECOND }, SECOND);
    assert.equal((got.context.turn as { opening?: boolean }).opening, true, "저장된 사업과 같아도 첫마디");
    assert.match(String(got.out.note ?? ""), /first line about this business/, `첫마디 메모: ${JSON.stringify(got.out)}`);
    assert.equal(got.context.planId, got.before, "저장된 사업을 바꾸지 않는다");
    const again = await direct(SECOND, { business: SECOND }, SECOND, false, [{ role: "user", text: SECOND }, { role: "assistant", text: SHAPE }]);
    assert.notEqual((again.context.turn as { opening?: boolean }).opening, true, "같은 사업 첫마디를 이미 물었다");
    assert.match(String(again.out.note ?? ""), /Nothing was saved: a business is already saved/, `예전 메모 그대로: ${JSON.stringify(again.out)}`);
  });
  await rule("6) 손님이 자세히 말함 — 첫마디 아님(예전 그대로: 사업을 만들고 '적어 뒀어요' 한 줄 · 사업 상태를 돌려줌)", async () => {
    const got = await direct(DETAIL, { business: DETAIL });
    assert.notEqual((got.context.turn as { opening?: boolean }).opening, true);
    assert.ok(got.context.planId, "사업을 만든다");
    assert.deepEqual(got.say, ["말씀하신 내용은 적어 뒀어요. 나머지는 제가 먼저 정해 둘게요."], "예전 한 줄 그대로");
    assert.match(JSON.stringify(got.out), /guessed_by_service/, "예전처럼 사업 상태를 돌려준다");
  });

  // ── 3. 엔진 — 어느 길이든 첫마디 차례의 확정 답은 첫마디 모양 ──
  await rule("7) 도구 없음 — 첫마디 모양", async () => {
    const got = await turn(SECOND, [{ text: SHAPE }], { history: [{ role: "user", text: FIRST }, { role: "assistant", text: "꽃집 첫마디 답" }] });
    assertOpening(got.text, "도구 없음");
  });
  await rule("8) 글 먼저 뒤 도구(저장된 사업 없음) — AI 를 다시 부르지 않는다(답을 다시 쓰거나 짐작 + 할 일 두 가지로 바꾸지 않음)", async () => {
    const got = await turn(SECOND, [{ text: SHAPE, calls: save({ business: SECOND }) }, { text: WRAP }]);
    assert.equal(got.calls, 1, `도구 뒤 AI 를 ${got.calls}번 불렀다 — ${JSON.stringify(got.text)}`);
    assertOpening(got.text, "글 먼저 뒤 도구");
    assert.ok(got.context.planId, "사업은 조용히 만든다");
  });
  await rule("9) 글 먼저 뒤 도구 — 둘째 다른 사업(꽃집 대화 · 꽃집 저장됨, 사실도 함께 넘김)", async () => {
    const got = await turn(SECOND, [{ text: SHAPE, calls: save({ business: SECOND, facts: [{ key: "product", value: "중고 명품 가방", quote: "중고 명품 가방" }] }) }, { text: WRAP }], { saved: FIRST, history: [{ role: "user", text: FIRST }, { role: "assistant", text: "꽃집 첫마디 답" }] });
    assert.equal(got.calls, 1, `도구 뒤 AI 를 ${got.calls}번 불렀다`);
    assertOpening(got.text, "둘째 다른 사업");
    const after = await loadBusiness(store, got.context.ownerHash, got.before);
    assert.ok(after && !after.business.known.some((row) => /명품/.test(row.value)), "옛 꽃집 사업에 새 사업 값이 들어가지 않는다");
  });
  await rule("10) 도구 먼저(글 없이 저장) — 다음 걸음에 AI 가 받는 결과에 짐작 줄 · 저장 말이 없고 첫마디 모양 한 줄이 있다", async () => {
    const got = await turn(SECOND, [{ calls: save({ business: SECOND }) }, { text: SHAPE }]);
    assert.equal(got.calls, 2);
    assert.doesNotMatch(got.toolResults[0]!, /guessed_by_service|주요 고객/, `도구 결과에 짐작 줄: ${got.toolResults[0]}`);
    assert.match(got.toolResults[0]!, /first line about this business/, "첫마디 모양으로만 답하라는 한 줄");
    assertOpening(got.text, "도구 먼저");
  });
  await rule("11) 도구 결과 뒤 이어 쓰기 — AI 가 짐작 문장을 붙여도 확정 답에는 없다(첫마디 모양)", async () => {
    const guessy = SHAPE.replace("파시려는군요.", "파시려는군요. 나머지는 제가 먼저 짐작해서 적어 두었고, 언제든 바꿀 수 있어요.");
    const got = await turn(THIRD, [{ calls: save({ business: THIRD }) }, { text: guessy }], { saved: SECOND });
    assertOpening(got.text, "도구 결과 뒤 이어 쓰기");
  });
  await rule("12) 도구 결과 뒤 이어 쓰기 — 질문 없이 19차 답(짐작 + 할 일 두 가지)을 써도 저장 · 짐작 알림 문장은 없다", async () => {
    const got = await turn(SECOND, [{ calls: save({ business: SECOND }) }, { text: WRAP }], { saved: FIRST });
    assert.doesNotMatch(got.text, GUESS_TALK, `저장 · 짐작 알림: ${JSON.stringify(got.text)}`);
    assert.ok(got.text.startsWith("중고 명품 가방을 온라인으로 파는 일이시군요."), "되짚기는 남는다");
  });
  await rule("13) 앞 답이 같은 사업 첫마디(저장된 사업도 같음) — 첫마디 아님: 도구 뒤 AI 가 예전처럼 이어 쓴다", async () => {
    const got = await turn(SECOND, [{ text: "네, 이어서 볼게요.", calls: save({ business: SECOND }) }, { text: "무엇부터 할까요?" }], { saved: SECOND, history: [{ role: "user", text: SECOND }, { role: "assistant", text: SHAPE }] });
    assert.equal(got.calls, 2, "예전 그대로 결과를 받아 이어 쓴다");
    assert.ok(got.text.includes("무엇부터 할까요?"));
  });
  await rule("14) 손님이 자세히 말함 — 첫마디 아님: 예전처럼 저장 한 줄 · 이어 쓰기", async () => {
    const got = await turn(DETAIL, [{ calls: save({ business: DETAIL }) }]);
    assert.ok(got.text.includes("말씀하신 내용은 적어 뒀어요."), `예전 한 줄 그대로: ${JSON.stringify(got.text)}`);
  });

  // ── 4. 지침 표 — business 줄은 첫마디 차례를 biz-start 에 맡긴다(저장한 뒤 짐작 알림 · 할 일 권유는 첫마디가 아닐 때만) ──
  await rule("15) 지침 business 줄 — 첫마디 차례는 예외(biz-start 만), 짐작 알림 · 할 일 권유는 그 뒤", () => {
    const business = TALK_RULES.find((item) => item.id === "business")!.text;
    const exception = business.indexOf("biz-start"), guessed = business.indexOf("the rest is guessed for now");
    assert.ok(exception >= 0 && guessed > exception, "첫마디 예외가 짐작 알림 문장보다 앞에 있다");
    assert.match(business, /first say they want to start a particular kind of business/);
  });

  await rule("16) 옛 '계획서 먼저'(되돌리는 스위치 — 기본 도구 표 TALK_TOOLS)는 그 표 그대로 — 첫마디 문이 없다", async () => {
    const got = await direct(FIRST, { business: FIRST }, undefined, true);
    assert.notEqual((got.context.turn as { opening?: boolean }).opening, true);
    assert.deepEqual(got.say, ["말씀하신 내용은 적어 뒀어요. 나머지는 제가 먼저 정해 둘게요."], "옛 한 줄 그대로");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nrule-business-opening: all rules passed");
}
void main();
