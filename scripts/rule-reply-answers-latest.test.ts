import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult, TurnMessage } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 한 차례의 답은 그 차례 손님의 마지막 말에 답한다. 앞 사업 이야기 · 답하지 않은 앞 질문 · 저장된 사업은 배경일 뿐이다.
 *   손님이 앞 질문에 답하지 않고 다른 사업을 말하면 그 말이 새 사업의 첫마디다(되짚기 + 가벼운 질문 둘까지) — 앞 사업 질문은 버린다.
 *   AI 가 받는 입력은 구조로 이것을 말한다:
 *     ① 손님의 마지막 말은 늘 마지막 손님 블록의 마지막 글이다(첨부 · 메모 · 상태 덩어리는 그 앞)
 *     ② 바로 앞 답이 다른 사업에 대한 가벼운 질문이고 이번 말이 그와 다른 사업을 말하면(코드가 둘 다 종류를 알고 겹치지 않을 때만)
 *        '앞 질문은 버린다 · 이번 말에 답한다'는 배경 메모가 손님 말 앞에 붙는다. 앞 질문에 답한 말 · 같은 사업 말 · 앞 답이 질문이 아닐 때는 붙지 않는다
 *     ③ 도구 결과가 답의 모양을 정할 때(첫마디 메모 · '저장 안 함' 메모) 그 결과는 손님의 마지막 말을 그대로 싣고, 그 말의 사업에 답하라고 말한다 —
 *        '이 사업'이 저장된 사업이나 앞 차례 사업으로 읽히지 않게. 저장된 사업이 있든 없든, 다른 사업이 저장돼 있든 같다
 *     ④ 지침 biz-start 는 다른 사업을 말하면 앞 질문은 버린다고 말한다
 * 2026-12-11 손님 대화 점검 31차(운영 · iOS 앱, 긴 대화): A '동네에 작은 꽃집을 열고 싶어요'(맞는 첫마디) 다음 B '중고 명품 가방을 온라인으로 팔아보려고요'의 답이
 *   "꽃집을 열고 싶다는 말씀을 새 사업으로 이해했어요. 답을 건너뛰셔도 괜찮아요. 아직 어떤 꽃을 팔지, 누가 찾아올지는 정해지지 않았으니 지금은 비워 둘게요."
 *   — B 를 한 번도 말하지 않았다. 그 글은 첫마디 메모('This is the founder's first line about this business. Nothing was shown … as saved …')를 꽃집에 댄 모양이다:
 *   메모가 어느 사업인지 말하지 않았고, 상태 덩어리에는 저장된 사업(가방이면 '이미 있는 사업')이 있어, '이 사업 = 아직 저장 안 된 꽃집'으로 읽힐 수 있었다.
 *   (이 마지막은 운영 기록으로 확인하지 못했다 — 짐작. 같은 경우가 앞 14차례쯤은 통과했다)
 * 가짜 AI 대본 · 메모리 저장소만(실제 AI 0원 · 운영 DB 없음)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const FLOWER = "동네에 작은 꽃집을 열고 싶어요";
const BAG = "중고 명품 가방을 온라인으로 팔아보려고요";
const NAIL = "네일숍 창업을 준비 중이에요";
// 31차 A 의 답(맞는 꽃집 첫마디)
const FLOWER_OPENING = "동네에 작은 꽃집을 열고 싶으시군요. 건너뛰셔도 돼요.\n\n1. 어떤 꽃을 주로 팔고 싶으세요? (생화 꽃다발 · 화분과 식물 · 행사용 꽃 장식)\n2. 주로 누가 찾아올 것 같으세요? (동네 주민 · 근처 직장인 · 선물 사는 손님)";
const BAG_SHAPE = "중고 명품 가방을 온라인으로 팔아 보고 싶으시군요.\n1. 어디에서 주로 팔고 싶으세요? (인스타그램 · 네이버 스마트스토어 · 당근이나 중고 마켓)\n2. 가방은 어떻게 구하실 생각인가요? (개인에게 매입 · 도매 업체에서 떼어 오기 · 아직 못 정했어요)";
const EARLIER: Array<{ role: "user" | "assistant"; text: string }> = [
  { role: "user", text: "직접 구운 쿠키를 온라인으로 팔고 싶어요" }, { role: "assistant", text: "네, 알겠어요." },
  { role: "user", text: "주말에 볼 만한 영화 추천해 주세요" }, { role: "assistant", text: "네, 알겠어요." },
];
const HISTORY31: Array<{ role: "user" | "assistant"; text: string }> = [...EARLIER, { role: "user", text: FLOWER }, { role: "assistant", text: FLOWER_OPENING }];

type Step = { text?: string; calls?: ToolTurnResult["calls"] };
const result = (step: Step): ToolTurnResult => ({ ok: true, content: [], text: step.text ?? "", calls: step.calls ?? [], stopReason: step.calls?.length ? "tool_use" : "end_turn", usage: null });
const blockTexts = (message: TurnMessage | undefined): string[] => {
  if (!message) return [];
  if (typeof message.content === "string") return [message.content];
  return (message.content as Array<{ type: string; text?: string }>).filter((block) => block.type === "text").map((block) => block.text ?? "");
};

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const { runTalkTurn, talkMessages, OTHER_BUSINESS_ASK_NOTE } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { startBusiness, loadBusiness } = await import("../lib/talk/business");
  const { planOptionalTools, planOptionalRules } = await import("../lib/talk/plan-optional");
  const { talkSystemPrompt } = await import("../lib/talk/prompt");
  const line = await import("../lib/talk/business-line");
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const tools = (hadBusiness: boolean) => planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: false, hadBusiness });
  const store = {
    async loadPlan(ownerHash: string, planId: string) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash: string, command: Parameters<typeof saveIntakeCommand>[1]) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  } as unknown as TalkToolContext["store"];
  let owners = 0;

  /** /api/talk 과 같은 길로 한 차례(운영 기본 도구 — 계획서 옵션 + 첫마디 문). 돌려줌: AI 가 걸음마다 받은 입력 · 확정 답 */
  async function turn(message: string, steps: Step[], options: { saved?: string; history?: Array<{ role: "user" | "assistant"; text: string }> } = {}) {
    const ownerHash = `rule-answers-latest-${++owners}`;
    const started = options.saved ? await startBusiness(store, ownerHash, options.saved) : null;
    if (started && !started.ok) throw new Error("저장된 사업을 만들지 못했다");
    const planId = started && started.ok ? started.business.planId : null;
    const current = await loadBusiness(store, ownerHash, planId);
    const history = options.history ?? [];
    const events: TalkEvent[] = [];
    const said = [...history.filter((item) => item.role === "user").map((item) => item.text), message];
    const context = { ownerHash, planId, said, history, store, remoteAvailable: false, now: () => new Date("2026-12-11T09:30:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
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
    return { seen, text: final?.text ?? "", calls: at };
  }
  const save = (input: Record<string, unknown>) => [{ id: "c1", name: "save_facts", input }];
  const input = (message: string, history: Array<{ role: "user" | "assistant"; text: string }>, attachments = false) =>
    talkMessages({ message, history, state: "[지금 상태 — 서버가 붙인 자료]", ...(attachments ? { attachments: [{ type: "text", text: "(첨부한 글)" }] } : {}) }, TALK_TOOLS);

  // ── ① 손님의 마지막 말은 늘 마지막 손님 블록의 마지막 글 ──
  await rule("1) 마지막 손님 블록의 마지막 글 = 이번 손님 말 — 앞 답이 다른 사업 질문 · 첨부 있음 · 짧은 대화 모두", () => {
    for (const [history, attachments, where] of [[HISTORY31, false, "31차 대화"], [HISTORY31, true, "첨부"], [[], false, "첫 말"], [HISTORY31.slice(-2), false, "꽃집 첫마디 바로 뒤"]] as const) {
      const messages = input(BAG, [...history], attachments);
      const last = messages.at(-1);
      assert.equal(last?.role, "user", `${where}: 마지막이 손님 차례가 아니다`);
      assert.equal(blockTexts(last).at(-1), BAG, `${where}: 마지막 글이 이번 손님 말이 아니다 — ${JSON.stringify(blockTexts(last))}`);
    }
  });

  // ── ② 앞 답이 다른 사업의 가벼운 질문이고 이번 말이 다른 사업 → 앞 질문은 버린다는 배경 메모(손님 말 앞) ──
  await rule("2) 꽃집 질문 뒤 가방 · 네일숍 → '앞 질문은 버림' 메모가 손님 말 앞에, 앞 사업 이름과 함께", () => {
    for (const message of [BAG, NAIL]) {
      const texts = blockTexts(input(message, HISTORY31).at(-1));
      const at = texts.findIndex((text) => text.startsWith(OTHER_BUSINESS_ASK_NOTE));
      assert.ok(at >= 0, `${message}: 메모가 없다 — ${JSON.stringify(texts)}`);
      assert.ok(at < texts.length - 1, `${message}: 메모가 손님 말 뒤에 있다`);
      assert.match(texts[at]!, /꽃집/, `${message}: 메모가 어느 앞 사업의 질문인지 말하지 않는다 — ${texts[at]}`);
      assert.ok(texts[at]!.includes(message), `${message}: 메모가 이번 말을 싣지 않는다 — ${texts[at]}`);
    }
  });
  await rule("3) 메모가 붙지 않는 칸 — 앞 질문에 답한 말 · 같은 사업 · 앞 답이 질문 아님 · 종류를 모르는 말", () => {
    const none = (message: string, history: Array<{ role: "user" | "assistant"; text: string }>, where: string) => {
      const texts = blockTexts(input(message, history).at(-1));
      assert.ok(!texts.some((text) => text.startsWith(OTHER_BUSINESS_ASK_NOTE)), `${where}: 메모가 붙었다 — ${JSON.stringify(texts)}`);
    };
    none("생화 꽃다발 위주로 팔고 싶어요", HISTORY31, "앞 질문에 답함(꽃다발)");
    none("주로 온라인으로 팔고 싶어요", HISTORY31, "앞 질문에 답함(종류 없음)");
    none("근처 직장인이 많이 올 것 같아요", HISTORY31, "앞 질문에 답함(손님)");
    none("꽃집 말고 플라워 카페를 하고 싶어요", HISTORY31, "같은 사업 종류(꽃)");
    none(BAG, [...EARLIER], "앞 답이 질문이 아님");
    none(BAG, [], "첫 말");
  });

  // ── ③ 도구 결과가 답의 모양을 정할 때 손님의 마지막 말을 싣는다 ──
  const opensWithLatest = (result: string, where: string) => {
    assert.match(result, /first line about this business/, `${where}: 첫마디 메모가 없다 — ${result}`);
    assert.ok(result.includes(BAG), `${where}: 도구 결과가 이번 손님 말을 싣지 않는다 — ${result}`);
    assert.match(result, /latest message/, `${where}: 도구 결과가 '마지막 말의 사업'이라고 말하지 않는다 — ${result}`);
    assert.doesNotMatch(result, /꽃/, `${where}: 도구 결과에 앞 사업(꽃집) — ${result}`);
  };
  for (const [saved, where] of [[undefined, "저장 없음"], [BAG, "저장 가방(같은 사업 · 23차 꼴)"], [FLOWER, "저장 꽃집(다른 사업)"]] as const) {
    await rule(`4) 31차 B — ${where} · 도구 먼저: 도구 결과(다음 걸음 입력)가 이번 말 '${BAG}'를 싣고 그 사업에 답하라고 한다`, async () => {
      const got = await turn(BAG, [{ calls: save({ business: BAG }) }, { text: BAG_SHAPE }], { ...(saved ? { saved } : {}), history: HISTORY31 });
      assert.equal(got.calls, 2, `AI 를 ${got.calls}번 불렀다`);
      opensWithLatest(JSON.stringify(got.seen[1]?.at(-1)?.content ?? ""), where);
    });
  }
  await rule("5) AI 가 앞 차례 사업(꽃집)을 save_facts 에 넘김 · 다른 사업 저장됨 → '저장 안 함' 결과도 이번 말을 싣는다", async () => {
    const got = await turn(BAG, [{ calls: save({ business: FLOWER }) }, { text: BAG_SHAPE }], { saved: BAG, history: HISTORY31 });
    const result = JSON.stringify(got.seen[1]?.at(-1)?.content ?? "");
    assert.ok(result.includes(BAG), `도구 결과가 이번 손님 말을 싣지 않는다 — ${result}`);
    assert.match(result, /latest message/, `도구 결과가 '마지막 말'에 답하라고 하지 않는다 — ${result}`);
  });

  // ── ④ 지침 ──
  await rule("6) 지침 biz-start — 앞 답의 다른 사업 질문은 다른 사업을 말하면 버리고, 이번 말의 사업을 되짚는다", () => {
    const prompt = talkSystemPrompt({ rules: planOptionalRules() });
    assert.match(prompt, /those questions are dropped/, "biz-start 에 '앞 질문은 버린다'가 없다");
    assert.match(prompt, /never the earlier one/, "biz-start 에 '앞 사업은 되짚지 않는다'가 없다");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nrule-reply-answers-latest: all rules passed");
}
void main();
