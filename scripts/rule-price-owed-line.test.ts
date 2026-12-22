import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 가격 찾기가 줄을 하나도 내지 못한 차례의 답은 늘 코드가 쓴 못 찾은 답(찾아본 곳 · 확인된 다음 길) — 웹 검색이 됐든(결과에 값 없음 · 검색 실패) 안 됐든,
 *   AI 가 보여 주기 도구를 불렀든 안 불렀든 같은 길(PR #840 '가격 찾기는 웹 검색에 매이지 않는다'를 끝까지).
 * 2026-12-10 손님 대화 점검 13차 18: '통신판매업 신고를 대신 해 주는 곳과 비용을 알려 주세요'(표에 읽는 가격 페이지가 없는 서비스 — 웹 검색 길뿐)에
 *   AI 가 보여 주기 도구를 부르지 않고 직접 "검색이 지금 막혀서 대행 업체 가격은 확인하지 못했어요." · "앞서 안내한 대로 …" · "잠시 뒤에 … 다시 찾아 드릴까요?"를 썼다
 *   (11 · 12차는 같은 말에 코드 줄 '가격을 올려 둔 곳은 없었어요' + 정부24 길). 하루 검색 수는 남아 있었다.
 * 구조: 찾기 도구가 돌면 '코드가 쓸 답'(못 찾은 답)을 차례에 맡기고, 카드 · 못 찾은 줄을 내는 한 길(showPriceRows)이 돌면 지운다. 남은 채로 차례가 끝나면 엔진이 이 차례 AI 글을 거두고 그 답을 낸다(lib/talk/engine.ts).
 * 칸(가짜 AI 대본 · 실제 AI · 실제 검색 0원): 모든 서비스 × {서버 검색 길(search_now) · 내장 검색 길(searched) · 검색 없는 길(none)} × AI 가 직접 쓴 글 / 13차 실제 글 / 보여 주기 빈 줄 / 코드가 읽은 줄 카드
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const step = (calls: ToolTurnResult["calls"] = []): ToolTurnResult => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
const SAID18 = "검색이 지금 막혀서 대행 업체 가격은 확인하지 못했어요. 확인하지 않은 값은 말씀드리지 않을게요.\n\n앞서 안내한 대로 통신판매업 신고는 정부24에서 직접 할 수 있어요.\n\n잠시 뒤에 대행 업체 가격 비교를 다시 찾아 드릴까요?";

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const tools = await import("../lib/providers/tools");
  const { pricedProviderTools, withPricedTools, FIND_PRICED, SHOW_PRICE_COMPARE } = tools;
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const { searchPool } = await import("../lib/providers/pool");
  const { talkStreamText } = await import("../lib/talk/stream-events");
  type Way = "search_now" | "searched" | "none";

  async function turn(message: string, way: Way, script: Array<{ text?: string; calls?: ToolTurnResult["calls"] }>, seedRows = 0) {
    const events: TalkEvent[] = [];
    const rows = Array.from({ length: seedRows }, (_, i) => ({ name: `세무회계 ${i + 1}`, price: `월 ${(i + 8) * 10_000}원`, unit: "월 기장료", region: "", url: `https://www.findsemusa.com/semusa/${i}`, place: null, count: "places" as const }));
    const seed = async () => ({ rows, scope: seedRows ? "unit" : "none", label: "광주 서구", hosts: [], read: [], skipped: [] });
    const deps = way === "none" ? { apply: false, seed: seed as never, searchable: false } : way === "searched" ? { apply: false, seed: seed as never, search: (async () => ({ results: [{ title: "블로그 글", url: "https://blog.example.kr/1", snippet: "값이 적혀 있지 않은 글" }] })) as never } : { apply: false, seed: seed as never };
    const priced = pricedProviderTools(deps);
    const context = { ownerHash: "rule-owed", planId: null, said: [message], store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-10T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), searched: searchPool() } as TalkToolContext;
    let at = 0;
    const model: TalkModel = async (request) => { const next = script[at++]; assert.ok(next, "대본보다 많이 불렀다"); if (next.text) request.onText(next.text); return step(next.calls); };
    await runTalkTurn({ message, history: [], state: "[상태]" }, { model, system: "s", tools: withPricedTools(TALK_TOOLS, priced) as TalkTool[], context, maxSteps: 4 });
    const final = [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
    const reader = talkStreamText();
    const streamed = events.filter((event) => event.type === "text" || event.type === "retract").reduce((text, event) => reader.apply(text, event), "");
    return { final, streamed, cards: events.filter((event) => event.type === "card").length };
  }

  await rule("1) 13차 18 — 통신판매업 신고 대행 · 서버 검색 길 · AI 가 직접 쓴 글 → 거두고 코드가 쓴 못 찾은 답(정부24 길)", async () => {
    const said = "통신판매업 신고를 대신 해 주는 곳과 비용을 알려 주세요";
    const out = await turn(said, "search_now", [{ calls: [{ id: "c1", name: FIND_PRICED, input: { service: "통신판매업 신고 대행" } }] }, { text: SAID18 }]);
    const mail = PRICED_SERVICES.find((row) => row.id === "mail-order-report")!;
    for (const text of [out.final, out.streamed]) {
      assert.doesNotMatch(text, /막혀|앞서 안내|다시 찾아 드릴까요/, text);
      assert.match(text, /가격을 공개한 곳은 없었어요\./, text);
      assert.ok(mail.none && text.includes(mail.none.say), `확인된 다음 길(정부24): ${text}`);
    }
  });

  await rule("2) 모든 서비스 × 세 길 — AI 가 보여 주기 없이 직접 쓴 글은 늘 거두고, 답은 그 서비스의 못 찾은 답(코드 글) 그대로", async () => {
    let cells = 0;
    for (const row of PRICED_SERVICES) {
      const service = row.id === "other" ? "꽃 배달" : row.names[0]!;
      // 2026-12-20 기대 바꿈: 지역이 있어야 읽는 서비스(세무 · 사무실 — tools.needsRegion)는 지역이 없으면 코드 글이 '없었어요'가 아니라 지역 한 줄(scripts/rule-price-region-now.test.ts 6). 그 서비스는 지역 있는 말 · 없는 말 둘 다 칸으로 — AI 글을 거두는 규칙은 그대로
      const saids = tools.needsRegion(row) ? [`광주 서구 ${service} 가격 알려 주세요`, `${service} 가격 알려 주세요`] : [`${service} 가격 알려 주세요`];
      for (const said of saids) for (const way of ["search_now", "searched", "none"] as const) {
        const out = await turn(said, way, [{ text: "찾아볼게요.", calls: [{ id: "c1", name: FIND_PRICED, input: { service } }] }, { text: "검색이 막혀서 확인하지 못했어요. 잠시 뒤에 다시 찾아 드릴까요?" }]);
        const label = `${row.id} · ${way} · ${said}`;
        const askRegion = tools.needsRegion(row) && !said.startsWith("광주");
        // 기대 바꿈(2026-12-22 사장님 '지역을 고르게 해 줘야 하는 거 아니야?'): 지역을 묻는 차례에는 지역 고르기 카드 한 장이 물음과 함께 나간다(scripts/rule-region-pick.test.ts 6). 그 밖의 칸은 그대로 카드 0장
        assert.equal(out.cards, askRegion ? 1 : 0, label);
        for (const text of [out.final, out.streamed]) {
          assert.doesNotMatch(text, /찾아볼게요|막혀|다시 찾아 드릴까요/, `${label}: ${text}`);
          if (askRegion) assert.equal(text, tools.PRICE_SAY.askRegion, `${label}: ${text}`);
          else assert.match(text.split("\n\n")[0] ?? "", /찾아봤지만, 가격을 공개한 곳은 없었어요\.|가격을 공개한 곳은 없었어요\./, `${label}: ${text}`);
        }
        cells++;
      }
    }
    assert.ok(cells >= PRICED_SERVICES.length * 3, `칸 ${cells}`);
  });

  await rule("3) 보여 주기를 빈 줄로 부른 차례 — 코드 줄 한 번(맡긴 답은 지워져 두 번 나오지 않는다)", async () => {
    const said = "통신판매업 신고를 대신 해 주는 곳과 비용을 알려 주세요";
    const out = await turn(said, "search_now", [{ calls: [{ id: "c1", name: FIND_PRICED, input: { service: "통신판매업 신고 대행" } }] }, { calls: [{ id: "c2", name: SHOW_PRICE_COMPARE, input: { service: "통신판매업 신고 대행", rows: [] } }] }]);
    assert.equal((out.final.match(/가격을 공개한 곳은 없었어요/g) ?? []).length, 1, out.final);
  });

  await rule("4) 코드가 읽은 줄로 카드를 낸 차례 — 맡긴 답은 쓰이지 않는다(카드 + 찾은 수)", async () => {
    const said = "광주 서구 세무사 기장료 비교해 주세요";
    const out = await turn(said, "search_now", [{ calls: [{ id: "c1", name: FIND_PRICED, input: { service: "세무사 기장료", region: "광주 서구" } }] }], 3);
    assert.equal(out.cards, 1, out.final);
    assert.doesNotMatch(out.final, /없었어요/, out.final);
    assert.match(out.final, /가장 저렴한 곳은/, out.final);
  });

  await rule("5) 가격 찾기가 아닌 차례 — AI 글은 그대로(맡긴 답이 없다)", async () => {
    const out = await turn("가게 이름 지어 주세요", "search_now", [{ text: "꽃집이면 '봄볕꽃방'은 어떠세요?" }]);
    assert.equal(out.final, "꽃집이면 '봄볕꽃방'은 어떠세요?");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-owed-line: all rules passed");
}
void main();
