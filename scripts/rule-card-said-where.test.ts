import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { TalkCard, TalkEvent, TalkHistoryTurn } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 카드가 어디 있는지 말하는 문장은 맞아야 한다 — 2026-12-13 운영(iOS 앱, #906 배포 뒤).
 *   대화에 예전 서류 카드가 있었다(지금은 위에 한 줄로 접힘). 손님 "카페 영업신고 서류 챙겨 줘" → 한 차례에 차례로
 *     ① "카페 영업신고 서류는 위에 띄운 카드에 정리해 두었어요. 서류는 5개이고, 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요."
 *     ② "카드에서 이미 가지고 있는 서류는 '있어요'로 표시해 주세요. 세부 요건은 마포구청에서 최종 확인해 주세요."
 *     ③ "카드를 새로 띄웠어요. 카페라면 식품 영업 신고서와 위생교육 이수증, 건축물대장 등이 기본이에요. 나머지는 조건에 맞을 때만 필요해요."
 *     ④ 새 서류 카드 "음식점 · 카페 영업신고 서류 5개" — 글 모두의 아래
 *   ①은 카드가 '위에 · 이미' 있다고 하고 ③은 '새로 띄웠다'고 한다 — 서로 어긋나고 ①은 방향이 틀렸다(카드는 이 차례, 글 아래).
 * 까닭: 계획서 카드만 그 규칙이 있었다(lib/talk/plan-optional.ts settle · #903). 다른 카드(서류 · 비교 · 신청 · 홈페이지 …)를 낸 차례의 글은 아무도 보지 않았다.
 * 규칙(모든 카드 — 엔진 한 곳이 이 차례에 나간 카드와 그 자리를 안다):
 *   가 이 차례에 낸 카드(같은 종류 또는 이름 없는 '카드')가 그 문장 아래에 그려지는데 문장이 '위에 · 앞에서 · 이미 · 아까 띄운 카드'라고 하면 틀린 말이다.
 *      - 카드가 어디 있는지만 말하는 문장(한 마디 · 끝말이 '띄웠어요 · 정리해 두었어요 · 있어요')은 뺀다 — 그 문장이 말하는 것은 이 차례 카드가 그대로 보인다.
 *      - 다른 말이 함께 든 문장(쉼표 · '…고' 로 이은 사실, '눌러 주세요' 같은 부탁)은 한 글자도 버리지 않고 자리 말만 '아래'로 고친다 — 정보를 버리는 것이 조금 어색한 문장보다 나쁘다.
 *      - 카드가 문장보다 위에 그려지면(맡긴 일의 결과 표 · 가격 비교 첫 줄 아래 카드) '위 카드'는 맞는 말 — 그대로(화면과 같은 자리 판정 lib/talk/result-cards.ts turnCards).
 *   나 이 차례에 그 카드가 없는데 문장이 '새로 · 방금 띄웠어요 · 카드에 정리했어요 · 아래 카드 · 카드를 띄울게요'라고 하면 틀린 말 — 뺀다.
 *      '알려 주시면 카드를 띄워 드릴게요'처럼 조건이 붙은 다음 차례 약속은 그대로.
 *   다 이 차례에 그 카드가 없고 문장이 '앞에서 · 위에 띄운 카드'라고 하면 예전 카드를 가리키는 맞는 말일 수 있다 — 그대로(다른 종류 카드 · 이 차례 카드가 없는 차례).
 *      계획서 카드는 #903 규칙이 더 엄하다(이 차례에 없으면 가리키는 문장을 뺀다 — rule-plan-card-this-turn 그대로).
 *   라 빼서 글이 비면 한 줄 — 카드를 낸 차례: 그 카드의 표 줄(계획서) → 도구가 쓴 한 줄 → 표의 기본 줄 / 카드가 없는 차례: 도구가 쓴 한 줄 → 표의 줄. 빈 답은 없다.
 *   '카드 매출 · 신용카드 · 카드 결제'는 화면 카드가 아니다 — 그대로. '이미 가지고 있는 서류'의 '이미'는 카드 자리 말이 아니다 — 그대로.
 * 칸(가짜 AI · 실제 AI 0원 · 엔진 runTalkTurn 그대로):
 *   1 운영 사례 그대로  2 카드 종류마다(서류 · 가격 비교 · 신청 · 홈페이지 초안 · 계획서)  3 '아래 카드' · '새로 띄웠어요'(카드 있음)는 그대로
 *   4 카드가 글 위에 그려지는 차례(결과 표 · 가격 비교 첫 줄 아래)  5 카드 없는 차례의 '띄웠어요 · 아래 카드 · 띄울게요'  6 카드 없는 차례의 '앞에서 띄운 카드'(예전 카드)
 *   7 다른 종류의 예전 카드  8 틀린 문장뿐인 차례 — 비지 않음  9 다른 말이 든 문장은 자리 말만 고침  10 화면 카드가 아닌 '카드' · 자리 말이 아닌 '이미'
 *   11 구조(엔진 한 곳 · 계획서 settle 은 따로 빼지 않음 · 표 한 곳 · 모든 카드 종류가 표에)
 *   12 카드 없는 차례의 '아래 카드' — 앞 대화 카드로 '위'  13 가리키는 카드 · 결제 뜻 '카드'  14 같은 종류 위 · 아래  15 '카드' 없는 꼴 · 마디 끝  16 답 모양 지침 줄
 *   17 판정 뼈대 하나(독립 대조 4차 뒤) — 후보 카드의 자리가 하나로 정해질 때만 고친다(모두 아래 → '아래', 갈리면 그대로, 후보 없으면 뺀다) · 주제 조사 을/를 · 이/가 · 도 · 만 ·
 *      남는 사실이 있으면 빼지 않음 · 자리 낱말만 바꿈(위에 띄운 → 아래에 띄운, 앞에서 이미 → 아래에)
 *   18 독립 대조 5차 — 조건 · 나중 말이 붙은 약속('알려 주시면 아래에 카드로 정리해 드릴게요')은 지금 있는 카드에 대한 말이 아니다: 그대로(이미 담았다는 끝말이면 판정) ·
 *      기록이 상한(TALK_LIMITS.historyTurns)만큼 차면 더 오래된 카드가 잘렸을 수 있다: 위쪽 후보 '없음'은 모름 — 그대로
 *   19 독립 대조 6차 — 기록 한 차례 글 자르기(TALK_LIMITS.historyText)는 카드 줄을 남기고 본문 가운데를 줄인다(서비스 · 엔진 · 모델이 같은 기록) · 그래도 카드 줄을 잃었을 수 있는 차례가 있으면 위쪽 '없음'은 모름
 *   20 카드 이름은 더 긴 이름이 먼저 — 기록 줄 머리의 카드 이름(서명 링크 카드 · 연결 안내 카드 …)은 그 머리의 종류로 읽힌다 · 서명 카드를 낸 차례의 '서명 링크 카드를 띄웠어요'는 그대로
 *   21 화면 카드가 아닌 카드 이름(명함 · 포인트 · 멤버십 · 적립 · 쿠폰 · 교통 · 기프트 카드 · 카드뉴스) — 카드 자리 표 notCard 와 계획서 표 otherCard 둘 다, 두 표가 어긋나지 않게
 */
const failures: string[] = [];
let cells = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  cells += 1;
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
type Step = { text?: string; calls?: ToolTurnResult["calls"] };
const result = (step: Step): ToolTurnResult => ({ ok: true, content: [], text: step.text ?? "", calls: step.calls ?? [], stopReason: step.calls?.length ? "tool_use" : "end_turn", usage: null });
const call = (name: string, input: Record<string, unknown> = {}) => ({ calls: [{ id: `${name}-1`, name, input }] });

/* ───────── 운영 사례 그대로 ───────── */
const SAID = "카페 영업신고 서류 챙겨 줘";
const P1 = "카페 영업신고 서류는 위에 띄운 카드에 정리해 두었어요. 서류는 5개이고, 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.";
const P2 = "카드에서 이미 가지고 있는 서류는 '있어요'로 표시해 주세요. 세부 요건은 마포구청에서 최종 확인해 주세요.";
const P3 = "카드를 새로 띄웠어요. 카페라면 식품 영업 신고서와 위생교육 이수증, 건축물대장 등이 기본이에요. 나머지는 조건에 맞을 때만 필요해요.";
/** 대화에 있던 예전 서류 카드 — 기기 기록이 AI 에게 보내는 줄(lib/talk/storage.ts) */
const OLD_DOCS: TalkHistoryTurn[] = [
  { role: "user", text: "카페 영업신고 하려면 뭐가 필요해?" },
  { role: "assistant", text: "음식점 · 카페 영업신고에 필요한 서류예요.\n(서류 목록 board dreq-old: 음식점 · 카페 영업신고 서류 5개 — 있어요 0개 · 아직 5개)" },
];
/** 카드 자리가 틀린 말 — 이 차례 카드가 글 아래에 있을 때 남으면 안 되는 것 */
const WRONG_ABOVE = /위에\s*띄운|앞에서\s*(?:이미\s*)?띄|이미\s*띄운|위\s+카드|위의\s+카드|앞서\s*보여\s*드린/;
const bare = (text: string) => text.replace(/\s+/g, "");
const count = (text: string, part: string) => bare(text).split(bare(part)).length - 1;

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { talkStreamText } = await import("../lib/talk/stream-events");
  const { talkDocuments } = await import("../lib/talk/documents");
  const { memoryWorkStore } = await import("../lib/work/checklist");
  const { demoAi } = await import("../lib/work/demo");
  const { compareCard } = await import("../lib/talk/compare");
  const { applyCard } = await import("../lib/apply/card");
  const { STATUS_WORDS } = await import("../lib/agent/status-words");
  const NOW = new Date("2026-12-13T03:00:00Z");

  /** 카드 한 장을 내는 도구(카드를 내는 모든 도구와 같은 길 — context.emit). say: 그 도구가 쓰는 한 줄(말 먼저) */
  const cardTool = (name: string, make: (id: string) => TalkCard, say = ""): TalkTool => ({
    name, status: "ready", activity: STATUS_WORDS.command, when: "test", description: "test", input_schema: { type: "object", properties: {} },
    async run(context, _input, callId) { context.emit({ type: "card", card: make(callId) }); if (say) context.turn?.say.push(say); return { shown: true }; },
  });
  const FIRST_LINE = "강남역 근처 공유오피스 가격을 찾아봤어요.";
  const ROWS = [{ name: "A오피스", value: "월 30만 원" }, { name: "B오피스", value: "월 35만 원" }];
  const FAKES: TalkTool[] = [
    cardTool("fake_price", (id) => compareCard({ title: "강남역 공유오피스 가격", line: "", columns: ["이름", "월 가격"], rows: ROWS, items: [], after: FIRST_LINE }, id)!),
    cardTool("fake_table", (id) => compareCard({ title: "찾은 결과", line: "", columns: ["항목", "값"], rows: ROWS, items: [] }, id)!),
    cardTool("fake_apply", (id) => applyCard(id, "office", {})),
    cardTool("fake_homepage", (id) => ({ kind: "result", id, planId: "plan-1", what: "homepage", title: "홈페이지", line: "", href: "/plan/homepage" })),
    cardTool("fake_plan", (id) => ({ kind: "confirm-plan", id, planId: "plan-1", title: "사업계획서", line: "지금까지 이야기한 내용으로 만들어요.", revision: 1, optional: true })),
  ];

  /** 한 차례 — 확정 답 · 기록(흐름 + 확정 답) · 이 차례 카드 */
  async function turn(steps: Step[], options: { message?: string; history?: TalkHistoryTurn[] } = {}) {
    const message = options.message ?? SAID, history = options.history ?? [];
    const events: TalkEvent[] = [];
    let ids = 0, at = 0;
    const documents = talkDocuments({ operator: true, deps: { ai: demoAi(), store: memoryWorkStore(), now: () => NOW, today: () => "2026-12-13", newId: () => `dcsw${++ids}` }, message, business: async () => [] });
    const context = { ownerHash: "rule-card-said-where", planId: null, said: [message], history, store: { async loadPlan() { return null; }, async save() { return {}; } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => NOW, emit: (event: TalkEvent) => events.push(event), ...(documents ? { documents } : {}) } as TalkToolContext;
    const model: TalkModel = async (request) => {
      const step = steps[at++] ?? {};
      if (step.text) request.onText(step.text);
      return result(step);
    };
    await runTalkTurn({ message, history, state: "[상태]" }, { model, system: "s", tools: [...TALK_TOOLS, ...FAKES], context, maxSteps: 6 });
    const final = events.findLast((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant");
    assert.ok(final, "확정 답이 없다");
    const reader = talkStreamText();
    const kept = events.reduce((text, event) => reader.apply(text, event), "");
    const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
    return { text: final.text, kept, cards };
  }
  const checklist = (task = "food.report") => call("document_checklist", { task });

  await rule("1 운영 사례 그대로 — ①의 '위에 띄운 카드' 문장은 빠지고, 사실('5개 · 위생교육 6시간')과 ② · ③은 그대로, '카드를 띄웠다'는 말은 ③ 하나", async () => {
    const got = await turn([{ text: `${P1}\n\n${P2}`, ...checklist() }, { text: P3 }], { history: OLD_DOCS });
    assert.equal(got.cards.filter((card) => card.kind === "documents").length, 1, "새 서류 카드가 이 차례에 나간다");
    assert.doesNotMatch(got.text, WRONG_ABOVE, `카드가 위 · 이미 있다는 말이 남았다 — ${JSON.stringify(got.text)}`);
    assert.ok(got.text.includes("서류는 5개이고, 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요."), `사실이 빠졌다 — ${JSON.stringify(got.text)}`);
    assert.ok(got.text.includes(P2), `'이미 가지고 있는 서류' 문장은 카드 자리 말이 아니다 — ${JSON.stringify(got.text)}`);
    assert.ok(got.text.includes(P3), `③은 맞는 말 — ${JSON.stringify(got.text)}`);
    assert.equal(count(got.text, "식품위생교육"), 1, "사실은 한 번");
    assert.equal(got.text, `서류는 5개이고, 신고 전에 식품위생교육(6시간)을 먼저 받아야 해요.\n\n${P2}\n\n${P3}`);
    assert.equal(got.kept, got.text, "기록(흐름 + 확정 답)도 같은 글");
  });

  await rule("2 카드 종류마다 — 이 차례 카드가 글 아래인데 '위에 · 앞에서 · 이미 띄운 카드'(어디 있는지만 말함)는 빠지고, 다른 사실은 남는다", async () => {
    const cases: Array<[string, Step[], string, string]> = [
      ["서류", [checklist(), { text: "영업신고 서류는 앞에서 이미 띄워 드렸어요. 신고 전에 위생교육을 먼저 받으세요." }], "documents", "신고 전에 위생교육을 먼저 받으세요."],
      ["서류(카드는 위에 있어요)", [checklist(), { text: "카드는 위에 있어요. 신고 전에 위생교육을 먼저 받으세요." }], "documents", "신고 전에 위생교육을 먼저 받으세요."],
      ["신청", [call("fake_apply"), { text: "사무실 계약 신청서는 위에 띄운 카드에 정리해 두었어요. 보내기 전에는 아무 데도 가지 않아요." }], "apply", "보내기 전에는 아무 데도 가지 않아요."],
      ["홈페이지 초안", [call("fake_homepage"), { text: "홈페이지 초안 카드는 위에 띄워 두었어요. 보는 것은 무료예요." }], "result", "보는 것은 무료예요."],
      ["계획서", [call("fake_plan"), { text: "계획서 카드는 앞에서 이미 띄웠어요. 그 카드를 눌러 주시면 이어서 만들어요." }], "confirm-plan", "그 카드를 눌러 주시면 이어서 만들어요."],
      ["가격 비교(첫 줄 아래 카드)", [call("fake_price"), { text: `${FIRST_LINE} 가격은 위에 띄운 카드에 정리해 두었어요.\n\n가장 싼 곳은 A오피스예요.` }], "compare", "가장 싼 곳은 A오피스예요."],
    ];
    for (const [label, steps, kind, fact] of cases) {
      const got = await turn(steps, { message: `${label} 보여 줘` });
      assert.equal(got.cards.filter((card) => card.kind === kind).length, 1, `${label}: 카드가 이 차례에`);
      assert.doesNotMatch(got.text, WRONG_ABOVE, `${label}: ${JSON.stringify(got.text)}`);
      assert.doesNotMatch(got.text, /띄워\s*드렸어요|띄워\s*두었어요|정리해\s*두었어요|띄웠어요/, `${label}: 자리만 말한 문장은 빠진다 — ${JSON.stringify(got.text)}`);
      assert.ok(got.text.includes(fact), `${label}: 다른 사실은 남는다 — ${JSON.stringify(got.text)}`);
    }
    const price = await turn([call("fake_price"), { text: `${FIRST_LINE} 가격은 위에 띄운 카드에 정리해 두었어요.\n\n가장 싼 곳은 A오피스예요.` }], { message: "가격 보여 줘" });
    assert.ok(price.text.startsWith(FIRST_LINE), `가격 비교: 카드를 붙일 첫 줄은 그대로(카드가 그 아래에 붙는다) — ${JSON.stringify(price.text)}`);
  });

  await rule("3 이 차례 카드가 글 아래에 있고 글이 '아래 카드' · '카드를 새로 띄웠어요'라고 하면 — 맞는 말, 글자 하나 바뀌지 않는다", async () => {
    for (const [label, steps, said] of [
      ["서류", [checklist()], "아래 카드에서 이미 가진 서류는 '있어요'로 표시해 주세요."],
      ["서류 새로", [checklist()], "카드를 새로 띄웠어요. 신고 전에 위생교육을 먼저 받으세요."],
      ["신청", [call("fake_apply")], "아래 신청 카드에서 보내기를 누르면 보내요."],
      ["홈페이지", [call("fake_homepage")], "홈페이지 카드를 새로 띄웠어요. 보는 것은 무료예요."],
    ] as Array<[string, Step[], string]>) {
      const got = await turn([...steps, { text: said }], { message: `${label} 보여 줘` });
      assert.equal(got.text, said, `${label}: ${JSON.stringify(got.text)}`);
    }
  });

  await rule("4 카드가 글보다 위에 그려지는 차례 — 결과 표(말 앞) · 가격 비교 첫 줄 아래 카드 뒤의 글이 '위 카드'라고 하면 맞는 말, 그대로", async () => {
    const table = await turn([{ text: "위 카드에 찾은 값을 정리해 두었어요. 아무것도 사지 않았어요.", ...call("fake_table") }], { message: "가격 찾아 줘" });
    assert.equal(table.cards.filter((card) => card.kind === "compare").length, 1);
    assert.equal(table.text, "위 카드에 찾은 값을 정리해 두었어요. 아무것도 사지 않았어요.", JSON.stringify(table.text));
    const said = `${FIRST_LINE}\n\n가격은 위 카드에 정리해 두었어요. 가장 싼 곳은 A오피스예요.`;
    const price = await turn([call("fake_price"), { text: said }], { message: "가격 보여 줘" });
    assert.equal(price.text, said, `첫 줄 말풍선 아래 카드 — 그 뒤 말풍선의 '위 카드'는 맞다 — ${JSON.stringify(price.text)}`);
  });

  await rule("5 카드를 내지 않은 차례 — '새로 띄웠어요 · 카드에 정리했어요 · 아래 카드 · 카드를 띄울게요'는 빠지고 다른 말은 남는다, 조건 붙은 다음 차례 약속은 그대로", async () => {
    const cases: Array<[string, string]> = [
      ["서류 카드를 새로 띄웠어요. 위생교육은 먼저 받으셔야 해요.", "위생교육은 먼저 받으셔야 해요."],
      ["필요한 서류를 카드에 정리했어요. 위생교육은 먼저 받으셔야 해요.", "위생교육은 먼저 받으셔야 해요."],
      ["위생교육은 먼저 받으셔야 해요. 아래 카드에서 이미 가진 서류는 '있어요'로 표시해 주세요.", "위생교육은 먼저 받으셔야 해요."],
      ["위생교육은 먼저 받으셔야 해요. 서류는 카드로 띄워 드릴게요.", "위생교육은 먼저 받으셔야 해요."],
    ];
    for (const [said, want] of cases) {
      const got = await turn([{ text: said }], { message: "위생교육 먼저 받아야 해?" });
      assert.equal(got.cards.length, 0, "카드 없음");
      assert.equal(got.text, want, `${said} → ${JSON.stringify(got.text)}`);
    }
    // 도구가 카드를 못 낸 차례(표에 없는 일)에 '카드를 띄웠다'고 하면 — 그 문장은 빠지고 다른 말은 남는다
    const missed = await turn([checklist("other"), { text: "통신판매 서류 카드를 띄웠어요. 구청에 먼저 물어보시면 정확해요." }], { message: "통신판매 서류 챙겨 줘" });
    assert.equal(missed.cards.length, 0, "표에 없는 일 — 카드 없음");
    assert.equal(missed.text, "구청에 먼저 물어보시면 정확해요.", JSON.stringify(missed.text));
    // 조건이 붙은 다음 차례 약속 · 묻는 말은 그대로
    for (const keep of ["어떤 사업인지 알려 주시면 서류 카드를 띄워 드릴게요.", "서류를 카드로 띄워 드릴까요?", "작업이 끝나는 대로 결과를 카드로 보여 드릴게요."]) {
      const got = await turn([{ text: keep }], { message: "서류가 필요해" });
      assert.equal(got.text, keep, `${keep} → ${JSON.stringify(got.text)}`);
    }
  });

  await rule("6 카드를 내지 않은 차례의 '앞에서 · 위에 띄운 카드' — 예전 카드를 가리키는 맞는 말일 수 있다, 그대로", async () => {
    for (const said of [
      "카페 영업신고 서류는 위에 띄운 카드에 정리해 두었어요. 그 카드에서 '있어요'를 눌러 주세요.",
      "앞에서 띄운 서류 카드를 열어 보시면 떼는 곳이 있어요.",
      "필요한 서류는 지난번 카드로 정리해 드렸어요.",
    ]) {
      const got = await turn([{ text: said }], { message: "서류 어디서 떼?", history: OLD_DOCS });
      assert.equal(got.cards.length, 0);
      assert.equal(got.text, said, JSON.stringify(got.text));
    }
  });

  await rule("7 이 차례 카드와 다른 종류의 예전 카드를 가리키는 말 — 그대로(같은 종류 · 이름 없는 '카드'만 이 차례 카드로 본다)", async () => {
    const history: TalkHistoryTurn[] = [...OLD_DOCS, { role: "user", text: "공유오피스 가격도 알려 줘" }, { role: "assistant", text: "(비교 카드: 강남역 공유오피스 가격 — A오피스 월 30만 원 · B오피스 월 35만 원)" }];
    const docsTurn = await turn([checklist(), { text: "앞에서 띄운 비교 카드에서 사무실 가격도 다시 볼 수 있어요." }], { history });
    assert.equal(docsTurn.text, "앞에서 띄운 비교 카드에서 사무실 가격도 다시 볼 수 있어요.", JSON.stringify(docsTurn.text));
    const topic = await turn([checklist(), { text: "사무실 비교 결과는 앞에서 띄운 카드에 있어요." }], { history });
    assert.equal(topic.text, "사무실 비교 결과는 앞에서 띄운 카드에 있어요.", `주제가 다른 종류(비교) — ${JSON.stringify(topic.text)}`);
    const homepage = await turn([call("fake_homepage"), { text: "위에 띄운 서류 카드에서 '있어요'를 눌러 두시면 좋아요." }], { history });
    assert.equal(homepage.text, "위에 띄운 서류 카드에서 '있어요'를 눌러 두시면 좋아요.", JSON.stringify(homepage.text));
    // 같은 종류의 이름이 붙은 '서류 카드'는 이 차례 카드 — 앞 대화에 서류 카드가 없으면(위에 그 카드가 없다) 고친다. 앞에도 있으면 14칸
    const same = await turn([checklist(), { text: "위에 띄운 서류 카드에서 '있어요'를 눌러 주세요." }], { history: history.slice(OLD_DOCS.length) });
    assert.equal(same.text, "아래에 띄운 서류 카드에서 '있어요'를 눌러 주세요.", JSON.stringify(same.text));
  });

  await rule("8 틀린 문장뿐인 차례 — 빼도 글은 비지 않는다(카드 표 줄 · 도구가 쓴 한 줄 · 표의 기본 줄)", async () => {
    const docs = await turn([checklist(), { text: "카페 영업신고 서류는 위에 띄운 카드에 정리해 두었어요." }]);
    assert.equal(docs.cards.length, 1);
    assert.ok(docs.text.trim(), "빈 답");
    assert.doesNotMatch(docs.text, WRONG_ABOVE, docs.text);
    assert.match(docs.text, /서류예요/, `도구가 쓴 한 줄(음식점 · 카페 영업신고에 필요한 서류예요) — ${JSON.stringify(docs.text)}`);
    for (const [label, steps] of [["홈페이지", [call("fake_homepage")]], ["계획서", [call("fake_plan")]], ["신청", [call("fake_apply")]]] as Array<[string, Step[]]>) {
      const got = await turn([...steps, { text: "카드는 앞에서 이미 띄웠어요." }], { message: `${label} 보여 줘` });
      assert.ok(got.text.trim(), `${label}: 빈 답`);
      assert.doesNotMatch(got.text, WRONG_ABOVE, `${label}: ${got.text}`);
    }
    const plan = await turn([call("fake_plan"), { text: "계획서 카드는 앞에서 이미 띄웠어요." }], { message: "계획서 만들어 줘" });
    assert.equal(plan.text, "계획서는 이 카드에서 만들 수 있어요.", `계획서 카드의 표 줄 — ${JSON.stringify(plan.text)}`);
    const none = await turn([{ text: "서류 카드를 새로 띄웠어요." }], { message: "서류 보여 줘" });
    assert.equal(none.cards.length, 0);
    assert.ok(none.text.trim(), "카드 없는 차례도 빈 답이 아니다");
    assert.doesNotMatch(none.text, /띄웠어요/, `없는 카드를 띄웠다고 하지 않는다 — ${JSON.stringify(none.text)}`);
    const missed = await turn([checklist("other"), { text: "서류 카드를 띄웠어요." }], { message: "통신판매 서류 챙겨 줘" });
    assert.equal(missed.text, "그 일은 아직 서류 표에 없어요.", `도구가 쓴 한 줄이 먼저 — ${JSON.stringify(missed.text)}`);
  });

  await rule("9 다른 말이 함께 든 문장 — 한 글자도 버리지 않고 자리 말만 '아래'로(정보를 버리지 않는다)", async () => {
    const cases: Array<[string, string]> = [
      ["서류는 5개이고, 위에 띄운 카드에 정리해 두었어요.", "서류는 5개이고, 아래에 띄운 카드에 정리해 두었어요."],
      ["위 카드에서 이미 가진 서류는 '있어요'를 눌러 주세요.", "아래 카드에서 이미 가진 서류는 '있어요'를 눌러 주세요."],
      ["이미 띄운 카드에서 위생교육 이수증부터 챙기세요.", "아래에 띄운 카드에서 위생교육 이수증부터 챙기세요."],
      ["카드는 앞에서 이미 띄워 드렸고, 위생교육은 6시간이에요.", "카드는 아래에 띄워 드렸고, 위생교육은 6시간이에요."],
    ];
    for (const [said, want] of cases) {
      const got = await turn([checklist(), { text: said }]);
      assert.equal(got.text, want, `${said} → ${JSON.stringify(got.text)}`);
    }
  });

  await rule("10 화면 카드가 아닌 '카드'(카드 매출 · 신용카드 · 카드 결제) · 카드 자리 말이 아닌 '이미'는 그대로", async () => {
    for (const [steps, said] of [
      [[checklist()], "카드에서 이미 가지고 있는 서류는 '있어요'로 표시해 주세요."],
      [[checklist()], "카드 매출은 앞에서 이미 정리해 드렸어요."],
      [[], "카드 매출은 따로 정리했어요. 신용카드 수수료는 앞에서 말씀드렸어요."],
      [[], "카드 결제는 이미 끝났어요."],
      [[call("fake_apply")], "신청서에 이미 있는 값은 그대로 두셔도 돼요."],
    ] as Array<[Step[], string]>) {
      const got = await turn([...steps, { text: said }], { message: "알려 줘" });
      assert.equal(got.text, said, `${said} → ${JSON.stringify(got.text)}`);
    }
  });

  await rule("11 구조 — 엔진 한 곳(확정 답 · 다른 거르기 앞이라 빈 글이면 도구가 쓴 한 줄로 채울 수 있다 · 차례 끝 보장 고치기 · 되풀이 거르기 앞) · 계획서 settle 은 '앞에서 띄웠다'를 따로 빼지 않는다 · 낱말은 표 한 곳 · 모든 카드 종류가 표에", () => {
    const engine = readFileSync(new URL("../lib/talk/engine.ts", import.meta.url), "utf8");
    const at = engine.indexOf("cardSaidWhere(final"), customer = engine.indexOf("final = customerText(final"), settled = engine.indexOf("for (const fix of settled) final = fix(final)"), repeat = engine.indexOf("final = dropRepeatedSentences(final");
    assert.ok(at > 0, "엔진 확정 답에 cardSaidWhere 가 없다");
    assert.equal(engine.indexOf("cardSaidWhere(final", at + 1), -1, "한 곳에서만");
    assert.ok(customer > 0 && at < customer && customer < settled && settled < repeat, "다른 거르기(customerText) 앞 · 차례 끝 보장 고치기 앞 · 되풀이 거르기 앞");
    const plan = readFileSync(new URL("../lib/talk/plan-optional.ts", import.meta.url), "utf8");
    assert.doesNotMatch(plan, /claimsEarlier/, "계획서 settle 이 '앞에서 띄웠다'를 따로 빼면 두 곳이 된다");
    const tablePath = new URL("../data/talk/card-said-where.json", import.meta.url);
    assert.ok(existsSync(tablePath), "낱말 표 data/talk/card-said-where.json 이 없다");
    const table = JSON.parse(readFileSync(tablePath, "utf8")) as { kinds: Record<string, { names: string[]; cards: string[] }> };
    const covered = new Set(Object.values(table.kinds).flatMap((row) => row.cards));
    const cardText = JSON.parse(readFileSync(new URL("../data/talk/card-text.json", import.meta.url), "utf8")) as { kinds: Record<string, unknown> };
    const results = ["plan", "direction", "tasks", "homepage", "files"];
    for (const kind of Object.keys(cardText.kinds)) {
      if (kind === "result") for (const what of results) assert.ok(covered.has(`result:${what}`), `result:${what} 줄이 표에 없다`);
      else assert.ok(covered.has(kind), `카드 종류 ${kind} 줄이 표에 없다(새 카드 종류는 이름 낱말과 함께 넣는다)`);
    }
    const names = Object.values(table.kinds).flatMap((row) => row.names.map((name) => name.replace(/\s+/g, "")));
    assert.equal(new Set(names).size, names.length, "이름 낱말은 한 종류에만");
  });

  await rule("12 카드를 내지 않은 차례의 '아래 카드에서 … 눌러 주세요' — 앞 대화에 같은 종류 카드가 있으면 문장은 남기고 자리 말만 '위'로(할 일을 알려 주는 말은 사라지지 않는다), 없거나 다른 종류뿐이면 뺀다, '새로 띄웠어요'는 그대로 뺀다", async () => {
    const DOCS_ONLY = OLD_DOCS;
    const COMPARE_ONLY: TalkHistoryTurn[] = [{ role: "user", text: "공유오피스 가격 알려 줘" }, { role: "assistant", text: "강남역 근처 가격이에요.\n(비교 카드: 강남역 공유오피스 가격 — A오피스 월 30만 원 · B오피스 월 35만 원)" }];
    const FACT = "위생교육은 먼저 받으셔야 해요.";
    const cases: Array<[string, TalkHistoryTurn[], Step[], string, string]> = [
      ["앞 서류 카드 · 주제 서류", DOCS_ONLY, [], `${FACT} 아래 카드에서 이미 가진 서류는 '있어요'로 표시해 주세요.`, `${FACT} 위 카드에서 이미 가진 서류는 '있어요'로 표시해 주세요.`],
      ["앞 서류 카드 · 서류 카드", DOCS_ONLY, [], "아래 서류 카드에서 '있어요'를 눌러 주세요.", "위 서류 카드에서 '있어요'를 눌러 주세요."],
      ["앞 서류 카드 · 이름 없는 카드", DOCS_ONLY, [], "아래에 있는 카드에서 떼는 곳을 확인하세요.", "위에 있는 카드에서 떼는 곳을 확인하세요."],
      ["앞 서류 카드 · 지금 냈다는 말", DOCS_ONLY, [], `서류 카드를 새로 띄웠어요. ${FACT}`, FACT],
      ["앞 카드 없음", [], [], `아래 서류 카드에서 '있어요'를 눌러 주세요. ${FACT}`, FACT],
      ["앞에 다른 종류(비교)만", COMPARE_ONLY, [], `${FACT} 아래 서류 카드에서 '있어요'를 눌러 주세요.`, FACT],
      ["이 차례 다른 종류 카드(홈페이지) · 앞 서류 카드", DOCS_ONLY, [call("fake_homepage")], "아래 서류 카드에서 '있어요'를 눌러 주세요.", "위 서류 카드에서 '있어요'를 눌러 주세요."],
    ];
    for (const [label, history, steps, said, want] of cases) {
      const got = await turn([...steps, { text: said }], { message: "서류 어떻게 해?", history });
      assert.equal(got.cards.filter((card) => card.kind === "documents").length, 0, `${label}: 이 차례 서류 카드 없음`);
      assert.equal(got.text, want, `${label}: ${said} → ${JSON.stringify(got.text)}`);
    }
    // 앞 카드 종류는 기기가 보내는 기록 줄(lib/talk/storage.ts talkHistory)에서 읽는다 — 모든 카드 종류의 기록 줄이 그 종류로 읽혀야 한다(쓰는 곳 · 읽는 곳이 어긋나면 여기서 떨어진다)
    const { talkHistory } = await import("../lib/talk/storage");
    const { historyCardKinds, cardGroup } = await import("../lib/talk/card-said-where") as unknown as { historyCardKinds: (history: TalkHistoryTurn[]) => Set<string>; cardGroup: (card: TalkCard) => string };
    const samples = JSON.parse(readFileSync(new URL("../lib/talk/card-fixture-samples.json", import.meta.url), "utf8")) as Record<string, unknown>;
    const fixtures: TalkCard[] = [];
    const take = (value: unknown) => { for (const item of Array.isArray(value) ? value : [value]) { const row = item as { card?: TalkCard; kind?: string } | null; if (row?.card) fixtures.push(row.card); else if (row && typeof row.kind === "string") fixtures.push(row as TalkCard); } };
    for (const value of Object.values(samples.kinds as Record<string, unknown>)) take(value);
    for (const key of ["sheet", "sign", "text", "approvalPay", "planOffer", "rows"]) take(samples[key]);
    const made = [
      compareCard({ title: "강남역 공유오피스 가격", line: "", columns: ["이름", "월 가격"], rows: ROWS, items: [] }, "h-compare")!,
      { kind: "approval", id: "h-approval", title: "제출", line: "", pairs: [], verb: "제출", question: "제출할까요?", chosen: "approve" },
      { kind: "choice", id: "h-choice", question: "어느 쪽?", options: [{ id: "a", label: "가" }], chosen: "a" },
      { kind: "browser", id: "h-browser", title: "홈택스" },
      { kind: "login", id: "h-login", title: "홈택스 로그인", line: "", site: "hometax" },
      { kind: "otp", id: "h-otp", title: "인증 코드", line: "", service: "hometax" },
      { kind: "payment", id: "h-payment", title: "결제", line: "", planId: "plan-1" },
      { kind: "connections", id: "h-connections", title: "연결", line: "", apps: ["알리고"] },
      { kind: "suggestions", id: "h-suggestions", title: "제안", line: "", items: [{ label: "가" }] },
      { kind: "result", id: "h-plan", planId: "plan-1", what: "plan", title: "사업계획서", line: "", href: "/plan" },
      { kind: "result", id: "h-homepage", planId: "plan-1", what: "homepage", title: "홈페이지", line: "", href: "/plan/homepage" },
      applyCard("h-apply", "office", {}),
    ] as unknown as TalkCard[];
    const misread: string[] = [];
    for (const card of [...fixtures, ...made]) {
      const line = talkHistory([{ id: "m", role: "assistant", text: "", cards: [card] } as never])[0]?.text ?? "";
      const kinds = historyCardKinds([{ role: "assistant", text: `앞 답이에요.\n${line}` }]);
      // 손님이 이름을 붙인 결과물(하루 매출 계산기 열기)은 종류를 모를 수 있다 — 그때도 '카드가 있었다'(이름 없는 카드)로는 읽혀야 한다
      const unnamed = line.startsWith("(화면에 보여 준 카드:") && kinds.has("");
      if (!kinds.has(cardGroup(card)) && !unnamed) misread.push(`${card.kind}: ${line.slice(0, 40)} → ${[...kinds].join(",") || "(없음)"}`);
    }
    assert.deepEqual(misread, [], "기록 줄이 그 카드 종류로 읽히지 않는다");
    assert.equal(historyCardKinds([{ role: "assistant", text: "카드 매출은 따로 정리했어요." }, { role: "user", text: "(비교 카드: 가짜)" }]).size, 0, "손님 말 · 보통 글은 카드 줄이 아니다");
    const engine = readFileSync(new URL("../lib/talk/engine.ts", import.meta.url), "utf8");
    assert.match(engine, /cardSaidWhere\(final, \{[^}]*history: input\.history/, "엔진이 이 차례 기록을 넘긴다");
  });

  await rule("13 자리 말 고치기는 가리키는 카드가 하나로 정해질 때만(종류 낱말 · 주제 · 그 카드에만 있는 동작 말, 또는 대화에 카드 종류가 하나뿐) — 못 정하면 고치지 않고 뺀다, '카드로 결제'는 화면 카드가 아니다", async () => {
    const FACT = "위생교육은 먼저 받으셔야 해요.";
    const SIGN_BEFORE: TalkHistoryTurn[] = [{ role: "user", text: "근로계약서 서명 받아 줘" }, { role: "assistant", text: "서명 링크를 만들었어요.\n(서명 링크 카드: 근로계약서 서명 요청 · 손님 답 기다림)" }];
    const COMPARE_BEFORE: TalkHistoryTurn[] = [{ role: "user", text: "공유오피스 가격 알려 줘" }, { role: "assistant", text: "강남역 근처 가격이에요.\n(비교 카드: 강남역 공유오피스 가격 — A오피스 월 30만 원 · B오피스 월 35만 원)" }];
    const BOTH = [...OLD_DOCS, ...COMPARE_BEFORE];
    const cases: Array<[string, TalkHistoryTurn[], Step[], string, string]> = [
      // ① 이 차례 서류 카드 · 앞 대화의 다른 종류 카드 — 동작 말(서명 · 비교)이 그 카드를 가리킨다: 예전 카드를 가리키는 맞는 말, 그대로
      ["① 이 차례 서류 + 앞 서명 카드 · 서명", SIGN_BEFORE, [checklist()], "앞에서 띄운 카드를 눌러서 서명하세요.", "앞에서 띄운 카드를 눌러서 서명하세요."],
      ["① 이 차례 서류 + 앞 비교 카드 · 비교", COMPARE_BEFORE, [checklist()], "앞에서 띄운 카드에서 비교를 볼 수 있어요.", "앞에서 띄운 카드에서 비교를 볼 수 있어요."],
      ["① 이 차례 서류 + 앞 비교 카드 · 가장 싼 곳", COMPARE_BEFORE, [checklist()], "위에 띄운 카드에서 가장 싼 곳을 보세요.", "위에 띄운 카드에서 가장 싼 곳을 보세요."],
      // 자리를 못 정함(이름 없는 문장 — 후보가 위(앞 비교)와 아래(이 차례 서류)에 갈림) — 그대로(main 보다 나빠지지 않게)
      ["이 차례 서류 + 앞 비교 · 자리 못 정함", COMPARE_BEFORE, [checklist()], `${FACT} 위에 띄운 카드를 눌러 주세요.`, `${FACT} 위에 띄운 카드를 눌러 주세요.`],
      // 대화에 카드 종류가 하나뿐이면 이름 없는 문장도 그 카드 — 위에 그 카드가 없으면 고친다(앞 대화에도 같은 종류가 있으면 14칸)
      ["이 차례 서류뿐 · 하나뿐", [], [checklist()], "위에 띄운 카드를 눌러 주세요.", "아래에 띄운 카드를 눌러 주세요."],
      // ② 카드 없는 차례 — '있어요'(서류 카드 단추)는 서류 카드를 가리킨다: 앞 대화가 비교 카드뿐이면 뺀다
      ["② 앞 비교뿐 · '있어요'", COMPARE_BEFORE, [], `${FACT} 아래 카드에서 '있어요'를 눌러 주세요.`, FACT],
      // 후보(앞 서류 · 앞 비교)가 모두 위 — 자리가 정해진다: '아래'를 '위'로
      ["② 앞 서류 · 비교 둘 · 모두 위", BOTH, [], `${FACT} 아래 카드에서 확인해 주세요.`, `${FACT} 위 카드에서 확인해 주세요.`],
      ["② 앞 비교뿐 · 가장 싼 곳(비교 카드 동작)", COMPARE_BEFORE, [], "아래 카드에서 가장 싼 곳을 확인해 주세요.", "위 카드에서 가장 싼 곳을 확인해 주세요."],
      ["② 앞 서류 · 비교 둘 · '있어요'", BOTH, [], "아래 카드에서 '있어요'를 눌러 주세요.", "위 카드에서 '있어요'를 눌러 주세요."],
      // ③ 결제 뜻의 '카드로 결제 · 계산 · 내다'는 화면 카드가 아니다 — 그대로
      ["③ 서류 차례 · 위 카드로 결제", [], [checklist()], "위 카드로 결제하시면 포인트가 쌓여요.", "위 카드로 결제하시면 포인트가 쌓여요."],
      ["③ 카드 없음 · 아래 카드로 결제", OLD_DOCS, [], "아래 카드로 결제하셔도 돼요.", "아래 카드로 결제하셔도 돼요."],
      ["③ 서류 차례 · 이미 카드로 계산", [], [checklist()], "재료비는 이미 카드로 계산하셨어요.", "재료비는 이미 카드로 계산하셨어요."],
      ["③ 서류 차례 · 앞에서 카드로 내신", [], [checklist()], "앞에서 카드로 내신 돈도 경비예요.", "앞에서 카드로 내신 돈도 경비예요."],
    ];
    const wrong: string[] = [];
    for (const [label, history, steps, said, want] of cases) {
      const got = await turn([...steps, { text: said }], { message: "알려 줘", history });
      if (got.text !== want) wrong.push(`${label}: ${said} → ${JSON.stringify(got.text)}`);
    }
    assert.deepEqual(wrong, [], `${wrong.length}/${cases.length}칸이 어긋남 — ${wrong.join(" / ")}`);
  });

  await rule("14 같은 종류 카드가 위(앞 대화)와 아래(이 차례)에 다 있으면 '위 · 앞에서' 문장은 그대로 — 이 차례가 그 카드에 담았다는 끝말(정리해 두었어요 · 담았어요 · 띄웠어요)이고 옛것 · 새것을 가르는 말이 없을 때만 고치거나 뺀다, '카드 한도 · 카드 대신 현금'은 화면 카드가 아니다", async () => {
    const FACT = "신고 전에 위생교육을 먼저 받으세요.";
    const keep = [
      "예전에 띄운 서류 카드는 그대로 두고, 새 서류 카드를 아래에 띄웠어요.",
      "위 카드는 예전 서류예요. 아래 카드가 새 서류예요.",
      "앞에서 띄운 서류 카드에서 '있어요'로 표시한 건 그대로 반영했어요.",
      "이미 신고했다면 위 카드는 건너뛰세요.",
      "지난번 서류 카드는 위에 접혀 있어요.",
      "처음 띄운 카드에 정리해 두었어요.",
      "위에 띄운 카드를 눌러 주세요.",
      "원래 서류 카드는 앞에서 띄워 드렸어요.",
    ];
    const cases: Array<[string, TalkHistoryTurn[], string, string]> = [
      ...keep.map((said): [string, TalkHistoryTurn[], string, string] => [`앞 서류 + 이 차례 서류 · 그대로`, OLD_DOCS, said, said]),
      // 예외 — 이 차례가 그 카드에 담았다는 끝말 · 옛것 새것 가르는 말 없음: 어디 있는지만 말했으면 빼고, 다른 말이 들었으면 '아래'로
      ["앞 서류 + 이 차례 서류 · 담았어요", OLD_DOCS, `서류는 위에 띄운 카드에 담았어요. ${FACT}`, FACT],
      ["앞 서류 + 이 차례 서류 · 이어진 사실", OLD_DOCS, "서류는 5개이고, 앞에서 띄운 카드에 정리해 두었어요.", "서류는 5개이고, 아래에 띄운 카드에 정리해 두었어요."],
      // 결제 뜻 — 카드 한도 · 카드 발급 · 카드 대신 현금
      ["카드 한도 · 대신 현금", [], "카드 한도가 모자라면 위 카드 대신 현금으로 내세요.", "카드 한도가 모자라면 위 카드 대신 현금으로 내세요."],
      ["카드 대신 현금", OLD_DOCS, "위 카드 대신 현금으로 내셔도 돼요.", "위 카드 대신 현금으로 내셔도 돼요."],
      ["카드 발급", [], "카드 발급은 이미 앞에서 끝나셨어요.", "카드 발급은 이미 앞에서 끝나셨어요."],
    ];
    const wrong: string[] = [];
    for (const [label, history, said, want] of cases) {
      const got = await turn([checklist(), { text: said }], { history });
      if (got.text !== want) wrong.push(`${label}: ${said} → ${JSON.stringify(got.text)}`);
    }
    assert.deepEqual(wrong, [], `${wrong.length}/${cases.length}가지 어긋남 — ${wrong.join(" / ")}`);
  });

  await rule("15 앞 서류 카드 + 이 차례 서류 카드(아래) — '카드' 낱말 없는 '서류는 위에 정리했어요'도, 담았다는 동작이 자리 말 마디 끝(…고 · …으니)에 있어도 틀린 말, 위쪽 말과 아래쪽 말을 함께 쓴 문장은 두 카드를 가르는 말이라 그대로", async () => {
    const FACT = "신고 전에 위생교육을 먼저 받으세요.";
    const cases: Array<[string, string, string]> = [
      // ① 틀린 '위' — 어디 있는지만 말했으면 빼고, 다른 말이 들었으면 자리 말만 '아래'로
      ["'카드' 없는 꼴 · 정리했어요", `서류는 위에 정리했어요. ${FACT}`, FACT],
      ["서류 카드는 위에 정리했어요", `서류 카드는 위에 정리했어요. ${FACT}`, FACT],
      ["'카드' 없는 꼴 · 정리해 두었어요", `서류는 위에 정리해 두었어요. ${FACT}`, FACT],
      ["'카드' 없는 꼴 · 담았어요", `서류는 위에 담았어요. ${FACT}`, FACT],
      ["마디 끝 …고", "서류는 위 카드에 담았고, 6시간 교육이 필요해요.", "서류는 아래 카드에 담았고, 6시간 교육이 필요해요."],
      ["마디 끝 …으니", "서류는 위 카드에 정리해 두었으니 확인해 주세요.", "서류는 아래 카드에 정리해 두었으니 확인해 주세요."],
      ["마디 끝 …는데", "서류는 앞에서 띄운 카드에 정리해 두었는데, 위생교육 이수증이 먼저예요.", "서류는 아래에 띄운 카드에 정리해 두었는데, 위생교육 이수증이 먼저예요."],
      // ② 위쪽 말과 아래쪽 말을 함께 쓴 문장 — 두 카드를 가른다, 그대로
      ["위 · 아래 함께", "위 카드에서 표시한 건 그대로 반영해서 아래 카드에 담았어요.", "위 카드에서 표시한 건 그대로 반영해서 아래 카드에 담았어요."],
      ["앞에서 · 아래에 함께", "앞에서 띄운 카드의 표시는 아래에 새로 띄운 카드에 옮겨 담았어요.", "앞에서 띄운 카드의 표시는 아래에 새로 띄운 카드에 옮겨 담았어요."],
      // 위에 정리한 대로(글을 가리킬 수 있는 꼴 · 끝난 동작이 아님)는 그대로
      ["위에 정리한 대로", "위에 정리한 내용대로 준비하시면 돼요.", "위에 정리한 내용대로 준비하시면 돼요."],
    ];
    const wrong: string[] = [];
    for (const [label, said, want] of cases) {
      const got = await turn([checklist(), { text: said }], { history: OLD_DOCS });
      if (got.text !== want) wrong.push(`${label}: ${said} → ${JSON.stringify(got.text)}`);
    }
    assert.deepEqual(wrong, [], `${wrong.length}/${cases.length}가지 어긋남 — ${wrong.join(" / ")}`);
  });

  await rule("16 뿌리 — 답 모양 지침(lib/talk/reply-style.ts)에 '이 차례에 만든 카드는 글 모두의 아래 · 위에 있다 · 앞에서 보였다고 하지 않음 · 위는 앞 차례 카드에만' 한 줄(cardWhere)이 실린다", async () => {
    const { REPLY_STYLE_RULES, replyStyleText } = await import("../lib/talk/reply-style");
    const { TALK_RULES } = await import("../lib/talk/prompt");
    const line = REPLY_STYLE_RULES.find((item) => item.id === "cardWhere");
    assert.equal(line?.text, "A card you make in this turn appears below all of your text in this turn. Never say it is above or was shown earlier; just call it '카드'. Say '위' only for a card from an earlier turn.", "지침 줄이 없거나 글이 다르다");
    assert.ok(replyStyleText().includes(line.text), "답 모양 지침 덩어리에 들어 있지 않다");
    assert.ok(TALK_RULES.find((rule) => rule.id === "style")?.text.includes(line.text), "대화 지침(TALK_RULES style)에 실리지 않는다");
  });

  await rule("17 뼈대 — 후보 카드(가리키는 종류, 이름 없으면 이 차례 + 기록 전부)의 자리가 하나로 정해질 때만 고친다: 모두 아래면 '아래'로, 갈리면 그대로(이 차례가 담았다는 끝말만 예외), 후보가 없으면 뺀다 · 주제 조사 을/를 · 이/가 · 도 · 만 · 남는 사실이 있으면 빼지 않음 · 자리 낱말만 바꿈", async () => {
    const FACT = "신고 전에 위생교육을 먼저 받으세요.";
    const COMPARE_BEFORE: TalkHistoryTurn[] = [{ role: "user", text: "공유오피스 가격 알려 줘" }, { role: "assistant", text: "강남역 근처 가격이에요.\n(비교 카드: 강남역 공유오피스 가격 — A오피스 월 30만 원 · B오피스 월 35만 원)" }];
    const cases: Array<[string, TalkHistoryTurn[], Step[], string, string]> = [
      // 3 후보가 모두 아래(이 차례 서류 + 신청, 기록 없음) — 자리가 정해진다: '위'를 '아래'로
      ["이 차례 서류 + 신청 · 모두 아래", [], [checklist(), call("fake_apply")], "위에 띄운 카드를 눌러 주세요.", "아래에 띄운 카드를 눌러 주세요."],
      // 4 후보가 갈림(이 차례 신청 아래 · 기록 비교 위) — 그대로
      ["이 차례 신청 + 앞 비교 · 갈림", COMPARE_BEFORE, [call("fake_apply")], "업체는 위에 띄운 카드에서 고르세요.", "업체는 위에 띄운 카드에서 고르세요."],
      // 4 예외 — 갈렸어도 이 차례가 담았다는 끝말 · 옛것 새것 가르는 말 없음: 이 차례 카드로 본다
      ["이 차례 서류 + 앞 비교 · 담았다는 끝말", COMPARE_BEFORE, [checklist()], `위에 띄운 카드에 정리해 두었어요. ${FACT}`, FACT],
      // (a) 주제 조사 을/를 · 이/가 · 도 · 만(이 차례 서류 카드 1장, 기록 없음)
      ["을/를 · 띄웠어요", [], [checklist()], `서류를 위에 띄웠어요. ${FACT}`, FACT],
      ["을/를 · 정리했어요", [], [checklist()], `서류를 위에 정리했어요. ${FACT}`, FACT],
      ["서류 목록을 · 담았어요", [], [checklist()], `서류 목록을 위에 담았어요. ${FACT}`, FACT],
      ["은/는 · 위에 있어요", [], [checklist()], "서류는 위에 있어요. 5개예요.", "5개예요."],
      ["이/가 · 위에 정리돼 있어요", [], [checklist()], `서류가 위에 정리돼 있어요. ${FACT}`, FACT],
      ["이/가 · 남는 사실 5개", [], [checklist()], `서류 5개가 위에 정리돼 있어요. ${FACT}`, `서류 5개가 아래에 정리돼 있어요. ${FACT}`],
      ["도 · 만", [], [checklist()], `서류도 위에 정리해 두었어요. 서류만 위에 띄웠어요. ${FACT}`, FACT],
      // (b) 남는 사실(숫자 · 다른 명사)이 있으면 빼지 않고 자리 말만
      ["남는 사실 — 서류 5개", [], [checklist()], "위에 띄운 카드에 서류 5개를 정리했어요.", "아래에 띄운 카드에 서류 5개를 정리했어요."],
      // (c) 자리 낱말만 바꾼다 — 공간 말은 같은 조사의 아래 말, 때 말(앞에서 · 앞서 · 아까 + 옆의 이미)은 '아래에'
      ["방금 위에 띄운 카드예요", [], [checklist()], "방금 위에 띄운 카드예요.", "방금 아래에 띄운 카드예요."],
      ["앞에서 이미 띄운 카드예요", [], [checklist()], "앞에서 이미 띄운 카드예요.", "아래에 띄운 카드예요."],
      ["아까 보여 드린 카드에서", [], [checklist()], "아까 보여 드린 카드에서 '있어요'를 눌러 주세요.", "아래에 보여 드린 카드에서 '있어요'를 눌러 주세요."],
      ["위의 카드 · 위쪽 카드", [], [checklist()], "위의 카드에서 '있어요'를 누르고, 위쪽 카드는 접어 두세요.", "아래의 카드에서 '있어요'를 누르고, 아래쪽 카드는 접어 두세요."],
      // 2 후보가 없으면 뺀다(이 차례 · 기록 어디에도 서류 카드 없음)
      ["후보 없음 · 위에 띄운 서류 카드", [], [], `${FACT} 앞에서 띄운 서류 카드를 열어 보세요.`, FACT],
    ];
    const wrong: string[] = [];
    for (const [label, history, steps, said, want] of cases) {
      const got = await turn([...steps, { text: said }], { message: "알려 줘", history });
      if (got.text !== want) wrong.push(`${label}: ${said} → ${JSON.stringify(got.text)}`);
    }
    assert.deepEqual(wrong, [], `${wrong.length}/${cases.length}가지 어긋남 — ${wrong.join(" / ")}`);
  });

  await rule("18 조건 · 나중 말이 붙은 약속은 지금 있는 카드에 대한 말이 아니다 — 자리 말이 있어도 그대로(이미 담았다는 끝말이 걸린 문장만 판정) · 기록이 상한만큼 차서 잘렸을 수 있으면 위쪽 후보 '없음'은 모름 — 그대로", async () => {
    const { TALK_LIMITS } = await import("../lib/talk/config");
    /** 기록 창이 꽉 찬 대화(카드 줄 없음) — 더 오래된 카드는 잘렸을 수 있다 */
    const chat = (turns: number): TalkHistoryTurn[] => Array.from({ length: turns }, (_, at) => (at % 2 ? { role: "assistant", text: `네, 알려 드릴게요 ${at}.` } : { role: "user", text: `궁금한 게 있어요 ${at}` }));
    const FULL = chat(TALK_LIMITS.historyTurns), SHORT = chat(TALK_LIMITS.historyTurns - 2);
    const cases: Array<[string, TalkHistoryTurn[], Step[], string, string]> = [
      // ① 조건 · 나중 말이 붙은 약속(카드 없는 차례 · 기록 없음) — 지금 있는 카드에 대한 말이 아니다: 그대로
      ["조건 약속 · 아래에 카드로 정리해 드릴게요", [], [], "지역을 알려 주시면 아래에 카드로 정리해 드릴게요.", "지역을 알려 주시면 아래에 카드로 정리해 드릴게요."],
      ["조건 약속 · 원하시면 아래 카드에", [], [], "원하시면 아래 카드에 정리해 드릴게요.", "원하시면 아래 카드에 정리해 드릴게요."],
      ["조건 약속 · 아래에 카드를 띄울게요", [], [], "확인해 주시면 아래에 카드를 띄울게요.", "확인해 주시면 아래에 카드를 띄울게요."],
      ["조건 약속 · 서류 카드 + 다음 문장", [], [], "서류가 필요하시면 아래에 서류 카드를 띄워 드릴게요. 말씀해 주세요.", "서류가 필요하시면 아래에 서류 카드를 띄워 드릴게요. 말씀해 주세요."],
      // 조건이 붙어도 이미 담았다는 끝말(정리해 두었으니)은 지금 있는 카드에 대한 말 — 판정(이 차례 서류 카드는 글 아래)
      ["조건 + 이미 담았다는 끝말", [], [checklist()], "서류는 위에 띄운 카드에 정리해 두었으니, 이미 가진 서류가 있으면 '있어요'를 눌러 주세요.", "서류는 아래에 띄운 카드에 정리해 두었으니, 이미 가진 서류가 있으면 '있어요'를 눌러 주세요."],
      // ② 기록이 상한만큼 찼다(잘렸을 수 있음) — 위쪽 후보 '없음'은 모름: 그대로
      ["기록 꽉 참 · 앞에서 띄운 서류 카드", FULL, [], "앞에서 띄운 서류 카드를 열어 보세요.", "앞에서 띄운 서류 카드를 열어 보세요."],
      ["기록 꽉 참 · 아래 서류 카드", FULL, [], "아래 서류 카드에서 '있어요'를 눌러 주세요.", "아래 서류 카드에서 '있어요'를 눌러 주세요."],
      ["기록 꽉 참 · 이 차례 서류 + 위에 띄운 카드", FULL, [checklist()], "위에 띄운 카드를 눌러 주세요.", "위에 띄운 카드를 눌러 주세요."],
      // 꽉 찼어도 이 차례가 담았다는 끝말이면 이 차례 카드(운영 사례와 같은 예외)
      ["기록 꽉 참 · 담았다는 끝말", FULL, [checklist()], "서류는 위에 띄운 카드에 정리해 두었어요. 5개예요.", "5개예요."],
      // 상한보다 짧은 기록 — 잘리지 않았다: 후보가 없으면 뺀다
      ["기록 덜 참 · 앞에서 띄운 서류 카드", SHORT, [], "신고 전에 위생교육을 먼저 받으세요. 앞에서 띄운 서류 카드를 열어 보세요.", "신고 전에 위생교육을 먼저 받으세요."],
    ];
    const wrong: string[] = [];
    for (const [label, history, steps, said, want] of cases) {
      const got = await turn([...steps, { text: said }], { message: "알려 줘", history });
      if (got.text !== want) wrong.push(`${label}: ${said} → ${JSON.stringify(got.text)}`);
    }
    assert.deepEqual(wrong, [], `${wrong.length}/${cases.length}가지 어긋남 — ${wrong.join(" / ")}`);
    const guard = readFileSync(new URL("../lib/talk/card-said-where.ts", import.meta.url), "utf8");
    assert.match(guard, /TALK_LIMITS\.historyTurns/, "기록 상한은 엔진이 쓰는 값(lib/talk/config.ts TALK_LIMITS.historyTurns)에서 읽는다 — 숫자를 새로 적지 않는다");
  });

  await rule("19 기록 한 차례 글 자르기는 카드 줄을 남기고 본문 가운데를 줄인다 — 서비스 · 엔진 · 모델이 같은 기록을 보고, 긴 답 끝의 카드 줄이 남아 '앞에서 띄운 카드' · '승인 카드는 위에 떠 있어요'가 그대로 · 그래도 카드 줄을 잃었을 수 있는 차례가 있으면 위쪽 '없음'은 모름", async () => {
    const { TALK_LIMITS } = await import("../lib/talk/config");
    const { parseTalkRequest } = await import("../lib/talk/service");
    const { talkMessages } = await import("../lib/talk/engine");
    const LONG = "카페 창업 이야기를 길게 이어서 드렸어요. ".repeat(Math.ceil(TALK_LIMITS.historyText / 20) + 20);
    assert.ok(LONG.length > TALK_LIMITS.historyText, "본문이 한 차례 글 상한보다 길다");
    const LINES: Record<string, string> = {
      documents: OLD_DOCS[1]!.text.split("\n")[1]!,
      approval: "(승인 카드: 홈택스 신고 제출 — 이대로 제출할까요? → 손님 답: 제출)",
      compare: "(비교 카드: 강남역 공유오피스 가격 — A오피스 월 30만 원 · B오피스 월 35만 원)",
    };
    const parsed = (line: string) => parseTalkRequest({ message: "알려 줘", history: [{ role: "user", text: "길게 알려 줘" }, { role: "assistant", text: `${LONG}\n${line}` }] });
    const lost: string[] = [];
    for (const [kind, line] of Object.entries(LINES)) {
      const request = parsed(line);
      const text = request?.history[1]?.text ?? "";
      if (text.length > TALK_LIMITS.historyText) lost.push(`${kind}: 길이 ${text.length}`);
      if (!text.includes(line)) lost.push(`${kind}: 서비스가 카드 줄을 잘랐다`);
      if (!text.startsWith(LONG.slice(0, 20))) lost.push(`${kind}: 본문 앞이 사라졌다`);
      const seen = talkMessages({ message: "알려 줘", history: request?.history ?? [], state: "" }).map((message) => JSON.stringify(message.content)).join("\n");
      if (!seen.includes(line.slice(0, 12))) lost.push(`${kind}: 모델이 카드 줄을 못 본다`);
    }
    assert.deepEqual(lost, [], "긴 답 끝의 카드 줄");
    const wrong: string[] = [];
    const cases: Array<[string, TalkHistoryTurn[], string]> = [
      ["긴 답 + 서류 카드 줄 · 앞에서 띄운 카드", parsed(LINES.documents!)!.history, "앞에서 띄운 카드를 눌러 주세요."],
      ["긴 답 + 승인 카드 줄 · 승인 카드는 위에 떠 있어요", parsed(LINES.approval!)!.history, "승인 카드는 위에 떠 있어요."],
      // 그래도 카드 줄을 잃었을 수 있는 차례(상한에서 그냥 잘린 글 — 표시 없음)가 있으면 위쪽 '없음'은 모름: 그대로
      ["상한에서 잘린 차례 · 앞에서 띄운 카드", [{ role: "user", text: "길게 알려 줘" }, { role: "assistant", text: LONG.slice(0, TALK_LIMITS.historyText) }], "앞에서 띄운 카드를 눌러 주세요."],
    ];
    for (const [label, history, said] of cases) {
      const got = await turn([{ text: said }], { message: "알려 줘", history });
      if (got.text !== said) wrong.push(`${label}: ${said} → ${JSON.stringify(got.text)}`);
    }
    assert.deepEqual(wrong, [], `${wrong.length}/${cases.length}가지 어긋남 — ${wrong.join(" / ")}`);
    // 숫자는 한 곳(lib/talk/config.ts TALK_LIMITS.historyText) — 서비스 · 엔진은 그냥 자르지 않고 카드 줄을 남기는 자르기를 쓴다
    for (const file of ["../lib/talk/service.ts", "../lib/talk/engine.ts"]) {
      const code = readFileSync(new URL(file, import.meta.url), "utf8");
      assert.doesNotMatch(code, /\.slice\(0,\s*TALK_LIMITS\.historyText\)/, `${file}: 기록 글을 앞에서부터 잘라 카드 줄을 잃는다`);
      assert.match(code, /clipHistoryText\(/, `${file}: 카드 줄을 남기는 자르기(clipHistoryText)를 쓰지 않는다`);
    }
  });

  await rule("20 카드 이름은 더 긴 이름이 먼저 — 기록 줄 머리의 카드 이름(서명 링크 카드 · 연결 안내 카드 · 화면 넘겨받기 카드 …)은 그 머리의 종류로 읽힌다 · 서명 카드를 낸 차례의 '서명 링크 카드를 띄웠어요 · 띄울게요'는 그대로", async () => {
    const { kindsSaid } = await import("../lib/talk/card-said-where") as unknown as { kindsSaid: (sentence: string) => Set<string> | null };
    const table = JSON.parse(readFileSync(new URL("../data/talk/card-said-where.json", import.meta.url), "utf8")) as { history: { heads: Array<[string, string]> } };
    const misread: string[] = [];
    for (const [mark, kind] of table.history.heads) {
      const name = mark.replace(/^\(/, "").replace(/:$/, "").trim();
      if (!name.endsWith("카드")) continue;
      const read = kindsSaid(`${name}를 띄웠어요.`);
      if (!read || read.size !== 1 || !read.has(kind)) misread.push(`${name} → ${read ? [...read].join(",") : "(못 읽음)"} (기대 ${kind})`);
    }
    assert.deepEqual(misread, [], "기록 줄 머리의 카드 이름이 다른 종류로 읽힌다");
    const samples = JSON.parse(readFileSync(new URL("../lib/talk/card-fixture-samples.json", import.meta.url), "utf8")) as { sign: TalkCard };
    const signTool: TalkTool = {
      name: "fake_sign", status: "ready", activity: STATUS_WORDS.command, when: "test", description: "test", input_schema: { type: "object", properties: {} },
      async run(context, _input, callId) { context.emit({ type: "card", card: { ...samples.sign, id: callId } as TalkCard }); return { shown: true }; },
    };
    // 카드 자리 규칙 — 서명 카드가 이 차례에 있으면 '서명 링크 카드를 띄웠어요 · 띄울게요'는 맞는 말(링크 종류로 읽어 빼지 않는다)
    const { cardSaidWhere } = await import("../lib/talk/card-said-where");
    for (const said of ["서명 링크 카드를 띄웠어요. 김가나님이 서명하면 알려 드릴게요.", "서명 링크 카드를 띄울게요."]) {
      assert.equal(cardSaidWhere(said, { cards: [samples.sign] }), said, `카드 자리 규칙 — ${said}`);
    }
    // 엔진까지 — '띄웠어요'(이미 한 일)는 카드를 띄웠다는 되풀이 문장 규칙(data/talk/customer-words.json cardNarration)이 따로 뺀다: 이 칸은 약속 문장으로 본다
    const wrong: string[] = [];
    for (const said of ["서명 링크 카드를 띄울게요. 김가나님이 서명하면 알려 드릴게요."]) {
      const events: TalkEvent[] = [];
      let at = 0;
      const steps: Step[] = [call("fake_sign"), { text: said }];
      const context = { ownerHash: "rule-card-said-where", planId: null, said: ["서명 받아 줘"], history: [], store: { async loadPlan() { return null; }, async save() { return {}; } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => NOW, emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
      const model: TalkModel = async (request) => { const step = steps[at++] ?? {}; if (step.text) request.onText(step.text); return result(step); };
      await runTalkTurn({ message: "서명 받아 줘", history: [], state: "[상태]" }, { model, system: "s", tools: [...TALK_TOOLS, signTool], context, maxSteps: 6 });
      const final = events.findLast((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant");
      assert.equal(events.filter((event) => event.type === "card").length, 1, "서명 카드가 이 차례에");
      if (final?.text !== said) wrong.push(`${said} → ${JSON.stringify(final?.text)}`);
    }
    assert.deepEqual(wrong, [], `서명 카드를 낸 차례 — ${wrong.join(" / ")}`);
  });

  await rule("21 화면 카드가 아닌 카드 이름(명함 · 포인트 · 멤버십 · 적립 · 쿠폰 · 교통 · 기프트 카드 · 카드뉴스) — 카드 없는 차례의 '명함 카드에 연락처를 담았어요'는 그대로 · 카드 자리 표 notCard 와 계획서 표 otherCard 둘 다 · 두 표가 어긋나지 않게", async () => {
    const PHRASES = ["명함 카드", "포인트 카드", "멤버십 카드", "적립 카드", "쿠폰 카드", "교통카드", "기프트 카드", "카드뉴스"];
    const wrong: string[] = [];
    for (const phrase of PHRASES) {
      const said = `${phrase}에 연락처를 담았어요.`;
      const got = await turn([{ text: said }], { message: "알려 줘" });
      if (got.text !== said) wrong.push(`${said} → ${JSON.stringify(got.text)}`);
    }
    assert.deepEqual(wrong, [], `카드 없는 차례 — ${wrong.join(" / ")}`);
    const notCard = new RegExp((JSON.parse(readFileSync(new URL("../data/talk/card-said-where.json", import.meta.url), "utf8")) as { notCard: string }).notCard);
    const otherCardSource = (JSON.parse(readFileSync(new URL("../data/talk/plan-card.json", import.meta.url), "utf8")) as { otherCard: string }).otherCard;
    const otherCard = new RegExp(otherCardSource);
    const missing = PHRASES.flatMap((phrase) => [...(notCard.test(phrase) ? [] : [`notCard: ${phrase}`]), ...(otherCard.test(phrase) ? [] : [`otherCard: ${phrase}`])]);
    assert.deepEqual(missing, [], "화면 카드가 아닌 카드 이름이 표에 없다");
    // 두 표가 어긋나지 않게 — 카드 자리 표의 '화면 카드가 아닌 카드 이름' 묶음은 모두 계획서 표에도
    const group = (JSON.parse(readFileSync(new URL("../data/talk/card-said-where.json", import.meta.url), "utf8")) as { notCard: string }).notCard.match(/^\(\?:([^)]*)\)\\s\*카드/)?.[1] ?? "";
    assert.ok(group.includes("명함"), "카드 자리 표 notCard 첫 묶음(화면 카드가 아닌 카드 이름)을 읽지 못했다");
    const drift = group.split("|").filter((word) => !otherCard.test(`${word} 카드`));
    assert.deepEqual(drift, [], "계획서 표 otherCard 에 빠진 이름");
  });

  await rule("22 목록 항목 안의 카드 자리 문장도 같은 판정 — 꼴(한 줄에 붙은 번호 · 줄마다 번호 · 글머리표 · 하위 항목) × 항목 × 자리(목록 앞 글 · 머리 · 가운데 · 끝) × 카드(없음 · 이 차례 글 아래): 그 문장만 빠지고(곁말이라 항목의 머리여도 — 서류 이름은 남는다) 나머지는 그 문장이 없던 답과 같다", async () => {
    // 2026-12-20 PR #961 독립 대조 4차: 한 줄에 붙은 번호 항목을 먼저 제 줄로 옮기자(다른 거름이 항목을 한 덩어리로 보게) 카드 자리 거름이 목록 줄을 통째로 건너뛰어
    //   '1. 영업신고증이에요. 위에 이미 띄운 카드에서 눌러 주세요.'가 그대로 나갔다(main 은 그 문장을 뺐다 · 줄마다 번호 · 글머리표 목록은 main 도 건너뛰던 틈)
    const ITEMS = [["영업신고증이 필요해요.", "원본으로 내요."], ["위생교육 이수증이 필요해요.", "6시간 교육이에요."], ["사업자등록증이 필요해요.", "사본도 돼요."]];
    const INTRO = "서류는 이래요.";
    const STATES: Array<[string, string, (text: string) => Step[]]> = [
      ["카드 없음", "위에 이미 띄운 카드에서 눌러 주세요.", (text) => [{ text }]],
      ["이 차례 서류 카드(글 아래)", "카드는 위에 있어요.", (text) => [{ text, ...checklist() }]],
    ];
    type Form = "inline" | "lines" | "bullets" | "nested";
    const build = (form: Form, intro: string[], items: string[][]): string => {
      const head = intro.join(" ");
      if (form === "inline") return [head, ...items.map((item, index) => `${index + 1}. ${item.join(" ")}`)].join(" ");
      if (form === "bullets") return [head, ...items.map((item) => `- ${item.join(" ")}`)].join("\n");
      if (form === "lines") return [head, ...items.map((item, index) => `${index + 1}. ${item.join(" ")}`)].join("\n");
      return [head, ...items.map((item, index) => [`${index + 1}. ${item[0]}`, ...(item.length > 1 ? [`   - ${item.slice(1).join(" ")}`] : [])].join("\n"))].join("\n");
    };
    const wrong: string[] = [];
    let checked = 0;
    for (const [state, said, steps] of STATES) for (const form of ["inline", "lines", "bullets", "nested"] as Form[]) {
      const cases: Array<[string, string, string]> = [[`목록 앞 글`, build(form, [INTRO, said], ITEMS), build(form, [INTRO], ITEMS)]];
      ITEMS.forEach((_, at) => [0, 1, 2].forEach((spot) => {
        const withSaid = ITEMS.map((item, index) => (index === at ? [...item.slice(0, spot), said, ...item.slice(spot)] : item));
        // 카드 자리 말은 곁말 — 머리(0) · 하위 항목의 머리(nested 1)여도 그 문장만 빠진다(2026-12-20 PR #961 대조 5차: 머리면 항목째 빼서 서류 셋 중 둘이 사라졌다 · lib/talk/sentences.ts DROP_ASIDE)
        //   하위 항목 꼴에서 곁말이 윗 항목의 머리 전부면(nested 0) 바로 아래 하위 항목이 그 자리를 잇는다 — '1. <곁말>\n   - 영업신고증 … 원본 …' → '1. 영업신고증 … 원본 …'
        const expected = form === "nested" && spot === 0 ? ITEMS.map((item, index) => (index === at ? [item.join(" ")] : item)) : ITEMS;
        cases.push([`${at + 1}번 항목 ${["머리", "가운데", "끝"][spot]}`, build(form, [INTRO], withSaid), build(form, [INTRO], expected)]);
      }));
      for (const [where, input, expectedInput] of cases) {
        const got = await turn(steps(input)), want = await turn(steps(expectedInput));
        checked++;
        if (got.text.includes(said) || got.text !== want.text) wrong.push(`${state} · ${form} · ${where}: ${JSON.stringify(got.text)} ≠ ${JSON.stringify(want.text)}`);
      }
    }
    assert.ok(checked >= 80, `칸 ${checked}`);
    assert.deepEqual(wrong, [], `${wrong.length}/${checked} — ${wrong.slice(0, 3).join(" / ")}`);
  });

  console.log(`\n${cells - failures.length}/${cells} cells passed`);
  if (failures.length) { console.log(`FAILED: ${failures.join(" | ")}`); process.exit(1); }
  console.log("rule-card-said-where: all cells passed");
}
void main();
