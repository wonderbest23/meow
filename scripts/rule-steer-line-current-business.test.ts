import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 사업과 상관없는 말에 답한 뒤 붙는 '사업으로 잇는 한 줄'은 손님이 지금 하고 있는 사업이 분명할 때만 그 사업 이름을 단다.
 *   이 대화에서 손님이 말한 사업 종류가 하나뿐이고 그것이 저장된 사업과 같을 때(또는 다른 사업을 말한 적이 없을 때)만 '{사업} 일로 …'.
 *   여러 사업을 말했거나, 저장된 사업과 다른 사업을 말했으면 표의 사업 이름 없는 문장('사업 준비로 도울 것이 있으면 말씀해 주세요.').
 * 2026-12-11 손님 대화 점검 18차 22: 꽃집 · 중고 명품 가방 · 네일숍 · 영어 스터디룸 · 쿠키 · 카페를 차례로 이야기한 뒤 "주말에 볼 만한 영화 추천해 주세요"의 끝 줄이
 *   "중고 명품 가방 일로 도울 것이 있으면 말씀해 주세요." — 한참 앞의 저장된 사업 하나를 집었다.
 *   까닭: lib/talk/business-line.ts businessLine 이 저장된 사업(current.business.title)만 보고 대화에서 말한 사업은 보지 않았다(app/api/talk/route.ts 상태 덩어리).
 * 칸(실제 AI 0):
 *   1) 문장 — 저장된 사업 없음 / 저장된 사업 하나만 이야기 / 저장된 사업 + 다른 사업 / 저장 없이 여러 사업 / 다른 사업 바로 뒤의 벗어난 말 / 18차 22 실제 대화 / 사업 이야기 없이 벗어난 말
 *   2) 문장은 표(data/talk/business-line.json) 그대로 — 새 문장을 짓지 않는다
 *   3) /api/talk 이 손님이 한 말(context.said)을 그 줄에 넘긴다
 *   4) 확정 답 — AI 가 표의 꼴로 다른 사업 이름을 단 줄을 쓰면 상태 덩어리가 준 문장으로 바뀐다(맨 끝 문단 한 문장)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const done = (): ToolTurnResult => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null });
const MOVIE = "주말에 볼 만한 영화 추천해 주세요";

