import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 가격 찾기 차례에 말하는 것은 코드가 쓴 줄 하나뿐 — 같은 뜻 두 줄이 없고, 못 찾았을 때 첫 줄이 서로 어긋나지 않는다.
 * 2026-12-09 손님 대화 점검 5차 8 · 10 · 12~16 · 18 · 19: AI 가 도구 앞에 "…가격이 공개된 곳 위주로 찾아볼게요."를 쓰고, 바로 아래 코드 줄 "…가격을 공개한 곳에서 찾아봤어요."가 붙었다.
 *   15 · 18 · 19: "…찾아봤어요." 다음 줄이 "찾아본 곳에서는 가격을 올려 둔 곳을 찾지 못했어요."
 * 구조: 가격 도구의 결과가 narrated 면 엔진이 그 차례에 AI 가 앞서 쓴 글을 거둔다(lib/talk/engine.ts) — 지침이 아니라 코드.
 * 칸(가짜 AI 대본 · 실제 AI · 실제 검색 0원):
 *   1) 코드가 읽은 줄이 있는 차례(찾기 도구 한 걸음) — AI 의 도구 앞 글은 확정 답 · 서버 기록에 없고, 첫 줄은 코드 첫 줄
 *   2) 웹 검색 길(찾기 → 보여 주기, 두 걸음) — 첫 걸음의 AI 글도 거둔다
 *   3) 못 찾은 차례 — '찾아봤어요' 줄 다음에 '찾지 못했어요' 줄이 따로 오지 않는다(한 문장)
 *   4) 가격 도구가 아닌 차례의 AI 글은 그대로(다른 도구는 거두지 않는다)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const step = (calls: ToolTurnResult["calls"] = []): ToolTurnResult => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
