import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 한 차례에 같은 내용은 한 번 — 2026-12-13 운영(iOS 앱, 한 차례):
 *   손님 "카페 영업신고 서류 챙겨 줘" → 한 차례 안에 차례로
 *     ① 말풍선 "카페 영업신고 서류를 공식 목록으로 다시 띄울게요. 신고 전에 식품위생교육을 먼저 받아야 해요."  (도구 앞 글)
 *     ② 말풍선 "카페 영업신고 서류 목록을 카드에 정리했어요. 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요."  (도구 뒤 글)
 *     ③ 서류 카드 "음식점 · 카페 영업신고 서류 5개"
 *   같은 사실('신고 전에 식품위생교육을 먼저 받아야 해요')이 잇달아 두 번, ①의 첫 문장과 ②의 첫 문장도 같은 말('띄울게요' → '정리했어요'). 사람은 한 번 말한다.
 * 까닭(lib/talk/engine.ts): 걸음 글(도구 앞 · 도구 뒤 · 웹 검색 앞뒤)을 빈 줄로 이어 붙여 확정 답으로 낸다. 같은 글 덩어리는 한 번만(lib/talk/repeat-blocks.ts uniqueBlocks —
 *   rule-no-repeat-in-turn)이었지만 문장 하나의 괄호 · 조사 · 끝말만 다른 다시 씀, '…할게요' 뒤 '…했어요'는 거르지 않았다.
 * 규칙: 한 차례에 손님이 보는 글은 이미 한 말을 다시 하지 않는다 — 도구 앞뒤 · 여러 걸음 · 한 말풍선 안 어디서든.
 *   같은 내용(괄호로 덧붙인 말 · 조사 · 끝말 · 띄어쓰기 · '꼭' 같은 군말만 다른 문장)은 나중에 말한 자리에 한 번 — 글은 더 자세한 쪽(괄호가 붙은 쪽).
 *     나중 자리: 도구 뒤 글은 도구 결과를 보고 쓴 답이라 그 덩어리를 그대로 두고 앞서 미리 한 말을 뺀다(묻는 말로 끝나는 차례 모양도 그대로).
 *   같은 것을 두고 앞의 '…할게요'(도구 앞 예고)와 뒤의 '…했어요'가 함께 남지 않는다 — '했어요' 쪽 하나.
 *     '같은 것' = 같은 동작(동사 묶음 — 보여 주기 · 찾기 · 확인 · 만들기 · 비교) + 같은 대상. 동작이 다르면('만들어 드릴게요' · '확인했어요') 둘 다 남는다.
 *   괄호 말은 낱말이 모두 같을 때만 같은 것(숫자는 정확히 — '6시간' · '16시간'은 다름). 한쪽에만 괄호가 있으면 합쳐 괄호 붙은 글.
 *   독립 대조 1차 FAIL 두 가지(동사를 보지 않은 짝짓기 · 괄호 글자 부분 포함)는 V · D 칸.
 *   '같은 대상'은 언제 · 어떻게 말(이번에는 · 한 번 더 · 새로 · 다시 · 방금 …)이 달라도 같다 — 2026-12-14 운영 '이번에는 카드를 한 번 더 띄울게요.' 뒤 '카드를 새로 띄웠어요.'가 둘 다 남았다(M 칸, 표의 말마다).
 *   차례 글이 비지 않는다(한 문장은 늘 남는다 · rule-no-empty-reply). 사업 이름 · 흔한 말만 같고 다른 것을 말하는 문장은 남는다(잘못 빼기도 되풀이만큼 나쁘다).
 *   고친 글은 확정 답(assistant)으로 화면 · 기록에 같이 간다 — 흐르는 동안 앞 말풍선에 보였던 글도 확정 답이 바꾼다(#903 고치기와 같은 길).
 * 칸: 엔진(운영 사례 그대로 · 웹 검색 같은 걸음 · 세 걸음 카드 둘 · 되풀이뿐인 차례 · 다른 말은 남음 · 카드 되풀이 문장이 빠진 뒤에도 하나 · 흐름 → 확정 답 → 기록) ×
 *     문장 함수(괄호 · 조사 · 끝말 · 띄어쓰기 · 군말 · 한 말풍선 안 · 질문 · 세 번 · 할게요/했어요 짝 여러 카드 · 남아야 하는 문장 · 비지 않음).
 * 가짜 AI 대본만(실제 AI 0원)
 */
const failures: string[] = [];
let cells = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  cells += 1;
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
type Piece = { text: string } | { server: string };
type Step = { pieces: Piece[]; calls?: ToolTurnResult["calls"] };
const result = (step: Step): ToolTurnResult => ({ ok: true, content: [], text: "", calls: step.calls ?? [], stopReason: step.calls?.length ? "tool_use" : "end_turn", usage: null });
const SAID = "카페 영업신고 서류 챙겨 줘";
// 운영 2026-12-13 의 두 말풍선 그대로
const BEFORE = "카페 영업신고 서류를 공식 목록으로 다시 띄울게요. 신고 전에 식품위생교육을 먼저 받아야 해요.";
const AFTER = "카페 영업신고 서류 목록을 카드에 정리했어요. 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.";
const WANT = "카페 영업신고 서류 목록을 카드에 정리했어요. 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.";
const bare = (text: string) => text.replace(/\s+/g, "");
const count = (text: string, part: string) => bare(text).split(bare(part)).length - 1;
const checklist = (id: string, task: string) => ({ id, name: "document_checklist", input: { task } });

async function main() {
  const repeat = await import("../lib/talk/repeat-blocks") as { dropRepeatedSentences?: (text: string, options?: { cardTitles?: string[] }) => string };
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { talkBubbles, talkStreamText } = await import("../lib/talk/stream-events");
  const { talkDocuments } = await import("../lib/talk/documents");
  const { memoryWorkStore } = await import("../lib/work/checklist");
  const { demoAi } = await import("../lib/work/demo");
  const { LIGHT_SKIP } = await import("../lib/talk/light-questions");
  const SERVER = [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }];
  const NOW = new Date("2026-12-13T03:00:00Z");
  const drop = (text: string, cardTitles?: string[]) => {
    assert.equal(typeof repeat.dropRepeatedSentences, "function", "문장 되풀이 거르기 함수가 없다(lib/talk/repeat-blocks.ts dropRepeatedSentences)");
    return cardTitles ? repeat.dropRepeatedSentences!(text, { cardTitles }) : repeat.dropRepeatedSentences!(text);
  };

  /** 한 차례를 돌려 확정 답 · 말풍선 · 흐름만으로 모은 글(화면 · 기록과 같은 함수) · 카드 · 흐르는 동안의 글을 돌려준다 */
  async function turn(steps: Step[], message = SAID) {
    const events: TalkEvent[] = [];
    let ids = 0, at = 0;
    const documents = talkDocuments({ operator: true, deps: { ai: demoAi(), store: memoryWorkStore(), now: () => NOW, today: () => "2026-12-13", newId: () => `drep${++ids}` }, message, business: async () => [] });
    const context = { ownerHash: "rule-one-turn", planId: null, said: [message], store: { async loadPlan() { return null; }, async save() { return {}; } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => NOW, emit: (event: TalkEvent) => events.push(event), ...(documents ? { documents } : {}) } as TalkToolContext;
    const model: TalkModel = async (request) => {
      const step = steps[at++];
      for (const piece of step.pieces) if ("text" in piece) request.onText(piece.text); else request.onServerTool?.(piece.server);
      return result(step);
    };
    await runTalkTurn({ message, history: [], state: "[상태]" }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 6, serverTools: SERVER });
    const final = events.findLast((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant");
    assert.ok(final, "확정 답이 없다");
    const reader = talkStreamText();
    const kept = events.reduce((text, event) => reader.apply(text, event), "");
    // 확정 답 전까지 흐른 글(앞 말풍선이 이미 보였던 글)
    const flowing = events.slice(0, events.indexOf(final)).reduce((text, event) => talkStreamText().apply(text, event), "");
    const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
    return { text: final.text, parts: final.parts, bubbles: talkBubbles(final.text, final.parts), kept, cards, events, flowing };
  }

  /* ───────── 엔진 ───────── */
  await rule("E1) 운영 사례 그대로 — 도구 앞 '띄울게요' + 사실, 도구 뒤 '정리했어요' + 같은 사실(6시간) → 한 번씩, 자연스러운 차례, 카드는 그대로", async () => {
    const got = await turn([{ pieces: [{ text: BEFORE }], calls: [checklist("c1", "food.report")] }, { pieces: [{ text: AFTER }] }]);
    assert.equal(got.cards.filter((card) => card.kind === "documents").length, 1, "서류 카드가 없다");
    assert.equal(count(got.text, "식품위생교육"), 1, `같은 사실이 두 번 — ${JSON.stringify(got.text)}`);
    assert.ok(got.text.includes("식품위생교육(6시간)"), `더 자세한 말(6시간)이 빠졌다 — ${JSON.stringify(got.text)}`);
    assert.ok(!got.text.includes("띄울게요"), `'띄울게요'와 '정리했어요'가 함께 남았다 — ${JSON.stringify(got.text)}`);
    assert.equal(got.text, WANT);
  });

  await rule("E2) 운영 사례 — 기록(흐름 + 확정 답)도 화면과 같은 글, 말풍선도 같은 말 한 번", async () => {
    const got = await turn([{ pieces: [{ text: BEFORE }], calls: [checklist("c1", "food.report")] }, { pieces: [{ text: AFTER }] }]);
    assert.equal(got.kept, got.text, "기록이 화면 글과 다르다");
    assert.equal(count(got.bubbles.join("\n"), "식품위생교육"), 1, JSON.stringify(got.bubbles));
  });

  await rule("E3) 흐르는 동안 앞 말풍선에 보였던 도구 앞 글 — 확정 답이 바꾸고, 화면 말 하나(talkStreamText.message)도 확정 답 글로 끝난다", async () => {
    const got = await turn([{ pieces: [{ text: BEFORE }], calls: [checklist("c1", "food.report")] }, { pieces: [{ text: AFTER }] }]);
    assert.ok(got.flowing.includes("띄울게요"), "흐름에 도구 앞 글이 있어야 이 칸이 뜻이 있다");
    const reader = talkStreamText();
    const shown = got.events.reduce((message, event) => talkStreamText.message(message, event, reader), { id: "a1", role: "assistant" as const, text: "", at: 0 } as Parameters<typeof talkStreamText.message>[0]);
    assert.equal(shown.text, WANT, "화면 말이 확정 답 글이 아니다");
    assert.deepEqual(shown.parts, got.parts);
  });

  await rule("E4) 웹 검색이 같은 걸음 안에서 돌아도 — 검색 앞 사실과 검색 뒤 같은 사실(괄호 붙음)은 한 번", async () => {
    const got = await turn([{ pieces: [{ text: "신고 전에 식품위생교육을 먼저 받아야 해요." }, { server: "web_search" }, { text: "신고 전에 식품위생교육(6시간)을 먼저 받아야 해요. 교육은 온라인으로도 들을 수 있어요." }] }], "카페 영업신고 전에 뭐 해야 돼?");
    assert.equal(count(got.text, "식품위생교육"), 1, JSON.stringify(got.text));
    assert.ok(got.text.includes("(6시간)") && got.text.includes("온라인으로도 들을 수 있어요."), JSON.stringify(got.text));
  });

  await rule("E5) 세 걸음 · 카드 둘 — 카드마다 '할게요/했어요' 하나, 마지막 사실도 한 번", async () => {
    const got = await turn([
      { pieces: [{ text: "카페 영업신고 서류를 띄울게요. 신고 전에 식품위생교육을 먼저 받아야 해요." }], calls: [checklist("c1", "food.report")] },
      { pieces: [{ text: "영업신고 서류 목록을 카드에 정리했어요. 이어서 사업자등록 서류도 띄울게요." }], calls: [checklist("c2", "registration.individual")] },
      { pieces: [{ text: "사업자등록 서류도 카드에 정리했어요. 신고 전에 식품위생교육은 먼저 받아야 합니다." }] },
    ], "카페 영업신고랑 사업자등록 서류 챙겨 줘");
    assert.equal(got.cards.filter((card) => card.kind === "documents").length, 2, "카드 둘");
    assert.ok(!/띄울게요/.test(got.text), `도구 앞 약속이 남았다 — ${JSON.stringify(got.text)}`);
    assert.equal(count(got.text, "영업신고 서류 목록을 카드에 정리했어요"), 1, JSON.stringify(got.text));
    assert.equal(count(got.text, "사업자등록 서류도 카드에 정리했어요"), 1, JSON.stringify(got.text));
    assert.equal(count(got.text, "식품위생교육"), 1, JSON.stringify(got.text));
    assert.ok(got.text.indexOf("영업신고 서류 목록") < got.text.indexOf("사업자등록 서류도"), "카드 차례대로");
  });

  await rule("E6) 되풀이뿐인 차례 — 도구 앞뒤가 같은 한 문장이어도 글은 비지 않고 한 번", async () => {
    const got = await turn([{ pieces: [{ text: "카페 영업신고 서류를 띄울게요." }], calls: [checklist("c1", "food.report")] }, { pieces: [{ text: "카페 영업신고 서류를 띄울게요." }] }]);
    assert.equal(got.text, "카페 영업신고 서류를 띄울게요.");
  });

  await rule("E7) 되풀이뿐인 차례 — 같은 사실 둘(끝말 · 괄호만 다름)이 전부여도 비지 않고 자세한 쪽 하나", async () => {
    const got = await turn([{ pieces: [{ text: "신고 전에 식품위생교육을 먼저 받아야 해요." }], calls: [checklist("c1", "food.report")] }, { pieces: [{ text: "신고 전에 식품위생교육(6시간)을 먼저 받아야 합니다." }] }]);
    assert.equal(got.text, "신고 전에 식품위생교육(6시간)을 먼저 받아야 합니다.");
  });

  await rule("E8) 다른 말은 남는다 — 도구 앞 약속(뒤에 같은 카드 '했어요'가 없음) · 사업 이름만 같은 두 사실", async () => {
    const got = await turn([{ pieces: [{ text: "카페 영업신고 서류를 띄울게요." }], calls: [checklist("c1", "food.report")] }, { pieces: [{ text: "카페 영업신고는 구청 위생과에 하면 돼요. 카페 사업자등록은 세무서에서 해요." }] }]);
    for (const line of ["카페 영업신고 서류를 띄울게요.", "카페 영업신고는 구청 위생과에 하면 돼요.", "카페 사업자등록은 세무서에서 해요."]) assert.ok(got.text.includes(line), `${line} 이 빠졌다 — ${JSON.stringify(got.text)}`);
  });

  await rule("E9) 도구 뒤 '카드를 띄웠어요'가 손님 글 거르기로 빠져도 — 도구 앞 말 하나는 남는다(비지 않음)", async () => {
    const got = await turn([{ pieces: [{ text: "영업신고 서류 카드를 띄워 드릴게요." }], calls: [checklist("c1", "food.report")] }, { pieces: [{ text: "영업신고 서류 카드를 띄웠어요." }] }]);
    assert.ok(got.text.trim(), "글이 비었다");
    assert.equal(count(got.text, "영업신고 서류 카드"), 1, JSON.stringify(got.text));
  });

  /* ───────── 문장 함수 — 같은 내용은 한 번 ───────── */
  const same: Array<[string, string, string]> = [
    ["괄호가 나중에 붙음 → 괄호 붙은 쪽", "신고 전에 식품위생교육을 먼저 받아야 해요.\n\n신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.", "신고 전에 식품위생교육(6시간)을 먼저 받아야 해요."],
    ["괄호가 먼저 붙음 → 나중 자리에 괄호 붙은 글", "신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.\n\n신고 전에 식품위생교육을 먼저 받아야 해요.", "신고 전에 식품위생교육(6시간)을 먼저 받아야 해요."],
    ["조사만 다름(은 · 도)", "보건증은 보건소에서 발급받을 수 있어요.\n\n보건증도 보건소에서 발급받을 수 있어요.", "보건증도 보건소에서 발급받을 수 있어요."],
    ["조사만 다름(을 · 은)", "식품위생교육을 영업신고 전에 받아야 해요. 위생교육은 온라인으로 돼요.\n\n식품위생교육은 영업신고 전에 받아야 해요.", "위생교육은 온라인으로 돼요.\n\n식품위생교육은 영업신고 전에 받아야 해요."],
    ["끝말만 다름(돼요 · 됩니다)", "영업신고는 구청 위생과에 하면 돼요.\n\n영업신고는 구청 위생과에 하면 됩니다.", "영업신고는 구청 위생과에 하면 됩니다."],
    ["끝말만 다름(있어요 · 있습니다)", "사업자등록은 세무서에서 할 수 있어요.\n\n사업자등록은 세무서에서 할 수 있습니다.", "사업자등록은 세무서에서 할 수 있습니다."],
    ["끝말만 다름(예요 · 입니다)", "카페 영업신고에 필요한 서류는 다섯 가지예요.\n\n카페 영업신고에 필요한 서류는 다섯 가지입니다.", "카페 영업신고에 필요한 서류는 다섯 가지입니다."],
    ["끝말만 다름(해요 · 합니다 — 한 낱말)", "통신판매업 신고는 구청에 신청해요.\n\n통신판매업 신고는 구청에 신청합니다.", "통신판매업 신고는 구청에 신청합니다."],
    ["띄어쓰기만 다름", "신고 전에 식품 위생교육을 먼저 받아야 해요.\n\n신고 전에 식품위생교육을 먼저 받아야 해요.", "신고 전에 식품위생교육을 먼저 받아야 해요."],
    ["군말('꼭')만 더함", "신고 전에 식품위생교육을 먼저 받아야 해요.\n\n신고 전에 식품위생교육을 꼭 먼저 받아야 해요.", "신고 전에 식품위생교육을 꼭 먼저 받아야 해요."],
    ["한 말풍선 안(같은 줄)에서 되풀이", "신고 전에 식품위생교육을 먼저 받아야 해요. 서류는 다섯 가지예요. 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.", "서류는 다섯 가지예요. 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요."],
    ["한 문단 안 다른 줄에서 되풀이", "영업신고는 구청 위생과에 하면 돼요.\n서류는 다섯 가지예요.\n영업신고는 구청 위생과에 하면 됩니다.", "서류는 다섯 가지예요.\n영업신고는 구청 위생과에 하면 됩니다."],
    ["같은 질문 두 번(도구 앞뒤) — 묻는 말로 끝나는 모양 그대로", "가게는 어느 동네에 여실 건가요?\n\n서류 목록은 카드에 있어요. 가게는 어느 동네에 여실 건가요?", "서류 목록은 카드에 있어요. 가게는 어느 동네에 여실 건가요?"],
    ["세 번(세 걸음)", "신고 전에 식품위생교육을 먼저 받아야 해요.\n\n신고 전에 식품위생교육을 먼저 받아야 합니다.\n\n신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.", "신고 전에 식품위생교육(6시간)을 먼저 받아야 해요."],
    ["굵게 표시만 다름", "**신고 전에** 식품위생교육을 먼저 받아야 해요.\n\n신고 전에 식품위생교육을 먼저 받아야 해요.", "신고 전에 식품위생교육을 먼저 받아야 해요."],
  ];
  for (const [index, [name, text, want]] of same.entries()) await rule(`S${index + 1}) 같은 내용 — ${name}`, () => assert.equal(drop(text), want));

  /* ───────── 문장 함수 — 같은 카드의 '할게요'(도구 앞) · '했어요'(도구 뒤)는 하나 ───────── */
  const pairs: Array<[string, string, string]> = [
    ["서류 카드(운영 사례)", `${BEFORE}\n\n${AFTER}`, WANT],
    ["세무사 찾기", "세무사 세 곳을 찾아볼게요.\n\n세무사 세 곳을 찾았어요. 가장 싼 곳은 월 10만 원이에요.", "세무사 세 곳을 찾았어요. 가장 싼 곳은 월 10만 원이에요."],
    ["사업자 번호 확인", "사업자 번호를 확인해 볼게요.\n\n사업자 번호를 확인했어요. 지금 영업 중인 사업자예요.", "사업자 번호를 확인했어요. 지금 영업 중인 사업자예요."],
    ["문서 만들기", "근로계약서 초안을 만들어 드릴게요.\n\n근로계약서 초안을 만들었어요. 빈칸은 시급 하나예요.", "근로계약서 초안을 만들었어요. 빈칸은 시급 하나예요."],
    ["일정 정리(카드에 · 해 드릴게요)", "세금 일정을 정리해 드릴게요.\n\n세금 일정을 카드에 정리했어요.", "세금 일정을 카드에 정리했어요."],
    ["무엇을 찾는지 말하지 않은 '찾아볼게요'", "찾아볼게요.\n\n강남역 근처 공유오피스 가격을 찾아봤어요. 월 15만 원부터 있어요.", "강남역 근처 공유오피스 가격을 찾아봤어요. 월 15만 원부터 있어요."],
    ["카드 둘 — 카드마다 '했어요' 하나, 차례대로", "영업신고 서류를 띄울게요.\n\n영업신고 서류를 카드에 정리했어요. 세금 일정도 정리해 드릴게요.\n\n세금 일정을 카드에 정리했어요.", "영업신고 서류를 카드에 정리했어요.\n\n세금 일정을 카드에 정리했어요."],
    ["같은 '보여 주는' 동사 묶음(보여 드릴게요 → 띄웠어요)", "서류 목록을 보여 드릴게요.\n\n서류 목록을 화면에 띄웠어요.", "서류 목록을 화면에 띄웠어요."],
    ["같은 '만드는' 동사 묶음(준비할게요 → 만들었어요)", "근로계약서를 준비할게요.\n\n근로계약서를 만들었어요.", "근로계약서를 만들었어요."],
  ];
  for (const [index, [name, text, want]] of pairs.entries()) await rule(`W${index + 1}) 할게요 → 했어요 — ${name}`, () => assert.equal(drop(text), want));

  /* ───────── 문장 함수 — 언제 · 어떻게 말(이번에는 · 한 번 더 · 새로 · 다시 · 방금 …)은 대상이 아니다 ─────────
   * 2026-12-14 운영 iOS '카페 영업신고 서류 챙겨 줘' 한 차례: '… 이번에는 카드를 한 번 더 띄울게요.' + '카드를 새로 띄웠어요. …' — 같은 동작 · 같은 카드인데
   *   대상 낱말이 {이번 · 한 · 번 · 더} 와 {새로} 로 달라 짝짓지 못해 둘 다 남았다. 표(data/talk/repeat-blocks.json sentences.mannerWords · times)의 말마다 칸이 생긴다. */
  const PROD_1214 = "서류는 5개이고, 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요. 이번에는 카드를 한 번 더 띄울게요.\n\n이미 가진 서류는 카드에서 '있어요'로 표시해 주세요. 세부 요건은 마포구청에서 최종 확인해 주세요.\n\n카드를 새로 띄웠어요. 카페라면 영업 신고서와 위생교육 이수증이 기본이에요. 나머지는 조건에 맞을 때만 필요해요.";
  const WANT_1214 = "서류는 5개이고, 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.\n\n이미 가진 서류는 카드에서 '있어요'로 표시해 주세요. 세부 요건은 마포구청에서 최종 확인해 주세요.\n\n카드를 새로 띄웠어요. 카페라면 영업 신고서와 위생교육 이수증이 기본이에요. 나머지는 조건에 맞을 때만 필요해요.";
  await rule("M1) 운영 2026-12-14 그대로 — '이번에는 카드를 한 번 더 띄울게요' 뒤 '카드를 새로 띄웠어요' → '띄울게요' 문장만 빠지고 나머지는 그대로", () => assert.equal(drop(PROD_1214), WANT_1214));
  await rule("M2) 운영 2026-12-14 — 엔진 한 차례(도구 앞 '한 번 더 띄울게요' · 도구 뒤 '새로 띄웠어요')도 확정 답 · 기록에 '띄울게요'가 없다, 카드는 하나", async () => {
    const [first, ...rest] = PROD_1214.split("\n\n");
    const got = await turn([{ pieces: [{ text: first }], calls: [checklist("c1", "food.report")] }, { pieces: [{ text: rest.join("\n\n") }] }]);
    assert.equal(got.cards.filter((card) => card.kind === "documents").length, 1, "서류 카드 하나");
    assert.ok(got.flowing.includes("띄울게요"), "흐름에 도구 앞 글이 있어야 이 칸이 뜻이 있다");
    assert.ok(!got.text.includes("띄울게요") && got.text.includes("카드를 새로 띄웠어요."), JSON.stringify(got.text));
    assert.equal(got.kept, got.text, "기록이 화면 글과 다르다");
  });
  const repeatTable = (await import("../data/talk/repeat-blocks.json")).default.sentences as { mannerWords?: string[] };
  await rule("M3) 표에 언제 · 어떻게 말(mannerWords)이 있다", () => assert.ok(Array.isArray(repeatTable.mannerWords) && repeatTable.mannerWords.length >= 10, "sentences.mannerWords 가 없다"));
  for (const word of repeatTable.mannerWords ?? []) {
    await rule(`M · '${word}' — 할게요 쪽에 붙어도 · 했어요 쪽에 붙어도 같은 동작 · 같은 대상이면 '할게요'가 빠지고, 대상이 다르면 둘 다 남는다`, () => {
      assert.equal(drop(`영업신고 서류를 ${word} 띄울게요.\n\n영업신고 서류를 카드에 정리했어요.`), "영업신고 서류를 카드에 정리했어요.");
      assert.equal(drop(`영업신고 서류를 띄울게요.\n\n영업신고 서류를 ${word} 카드에 정리했어요.`), `영업신고 서류를 ${word} 카드에 정리했어요.`);
      assert.equal(drop(`${word} 세무사를 찾아볼게요. 세무사를 찾았어요.`), "세무사를 찾았어요.");
      const other = `영업신고 서류를 ${word} 띄울게요.\n\n사업자등록 서류를 카드에 정리했어요.`;
      assert.equal(drop(other), other, "대상이 다른데 빠졌다");
    });
  }
  // 숨은 말 막기 — 표의 말(보이기 말 · 언제 · 어떻게 말)에서 끝 글자를 조사로 보고 떼어 낸 꼴('새로'→'새' · '바로'→'바' · '결과'→'결' · '이번에'→'이번')은 대상이다(독립 대조 1차 FAIL)
  const table = (await import("../data/talk/repeat-blocks.json")).default.sentences as { particles: string[]; showWords: string[]; mannerWords?: string[] };
  const particlesLongFirst = [...table.particles].sort((a, b) => b.length - a.length);
  const cutParticle = (word: string) => { for (const particle of particlesLongFirst) if (word.length > particle.length && word.endsWith(particle)) return word.slice(0, -particle.length); return word; };
  const tableWords = new Set([...table.showWords, ...(table.mannerWords ?? [])]);
  const hidden = [...new Set([...tableWords].map(cutParticle).filter((cut) => !tableWords.has(cut)))];
  await rule(`M · 숨은 말) 표의 말에서 조사처럼 끝을 뗀 꼴(${hidden.join(" · ")})은 대상이 아닌 말이 아니다 — 다른 대상과 짝짓지 않는다`, () => {
    assert.ok(hidden.includes("새") && hidden.includes("이번"), `떼어 낸 꼴을 못 만들었다 — ${hidden.join(", ")}`);
    for (const cut of hidden) { const text = `${cut} 서류를 띄울게요.\n\n다른 서류를 띄웠어요.`; assert.equal(drop(text), text, `'${cut}'를 대상이 아닌 말로 뺐다`); }
  });
  const timesCases: Array<[string, string, string]> = [
    ["한 번 더", "카드를 한 번 더 띄울게요.\n\n카드를 띄웠어요.", "카드를 띄웠어요."],
    ["다시 한 번", "영업신고 서류를 다시 한 번 정리할게요.\n\n영업신고 서류를 카드에 정리했어요.", "영업신고 서류를 카드에 정리했어요."],
    // 아래 둘은 main 도 이미 빼는 꼴(원래 대상 ⊆) — 이 PR 이 바꾸지 않는다
    ["이번엔 · 두 번째 확인이 아닌 '두 번'", "이번엔 가격을 두 번 확인해 볼게요.\n\n가격을 확인했어요. 월 15만 원이에요.", "가격을 확인했어요. 월 15만 원이에요."],
    ["몇 번 · 붙여 쓴 '한번'", "세무사를 몇 번 더 찾아볼게요. 세무사를 한번 더 찾았어요.", "세무사를 한번 더 찾았어요."],
  ];
  for (const [index, [name, text, want]] of timesCases.entries()) await rule(`M · 번${index + 1}) 우리말 수 + '번'은 대상이 아니다 — ${name}`, () => assert.equal(drop(text), want));
  const mannerKeep: Array<[string, string]> = [
    ["언제 말이 붙어도 대상이 다르면", "세무사를 다시 찾아볼게요.\n\n사무실을 새로 찾았어요."],
    ["숫자 차례 번호('1번 · 2번 서류')는 대상", "1번 서류를 띄울게요.\n\n2번 서류를 띄웠어요."],
    ["'세 번째 · 첫 번째'는 대상", "세 번째 서류를 띄울게요.\n\n첫 번째 서류를 띄웠어요."],
    ["'번호' 같은 낱말 속 '번'은 그대로", "사업자 번호를 다시 확인해 볼게요.\n\n대표 번호를 확인했어요."],
    ["조건이 붙은 '한 번 더 … 할게요'(다음 차례 약속)", "원하시면 한 번 더 찾아볼게요.\n\n세무사 세 곳을 찾았어요."],
    ["언제 말이 붙어도 동작이 다르면", "계약서를 다시 확인해 볼게요.\n\n계약서를 새로 만들었어요."],
    // 독립 대조 1차 FAIL(2026-12-14) — '이번 · 새'가 대상을 가리는 말일 때
    ["'이번 달' · '지난 달'은 다른 대상", "이번 달 세금을 확인할게요. 지난 달 세금을 확인했어요."],
    ["'이번 주' · '다음 주'는 다른 대상", "이번 주 일정을 확인할게요. 다음 주 일정을 확인했어요."],
    ["'이번 신고서' · '지난 신고서'는 다른 대상", "이번 신고서를 만들게요. 지난 신고서를 만들었어요."],
    ["'새 계약서' · '옛 계약서'는 다른 대상", "새 계약서를 만들게요. 옛 계약서를 만들었어요."],
    // 독립 대조 2차 FAIL(2026-12-14) — 언제 · 어떻게 말을 뺀 뒤 한쪽에만 '어제 · 지난번 · 이전 · 다음 · 추가 · 옛 · 다른' 같은 가리는 말이 남으면 다른 대상(main 도 둘 다 남김)
    ["'방금 올린' · '어제 올린'은 다른 대상", "방금 올린 서류를 확인할게요. 어제 올린 서류를 확인했어요."],
    ["'곧' · '어제 계약서'", "곧 계약서를 확인할게요. 어제 계약서를 확인했어요."],
    ["'이번에는' · '지난번 서류'", "이번에는 서류를 띄울게요. 지난번 서류를 띄웠어요."],
    ["'이번에는' · '다음 서류'", "이번에는 서류를 띄울게요. 다음 서류를 띄웠어요."],
    ["'새로' · '이전 서류'", "새로 서류를 만들게요. 이전 서류를 만들었어요."],
    ["'지난번 서류' · '새로'", "지난번 서류를 띄울게요. 서류를 새로 띄웠어요."],
    ["'옛 계약서' · '새로'", "옛 계약서를 확인할게요. 계약서를 새로 확인했어요."],
    ["'어제 서류' · '방금'", "어제 서류를 확인할게요. 서류를 방금 확인했어요."],
    ["'바로' · '추가 서류'", "바로 서류를 확인할게요. 추가 서류를 확인했어요."],
    ["'더' · '다른 서류'", "더 서류를 확인할게요. 다른 서류를 확인했어요."],
    // 독립 대조 3차 FAIL(2026-12-14) — '한 번 더 · 다시 한 번'이 아닌 횟수는 대상을 가린다(양쪽에 다 있으면 같아야 짝)
    ["'두 번' · '세 번'은 다른 횟수", "서류를 두 번 확인할게요. 서류를 세 번 확인했어요."],
    ["'한 번' · '세 번'", "서류를 한 번 확인할게요. 서류를 세 번 확인했어요."],
    ["'세 번' · '한 번'", "서류를 세 번 확인할게요. 서류를 한 번 확인했어요."],
    ["앞에 온 '두 번' · '세 번'", "두 번 계약서를 확인할게요. 세 번 계약서를 확인했어요."],
    // 독립 대조 4차 FAIL(2026-12-14) — '한 번 더 · 다시 한 번'이 아닌 횟수가 한쪽에라도 있으면 양쪽 횟수가 같아야 짝('N 번 더'도 횟수)
    ["한쪽에만 '두 번'", "서류를 두 번 확인할게요. 서류를 방금 확인했어요."],
    ["한쪽에만 '한 번'", "서류를 한 번 확인할게요. 서류를 새로 확인했어요."],
    ["'두 번 더' · '세 번'", "카드를 두 번 더 띄울게요. 카드를 세 번 띄웠어요."],
    ["'한 번 더' · '세 번'", "서류를 한 번 더 확인할게요. 서류를 세 번 확인했어요."],
    ["'두 번 더' · '새로'", "서류를 두 번 더 확인할게요. 서류를 새로 확인했어요."],
    ["'몇 번 더' · '새로'", "서류를 몇 번 더 확인할게요. 서류를 새로 확인했어요."],
    ["'두 번' · '한 번 더'", "카드를 두 번 띄울게요. 카드를 한 번 더 띄웠어요."],
    ["'세 번' · '한 번 더'", "카드를 세 번 띄울게요. 카드를 한 번 더 띄웠어요."],
  ];
  for (const [index, [name, text]] of mannerKeep.entries()) await rule(`M · 남음${index + 1}) ${name}`, () => assert.equal(drop(text), text));

  /* ───────── 문장 함수 — '했어요' 쪽 맨 대상이 비면(카드를 새로 띄웠어요) 이 차례에 띄운 카드를 가리킨다 ─────────
   * 2026-12-14 운영 iOS(#910 배포 뒤) '카페 영업신고 서류 챙겨 줘': '카페 영업신고 서류 목록은 카드에 다시 정리할게요.' + '카드를 새로 띄웠어요.'가 둘 다 남았다 —
   *   했어요 쪽 대상이 {}(카드 · 새로를 빼면 빈다)라 '한쪽에 든다'가 성립하지 않았다.
   *   빈 대상 '했어요'는 띄운 카드를 가리킨다 — 그 앞 같은 동작 '할게요'가 딱 하나이고, 그 대상 낱말이 모두 이 차례에 띄운 카드 제목에 있을 때만 뺀다.
   *   (#911 독립 대조 1~3차 FAIL: 카드 말이 없는 약속 · '내일 · 오늘 저녁에 · 주말에' · '안 띄울게요' · '글로' · 다른 카드 종류까지 지웠다 — 낱말 표로 막는 대신 띄운 카드 제목으로) */
  const PROD_1214B = "카페 영업신고 서류 목록은 카드에 다시 정리할게요. 신고 전에 식품위생교육을 먼저 받아야 해요.\n\n카드를 새로 띄웠어요. 이미 가진 서류는 '있어요'로 표시해 주세요.";
  const CAFE = ["음식점 · 카페 영업신고 서류 5개"];
  await rule("E1) 운영 2026-12-14(#910 뒤) 그대로 — 띄운 카드 '음식점 · 카페 영업신고 서류 5개'에서 '카드에 다시 정리할게요' 뒤 '카드를 새로 띄웠어요' → '정리할게요' 문장만 빠진다", () => assert.equal(drop(PROD_1214B, CAFE), "신고 전에 식품위생교육을 먼저 받아야 해요.\n\n카드를 새로 띄웠어요. 이미 가진 서류는 '있어요'로 표시해 주세요."));
  await rule("E3) 엔진 한 차례 — 도구 앞 '카드에 다시 정리할게요' · 서류 카드 · 도구 뒤 '카드를 새로 띄웠어요' → 확정 답 · 기록에 '정리할게요'가 없다(엔진이 띄운 카드 제목을 넘긴다)", async () => {
    const [first, rest] = PROD_1214B.split("\n\n");
    const got = await turn([{ pieces: [{ text: first }], calls: [checklist("c1", "food.report")] }, { pieces: [{ text: rest }] }]);
    const titles = got.cards.flatMap((card) => "title" in card && typeof card.title === "string" ? [card.title] : []);
    assert.equal(got.cards.filter((card) => card.kind === "documents").length, 1, "서류 카드 하나");
    assert.ok(!got.text.includes("정리할게요") && got.text.includes("카드를 새로 띄웠어요."), `${JSON.stringify(got.text)} · 카드 제목 ${JSON.stringify(titles)}`);
    assert.equal(got.kept, got.text, "기록이 화면 글과 다르다");
  });
  await rule("E2) 이 차례에 띄운 카드가 없으면 그대로(main 과 같음)", () => assert.equal(drop(PROD_1214B), PROD_1214B));
  const emptyDrop: Array<[string, string, string[], string]> = [
    ["카드를 말하는 할게요 · 카드를 말하는 빈 했어요", "세금 신고서 목록을 카드로 띄울게요. 카드를 새로 띄웠어요.", ["부가세 세금 신고서 3개"], "카드를 새로 띄웠어요."],
    ["사이에 다른 동작 문장", "카페 서류는 카드에 정리할게요. 신고 전에 교육부터 받아요. 카드를 새로 띄웠어요.", CAFE, "신고 전에 교육부터 받아요. 카드를 새로 띄웠어요."],
  ];
  for (const [index, [name, text, titles, want]] of emptyDrop.entries()) await rule(`E · 빠짐${index + 1}) ${name}`, () => assert.equal(drop(text, titles), want));
  const emptyKeep: Array<[string, string]> = [
    ["동작이 다르면", "서류를 확인할게요. 카드를 새로 띄웠어요."],
    ["조건이 붙은 할게요", "원하시면 서류를 정리할게요. 카드를 띄웠어요."],
    ["횟수가 한쪽에만", "서류 카드를 두 번 띄울게요. 카드를 새로 띄웠어요."],
    ["했어요 쪽에 가리는 말이 있으면 빈 대상이 아니다", "서류를 확인할게요. 이미 확인했어요."],
    ["했어요 쪽에 다른 대상", "서류를 확인할게요. 어제 확인했어요."],
    // #911 독립 대조 1차 FAIL — 카드를 말하지 않는 할게요 · 했어요, 사이에 낀 했어요
    ["카드 말이 없는 '방금 확인했어요'", "계약서를 확인할게요. 방금 확인했어요."],
    ["카드 말이 없는 '찾았어요'", "세무사를 찾아볼게요. 찾았어요."],
    ["'내일' 약속", "세금은 내일 확인할게요. 방금 확인했어요."],
    ["'나중에' 약속", "서류는 나중에 확인할게요. 지금 새로 확인했어요."],
    ["할게요에 카드 말이 없음", "세금은 내일 정리할게요. 목록을 새로 정리했어요."],
    ["'필요할 때'", "세금은 필요할 때 확인할게요. 방금 확인했어요."],
    ["사이에 낀 했어요", "임대료를 확인할게요. 서류를 확인했어요. 새로 확인했어요."],
    ["할게요 둘 · 사이에 낀 했어요", "임대료를 확인할게요. 세금을 확인할게요. 서류를 확인했어요. 새로 확인했어요."],
    ["다른 대상 했어요 뒤 빈 했어요", "세금을 확인할게요. 임대료를 확인했어요. 새로 확인했어요."],
    ["카드 했어요 · 서류 할게요 · 카드 했어요", "카드를 띄웠어요. 서류를 정리할게요. 카드를 새로 띄웠어요."],
    ["카드를 말하는 할게요 뒤 사이에 낀 카드 했어요", "서류 목록을 카드로 띄울게요. 예약 카드를 띄웠어요. 카드를 새로 띄웠어요."],
    // #911 독립 대조 2차 FAIL — 미루거나 빼는 말, 같은 동작 할게요가 여럿
    ["'내일' 카드 약속", "세금 카드는 내일 띄울게요. 지금은 카드를 새로 띄웠어요."],
    ["'내일 카드로'", "내일 카드로 띄울게요. 카드를 새로 띄웠어요."],
    ["'나중에 목록'", "나중에 목록을 정리할게요. 카드를 새로 띄웠어요."],
    ["'카드 말고'", "카드 말고 글로 정리할게요. 카드를 새로 띄웠어요."],
    ["카드 할게요 둘 — 어느 쪽인지 모름", "서류 카드를 띄울게요. 예약 카드는 나중에 띄울게요. 카드를 새로 띄웠어요."],
    ["'그 다음에' 예약 카드", "서류 카드를 띄울게요. 그 다음에 예약 카드도 띄울게요. 카드를 새로 띄웠어요."],
    ["사이에 조건 할게요", "서류 카드를 띄울게요. 원하시면 예약 카드도 띄울게요. 카드를 새로 띄웠어요."],
    ["할게요 둘(하나는 카드 말 없음)", "서류를 정리할게요. 예약 카드도 띄울게요. 카드를 새로 띄웠어요."],
    // #911 독립 대조 3차 FAIL — 카드 제목에 없는 말(때 · 부정 · 꼴 · 다른 카드 종류)
    ["'오늘 저녁에'", "서류 카드를 오늘 저녁에 띄울게요. 카드를 새로 띄웠어요."],
    ["'주말에'", "서류 카드는 주말에 띄울게요. 카드를 새로 띄웠어요."],
    ["'신고 뒤에'", "신고 뒤에 서류 카드를 띄울게요. 카드를 새로 띄웠어요."],
    ["'보내 주신 후에'", "서류를 보내 주신 후에 카드를 띄울게요. 카드를 새로 띄웠어요."],
    ["'3일 뒤에'", "3일 뒤에 카드를 정리할게요. 카드를 새로 띄웠어요."],
    ["'추후'", "추후 카드로 정리할게요. 카드를 새로 띄웠어요."],
    ["'안 띄울게요'", "카드는 안 띄울게요. 카드를 새로 띄웠어요."],
    ["'못 띄울게요'", "카드는 못 띄울게요. 카드를 새로 띄웠어요."],
    ["'글로 정리'", "서류 목록은 글로 정리할게요. 카드를 새로 띄웠어요."],
    ["다른 카드 종류 — 견적서 표", "견적서 표를 띄울게요. 카드를 새로 띄웠어요."],
    ["다른 카드 종류 — 결제 화면", "결제 화면을 띄울게요. 카드를 새로 띄웠어요."],
    ["사이에 같은 동작이 아닌 다른 할게요 · 했어요", "서류 카드를 정리할게요. 세금을 확인했어요. 세금 카드를 띄웠어요. 카드를 새로 띄웠어요."],
  ];
  for (const [index, [name, text]] of emptyKeep.entries()) await rule(`E · 남음${index + 1}) ${name}`, () => assert.equal(drop(text, CAFE), text));

  /* ───────── 문장 함수 — 대상이 같아도 동작(동사 묶음)이 다르면 '할게요' · '했어요' 둘 다 남는다(독립 대조 1차 FAIL ①) ───────── */
  const verbs: Array<[string, string]> = [
    ["만들어 드릴게요 · 확인했어요(같은 줄)", "계약서를 만들어 드릴게요. 계약서를 확인했어요."],
    ["만들어 드릴게요 · 찾았어요(대상이 했어요 쪽에 다 듦)", "서류를 만들어 드릴게요. 영업신고 서류 중 위생교육 서류를 찾았어요."],
    ["만들어 드릴게요 · 찾았어요(했어요 대상이 할게요 쪽에 다 듦)", "세무사 비용 비교표를 만들어 드릴게요. 세무사를 찾았어요."],
    ["비교할게요 · 확인했어요", "월세를 비교할게요. 월세 시세를 확인했어요."],
    ["찾아볼게요 · 확인했어요(도구 앞뒤)", "가격을 찾아볼게요.\n\n가격을 확인했어요."],
    ["정리해 드릴게요 · 확인했어요", "서류 목록을 정리해 드릴게요.\n\n서류 목록을 확인했어요."],
    ["확인해 볼게요 · 만들었어요", "계약서를 확인해 볼게요.\n\n계약서를 만들었어요."],
    ["대상 없는 확인할게요 · 대상 있는 찾았어요", "확인할게요.\n\n세무사 세 곳을 찾았어요."],
  ];
  for (const [index, [name, text]] of verbs.entries()) await rule(`V${index + 1}) 다른 동작이면 둘 다 — ${name}`, () => assert.equal(drop(text), text));
  await rule("F1) 표의 할게요 · 했어요 동사는 모두 동작 묶음이 있다(묶음 없는 동사가 생기면 그 동사는 짝짓지 못함 — 표에 더할 때 묶음도)", async () => {
    const table = (await import("../data/talk/repeat-blocks.json")).default.sentences as { will: string; did: string };
    const { verbFamily } = await import("../lib/talk/repeat-blocks") as { verbFamily?: (verb: string) => string };
    assert.equal(typeof verbFamily, "function", "동작 묶음 함수가 없다(lib/talk/repeat-blocks.ts verbFamily)");
    // 첫 무리 '(?: … )' 의 맨 바깥 갈래마다 앞머리(빈칸 · 안쪽 무리 앞까지)
    const heads = (source: string) => {
      const body = source.slice(source.indexOf("(?:") + 3), out: string[] = [];
      let depth = 0, part = "";
      for (const char of body) {
        if (char === "(") depth += 1;
        if (char === ")") { if (depth === 0) break; depth -= 1; }
        if (char === "|" && depth === 0) { out.push(part); part = ""; } else part += char;
      }
      return [...out, part].map((alt) => alt.split(/\\s|\(/)[0]);
    };
    const forms = [...heads(table.will), ...heads(table.did)];
    assert.ok(forms.length >= 40, `갈래를 못 읽었다 — ${forms.length}`);
    const missing = forms.filter((form) => !verbFamily!(form));
    assert.deepEqual(missing, [], `묶음 없는 동사: ${missing.join(", ")}`);
  });

  /* ───────── 문장 함수 — 괄호 말은 낱말이 모두 같을 때만 같은 것(숫자는 정확히) · 한쪽에만 있으면 합침(독립 대조 1차 FAIL ②) ───────── */
  const parens: Array<[string, string, string]> = [
    ["6시간 · 16시간 → 둘 다", "신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.\n\n신고 전에 식품위생교육(16시간)을 먼저 받아야 해요.", "신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.\n\n신고 전에 식품위생교육(16시간)을 먼저 받아야 해요."],
    ["2시간 · 12시간 → 둘 다", "위생교육(2시간)은 온라인으로 들을 수 있어요.\n\n위생교육(12시간)은 온라인으로 들을 수 있어요.", "위생교육(2시간)은 온라인으로 들을 수 있어요.\n\n위생교육(12시간)은 온라인으로 들을 수 있어요."],
    ["3일 · 13일 → 둘 다", "영업신고증은 신고 뒤(3일) 안에 나와요. 영업신고증은 신고 뒤(13일) 안에 나와요.", "영업신고증은 신고 뒤(3일) 안에 나와요. 영업신고증은 신고 뒤(13일) 안에 나와요."],
    ["5년 · 5년, 거치 2년(낱말이 더 있음) → 둘 다", "한도는 3천만 원(5년)이고 금리는 연 5.72%예요.\n\n한도는 3천만 원(5년, 거치 2년)이고 금리는 연 5.72%예요.", "한도는 3천만 원(5년)이고 금리는 연 5.72%예요.\n\n한도는 3천만 원(5년, 거치 2년)이고 금리는 연 5.72%예요."],
    ["낱말이 모두 같은 괄호(빈칸만 다름) → 하나", "신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.\n\n신고 전에 식품위생교육( 6시간 )을 먼저 받아야 해요.", "신고 전에 식품위생교육( 6시간 )을 먼저 받아야 해요."],
    ["한쪽에만 괄호(운영 사례) → 합쳐서 괄호 붙은 글", "신고 전에 식품위생교육을 먼저 받아야 해요.\n\n신고 전에 식품위생교육(16시간)을 먼저 받아야 해요.", "신고 전에 식품위생교육(16시간)을 먼저 받아야 해요."],
  ];
  for (const [index, [name, text, want]] of parens.entries()) await rule(`D${index + 1}) 괄호 — ${name}`, () => assert.equal(drop(text), want));

  /* ───────── 문장 함수 — 다른 말은 남는다(잘못 빼지 않음) ───────── */
  const keep: Array<[string, string]> = [
    ["사업 이름 · 끝말만 같은 다른 사실", "카페 영업신고는 구청 위생과에 해요. 카페 사업자등록은 세무서에서 해요."],
    ["낱말 하나(서류 이름)만 다름", "신고 전에 식품위생교육을 먼저 받아야 해요.\n\n신고 전에 건강진단결과서를 먼저 받아야 해요."],
    ["곳 · 숫자가 다름", "강남역 근처는 월 2만 9천 원부터 있어요.\n\n역삼역 근처는 월 3만 5천 원부터 있어요."],
    ["숫자만 다름", "카페 영업신고 서류는 5개예요.\n\n사업자등록 서류는 5개예요. 카페 영업신고 서류는 6개였어요."],
    ["할 수 있다 · 없다", "통신판매업 신고는 온라인으로 신청할 수 있어요.\n\n상가 확정일자는 온라인으로 신청할 수 없어요."],
    ["전 · 후", "신고 전에 위생교육을 받아야 해요.\n\n신고 후에 위생교육을 받아도 돼요."],
    ["다른 카드의 '할게요' · '했어요'", "영업신고 서류를 띄울게요.\n\n세금 일정을 카드에 정리했어요."],
    ["묻는 말과 하는 말", "서류 목록을 정리할까요?\n\n서류 목록을 정리할게요."],
    ["짧은 말은 다른 자리에서 또 나와도", "좋아요.\n\n강남역 근처는 월 2만 9천 원부터 있어요.\n\n좋아요."],
    ["첫마디 답 모양(건너뛰기 한 줄 + 번호 질문)은 그대로", `카페를 준비하시는군요. ${LIGHT_SKIP}\n\n1. 어느 동네에 여실 건가요? (역 근처 · 주택가)\n2. 혼자 하실 건가요? (혼자 · 직원 1명 이상)`],
    ["같은 흔한 말머리 · 다른 내용", "참고로 위생교육은 온라인으로 들을 수 있어요.\n\n참고로 보건증은 보건소에서 떼요."],
    ["조건이 붙은 다음 차례 약속('알려 주시면 … 띄워 드릴게요')은 '했어요'가 와도", "알려 주시면 계약서를 만들고, 이어서 서명 링크 카드를 띄워 드릴게요.\n\n계약서를 만들었어요."],
    ["원하시면 … 해 드릴게요(권하는 말)", "원하시면 가까운 곳 세 군데를 비교해 드릴게요.\n\n강남역 근처 비상주 사무실 세 군데를 비교했어요."],
    ["대상 없는 '찾아볼게요'와 다른 동사의 대상 없는 '정리했어요'", "먼저 찾아볼게요.\n\n한 곳 더 볼게요.\n\n정리했어요."],
    ["이미 한 번씩인 긴 답", "강남역 근처 비상주 사무실은 월 2만 9천 원부터 있어요.\n\n주소지만 빌리는 곳이 가장 싸고, 회의실을 쓰려면 월 5만 원 안팎이에요.\n\n원하시면 가까운 곳 세 군데를 비교해 드릴게요."],
  ];
  for (const [index, [name, text]] of keep.entries()) await rule(`K${index + 1}) 남는다 — ${name}`, () => assert.equal(drop(text), text));

  /* ───────── 문장 함수 — 비지 않음 · 한 번 더 걸러도 같음 ───────── */
  await rule("N1) 모든 문장이 되풀이여도 — 하나씩은 남는다", () => {
    const got = drop("카페 영업신고 서류를 띄울게요. 카페 영업신고 서류를 띄울게요.\n\n카페 영업신고 서류를 띄울게요.");
    assert.equal(got, "카페 영업신고 서류를 띄울게요.");
  });
  await rule("N2) 빈 글 · 공백은 그대로", () => { assert.equal(drop(""), ""); assert.equal(drop("  "), "  "); });
  await rule("N3) 걸러 낸 글을 다시 걸러도 같다(한 번 더 지나가도 바뀌지 않음)", () => {
    for (const [, text] of [...same, ...pairs, ...parens].map(([name, text]) => [name, text] as const)) { const once = drop(text); assert.equal(drop(once), once, once); }
  });

  /* ───────── 지침 — 덧붙임 한 줄(고침은 코드) ───────── */
  await rule("P1) 답 모양 지침에 '한 차례에 한 번 — 도구 뒤 글은 앞 글을 잇고, 보일게요 · 보였어요를 둘 다 말하지 않음' 한 줄", async () => {
    const { REPLY_STYLE_RULES, replyStyleText } = await import("../lib/talk/reply-style");
    const once = REPLY_STYLE_RULES.find((item) => item.id === "once");
    assert.ok(once && /once per turn/.test(once.text) && /after a tool result/.test(once.text) && /will show .* have shown/.test(once.text), "지침 줄이 없다");
    assert.ok(replyStyleText().includes(once.text), "답 모양 지침 덩어리에 들어 있지 않다");
  });

  if (failures.length) { console.log(`\n${failures.length}/${cells} rule(s) failed`); process.exitCode = 1; }
  else console.log(`\nall ${cells} one-turn-no-repeat rules passed`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
