import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 한 차례 답은 같은 글을 두 번 보이지 않는다 — 2026-12-11 손님 대화 점검 18차 2(운영 e51e819e, iOS 앱):
 *   새 대화 둘째 말 '중고 명품 가방을 온라인으로 팔아보려고요'의 답(되짚기 + 번호 질문 둘)이 '9초 동안 생각함' 한 줄 아래 똑같이 두 번(말풍선 둘).
 *   15초 뒤에도, 다음 차례 뒤에도 그대로였다(서버 확정 답 · 기록에 두 번 든 글). 같은 답에는 '건너뛰셔도 돼요.' + 빈 줄도 없었다.
 * 까닭(lib/talk/engine.ts): AI 가 한 걸음에서 답을 쓰고 도구를 부른 뒤(우리 도구 → 다음 걸음 · 웹 검색 → 같은 걸음 · 서버 도구 이어 가기 pause_turn → 다음 걸음)
 *   같은 답을 다시 썼고, 엔진은 걸음 글을 빈 줄(TOOL_TEXT_GAP)로 이어 붙여 그대로 확정 답(assistant)으로 냈다.
 *   그 글은 질문 줄이 넷이라 가벼운 질문 답의 고정 말(lib/talk/light-questions.ts — 질문 줄 둘까지)도 건너뛰었다.
 * 규칙: 답 글을 만드는 모든 길에서 손님이 보는 말풍선 · 확정 답 · 기록에 같은 글이 두 번 없다 — 한 곳(lib/talk/repeat-blocks.ts)을
 *   손님 글이 되는 곳(customerText — 엔진 확정 답)과 화면 말풍선(talkBubbles — 흐르는 동안 · 예전 기록 · 끝난 답 다시 받기)이 함께 쓴다.
 *   칸: 보통 답 · 우리 도구 뒤 다시 씀 · 웹 검색 뒤 같은 걸음에서 다시 씀 · 서버 도구 이어 가기 뒤 다시 씀 · 다시 시도(retry) · 거르는 차례(guard) ·
 *       공백만 다른 다시 씀 · 기록에 두 번 든 예전 답(다시 열기 · 끊긴 뒤 다시 받기) · 흐르는 동안 말풍선
 *   × 첫마디 모양: 어느 길이든 보통 답과 같은 글('건너뛰셔도 돼요.' + 빈 줄 + 질문 둘)
 *   그리고 다른 글은 남는다(짧은 말이 다른 자리에서 또 나와도 · 비슷하지만 다른 문단).
 * 가짜 AI 대본만(실제 AI 0원)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
type Piece = { text: string } | { server: string };
type Step = { pieces: Piece[]; calls?: ToolTurnResult["calls"]; stop?: string; fail?: "unavailable" };
const result = (step: Step): ToolTurnResult => (step.fail
  ? { ok: false, content: [], text: "", calls: [], stopReason: null, usage: null, failure: step.fail }
  : { ok: true, content: [], text: "", calls: step.calls ?? [], stopReason: step.stop ?? (step.calls?.length ? "tool_use" : "end_turn"), usage: null });

