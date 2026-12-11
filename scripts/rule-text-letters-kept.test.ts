import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: AI 가 쓴 글이 손님 화면에 닿기까지 어떤 변환도 낱말 속 글자를 바꾸거나 지우지 않는다.
 * 2026-12-11 손님 대화 점검 26차 A: "주말에 볼 만한 영화 추천해 주세요"의 답 줄 "- 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바츠: 2위예요." —
 *   앞 차례들에서는 같은 제목이 "… 나의 요괴 바캉스"였다. 우리 코드가 글자를 바꿨는지 먼저 본다.
 *   길: AI 글 → 엔진 확정 답(lib/talk/engine.ts close — openingText · customerText · dropUnaskedSelfConduct · dropSavedBusinessTie · preOpeningTail · businessLineTail · signPromiseKept)
 *       → 말풍선(lib/talk/stream-events.ts talkBubbles — plainText · customerText · uniqueBlocks) → 굵게(lib/talk/reply-style.ts boldOnce)
 *       → 줄바꿈 묶음(lib/talk/line-breaks.ts lineBreakRuns — 말풍선 상한 · 카드 상한, components/bound-text.tsx 가 그대로 그린다)
 * 칸(실제 AI 0):
 *   1) 이 줄 그대로 + 목록 줄(':' · '!' · 숫자가 든 제목) — 끝까지 지나도 글자가 그대로(묶음 글자 U+2060 · 줄이 안 바뀌는 빈칸 U+00A0 만 빼면 원래 글)
 *   2) 줄바꿈 묶음 시험(scripts/rule-line-break-binding.test.ts)의 점검 글 전부 — 같은 길에서 글자가 그대로
 *   3) 거르기가 일부러 빼는 문장(내부 자료 이름 '확인된 표')이 섞여도 — 빠지는 것은 문장 통째뿐, 남은 문장은 글자가 그대로
 *   4) 묶음 조각을 이어 붙이면 그 말풍선 글 그대로(빈칸 · 줄바꿈까지) — 말풍선 상한 · 카드 상한 모두
 * 이름 붙은 예외는 하나뿐(EXCEPTIONS — 2026-12-11 점검 30차 22): 이름에 ': '가 든 목록 줄의 구분 쌍점 하나는 줄바꿈으로 바뀐다(lib/talk/list-items.ts listTitleSeparator).
 *   견줄 때는 원래 글에서 그 쌍점 하나만 뺀 글과 견준다 — 이름 속 쌍점 · 다른 부호 · 글자는 그대로 견준다. 1-2 번이 예외가 그 쌍점 하나만 덮는지(다른 바뀜은 잡히는지) 본다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const done = (): ToolTurnResult => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null });
const WJ = "⁠", NBSP = " ";
/** 글자만 — 빈칸 · 줄바꿈 · 묶음 글자를 빼고 U+00A0 도 빈칸으로 본다 */
const letters = (text: string) => text.split(WJ).join("").replace(/ /g, " ").replace(/\s+/g, "");
/** 문장 조각 — 마침표 · 물음표 · 느낌표 뒤 빈칸 또는 줄바꿈에서 */
const pieces = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map(plainLetters).filter(Boolean);
/** 글자와 숫자만(괄호 · 문장 부호를 문장으로 바꾸는 표의 고침은 낱말 속 글자를 바꾸지 않는다) */
const plainLetters = (text: string) => letters(text).replace(/[^\p{L}\p{N}]/gu, "");

/** 목록 줄('N. ' · 'N) ' · '- ' · '• ')이고 ': '가 둘 이상이면 마지막 ': '가 이름과 설명을 가르는 쌍점 */
const LIST_LINE = /^[ \t]*(?:\d{1,2}[.)]|[-•])[ \t]/;
/**
 * 이름 붙은 예외 — 원래 글에서 바뀌어도 되는 부호. 하나뿐이고, 더하지 않는다(시험 1-2 가 수를 본다).
 *   apply: 원래 글 → 견줄 글(바뀌는 그 글자만 빈칸으로). 줄 안 번호 항목은 먼저 제 줄로(빈칸 · 줄바꿈만 바꾸는 numberedItemsOnOwnLines — 손님 글 길과 같은 차례)
 */