const WILL = /찾아볼게요|불러요|찾을게요/;

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { pricedProviderTools, withPricedTools, FIND_PRICED, SHOW_PRICE_COMPARE } = await import("../lib/providers/tools");
  const { searchPool } = await import("../lib/providers/pool");
  const { talkStreamText } = await import("../lib/talk/stream-events");

  async function turn(message: string, script: Array<{ text?: string; calls?: ToolTurnResult["calls"] }>, seedRows: number) {
    const events: TalkEvent[] = [];
    const rows = Array.from({ length: seedRows }, (_, i) => ({ name: `세무회계 ${i + 1}`, price: `월 ${(i + 8) * 10_000}원`, unit: "월 기장료", region: "", url: `https://www.findsemusa.com/semusa/${i}`, place: null }));
    const seed = async () => ({ rows, scope: seedRows ? "unit" : "none", label: "광주 서구", hosts: ["findsemusa.com"], read: ["https://www.findsemusa.com/hub/x"], skipped: [] });
    const priced = pricedProviderTools({ apply: false, seed: seed as never, search: (async () => ({ results: [] })) as never });
    const context = { ownerHash: "rule-narration", planId: null, said: [message], store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-09T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), searched: searchPool() } as TalkToolContext;
    let at = 0;
    const model: TalkModel = async (request) => { const next = script[at++]; assert.ok(next, "대본보다 많이 불렀다"); if (next.text) request.onText(next.text); return step(next.calls); };
    await runTalkTurn({ message, history: [], state: "[상태]" }, { model, system: "s", tools: withPricedTools(TALK_TOOLS, priced) as TalkTool[], context, maxSteps: 4 });
    const final = [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
    // 화면 · 서버 기록이 같은 규칙으로 모은 글(lib/talk/stream-events.ts) — 확정 답 전 흐름만으로도 같은지
    const reader = talkStreamText();
    const streamed = events.filter((event) => event.type === "text" || event.type === "retract").reduce((text, event) => reader.apply(text, event), "");
    return { final, streamed };
  }

  await rule("1) 코드가 읽은 줄이 있는 차례 — AI 의 도구 앞 글('…찾아볼게요.')은 없고 첫 줄은 코드 첫 줄", async () => {
    const said = "광주 서구에서 온라인 쇼핑몰을 해요. 세무사 기장료가 가격이 공개된 곳으로 얼마인지 찾아 주세요";
    const out = await turn(said, [{ text: "광주 서구 세무사 기장료를 가격이 공개된 곳 위주로 찾아볼게요.", calls: [{ id: "c1", name: FIND_PRICED, input: { service: "세무사 기장료", region: "광주 서구" } }] }], 4);
    for (const text of [out.final, out.streamed]) {
      assert.doesNotMatch(text, WILL, `AI 의 도구 앞 글이 남았다: ${text}`);
      assert.match(text.split("\n\n")[0] ?? "", /찾아봤어요\.$/, `첫 줄은 코드 첫 줄: ${text}`);
      assert.equal((text.match(/찾아/g) ?? []).length, 1, `'찾아…' 줄은 하나: ${text}`);
    }
  });

  await rule("2) 웹 검색 길(찾기 → 보여 주기 두 걸음) — 첫 걸음의 AI 글도 거둔다 · 도구 이름을 말한 글도", async () => {
    const said = "부산 서면에서 1인 소호오피스를 구하고 있어요. 월 얼마인지 가격이 나와 있는 곳으로 찾아 주세요";
    const out = await turn(said, [
      { text: `${FIND_PRICED}를 바로 불러요.`, calls: [{ id: "c1", name: FIND_PRICED, input: { service: "소호 사무실", region: "부산 서면" } }] },
      { text: "검색 결과를 정리할게요.", calls: [{ id: "c2", name: SHOW_PRICE_COMPARE, input: { service: "소호 사무실", region: "부산 서면", rows: [] } }] },
    ], 0);
    for (const text of [out.final, out.streamed]) {
      assert.doesNotMatch(text, WILL, text);
      assert.ok(!text.includes(FIND_PRICED) && !text.includes("정리할게요"), `AI 글이 남았다: ${text}`);
      assert.match(text, /가격을 올려 둔 곳은 없었어요/, text); // 2026-12-10 점검 7차: 못 찾은 끝말 '없었어요'(PRICE_SAY.noneIntro)
    }
  });

  await rule("3) 못 찾은 차례 — '찾아봤어요' 줄 다음에 '찾지 못했어요' 줄이 따로 오지 않는다(한 문장)", async () => {
    for (const [said, service] of [["통신판매업 신고를 대신 해 주는 곳과 비용을 알려 주세요", "통신판매업 신고 대행"], ["가게 홍보용 로고를 만들어 주는 곳이 얼마인지 비교해 주세요", "로고 제작"], ["청주에 미용실 간판을 달려고 하는데 견적이 어느 정도인지 근처 업체로 알려 주세요", "간판"]] as const) {
      const out = await turn(said, [
        { text: "찾아볼게요.", calls: [{ id: "c1", name: FIND_PRICED, input: { service } }] },
        { calls: [{ id: "c2", name: SHOW_PRICE_COMPARE, input: { service, rows: [] } }] },
      ], 0);
      const paragraphs = out.final.split("\n\n");
      const found = paragraphs.findIndex((line) => /찾아봤어요\.$/.test(line));
      assert.ok(found < 0, `'찾아봤어요.'로 끝나는 줄이 있다(다음 줄이 '못 찾았어요'): ${out.final}`);
      assert.match(paragraphs[0] ?? "", /찾아봤지만, 가격을 올려 둔 곳은 없었어요\./, `첫 줄 한 문장: ${out.final}`);
      assert.equal((out.final.match(/없었어요|찾지 못했어요/g) ?? []).length, 1, `못 찾은 말은 한 번: ${out.final}`);
    }
  });

  await rule("4) 가격 도구가 아닌 차례의 AI 글은 그대로", async () => {
    const out = await turn("할 일 목록 보여 주세요", [{ text: "목록을 볼게요.", calls: [{ id: "c1", name: "list_tasks", input: {} }] }, { text: "할 수 있는 일이 있어요." }], 0);
    assert.ok(out.final.includes("목록을 볼게요.") && out.final.includes("할 수 있는 일이 있어요."), out.final);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-one-narration: all rules passed");
}
void main();
