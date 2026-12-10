import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 사업과 상관없는 말에 답한 뒤 붙는 '사업으로 잇는 한 줄'은 한 문장 · 영문 없음 · 만들어 줄 것 목록 없음, 손님 글에는 'PDF' 같은 영문 파일 이름이 없다.
 * 2026-12-10 손님 대화 점검 12차 22: "주말에 볼 만한 영화 추천해 주세요"의 답 끝에
 *   "카페 운영에 도움이 필요하시면 가게 홍보용 메뉴판 이미지나 PDF를 바로 만들어 드릴 수 있어요." — 묻지도 않은 만들 것 목록 · 영문 'PDF'.
 *   까닭: 지침(lib/talk/prompt.ts GENERAL_STEER)이 '저장된 사업에 지금 해 줄 수 있는 일 하나를 말하라'고 해 AI 가 만들 것을 지어냈고, 쉬운 말 표에는 PDF 가 '그대로 두는 영문'이었다.
 * 칸(실제 AI 0):
 *   1) 쉬운 말 표(data/talk/customer-words.json latin.plain) — 표의 낱말 × 뒤 조사(을/를 · 이/가 · 은/는 · 와/과 · 로 · 나 · 예요 · 파일 · 괄호)마다 손님 글에 영문이 남지 않고 조사가 맞다 · 그대로 두는 영문(allowed)과 겹치지 않는다 · 파일 이름(.pdf)은 그대로
 *   2) 잇는 한 줄의 표(data/talk/business-line.json) — 저장된 사업이 있을 때 · 없을 때 모두 한 문장 · 영문 없음 · 만들 것(메뉴판 · 이미지 · 문서 · 홍보물 …) 없음 · 업종 낱말을 박지 않는다
 *   3) 지침 — 그 줄은 상태 덩어리가 준 문장을 글자 그대로(지침에 한국어 문장 없음) · 만들 것을 권하지 않는다 · /api/talk 이 상태에 그 줄을 싣는다
 *   4) 엔진의 확정 답 — 그 줄이 있으면 맨 끝 문단에 그 한 문장만(같은 문단 · 뒤의 다른 권유 문장은 빠진다) · 22 실제 글 · 사업 이야기 답(그 줄 없음)은 그대로
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const done = (): ToolTurnResult => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null });
/** 만들어 줄 것 — 잇는 한 줄에 있으면 안 되는 말 */
const DELIVERABLE = /메뉴판|이미지|그림|문서|파일|홍보물|전단|포스터|로고|계획서|홈페이지|만들어\s*드릴|만들어\s*드려|작성해\s*드릴|·|,/;
const sentences = (text: string) => text.trim().split(/(?<=[.!?。])\s+/).filter(Boolean);

