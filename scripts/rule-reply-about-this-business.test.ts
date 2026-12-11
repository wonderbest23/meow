import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult, TurnMessage } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 사업 생각을 밝힌 말에는 그 사업으로 답한다.
 *   ① 이 사업의 첫마디인지는 저장된 사업이 아니라 바로 앞 답이 정한다 — '이미 물었다'는 바로 앞 답이 같은 사업 종류에 대해 첫마디 질문을 했을 때만.
 *      저장된 사업과 같은 사업을 다시 말해도(긴 대화 · 앞 차례는 다른 사업 첫마디) 그 사업의 첫마디(되짚기 + 질문 둘)다.
 *   ② '지금 이야기하는 사업 아님' 표시는 손님이 이번 말에 말한 사업에는 절대 붙지 않는다 — 코드가 다른 사업이라고 보일 수 없으면(종류를 모름) 붙이지 않는다.
 *   ③ 저장된 사업 거르기는 이번 말이 말한 사업의 문장을 빼지 않는다 — 이번 말이 사업을 말한 차례에는 저장된 사업을 이름(이름 · 첫 사업 문장)으로만 찾고 종류 낱말로는 찾지 않는다.
 *      다 빠지면 손님에게 빈 답 대신 원래 글.
 * 2026-12-11 손님 대화 점검 23차 2(운영 5be9f071, #868 직후): 여러 사업을 말한 긴 대화에서 1번 '동네에 작은 꽃집을 열고 싶어요'(첫마디 맞음) 다음
 *   2번 '중고 명품 가방을 온라인으로 팔아보려고요'의 답이 "동네에 작은 꽃집을 여시려는군요. 위에서 드린 두 가지 질문에 답해 주시면 그에 맞춰 정리해 드릴게요."
 *   계정에 저장된 사업은 예전 차례의 '중고 명품 가방'(18차 22 잇는 줄 '중고 명품 가방 일로 …' · 22차 20) — 꽃집 첫마디는 다른 사업이 저장돼 있어 아무것도 저장하지 않는다.
 *   그래서 2번은 저장된 사업과 같은 문장 → 첫마디 문(lib/talk/biz-opening.ts businessOpening)이 '첫마디 아님' → save_facts 가 "Nothing was saved: a business is already saved …"
 *   를 돌려주고 첫마디 메모 · 엔진의 첫마디 닫기가 없다. AI 는 그 사업을 '이미 있는 사업'으로 보고 질문을 다시 하지 않고 앞 꽃집 질문을 가리켰다(이 마지막은 AI 몫 — 짐작).
 * 칸: 저장 X · 이번 말 X(긴 대화, 앞 차례 Y 첫마디) → X 첫마디 / 저장 X · 이번 말 Y → Y 첫마디 / 앞 차례 Y 첫마디(저장 Y) · 이번 말 X → X 첫마디(23차 2) /
 *     저장 없음 → 첫마디 / 앞 차례가 같은 X 첫마디 → 이미 물음 / 지식 질문(22차 20) → 저장된 사업 문장은 여전히 빠짐(#868 그대로)
 * 가짜 AI 대본 · 메모리 저장소만(실제 AI 0원 · 운영 DB 없음)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const FLOWER = "동네에 작은 꽃집을 열고 싶어요";
const BAG = "중고 명품 가방을 온라인으로 팔아보려고요";
const COOKIE = "직접 구운 쿠키를 온라인으로 팔고 싶어요";
const Q20 = "부가세 간이과세자는 세금계산서를 발행할 수 있어요?";
// 23차 1번 답 그대로(꽃집 첫마디)
const FLOWER_OPENING = "동네에 작은 꽃집을 열고 싶으시군요. 건너뛰셔도 돼요.\n\n1. 손님은 누구인가요? (동네 주민 · 근처 직장인 · 선물이나 행사 주문 손님)\n2. 어떤 방식으로 팔고 싶으세요? (가게에서 직접 판매 · 정기 꽃 구독 · 배달과 주문 예약)";
// 22차 2번 답 그대로(가방 첫마디)
const BAG_OPENING = "중고 명품 가방을 온라인으로 팔아 보고 싶으시군요. 건너뛰셔도 돼요.\n\n1. 어디에서 주로 팔고 싶으세요? (인스타그램 · 네이버 스마트스토어 · 당근이나 중고 마켓)\n2. 가방은 어떻게 구하실 생각인가요? (개인에게 매입 · 도매 업체에서 떼어 오기 · 아직 못 정했어요)";
const BAG_SHAPE = "중고 명품 가방을 온라인으로 팔아 보고 싶으시군요.\n1. 어디에서 주로 팔고 싶으세요? (인스타그램 · 네이버 스마트스토어 · 당근이나 중고 마켓)\n2. 가방은 어떻게 구하실 생각인가요? (개인에게 매입 · 도매 업체에서 떼어 오기 · 아직 못 정했어요)";
// 23차 2번의 틀린 답 그대로
const WRONG = "동네에 작은 꽃집을 여시려는군요. 위에서 드린 두 가지 질문에 답해 주시면 그에 맞춰 정리해 드릴게요.";
/** 23차 앞 대화(22차까지 쌓인 여러 사업 말 — 손님 말 · 답) + 1번 꽃집 첫마디 */
const EARLIER = [
  "네일숍 창업을 준비 중이에요", "성인 대상 영어 회화 스터디룸을 하려고 해요", COOKIE, "춘천에서 카페를 하고 있어요. 세무사 상담을 신청하고 싶어요",
  "울산에서 카페를 준비 중인데 받을 수 있는 정책자금이나 대출을 찾아 주세요", "주말에 볼 만한 영화 추천해 주세요",
];
const HISTORY23: Array<{ role: "user" | "assistant"; text: string }> = [
  ...EARLIER.flatMap((text) => [{ role: "user" as const, text }, { role: "assistant" as const, text: "네, 알겠어요." }]),
  { role: "user", text: FLOWER }, { role: "assistant", text: FLOWER_OPENING },
];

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
  const { planOptionalTools } = await import("../lib/talk/plan-optional");
  const line = await import("../lib/talk/business-line");
  const { dropSavedBusinessTie } = await import("../lib/talk/customer-words");
  const { businessOpening } = await import("../lib/talk/biz-opening");
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const tools = (hadBusiness: boolean) => planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: false, hadBusiness });
  const store = {
    async loadPlan(ownerHash: string, planId: string) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash: string, command: Parameters<typeof saveIntakeCommand>[1]) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  } as unknown as TalkToolContext["store"];
  let owners = 0;

  /**
   * /api/talk 과 같은 길로 한 차례 — 저장된 사업을 만들고(saved), 상태 덩어리에 표시 줄(savedAsideState — 같은 함수 · 같은 said), 운영 기본 도구(계획서 옵션 + 첫마디 문)로 엔진을 돌린다.
   * 돌려줌: 확정 답 · AI 부른 수 · 도구 결과(다음 걸음에 AI 가 받은 것) · 상태 덩어리 · 차례 기록
   */
  async function turn(message: string, steps: Step[], options: { saved?: string; history?: Array<{ role: "user" | "assistant"; text: string }> } = {}) {
    const ownerHash = `rule-this-business-${++owners}`;
    const started = options.saved ? await startBusiness(store, ownerHash, options.saved) : null;
    if (started && !started.ok) throw new Error("저장된 사업을 만들지 못했다");
    const planId = started && started.ok ? started.business.planId : null;
    const current = await loadBusiness(store, ownerHash, planId);
    const history = options.history ?? [];
    const events: TalkEvent[] = [];
    const said = [...history.filter((item) => item.role === "user").map((item) => item.text), message];
    const context = { ownerHash, planId, said, history, store, remoteAvailable: false, now: () => new Date("2026-12-11T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
    const aside = line.savedAsideState(current?.business ?? null, said);
    const state = ["[지금 상태 — 서버가 붙인 자료]", line.businessLineState(current?.business ?? null, said), aside, "[대기 중인 승인 요청] 없어요"].filter(Boolean).join("\n");
    const seen: TurnMessage[][] = [];
    let at = 0;
    const model: TalkModel = async (request) => {
      seen.push(request.messages.map((item) => ({ ...item })));
      const step = steps[at++] ?? {};
      if (step.text) request.onText(step.text);
      return result(step);
    };
    await runTalkTurn({ message, history, state }, { model, system: "s", tools: tools(Boolean(planId)), context, maxSteps: 6 });
    const final = events.findLast((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant");
    assert.ok(final, "확정 답이 없다");
    const toolResults = seen.slice(1).map((messages) => JSON.stringify(messages.at(-1)?.content ?? ""));
    return { text: final.text, calls: at, toolResults, state, aside, context, saved: current?.business ?? null };
  }
  const save = (input: Record<string, unknown>) => [{ id: "c1", name: "save_facts", input }];
  const opening = (text: string, kind: RegExp, where: string) => {
    const first = text.split("\n")[0] ?? "";
    assert.match(first, kind, `${where}: 되짚기가 이번 말의 사업이 아니다 — ${JSON.stringify(text)}`);
    assert.ok(text.includes(`${LIGHT_SKIP}\n\n1. `) && /\n2\. /.test(text), `${where}: 첫마디 모양(되짚기 + 질문 둘)이 아니다 — ${JSON.stringify(text)}`);
  };

  // ── ① 첫마디 문: '이미 물었다'는 바로 앞 답이 같은 사업 종류의 첫마디일 때만 ──
  await rule("1) 첫마디 문 칸 — 저장 X · 이번 말 X(앞 답 Y 첫마디) → 첫마디 / 앞 답이 같은 X 첫마디 → 이미 물음 / 저장 없음 → 첫마디", () => {
    assert.equal(businessOpening({ message: BAG, business: BAG, asked: FLOWER_OPENING }), true, "저장 X · 이번 말 X · 앞 답 꽃집 첫마디(23차 2)");
    assert.equal(businessOpening({ message: BAG, business: BAG, asked: "네, 알겠어요." }), true, "저장 X · 이번 말 X · 앞 답은 첫마디가 아님");
    assert.equal(businessOpening({ message: FLOWER, business: FLOWER, asked: BAG_OPENING }), true, "앞 답 가방 첫마디 · 이번 말 꽃집");
    assert.equal(businessOpening({ message: BAG, business: BAG }), true, "저장 없음 · 앞 답 없음");
    assert.equal(businessOpening({ message: BAG, business: BAG, asked: BAG_OPENING }), false, "앞 답이 같은 가방 첫마디 — 이미 물음");
    assert.equal(businessOpening({ message: "중고 명품 가방 리셀을 해 보고 싶어요", business: "중고 명품 가방 리셀", asked: BAG_OPENING }), false, "앞 답이 같은 종류 첫마디(다른 말씨) — 이미 물음");
  });
  await rule("2) save_facts — 저장된 사업(가방)과 같은 말이어도 23차 대화(앞 답 꽃집 첫마디)면 첫마디 메모 · 첫마디 표시, '이미 저장된 사업' 메모 없음 · 저장된 사업 그대로", async () => {
    const ownerHash = `rule-this-business-${++owners}`;
    const started = await startBusiness(store, ownerHash, BAG);
    assert.ok(started.ok);
    const turnState = { message: BAG, say: [] as string[], question: "", cards: 0 } as Record<string, unknown>;
    const context = { ownerHash, planId: started.ok ? started.business.planId : null, said: [...HISTORY23.filter((item) => item.role === "user").map((item) => item.text), BAG], history: HISTORY23, store, remoteAvailable: false, now: () => new Date(), emit: () => {}, turn: turnState } as unknown as TalkToolContext;
    const tool = tools(true).find((item) => item.name === "save_facts")!;
    const out = JSON.stringify(await tool.run!(context, { business: BAG }, "t1"));
    assert.equal(turnState.opening, true, `첫마디 표시가 없다 — ${out}`);
    assert.match(out, /first line about this business/, `첫마디 메모가 없다 — ${out}`);
    assert.doesNotMatch(out, /a business is already saved/, `'이미 저장된 사업' 메모 — ${out}`);
    assert.equal(context.planId, started.ok ? started.business.planId : null, "저장된 사업은 그대로");
  });

  // ── 엔진 + 상태 덩어리(라우트와 같은 함수) — 23차 순서 ──
  await rule("3) 23차 2 — 저장 가방 · 앞 답 꽃집 첫마디 · 이번 말 가방, 도구 먼저: 도구 결과는 첫마디 메모 · 가방 첫마디 · 꽃집 없음 · 가방에 '사업 아님' 표시 없음", async () => {
    const got = await turn(BAG, [{ calls: save({ business: BAG }) }, { text: BAG_SHAPE }], { saved: BAG, history: HISTORY23 });
    assert.equal(got.aside, "", `가방을 말한 차례에 '사업 아님' 표시: ${got.aside}`);
    assert.match(got.toolResults[0] ?? "", /first line about this business/, `도구 결과에 첫마디 메모가 없다: ${got.toolResults[0]}`);
    opening(got.text, /중고 명품 가방/, "23차 2");
    assert.doesNotMatch(got.text, /꽃/, `다른 사업(꽃집): ${got.text}`);
  });
  await rule("4) 23차 2 — 글 먼저 뒤 도구: AI 를 다시 부르지 않는다(가방 첫마디 그대로)", async () => {
    const got = await turn(BAG, [{ text: BAG_SHAPE, calls: save({ business: BAG }) }, { text: WRONG }], { saved: BAG, history: HISTORY23 });
    assert.equal(got.calls, 1, `도구 뒤 AI 를 ${got.calls}번 불렀다 — ${JSON.stringify(got.text)}`);
    opening(got.text, /중고 명품 가방/, "글 먼저 뒤 도구");
  });
  await rule("5) 저장 가방 · 이번 말 꽃집 → 꽃집 첫마디 · 가방에 '사업 아님' 표시 · 꽃집 문장은 안 빠짐", async () => {
    const got = await turn(FLOWER, [{ calls: save({ business: FLOWER }) }, { text: FLOWER_OPENING.replace(`${LIGHT_SKIP}\n\n`, "\n") }], { saved: BAG, history: HISTORY23.slice(0, -2) });
    assert.deepEqual(line.savedAsideIn(got.state), [got.saved!.title, got.saved!.about ?? ""].filter(Boolean), "표시 줄은 저장된 가방");
    opening(got.text, /꽃집/, "저장 가방 · 이번 말 꽃집");
  });
  await rule("6) 앞 답 꽃집 첫마디 · 저장 꽃집(1번이 만듦) · 이번 말 가방 → 가방 첫마디 · 표시는 꽃집 · 가방 문장은 안 빠짐", async () => {
    const got = await turn(BAG, [{ calls: save({ business: BAG }) }, { text: BAG_SHAPE }], { saved: FLOWER, history: HISTORY23 });
    assert.ok(got.aside.includes("꽃집") && !got.aside.includes("가방"), `표시 줄: ${got.aside}`);
    opening(got.text, /중고 명품 가방/, "저장 꽃집 · 이번 말 가방");
  });
  await rule("7) 저장 없음 · 23차 대화 · 이번 말 가방 → 가방 첫마디", async () => {
    const got = await turn(BAG, [{ calls: save({ business: BAG }) }, { text: BAG_SHAPE }], { history: HISTORY23 });
    opening(got.text, /중고 명품 가방/, "저장 없음");
  });
  await rule("8) 앞 답이 같은 가방 첫마디 · 이번 말 가방(되풀이) → 이미 물음: 첫마디 표시 없음", async () => {
    const history = [...HISTORY23, { role: "user" as const, text: BAG }, { role: "assistant" as const, text: BAG_OPENING }];
    const got = await turn(BAG, [{ calls: save({ business: BAG }) }, { text: "앞에서 드린 두 질문에 편하게 답해 주세요." }], { saved: BAG, history });
    assert.equal((got.context.turn as { opening?: boolean }).opening, false, "같은 사업 첫마디를 이미 물었다");
  });

  // ── ② '사업 아님' 표시는 이번 말에 말한 사업에 붙지 않는다(종류를 모르면 붙이지 않는다) ──
  await rule("9) 표시 — 저장된 사업 종류를 사전으로 모르고 이번 말이 사업을 말함 → 표시 없음 / 다른 종류가 분명 → 표시 / 지식 질문 → 표시(#868)", () => {
    const said = [...HISTORY23.filter((item) => item.role === "user").map((item) => item.text)];
    assert.equal(line.savedAsideState({ title: "럭셔리 아카이브", about: "" }, [...said, "에르메스 백을 온라인으로 팔아보려고요"]), "", "종류를 모르는 저장 사업 · 이번 말이 사업");
    assert.equal(line.savedAsideState({ title: "중고 명품 가방", about: BAG }, [...said, BAG]), "", "저장 가방 · 이번 말 가방");
    assert.ok(line.savedAsideState({ title: "중고 명품 가방", about: BAG }, [...said, FLOWER]), "저장 가방 · 이번 말 꽃집 — 표시");
    assert.ok(line.savedAsideState({ title: "중고 명품 가방", about: BAG }, [...said, Q20]), "지식 질문 — 표시(#868 그대로)");
  });

  // ── ③ 거르기는 이번 말이 말한 사업의 문장을 빼지 않는다 · 다 빠지면 원래 글 ──
  await rule("10) 거르기 — 저장 가방 · 이번 말 쿠키 첫마디의 보기 낱말 '가방'이 든 질문 줄은 그대로 / 지식 질문의 가방 문장은 빠짐 / 다 빠지면 원래 글", () => {
    const names = ["중고 명품 가방", BAG];
    const cookie = "직접 구운 쿠키를 온라인으로 팔고 싶으시군요. 건너뛰셔도 돼요.\n\n1. 손님은 누구인가요? (선물 찾는 20~30대 · 아이 있는 가정 · 카페 납품처)\n2. 어떻게 포장해서 팔고 싶으세요? (선물 가방 세트 · 낱개 포장 · 정기 구독 박스)";
    assert.equal(dropSavedBusinessTie(cookie, { names, message: COOKIE }), cookie, "쿠키 첫마디의 질문 줄이 빠졌다");
    const tie = "중고 명품 가방을 온라인으로 파실 때도 같은 기준이에요.";
    assert.equal(dropSavedBusinessTie(`4,800만 원이 기준이에요. ${tie}`, { names, message: Q20 }), "4,800만 원이 기준이에요.", "지식 질문의 가방 문장(#868)");
    assert.equal(dropSavedBusinessTie(tie, { names, message: Q20 }), tie, "다 빠지면 빈 답 대신 원래 글");
    // 이번 말이 사업을 말한 차례에도 저장된 사업 이름 그대로인 문장은 빠진다
    assert.equal(dropSavedBusinessTie(`쿠키를 파시려는군요. 앞서 말씀하신 중고 명품 가방과는 다른 사업이네요.\n1. 손님은 누구인가요? (가족 · 직장인 · 카페)`, { names, message: COOKIE }), "쿠키를 파시려는군요.\n1. 손님은 누구인가요? (가족 · 직장인 · 카페)");
  });
  await rule("11) 22차 20 — 지식 질문의 저장된 사업 문장은 엔진에서 여전히 빠진다(#868 그대로)", async () => {
    const tie = "중고 명품 가방을 온라인으로 파실 때 손님이 세금계산서를 요청하면 이 기준을 먼저 보시면 돼요.";
    const got = await turn(Q20, [{ text: `간이과세자도 4,800만 원 이상이면 발급해요.\n\n${tie} 과세 유형은 세무사에게 확인하세요.` }], { saved: BAG, history: [...HISTORY23, { role: "user", text: BAG }, { role: "assistant", text: BAG_OPENING }] });
    assert.ok(got.aside, "표시 줄이 있다");
    assert.ok(!got.text.includes("중고 명품 가방") && got.text.includes("과세 유형은 세무사에게 확인하세요."), got.text);
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nrule-reply-about-this-business: all rules passed");
}
void main();