async function main() {
  const line = await import("../lib/talk/business-line");
  const table = JSON.parse(read("data/talk/business-line.json")) as { withBusiness: string; noBusiness: string };
  const named = (name: string) => table.withBusiness.replace("{business}", name);
  const neutral = table.noBusiness;

  await rule("1) 사업 이름은 지금 하는 사업이 분명할 때만 — 칸마다", () => {
    const cells: Array<[string, { title: string } | null, string[], string]> = [
      ["저장된 사업 없음", null, ["꽃집 하려고 해요", MOVIE], neutral],
      ["저장된 사업 없음 · 사업 이야기 없음", null, [MOVIE], neutral],
      ["저장된 사업 하나만 이야기", { title: "꽃집" }, ["꽃집 열려고 하는데 꽃다발 가격은 얼마가 좋을까요?", "꽃집 인스타 홍보는 어떻게 해요?", MOVIE], named("꽃집")],
      ["저장된 사업 · 사업 이야기 없이 벗어난 말", { title: "꽃집" }, [MOVIE], named("꽃집")],
      ["저장된 사업 + 다른 사업도 이야기", { title: "꽃집" }, ["꽃집 열려고 해요", "네일숍도 생각 중이에요", MOVIE], neutral],
      ["저장 없이 여러 사업", null, ["꽃집 할까요", "쿠키 가게는 어때요", MOVIE], neutral],
      ["다른 사업 바로 뒤의 벗어난 말", { title: "카페" }, ["카페 메뉴 가격 봐 주세요", "그런데 네일숍은 얼마나 벌어요?", MOVIE], neutral],
      ["저장된 사업과 다른 사업만 이야기", { title: "카페" }, ["네일숍 차리려면 뭐가 필요해요?", MOVIE], neutral],
      ["18차 22 실제 대화", { title: "중고 명품 가방" }, ["꽃집 창업하려면 얼마 들어요?", "중고 명품 가방 팔아 보고 싶어요", "네일숍 상가 월세 알려 주세요", "영어 스터디룸 해 볼까요", "쿠키 온라인 판매는요?", "카페 차리려면 허가가 필요해요?", "종합소득세 신고 마감 언제예요?", MOVIE], neutral],
      ["같은 사업을 다른 낱말로(가방 · 명품)", { title: "중고 명품 가방" }, ["명품 가방 감정은 어디서 받아요?", "중고 가방 사진은 어떻게 찍어요?", MOVIE], named("중고 명품 가방")],
    ];
    for (const [name, saved, said, want] of cells) {
      assert.equal(line.businessLine(saved, said), want, name);
      assert.equal(line.businessLineIn(line.businessLineState(saved, said)), want, `${name}: 상태 덩어리에서 다시 읽는다`);
    }
    // 손님 말을 넘기지 않는 예전 부름은 예전 그대로(저장된 사업 이름)
    assert.equal(line.businessLine({ title: "카페" }), named("카페"));
    assert.equal(line.businessLine(null), neutral);
  });

  await rule("2) 문장은 표 그대로 — 사업 이름 없는 문장은 표의 noBusiness", () => {
    const outs = new Set([line.businessLine({ title: "카페" }, ["카페 할래요", "꽃집도요", MOVIE]), line.businessLine(null, [MOVIE])]);
    assert.deepEqual([...outs], [neutral]);
  });

  await rule("3) /api/talk 이 손님이 한 말을 그 줄에 넘긴다", () => {
    assert.match(read("app/api/talk/route.ts"), /businessLineState\(current\?\.business \?\? null, context\.said\)/);
  });

  await rule("4) 확정 답 — AI 가 다른 사업 이름을 단 같은 꼴의 줄은 상태가 준 문장으로", async () => {
    const said = async (state: string, pieces: string[]) => {
      const events: TalkEvent[] = [];
      const context = { ownerHash: "rule-steer", planId: null, said: ["q"], store: { async loadPlan() { return null; }, async save() { throw new Error("no"); } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-11T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
      const model: TalkModel = async (request) => { for (const piece of pieces) request.onText(piece); return done(); };
      const { runTalkTurn } = await import("../lib/talk/engine");
      const { TALK_TOOLS } = await import("../lib/talk/tools");
      await runTalkTurn({ message: MOVIE, history: [], state }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 2 });
      return [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
    };
    const answer = "지금 상영 중인 영화는 세 편이에요. 예매 전에 극장 앱에서 확인하세요.";
    const neutralState = `[지금 상태]\n${line.businessLineState({ title: "중고 명품 가방" }, ["꽃집 할까요", "중고 명품 가방 팔래요", "카페는요", MOVIE])}`;
    assert.equal(line.businessLineIn(neutralState), neutral);
    // AI 가 저장된 사업 이름을 단 줄을 썼다 — 상태가 준 사업 이름 없는 문장으로
    assert.equal(await said(neutralState, [answer, `\n\n${named("중고 명품 가방")}`]), `${answer}\n\n${neutral}`);
    // 답 문단 안에 섞였다 — 그 문장만 바꿔 맨 끝 문단으로
    assert.equal(await said(neutralState, [`${answer} ${named("꽃집")}`]), `${answer}\n\n${neutral}`);
    // 상태가 준 문장을 그대로 썼다 — 그대로
    assert.equal(await said(neutralState, [answer, `\n\n${neutral}`]), `${answer}\n\n${neutral}`);
    // 사업 이름이 분명한 상태 — AI 가 사업 이름 없는 문장을 써도 상태가 준 문장으로
    const namedState = `[지금 상태]\n${line.businessLineState({ title: "꽃집" }, ["꽃집 홍보는요?", MOVIE])}`;
    assert.equal(await said(namedState, [answer, `\n\n${neutral}`]), `${answer}\n\n${named("꽃집")}`);
    // 그 줄 꼴이 없는 사업 답은 그대로
    const business = "가격표와 홍보 문구로 이번 주 손님을 늘려 보세요.";
    assert.equal(await said(neutralState, [business]), business);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-steer-line-current-business: all rules passed");
}
void main();
