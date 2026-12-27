import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 찾아본 기사의 날짜 · 날수는 오늘과 어긋나게 말하지 않는다.
 *   ① 지침(사실 질문 · facts-search)에 오늘 날짜와 어긋나는 날수 · 날짜를 말하지 말고, 기사의 상대 날짜가 오늘과 맞지 않으면 그 수를 빼라는 문장 — 상태 덩어리에 [오늘] 날짜(한국 시간)
 *   ② 손님 글이 되는 한 곳(customerText)에 오늘을 넣으면 'M월 D일 개봉 … 개봉 N일 만에(째)'에서 오늘까지 지난 날보다 N 이 큰 문장을 뺀다
 * 2026-12-10 손님 대화 점검 7차 22 "주말에 볼 만한 영화 추천해 주세요" → "12월 8일 개봉한 영화예요. 개봉 6일 만에 누적 관객 1만 5천 명을 넘었고 …" — 오늘은 12월 10일.
 * 칸: 1) 실제 글(오늘 12월 10일) — 어긋난 문장만 빠지고 나머지는 그대로  2) 만든 칸 — 개봉일 × N × 오늘  3) 오늘을 넣지 않으면 그대로 · 날수 말 없는 글 그대로
 *   4) 지침 · 상태 — facts-search 문장 · [오늘] 줄을 route 가 싣는다 · 지침의 안전 문장(SOURCE_SENTENCE_RULE)은 그대로
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
async function main() {
  const words = await import("../lib/talk/customer-words");
  const prompt = await import("../lib/talk/prompt") as typeof import("../lib/talk/prompt") & Record<string, unknown>;
  const customerText = words.customerText as (text: string, options?: { now?: Date }) => string;
  const DEC10 = new Date("2026-12-10T03:00:00Z");

  rule("1) 실제 글 — 어긋난 문장만 빠진다", () => {
    const text = "주말 영화로는 '뉴른베르크'를 먼저 보세요. 12월 8일 개봉한 영화예요. 개봉 6일 만에 누적 관객 1만 5천 명을 넘었고, 메가박스 상영작 가운데 예매율 1위예요. 뉴스핌 기사 기준이에요.\n\n다른 영화는 영화관 앱에서 확인해 주세요.";
    assert.equal(customerText(text, { now: DEC10 }), "주말 영화로는 '뉴른베르크'를 먼저 보세요. 12월 8일 개봉한 영화예요. 뉴스핌 기사 기준이에요.\n\n다른 영화는 영화관 앱에서 확인해 주세요.");
  });

  rule("2) 만든 칸 — 개봉일 × N × 오늘", () => {
    for (const [month, day] of [[12, 1], [12, 8], [11, 28]] as const) for (const n of [1, 2, 3, 5, 10, 20]) for (const tail of ["만에", "째"]) {
      const text = `${month}월 ${day}일 개봉했어요. 개봉 ${n}일 ${tail} 관객이 늘었어요. 볼 만해요.`;
      const out = customerText(text, { now: DEC10 });
      const passed = Math.round((Date.UTC(2026, 11, 10) - Date.UTC(2026, month - 1, day)) / 86_400_000);
      if (n > passed + 1) assert.equal(out, `${month}월 ${day}일 개봉했어요. 볼 만해요.`, `${month}/${day} · ${n}일 ${tail}: ${out}`);
      else assert.equal(out, text, `${month}/${day} · ${n}일 ${tail}: ${out}`);
    }
    // 해를 넘긴 개봉일(오늘 1월 5일, 12월 30일 개봉 → 6일 지남)
    const jan5 = new Date("2027-01-05T03:00:00Z");
    assert.equal(customerText("12월 30일 개봉했어요. 개봉 5일 만에 10만 명이에요.", { now: jan5 }), "12월 30일 개봉했어요. 개봉 5일 만에 10만 명이에요.");
    assert.equal(customerText("12월 30일 개봉했어요. 개봉 30일 만에 10만 명이에요.", { now: jan5 }), "12월 30일 개봉했어요.");
  });

  rule("3) 오늘을 넣지 않으면 · 날수 말이 없으면 그대로", () => {
    const text = "12월 8일 개봉한 영화예요. 개봉 6일 만에 누적 관객 1만 5천 명을 넘었어요.";
    assert.equal(customerText(text), text);
    assert.equal(customerText("12월 8일 개봉한 영화예요. 평이 좋아요.", { now: DEC10 }), "12월 8일 개봉한 영화예요. 평이 좋아요.");
  });

  rule("4) 지침 · 상태 — facts-search 문장 · [오늘] 줄 · 안전 문장 그대로", () => {
    const rules = prompt.GENERAL_HANDLING as ReadonlyArray<{ id: string; text: string }> | undefined;
    const facts = (rules ?? []).find((item) => item.id === "facts-search")?.text ?? "";
    assert.match(facts, /\[오늘\]/, "facts-search 가 [오늘] 날짜를 가리킨다");
    assert.match(facts, /contradict/i);
    assert.ok(facts.includes(words.SOURCE_SENTENCE_RULE), "출처 문장 규칙은 그대로");
    const today = prompt.todayState as ((now: Date) => string) | undefined;
    assert.equal(typeof today, "function", "lib/talk/prompt.ts todayState(now)");
    assert.equal(today!(DEC10), "[오늘] 2026년 12월 10일(목) — 한국 시간");
    assert.match(readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8"), /todayState\(new Date\(\)\)/, "route 가 상태 덩어리에 [오늘] 줄을 싣는다");
    assert.match(readFileSync(new URL("../lib/talk/engine.ts", import.meta.url), "utf8"), /customerText\(final, \{ now: context\.now\?\.\(\)(?:, message: input\.message)?(?:, listTitles: false)?(?:, drafts: draftTurn\(input\.state\))? \}\)/, "엔진이 오늘을 넣어 손님 글을 고친다"); // 2026-12-20: listTitles: false — 오늘을 넣는 것은 그대로
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-searched-dates-fit: all rules passed");
}
void main();
