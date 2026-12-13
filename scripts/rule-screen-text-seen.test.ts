import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aiBubbles } from "../lib/talk/bubbles";
import { bindLineBreaks, BUBBLE_MAX_EM, lineBreakRuns, NOWRAP_MAX_EM } from "../lib/talk/line-breaks";
import { createFakePhone } from "../lib/phone/providers/fake";
import { groundedSummary, summaryText } from "../lib/phone/summary";
import { mergeTranscript } from "../lib/phone/transcript";
import type { PhoneScript } from "../lib/phone/script";

/*
 * 규칙: 화면 규칙이 말풍선 · 카드의 화면 글(innerText)을 문구와 견줄 때는 '보이는 글'로 되돌린 뒤 견준다.
 * 제품은 그릴 때만 줄바꿈 묶음 글자를 넣는다(lib/talk/line-breaks.ts — 낱말 잇기 U+2060 · 줄이 안 바뀌는 빈칸 U+00A0, 그리는 곳 components/bound-text.tsx).
 * 손님 눈에는 같은 글이라, 날 글로 견주는 화면 규칙은 맞는 화면을 틀렸다고 한다.
 * 2026-12-13 PR 검사 screen-rules(#891~#896 모든 실행): '예를 들면' → '예를⍽들면'(보관함 미니앱 답 모양) · '알아낸 것' → '알아낸⍽것'(전화 결과 말풍선)으로 그려져 두 규칙이 내내 빨갰다 — 제품은 맞았다.
 * 칸(실제 AI · 네트워크 0):
 *   1) seenText(scripts/ui-rules-seen-text.mjs)는 제품이 넣는 묶음 글자를 모두 되돌린다 — 말풍선 자리 · 카드 자리 · bindLineBreaks, 가짜 AI 대본의 답 · 전화 결과 · 묶음이 많은 글
 *   2) '주제 없는 만들기 부탁'의 답(가짜 AI 대본 — 미니앱 · 문서 · 그림, 화면처럼 말풍선으로 자르고 그린 글)은 보관함 화면 규칙의 답 모양(topicAskShapeOk)을 통과한다.
 *      모양이 틀린 답(말풍선 2개 · '예를 들면' 없음 · 번호 줄 없음)은 묶음 글자가 있든 없든 통과하지 못한다
 *   3) 가짜 전화 업체로 끝낸 통화의 결과 말풍선(summaryText, 화면처럼 그린 글)은 전화 화면 규칙(callResultSaysFound)을 통과한다 · 알아낸 것이 없는 결과는 통과하지 못한다
 */
let failed = 0;
const test = (name: string, run: () => void) => { try { run(); console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${String(error)}`); } };

/** 말풍선 하나의 화면 글 — components/bound-text.tsx boundText(글, "bubble")가 그리는 조각을 이어 붙인 것(innerText) */
const shownBubble = (text: string) => lineBreakRuns(text, BUBBLE_MAX_EM).map((run) => run.text).join("");
/** 카드 자리(NOWRAP_MAX_EM)의 화면 글 */
const shownCard = (text: string) => lineBreakRuns(text, NOWRAP_MAX_EM).map((run) => run.text).join("");

const fake = readFileSync(new URL("./synthetic-e2e/fake-anthropic.mjs", import.meta.url), "utf8");
const markOf = /const mark = "([^"]+)"/.exec(fake)?.[1] ?? "";
/** 가짜 AI 대본의 '주제 없는 만들기 부탁' 답 — 손님이 보는 꼬리표(mark)까지 */
const topicAsks = ["미니앱만들어줘", "문서만들어줘", "이미지만들어줘"].map((packed) => {
  const hit = new RegExp(`packed === "${packed}"\\) return \\{ text: \`([^\`]*)\`, calls: \\[\\] \\}`).exec(fake);
  assert.ok(hit, `가짜 AI 대본에 '${packed}' 답이 있다`);
  return { packed, text: hit[1]!.replace(/\\n/g, "\n").replace("${mark}", markOf) };
});

/** 가짜 전화 업체로 끝까지 간 통화 → 결과 말풍선 글(화면 규칙 ⑭ 장면과 같은 상대 · 질문) */
async function callResult(questions: string[]) {
  const { vendor } = createFakePhone({ scenario: "answered" });
  const script: PhoneScript = { firstMessage: "안녕하세요. 사장님을 대신해 전화드린 오늘창업 AI 비서예요.", purpose: "명함 가격 묻기", counterpart: "한빛인쇄", questions, rules: [], maxSeconds: 600, instructions: "" };
  const status = await vendor.status({ vendorCallId: "fake-call", script, startedAt: 0, now: 10 * 60 * 1000 });
  const lines = mergeTranscript([], status.transcript);
  return summaryText({ counterpart: "한빛인쇄", outcome: "answered", summary: groundedSummary(status.analysis, lines) });
}