async function main() {
  const words = await import("../lib/talk/customer-words");
  const table = JSON.parse(read("data/talk/customer-words.json")) as { latin: { allowed: string[]; plain?: Array<{ term: string; word: string }> } };
  const line = await import("../lib/talk/business-line").catch(() => null);
  const { GENERAL_STEER } = await import("../lib/talk/prompt");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");

  await rule("1) 쉬운 말 표 — 'PDF' 같은 영문 파일 이름은 손님 글에 남지 않고 조사가 맞다 · 그대로 두는 영문과 겹치지 않는다", () => {
    const plain = table.latin.plain ?? [];
    assert.ok(plain.some((item) => item.term === "PDF"), "표에 PDF 가 있다");
    const allowed = new Set(table.latin.allowed.map((word) => word.toLowerCase()));
    for (const { term, word } of plain) {
      assert.ok(!allowed.has(term.toLowerCase()), `${term}: 그대로 두는 영문(allowed)과 겹친다`);
      assert.ok(/^[가-힣 ]+$/.test(word), `${term} → ${word}: 쉬운 말은 한글`);
      const cells: Array<[string, string]> = [
        [`메뉴판 이미지나 ${term}를 바로 만들어 드릴 수 있어요.`, `메뉴판 이미지나 ${word}을 바로 만들어 드릴 수 있어요.`],
        [`${term}로 받아 보세요.`, `${word}로 받아 보세요.`],
        [`${term} 파일로 드릴게요.`, `${word}로 드릴게요.`],
        [`${term}파일을 열어 보세요.`, `${word}을 열어 보세요.`],
        [`${term}가 열리지 않으면 알려 주세요.`, `${word}이 열리지 않으면 알려 주세요.`],
        [`${term}는 인쇄하기 좋아요.`, `${word}은 인쇄하기 좋아요.`],
        [`워드와 ${term}와 엑셀이 있어요.`, `워드와 ${word}과 엑셀이 있어요.`],
        [`${term}나 워드로 드릴게요.`, `${word}이나 워드로 드릴게요.`],
        [`받는 것은 ${term}예요.`, `받는 것은 ${word}이에요.`],
        [`안내문(${term})을 만들었어요.`, `안내문(${word})을 만들었어요.`],
      ];
      for (const [input, want] of cells) {
        const got = words.customerText(input);
        assert.equal(got, want, input);
        assert.ok(!got.includes(term), `${term} 가 남았다: ${got}`);
      }
      // 파일 이름 · 주소 속 글자는 그대로
      assert.equal(words.customerText(`메뉴판.${term.toLowerCase()} 파일이에요.`), `메뉴판.${term.toLowerCase()} 파일이에요.`);
    }
  });

  await rule("2) 잇는 한 줄의 표 — 사업이 있을 때 · 없을 때 모두 한 문장 · 영문 없음 · 만들 것 없음 · 업종 낱말을 박지 않는다", () => {
    assert.ok(line, "lib/talk/business-line.ts");
    const data = JSON.parse(read("data/talk/business-line.json")) as Record<string, unknown>;
    for (const word of ["카페", "빵집", "도시락", "네일", "메뉴판"]) assert.ok(!JSON.stringify(data).includes(word), `표에 업종 · 사례 낱말(${word})`);
    const cells = [
      line!.businessLine(null),
      line!.businessLine({ title: "카페" }),
      line!.businessLine({ title: "성수동 수제 디저트와 커피를 파는 작은 가게" }),
      line!.businessLine({ title: "" }),
    ];
    for (const text of cells) {
      assert.equal(sentences(text).length, 1, `한 문장: ${text}`);
      assert.ok(!/[A-Za-z]/.test(text), `영문 없음: ${text}`);
      assert.doesNotMatch(text, DELIVERABLE, `만들 것 · 목록 없음: ${text}`);
      assert.ok(/[.]$/.test(text) && !/\?/.test(text), `질문이 아니다: ${text}`);
    }
    assert.equal(cells[1], "카페 일로 도울 것이 있으면 말씀해 주세요.", "저장된 사업 이름에 묶인다");
    assert.ok(!cells[2].includes("성수동"), "긴 사업 이름은 짧은 말로");
    assert.equal(line!.businessLineIn(line!.businessLineState({ title: "카페" })), cells[1], "상태 덩어리에서 그 줄을 다시 읽는다");
    assert.equal(line!.businessLineIn("[상태]"), "", "그 줄이 없는 상태");
  });

  await rule("3) 지침 — 상태 덩어리가 준 문장을 글자 그대로 · 만들 것을 권하지 않는다 · /api/talk 이 상태에 그 줄을 싣는다", () => {
    assert.ok(line, "lib/talk/business-line.ts");
    assert.ok(GENERAL_STEER.includes(line!.BUSINESS_LINE_HEAD), "지침이 상태 덩어리의 그 줄 머리를 가리킨다");
    assert.match(GENERAL_STEER, /word for word/);
    assert.match(GENERAL_STEER, /never offer a specific thing to make/);
    assert.doesNotMatch(GENERAL_STEER, /names one thing you can do/, "예전 '해 줄 수 있는 일 하나' 문장은 없다(그 말이 만들 것 목록을 낳았다)");
    assert.ok(!/[가-힣]/.test(GENERAL_STEER.replace("오늘창업", "").replace(line!.BUSINESS_LINE_HEAD, "")), "지침에 손님에게 옮길 한국어 문장을 박지 않는다(문장은 표 한 곳)");
    assert.match(read("app/api/talk/route.ts"), /businessLineState\(current\?\.business \?\? null, context\.said\)/, "/api/talk 이 상태에 그 줄을 싣는다(손님이 한 말과 함께 — 사업 이름은 지금 하는 사업이 분명할 때만, scripts/rule-steer-line-current-business.test.ts)");
  });

  await rule("4) 확정 답 — 그 줄이 있으면 맨 끝 문단에 그 한 문장만 · 22 실제 글 · 사업 이야기 답은 그대로", async () => {
    assert.ok(line, "lib/talk/business-line.ts");
    const state = `[지금 상태 — 서버가 붙인 자료]\n${line!.businessLineState({ title: "카페" })}`;
    const said = async (pieces: string[]) => {
      const events: TalkEvent[] = [];
      const context = { ownerHash: "rule-tail", planId: null, said: ["q"], store: { async loadPlan() { return null; }, async save() { throw new Error("no"); } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-10T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
      const model: TalkModel = async (request) => { for (const piece of pieces) request.onText(piece); return done(); };
      await runTalkTurn({ message: "주말에 볼 만한 영화 추천해 주세요", history: [], state }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 2 });
      return [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
    };
    const want = "카페 일로 도울 것이 있으면 말씀해 주세요.";
    const answer = "박스오피스 기사에는 <주토피아 2>, <국보>가 올라 있어요. 영화진흥위원회 웹매거진 기준이에요.";
    // 그 줄을 글자 그대로 쓴 답 — 맨 끝 문단 한 문장
    const exact = await said([answer, `\n\n${want}`]);
    assert.equal(exact, `${answer}\n\n${want}`);
    // 같은 문단에 다른 권유를 덧붙였다 — 그 줄만 남는다
    const extra = await said([answer, `\n\n${want} 카페 운영에 도움이 필요하시면 가게 홍보용 메뉴판 이미지나 PDF를 바로 만들어 드릴 수 있어요.`]);
    assert.equal(extra, `${answer}\n\n${want}`, extra);
    // 그 줄이 답 문단 안에 섞였다 — 제 문단으로, 맨 끝에
    const mixed = await said([`${answer} ${want}`]);
    assert.equal(mixed, `${answer}\n\n${want}`, mixed);
    for (const text of [exact, extra, mixed]) {
      const tail = text.split("\n\n").at(-1)!;
      assert.equal(sentences(tail).length, 1, `끝 문단 한 문장: ${tail}`);
      assert.ok(!/[A-Za-z]/.test(tail) && !DELIVERABLE.test(tail), tail);
    }
    // 그 줄이 없는 답(사업 이야기 · 인사)은 그대로 — 권유 문장도 손대지 않는다
    const business = "가격표와 홍보 문구로 이번 주 손님을 늘려 보세요.\n\n원하시면 가격표를 바로 만들어 드릴게요.";
    assert.equal(await said([business]), business);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-off-topic-tail: all rules passed");
}
void main();
