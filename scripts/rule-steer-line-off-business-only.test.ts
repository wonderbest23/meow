import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: '사업으로 잇는 한 줄'(사업 준비로 도울 것이 있으면 말씀해 주세요.)은 사업과 상관없는 말에 답한 차례에만 — 세금 · 사업자등록 · 신고 · 정책자금 · 가격 · 가게 일 질문의 답에는 없다.
 * 2026-12-11 손님 대화 점검 26차 D: "부가세 간이과세자는 세금계산서를 발행할 수 있어요?"의 답은 맞았는데 마지막 말풍선이 "사업 준비로 도울 것이 있으면 말씀해 주세요."
 *   까닭: 그 줄은 코드가 붙이지 않는다 — 상태 덩어리에 문장을 싣고(lib/talk/business-line.ts businessLineState) AI 가 벗어난 말이라고 보면 옮겨 쓴다.
 *   확정 답(businessLineTail)은 그 줄이 있으면 맨 끝으로 옮길 뿐, 이번 말이 사업 질문인지 보지 않았다.
 *   고침: 이번 말이 사업 질문(표 data/talk/business-line.json businessTurn — 판단은 lib/talk/business-line.ts businessTurn 한 곳)이면 확정 답에서 그 줄(과 표의 꼴로 쓴 줄)을 뺀다.
 * 칸(실제 AI 0 · 엔진 확정 답):
 *   1) 사업과 상관없는 말(영화 · 요리 · 여행 · 게임) — AI 가 그 줄을 쓰면 맨 끝에 한 번(두 번 써도 한 번)
 *   2) 사업 질문(세금 · 사업자등록 · 신고 · 정책자금 · 대출 · 가격 · 가게 일 · 맡길 서비스) — AI 가 그 줄을 써도(저장된 사업 이름 꼴 · 이름 없는 꼴 · 답 문단 안 · 맨 끝) 확정 답에 없다, 나머지 글은 그대로
 *   3) 사업 질문의 답에 그 줄이 없으면 그대로
 *   4) 판단 표 — 사업과 상관없는 말 칸은 하나도 사업 질문으로 걸리지 않는다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const done = (): ToolTurnResult => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null });

const OFF = ["주말에 볼 만한 영화 추천해 주세요", "김치찌개 맛있게 끓이는 법 알려 줘", "제주도 2박 3일 여행 코스 짜 줘", "요즘 재밌는 모바일 게임 뭐 있어요?", "오늘 날씨 어때요?", "넷플릭스 드라마 추천해 줄래요?"];
const BUSINESS = [
  "부가세 간이과세자는 세금계산서를 발행할 수 있어요?",
  "종합소득세 신고는 언제까지 해야 해요?",
  "사업자등록은 어디서 하나요?",
  "통신판매업 신고는 어떻게 해요?",
  "소상공인 정책자금 대출 받을 수 있을까요?",
  "법인 설립 대행 비용이 얼마예요?",
  "강남 세무사 기장료 알아봐 주세요",
  "알바생 4대 보험 꼭 들어야 해요?",
  "가게 월세 보증금은 보통 얼마예요?",
  "카페 창업할 때 인테리어 견적은 어느 정도 나와요?",
  "현금영수증 의무 발행 업종인가요?",
  "상표 출원하려면 얼마 들어요?",
];

async function main() {
  const line = await import("../lib/talk/business-line");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const table = JSON.parse(read("data/talk/business-line.json")) as { withBusiness: string; noBusiness: string };
  const turn = async (message: string, pieces: string[], business: { title: string } | null = null) => {
    const state = `[지금 상태 — 서버가 붙인 자료]\n${line.businessLineState(business, [message])}`;
    const events: TalkEvent[] = [];
    const context = { ownerHash: "rule-steer-only", planId: null, said: [message], store: { async loadPlan() { return null; }, async save() { throw new Error("no"); } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-11T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
    const model: TalkModel = async (request) => { for (const piece of pieces) request.onText(piece); return done(); };
    await runTalkTurn({ message, history: [], state }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 2 });
    return [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
  };
  const count = (text: string, sentence: string) => text.split(sentence).length - 1;
  const STEER = /도울 것이 있으면 말씀해 주세요/;

  await rule("1) 사업과 상관없는 말 — 그 줄은 맨 끝에 한 번(두 번 써도 한 번)", async () => {
    const answer = "요즘 극장에서는 <주토피아 2>가 1위예요. 영화진흥위원회 기준이에요.";
    for (const message of OFF) for (const business of [null, { title: "카페" }]) {
      const want = line.businessLine(business, [message]);
      const once = await turn(message, [answer, `\n\n${want}`], business);
      assert.equal(once, `${answer}\n\n${want}`, `${message}: ${once}`);
      const twice = await turn(message, [`${answer} ${want}`, `\n\n${want}`], business);
      assert.equal(count(twice, want), 1, `${message}: 한 번 — ${twice}`);
      assert.ok(twice.endsWith(want), `${message}: 맨 끝 — ${twice}`);
    }
  });

  await rule("2) 사업 질문 — AI 가 그 줄을 써도(이름 꼴 · 이름 없는 꼴 · 문단 안 · 맨 끝) 확정 답에 없다, 나머지 글은 그대로", async () => {
    const answer = "네, 간이과세자도 직전 연도 공급대가가 4,800만 원 이상이면 세금계산서를 발행해요. 국세청 안내 기준이에요.";
    for (const message of BUSINESS) for (const business of [null, { title: "카페" }]) {
      const given = line.businessLine(business, [message]);
      const shapes = [given, table.noBusiness, table.withBusiness.replace("{business}", "꽃집")];
      for (const steer of shapes) {
        for (const pieces of [[answer, `\n\n${steer}`], [`${answer} ${steer}`], [`${steer}\n\n${answer}`]]) {
          const out = await turn(message, pieces, business);
          assert.doesNotMatch(out, STEER, `${message} · ${steer}: ${out}`);
          assert.equal(out, answer, `${message}: 나머지 글은 그대로 — ${out}`);
        }
      }
    }
  });

  await rule("3) 사업 질문의 답에 그 줄이 없으면 그대로", async () => {
    const answer = "사업자등록은 홈택스에서 온라인으로 신청할 수 있어요.\n\n원하시면 필요한 서류를 정리해 드릴게요.";
    for (const message of BUSINESS) assert.equal(await turn(message, [answer]), answer, message);
  });

  await rule("4) 판단 표 — 사업 질문은 모두 걸리고, 사업과 상관없는 말은 하나도 걸리지 않는다", () => {
    const judge = (line as typeof line & { businessTurn?: (message: string) => boolean }).businessTurn;
    assert.ok(judge, "lib/talk/business-line.ts businessTurn");
    for (const message of BUSINESS) assert.ok(judge!(message), `사업 질문: ${message}`);
    for (const message of OFF) assert.ok(!judge!(message), `사업과 상관없는 말: ${message}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-steer-line-off-business-only: all rules passed");
}
void main();