const run = async () => {
  // 화면 규칙 스크립트(.mjs — 타입 선언 없음, 따로 돌리기 갈래가 맨 위 await 를 쓴다)는 ESM 으로 불러온다
  // @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다(ui-rules-folder.test.ts 와 같다)
  const { seenText } = await import("./ui-rules-seen-text.mjs");
  // @ts-expect-error 화면 규칙 스크립트(.mjs)
  const { topicAskShapeOk } = await import("./ui-rules-archive.mjs");
  // @ts-expect-error 화면 규칙 스크립트(.mjs)
  const { callResultSaysFound } = await import("./ui-rules-voice-phone.mjs");
  const phone = await callResult(["가격이 얼마인지", "언제 받을 수 있는지"]);
  const corpus = [
    ...topicAsks.map((item) => item.text),
    phone,
    "울산신용보증재단(052-289-2300)에서 상담을 받을 수 있어요.",
    "복합상표 총 226,400원(관납료 · 부가세 포함)이에요. 연 4.72%예요.",
    "7천만 원(5년, 거치 2년)이에요. 최고 24만 원 이상, 만 39세까지 / 세금계산서를 발행해요.",
    "기준으로는 '어벤져스: 엔드게임'처럼 이름을 적어 주세요. 할 수 있어요.",
  ];

  test("1) 보이는 글(seenText)은 제품이 넣는 묶음 글자를 모두 되돌린다", () => {
    for (const text of corpus) {
      for (const [place, shown] of [["말풍선", shownBubble], ["카드", shownCard], ["bindLineBreaks", bindLineBreaks]] as const) {
        const drawn = shown(text);
        assert.equal(seenText(drawn), text, `${place}: ${JSON.stringify(drawn)}`);
      }
    }
    assert.ok(corpus.some((text) => shownBubble(text) !== text), "묶음 글자가 실제로 들어간 글이 있다(빈 시험이 아니다)");
  });

  test("2) 주제 없는 만들기 부탁의 답(가짜 AI 대본, 화면처럼 그린 글)은 보관함 화면 규칙의 답 모양을 통과한다", () => {
    for (const { packed, text } of topicAsks) {
      const bubbles = aiBubbles(text).map(shownBubble);
      assert.ok(bubbles.some((bubble, at) => bubble !== aiBubbles(text)[at]), `${packed}: 화면 글에 묶음 글자가 든다(이 칸이 지키는 경우)`);
      assert.ok(topicAskShapeOk(bubbles), `${packed}: ${JSON.stringify(bubbles)}`);
    }
    const [intro, examples, ask] = aiBubbles(topicAsks[0]!.text).map(shownBubble);
    assert.ok(!topicAskShapeOk([intro, examples]), "말풍선 2개는 통과하지 못한다");
    assert.ok(!topicAskShapeOk([intro, examples!.replace(/^예를/, "이를테면"), ask]), "'예를 들면'이 없으면 통과하지 못한다");
    assert.ok(!topicAskShapeOk([intro, examples!.split("\n").filter((line) => !/^\d\./.test(line)).join("\n"), ask]), "번호 줄이 없으면 통과하지 못한다");
  });

  test("3) 끝난 통화의 결과 말풍선(화면처럼 그린 글)은 전화 화면 규칙을 통과하고, 알아낸 것이 없으면 통과하지 못한다", () => {
    const shown = aiBubbles(phone).map(shownBubble).join("\n\n");
    assert.notEqual(shown, aiBubbles(phone).join("\n\n"), "화면 글에 묶음 글자가 든다(이 칸이 지키는 경우)");
    assert.ok(callResultSaysFound(shown), JSON.stringify(shown));
    const none = summaryText({ counterpart: "한빛인쇄", outcome: "answered", summary: { found: [], promised: [], todo: [] } });
    assert.ok(!callResultSaysFound(aiBubbles(none).map(shownBubble).join("\n\n")), "정리하지 못한 통화는 통과하지 못한다");
    assert.ok(!callResultSaysFound(shownBubble(summaryText({ counterpart: "한빛인쇄", outcome: "busy", summary: null }))), "받지 않은 통화는 통과하지 못한다");
  });

  if (failed) { console.log(`\nrule-screen-text-seen: ${failed}개 실패`); process.exit(1); }
  console.log("\nrule-screen-text-seen: 화면 규칙은 보이는 글로 견준다 — 통과");
};
run().catch((error) => { console.log(String(error?.stack ?? error)); process.exit(1); });