type Exception = { name: string; where: string; apply(text: string, own: (text: string) => string): string };
const EXCEPTIONS: readonly Exception[] = [{
  name: "목록 줄에서 이름과 설명을 가르는 쌍점 하나는 줄바꿈으로 바뀐다 — 이름 속 쌍점은 그대로",
  where: "lib/talk/list-items.ts listTitleSeparator",
  apply: (text, own) => own(text).split("\n").map((line) => {
    if (!LIST_LINE.test(line) || line.split(": ").length < 3) return line;
    const at = line.lastIndexOf(": ");
    return `${line.slice(0, at)} ${line.slice(at + 2)}`;
  }).join("\n"),
}];

const MOVIE = "주말에 볼 만한 영화 추천해 주세요";
const ROUND26 = "- 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스: 2위예요.";
const TITLES = [
  ROUND26,
  "이번 주 박스오피스 순위예요.\n\n- 주토피아 2: 1위예요.\n" + ROUND26 + " 가족이 함께 보기 좋아요.\n- 아바타: 불과 재: 3위예요.",
  "1. 극장판 짱구는 못말려: 기기괴괴! 나의 요괴 바캉스 — 12세 이상, 105분이에요.",
  "- <어벤져스: 둠스데이>: 2026년 12월 18일 개봉이에요.\n- ‘위키드: 포 굿’: 3위예요.\n- \"미션 임파서블 8\": 4위예요!",
  "- 극장판 귀멸의 칼날: 무한성편 1장: 누적 관객 560만 명이에요.\n- 국보: 7위예요.",
  "오늘 저녁엔 '나의 요괴 바캉스'를 추천해요. 짱구와 가족이 요괴 마을로 여행을 가는 이야기예요!",
];

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { talkBubbles } = await import("../lib/talk/stream-events");
  const { boldOnce } = await import("../lib/talk/reply-style");
  const { lineBreakRuns, BUBBLE_MAX_EM, NOWRAP_MAX_EM } = await import("../lib/talk/line-breaks");
  const { numberedItemsOnOwnLines } = await import("../lib/talk/list-items");
  /** 견줄 글 — 원래 글에 이름 붙은 예외만 건 글(그 밖의 글자 · 부호는 원래 그대로) */
  const expected = (text: string) => EXCEPTIONS.reduce((all, exception) => exception.apply(all, numberedItemsOnOwnLines), text);

  /** 엔진 확정 답 — 가짜 AI 가 글을 그대로 낸다 */
  const close = async (text: string, message = MOVIE) => {
    const events: TalkEvent[] = [];
    const context = { ownerHash: "rule-letters", planId: null, said: [message], store: { async loadPlan() { return null; }, async save() { throw new Error("no"); } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-11T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
    const model: TalkModel = async (request) => { request.onText(text); return done(); };
    await runTalkTurn({ message, history: [], state: "[지금 상태 — 서버가 붙인 자료]" }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 2 });
    const last = [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant");
    return { text: last?.text ?? "", parts: last?.parts };
  };
  /** 화면에 그려지는 글 — 말풍선마다 굵게 조각 → 줄바꿈 묶음 조각을 이어 붙인 글(묶음 글자 · U+00A0 은 그대로 둔다) */
  const screen = (text: string, parts: number[] | undefined, max: number) =>
    talkBubbles(text, parts, { keepBold: true }).map((bubble) => boldOnce(bubble).map((piece) => lineBreakRuns(piece.text, max).map((run) => run.text).join("")).join("")).join("\n\n");
  /** 끝까지 — 확정 답 · 말풍선 상한 화면 · 카드 상한 화면 */
  const whole = async (text: string, message = MOVIE) => {
    const final = await close(text, message);
    return { final: final.text, bubble: screen(final.text, final.parts, BUBBLE_MAX_EM), card: screen(final.text, final.parts, NOWRAP_MAX_EM) };
  };

  await rule("1) 26차 줄 · 목록 줄(':' · '!' · 숫자 든 제목) — 끝까지 지나도 글자가 그대로", async () => {
    for (const text of TITLES) {
      const out = await whole(text);
      for (const [where, got] of Object.entries(out)) assert.equal(letters(got), letters(expected(text)), `${where}: ${JSON.stringify(got)}`);
      assert.ok(letters(out.bubble).includes(letters("나의 요괴 바캉스")) || !text.includes("바캉스"), "제목이 그대로");
    }
  });

  await rule("1-2) 이름 붙은 예외는 하나 — 목록 줄의 구분 쌍점 하나만 덮고, 다른 바뀜(이름 글자 · 이름 속 쌍점 · 다른 부호 · 목록 아닌 줄의 쌍점 · 남은 구분 쌍점)은 그대로 잡힌다", async () => {
    assert.equal(EXCEPTIONS.length, 1, "예외는 하나뿐");
    assert.equal(EXCEPTIONS[0]!.name, "목록 줄에서 이름과 설명을 가르는 쌍점 하나는 줄바꿈으로 바뀐다 — 이름 속 쌍점은 그대로");
    // 예외가 빼는 것은 구분 쌍점 줄마다 하나 — 다른 글자 · 부호 수는 같다
    for (const text of TITLES) {
      const lines = numberedItemsOnOwnLines(text).split("\n"), separated = lines.filter((line) => LIST_LINE.test(line) && line.split(": ").length >= 3).length;
      assert.equal(letters(text).length - letters(expected(text)).length, separated, text);
      assert.equal(letters(expected(text)).replace(/:/g, ""), letters(text).replace(/:/g, ""), "쌍점 말고는 같은 글자");
    }
    // 끝까지 지난 글이 예외 말고 무엇이든 바꾸면 잡힌다
    const out = (await whole(ROUND26)).bubble;
    assert.equal(letters(out), letters(expected(ROUND26)));
    const wrong: Array<[string, string]> = [
      ["이름 글자", out.replace("바캉스", "바츠")],
      ["이름 속 쌍점", out.replace("못말려:", "못말려")],
      ["다른 부호", out.replace("기기괴괴!", "기기괴괴.")],
      ["남은 구분 쌍점(29차 꼴)", out.replace("바캉스\n", "바캉스:\n")],
      ["설명의 마침표", out.replace("2위예요.", "2위예요")],
    ];
    for (const [label, changed] of wrong) {
      assert.notEqual(changed, out, `${label}: 바꾼 글이 같다`);
      assert.notEqual(letters(changed), letters(expected(ROUND26)), `${label}: 예외가 덮었다`);
    }
    // 목록이 아닌 줄 · ': '가 하나뿐인 목록 줄의 쌍점은 예외가 아니다
    for (const text of ["주의할 점: 예산이: 다 나가면 마감해요.", "1. 일반경영안정자금: 한도 7천만 원이에요."]) assert.equal(expected(text), text);
  });

  // 줄바꿈 묶음 시험의 점검 글 — 그 파일의 한글이 든 큰따옴표 글(8자 이상) 전부
  const binding = read("scripts/rule-line-break-binding.test.ts");
  // 표(data/talk/customer-words.json)가 일부러 덧붙이는 말 — 이름 뒤 괄호의 전화번호 앞 '전화'(phrasing.phone) · 영문 약어 뒤 쉬운 말(latin.glosses) · 파일 이름의 쉬운 말(latin.plain)
  //   두 쪽(원래 글 · 확정 답)에서 이 말을 모두 지우고 견준다 — 표에 없는 고침은 그대로 드러난다
  const words = JSON.parse(read("data/talk/customer-words.json")) as { latin: { glosses: Array<{ term: string; word: string }>; plain: Array<{ term: string; word: string }> } };
  const KNOWN = ["나전화", "전화", ...[...words.latin.glosses, ...words.latin.plain].flatMap((item) => [plainLetters(item.term), plainLetters(item.word), plainLetters(`${item.word}파일`)])].sort((a, b) => b.length - a.length);
  const known = (text: string) => KNOWN.reduce((all, word) => all.split(word).join(""), text);
  const unquote =(raw: string) => { try { return JSON.parse(`"${raw}"`) as string; } catch { return ""; } };
  const ROUND_LINES = [...new Set([...binding.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].map((match) => unquote(match[1]!)).filter((text) => /[가-힣]/.test(text) && [...text].length >= 8))];

  await rule("2) 줄바꿈 묶음 시험의 점검 글 전부 — 끝까지 지나도 글자가 그대로(거르기가 문장째 뺀 것만 빠진다)", async () => {
    assert.ok(ROUND_LINES.length >= 60, `점검 글 ${ROUND_LINES.length}개`);
    let same = 0;
    for (const text of ROUND_LINES) {
      const out = await whole(text);
      // 화면 둘은 확정 답과 글자가 같다(말풍선 · 굵게 · 묶음은 글자를 바꾸지 않는다)
      assert.equal(letters(out.bubble), letters(out.final), `말풍선: ${text}`);
      assert.equal(letters(out.card), letters(out.final), `카드 상한: ${text}`);
      // 확정 답은 원래 글의 문장 가운데 일부를 차례대로 이은 것(빠진 것은 문장 통째). 표가 정한 덧붙이는 말(전화번호 앞 '전화' · 영문 약어의 쉬운 말)만 원래 글에 없어도 된다
      const want = pieces(text).map(known).filter(Boolean);
      let rest = known(plainLetters(out.final));
      for (const piece of want) if (rest.startsWith(piece)) rest = rest.slice(piece.length);
      assert.equal(rest, "", `남은 글자가 원래 문장이 아니다: ${JSON.stringify(text)} → ${JSON.stringify(out.final)}`);
      if (letters(out.final) === letters(expected(text))) same++;
    }
    assert.ok(same >= ROUND_LINES.length * 0.9, `그대로인 글 ${same}/${ROUND_LINES.length}`);
  });

  await rule("3) 일부러 빼는 문장이 섞여도 — 빠지는 것은 문장 통째, 남은 문장은 글자가 그대로", async () => {
    const kept = ["이번 주 박스오피스 순위예요.", ROUND26];
    const text = `${kept[0]} 확인된 표 기준으로 골랐어요.\n\n${kept[1]}`;
    const out = await whole(text);
    assert.equal(letters(out.final), letters(expected(kept.join("\n"))), JSON.stringify(out.final));
    assert.equal(letters(out.bubble), letters(expected(kept.join("\n"))), JSON.stringify(out.bubble));
  });

  await rule("4) 묶음 조각을 이어 붙이면 말풍선 글 그대로(묶음 글자 · U+00A0 만 다르다) — 말풍선 · 카드 상한", () => {
    for (const text of [...TITLES, ...ROUND_LINES]) for (const max of [BUBBLE_MAX_EM, NOWRAP_MAX_EM]) {
      const joined = lineBreakRuns(text, max).map((run) => run.text).join("").split(WJ).join("").split(NBSP).join(" ");
      assert.equal(joined, text, `${max}: ${text}`);
    }
  });

  await rule("5) 코드는 글자를 바꾸지 않으니 — 사실 질문 지침이 찾은 이름(제목)을 글자 그대로 옮기라고 한다(대화 지침에 실린다)", async () => {
    const prompt = await import("../lib/talk/prompt") as typeof import("../lib/talk/prompt") & { EXACT_NAMES_RULE?: string };
    const exact = prompt.EXACT_NAMES_RULE ?? "";
    assert.match(exact, /exactly as the result spells it, letter for letter/);
    const facts = prompt.GENERAL_HANDLING.find((item) => item.id === "facts-search")?.text ?? "";
    assert.ok(facts.includes(exact), "사실 질문 지침(facts-search)에 실린다");
    assert.ok(prompt.talkSystemPrompt().includes(exact), "대화 지침에 실린다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-text-letters-kept: all rules passed");
}
void main();