const SAID = "중고 명품 가방을 온라인으로 팔아보려고요";
// 운영 18차 2 의 답 그대로(되짚기 + 번호 질문 둘)
const ANSWER = "중고 명품 가방을 온라인으로 파는 사업을 준비하시는군요.\n1. 어디서 팔 생각이신가요? (스마트스토어 · 당근이나 번개장터 같은 중고 앱 · 인스타그램)\n2. 가방은 어떻게 구하실 건가요? (개인에게 매입 · 도매 업체에서 구매 · 위탁 판매)";
const LONG = "강남역 근처 비상주 사무실은 월 2만 9천 원부터 있어요.\n\n주소지만 빌리는 곳이 가장 싸고, 회의실을 쓰려면 월 5만 원 안팎이에요.\n\n원하시면 가까운 곳 세 군데를 비교해 드릴게요.";
/** 같은 글이 두 번 든 곳 — 공백을 뺀 글자로 본다(문단 · 말풍선 어느 쪽으로 나뉘어도) */
const bare = (text: string) => text.replace(/\s+/g, "");
function assertOnce(text: string, block: string, where: string) {
  const all = bare(text), one = bare(block);
  const first = all.indexOf(one);
  assert.ok(first >= 0, `${where}: 답이 없다 — ${JSON.stringify(text)}`);
  assert.equal(all.indexOf(one, first + 1), -1, `${where}: 같은 글이 두 번 — ${JSON.stringify(text)}`);
}

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { talkBubbles, settledBubbles } = await import("../lib/talk/stream-events");
  const { talkStreamText } = await import("../lib/talk/stream-events");
  const { LIGHT_SKIP } = await import("../lib/talk/light-questions");
  const SERVER = [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }];

  /** 한 차례를 돌려 확정 답 · 화면 말풍선 · 흐름만으로 모은 글(기록)을 돌려준다 */
  async function turn(steps: Step[], options: { retry?: boolean; guard?: (text: string) => string; message?: string } = {}) {
    const events: TalkEvent[] = [];
    const context = { ownerHash: "rule-repeat", planId: null, said: [options.message ?? SAID], store: { async loadPlan() { return null; }, async save() { return {}; } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-11T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
    let at = 0;
    const model: TalkModel = async (request) => {
      const step = steps[at++];
      for (const piece of step.pieces) if ("text" in piece) request.onText(piece.text); else request.onServerTool?.(piece.server);
      return result(step);
    };
    await runTalkTurn({ message: options.message ?? SAID, history: [], state: "[상태]", ...(options.guard ? { guard: options.guard } : {}) }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 6, serverTools: SERVER, retry: options.retry });
    const final = events.findLast((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant");
    assert.ok(final, "확정 답이 없다");
    // 화면 · 서버 기록이 같은 함수로 모은 글(lib/talk/stream-events.ts talkStreamText)
    const reader = talkStreamText();
    const kept = events.reduce((text, event) => reader.apply(text, event), "");
    return { text: final.text, bubbles: talkBubbles(final.text, final.parts), kept };
  }
  const single = await turn([{ pieces: [{ text: ANSWER }] }]);

  await rule("0) 보통 답 — 첫마디 모양('건너뛰셔도 돼요.' + 빈 줄 + 질문 둘), 말풍선 하나", () => {
    assert.ok(single.text.includes(`${LIGHT_SKIP}\n\n1. `), single.text);
    assert.equal(single.bubbles.length, 1, JSON.stringify(single.bubbles));
  });

  const paths: Array<[string, Step[], { retry?: boolean; guard?: (text: string) => string }?]> = [
    ["우리 도구를 부른 뒤 다음 걸음에서 같은 답", [{ pieces: [{ text: ANSWER }], calls: [{ id: "c1", name: "list_tasks", input: {} }] }, { pieces: [{ text: ANSWER }] }]],
    ["웹 검색 뒤 같은 걸음에서 같은 답", [{ pieces: [{ text: ANSWER }, { server: "web_search" }, { text: ANSWER }] }]],
    ["서버 도구 이어 가기(pause_turn) 뒤 같은 답", [{ pieces: [{ text: ANSWER }], stop: "pause_turn" }, { pieces: [{ text: ANSWER }] }]],
    ["다시 시도(retry) — 실패한 부름의 글은 거두고 같은 답", [{ pieces: [{ text: ANSWER }], fail: "unavailable" }, { pieces: [{ text: ANSWER }] }], { retry: true }],
    ["거르는 차례(guard) — 도구 뒤 같은 답", [{ pieces: [{ text: ANSWER }], calls: [{ id: "c1", name: "list_tasks", input: {} }] }, { pieces: [{ text: ANSWER }] }], { guard: (held) => held }],
    ["공백만 다른 같은 답(줄 · 빈 줄이 바뀜)", [{ pieces: [{ text: ANSWER }], calls: [{ id: "c1", name: "list_tasks", input: {} }] }, { pieces: [{ text: ANSWER.replace("\n1.", "\n\n1.") }] }]],
  ];
  for (const [index, [name, steps, options]] of paths.entries()) {
    await rule(`${index + 1}) ${name} — 확정 답 · 기록 · 말풍선에 한 번, 모양은 보통 답과 같다`, async () => {
      const got = await turn(steps, options);
      assertOnce(got.text, ANSWER.split("\n")[0], "확정 답");
      assertOnce(got.kept, ANSWER.split("\n")[0], "기록");
      assert.equal(got.bubbles.length, single.bubbles.length, JSON.stringify(got.bubbles));
      assert.equal(got.text, single.text, "첫마디 모양이 보통 답과 다르다");
    });
  }

  await rule("7) 여러 문단 답을 도구 뒤 다시 써도 한 번 — 문단마다 · 짧은 끝말까지", async () => {
    const got = await turn([{ pieces: [{ text: `${LONG}\n\n좋아요.` }], calls: [{ id: "c1", name: "list_tasks", input: {} }] }, { pieces: [{ text: `${LONG}\n\n좋아요.` }] }], { message: "강남역 비상주 사무실 얼마예요?" });
    for (const block of LONG.split("\n\n")) assertOnce(got.text, block, "확정 답");
    assert.equal(got.text.match(/좋아요\./g)?.length, 1, got.text);
  });

  await rule("8) 기록에 두 번 든 예전 답(다시 열기 · 끊긴 뒤 다시 받기) — 화면 말풍선은 한 번", () => {
    // 운영 기록 모양: 같은 글 둘이 빈 줄로 이어지고 parts 가 그 사이를 자른다
    const stored = `${ANSWER}\n\n${ANSWER}`;
    const parts = [ANSWER.length + 2];
    const bubbles = talkBubbles(stored, parts);
    assert.equal(bubbles.length, 1, JSON.stringify(bubbles));
    assert.equal(talkBubbles(stored, undefined).length, 1, "parts 없는 예전 기록도");
  });

  await rule("9) 흐르는 동안 말풍선 — 다시 쓰는 답의 다 쓴 말풍선이 앞 말풍선과 같으면 보이지 않는다", () => {
    const streamed = `${LONG}\n\n${LONG}\n\n다음`;
    const shown = settledBubbles(streamed);
    const seen = new Set<string>();
    for (const bubble of shown) { assert.ok(!seen.has(bare(bubble)), `같은 말풍선이 두 번 — ${JSON.stringify(shown)}`); seen.add(bare(bubble)); }
  });

  await rule("10) 다른 글은 남는다 — 짧은 말이 다른 자리에서 또 나와도 · 비슷하지만 다른 문단", async () => {
    const short = await turn([{ pieces: [{ text: "좋아요.\n\n강남역 근처는 월 2만 9천 원부터 있어요.\n\n좋아요." }] }], { message: "강남역 비상주 사무실 얼마예요?" });
    assert.equal(short.text.match(/좋아요\./g)?.length, 2, short.text);
    const near = await turn([{ pieces: [{ text: "강남역 근처는 월 2만 9천 원부터 있어요.\n\n역삼역 근처는 월 3만 5천 원부터 있어요." }] }], { message: "강남역 비상주 사무실 얼마예요?" });
    assert.ok(near.text.includes("역삼역 근처는 월 3만 5천 원부터 있어요."), near.text);
    assert.ok(near.text.includes("강남역 근처는 월 2만 9천 원부터 있어요."), near.text);
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; }
  else console.log("\nall no-repeat-in-turn rules passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
