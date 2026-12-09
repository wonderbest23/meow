import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 가격 글을 줄일 때는 마디(쉼표 · 가운뎃점 · 괄호) 끝에서만 — 줄인 글은 , · ( 같은 나눔 글자로 끝나지 않고 괄호 짝이 맞는다.
 * 2026-12-10 손님 대화 점검 6차 19: 비교 줄 가격이 "최저 5,000원부터 (기본형 5~15만 원, 표준형 15~50만 원," 로 끊겼다(가격 글을 40자에서 잘랐다).
 * 칸(실제 AI 0 · 네트워크 0):
 *   1) 줄이는 함수 하나(clipClause) — 긴 글 여러 개 × 상한 여러 개: 상한 안 · 끝 글자 · 괄호 짝 · 앞머리가 원래 글 그대로
 *   2) AI 가 넘긴 줄(show_price_compare → checkPriceRows)의 가격 글 · 카드 sub 도 같은 규칙
 *   3) 읽는 법 × 실제 페이지 자료(scripts/fixtures/price-pages) 줄의 가격 글 → 카드 sub 까지 같은 규칙
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const fixture = (name: string) => readFileSync(new URL(`./fixtures/price-pages/${name}`, import.meta.url), "utf8");
const BAD_END = /[,，·・(（\[\-–—/:;]\s*$/;
function balanced(text: string): boolean {
  const pairs: Record<string, string> = { ")": "(", "]": "[", "）": "（" };
  const stack: string[] = [];
  for (const ch of text) {
    if (ch === "(" || ch === "[" || ch === "（") stack.push(ch);
    else if (pairs[ch]) { if (stack.pop() !== pairs[ch]) return false; }
  }
  return stack.length === 0;
}
const check = (text: string, where: string) => {
  assert.ok(text.trim().length > 0, `${where}: 비었다`);
  assert.doesNotMatch(text, BAD_END, `${where}: 나눔 글자로 끝남 '${text}'`);
  assert.ok(balanced(text), `${where}: 괄호 짝이 안 맞음 '${text}'`);
};
const LONG = [
  "최저 5,000원부터 (기본형 5~15만 원, 표준형 15~50만 원, 고급형 50만 원 이상)",
  "1년 240,000원(월 20,000원꼴) · 월 결제 40,000원 · 보증금 없음 · 우편물 관리 포함 · 회의실 월 2시간",
  "기본 300,000원, 법인 설립 등기 포함, 등록면허세 별도, 공증료 별도, 부가세 별도(10%)",
  "월 77,000원 (매출 3억 이하 개인사업자 기준, 직원 없음, 부가세 포함) 조정료 별도",
  "기기값 3만~10만 원 [무선 기준 · 약정 36개월 · 카드 수수료 별도]",
  "건당 99,000원/상표 1류 (관납료 62,000원 포함, 성공 보수 없음, 추가 류마다 99,000원)",
];

async function main() {
  const compare = await import("../lib/talk/compare") as typeof import("../lib/talk/compare") & Record<string, unknown>;
  const tools = await import("../lib/providers/tools");
  const { searchPool } = await import("../lib/providers/pool");
  const { matchService, PRICED_SERVICES } = await import("../lib/providers/services");
  const seed = await import("../lib/providers/seed");
  const clip = compare.clipClause as ((text: string, max: number) => string) | undefined;

  await rule("1) 줄이는 함수 하나 — 상한 안 · 마디 끝 · 괄호 짝 · 앞머리 그대로", () => {
    assert.equal(typeof clip, "function", "clipClause — lib/talk/compare.ts");
    for (const text of LONG) for (const max of [20, 30, 40, 50, 60]) {
      const out = clip!(text, max);
      assert.ok(out.length <= max, `${max}: 상한 넘음 '${out}'`);
      check(out, `${max}자 '${text}'`);
      // 덧붙인 것은 닫는 괄호뿐 — 그것을 뗀 앞머리는 원래 글 그대로
      const head = out.replace(/[)\]）]+$/, "");
      assert.ok(text.startsWith(head), `원래 글의 앞머리가 아님: '${out}'`);
    }
    assert.equal(clip!("월 77,000원", 40), "월 77,000원", "짧은 글은 그대로");
  });

  await rule("2) AI 가 넘긴 줄 — 가격 글 · 카드 sub 도 같은 규칙", () => {
    const pool = searchPool();
    pool.add({ title: "크몽 로고", url: "https://kmong.com/category/logo", snippet: "" });
    for (const price of LONG) {
      const checked = tools.checkPriceRows([{ name: "크몽 로고 디자인", price, url: "https://kmong.com/category/logo" }], pool);
      assert.equal(checked.accepted.length, 1, price);
      check(checked.accepted[0]!.price, `줄 가격 '${price}'`);
      const card = tools.priceCompareCard(matchService("로고"), "로고 디자인", "", checked.accepted, "c")!;
      check(card.compare.items[0]!.sub, `카드 sub '${price}'`);
    }
  });

  await rule("3) 읽는 법 × 실제 페이지 자료 — 줄 가격 · 카드 sub 모두 같은 규칙", () => {
    const sourceOf = (id: string) => PRICED_SERVICES.flatMap((row) => row.sources).find((source) => source.id === id)!;
    const sets: Array<[string, Array<{ name: string; price: string; url: string }>]> = [
      ["coworkcity", seed.readCoworkcityOffices(fixture("coworkcity-offices.html"), "https://www.coworkcity.co.kr/offices")],
      ["zaksimspace", seed.readZaksimspaceLocations(fixture("zaksimspace-locations.html"), "https://zaksimspace.co.kr/locations")],
      ["helpme-corp", seed.readHelpmeCorp(fixture("helpme-corp.html"), "https://reg.help-me.kr/pricing/x", sourceOf("helpme-corp"))],
      ["k-incorp", seed.readJsonLdOffers(fixture("k-incorp-price.html"), "https://k-incorp.org/price", sourceOf("k-incorp"))],
      ["markup", seed.readMarkupPlans(fixture("markup-cost.html"), "https://mark-up.kr/cost-guide.php", sourceOf("markup"))],
      ["helpme-trademark", seed.readHelpmeTrademark(fixture("helpme-trademark.html"), "https://trademark.help-me.kr/pricing", sourceOf("helpme-trademark"))],
      ["posconnect-card", seed.readPriceGuideTable(fixture("posconnect-card.html"), "https://posconnect.co.kr/device/card-terminal/", sourceOf("posconnect-card"))],
      ["posconnect-kiosk", seed.readPriceGuideTable(fixture("posconnect-kiosk.html"), "https://posconnect.co.kr/device/kiosk/", sourceOf("posconnect-kiosk"))],
      ["posconnect-pos", seed.readPriceGuideTable(fixture("posconnect-pos.html"), "https://posconnect.co.kr/device/pos/", sourceOf("posconnect-pos"))],
    ];
    for (const [id, rows] of sets) {
      assert.ok(rows.length > 0, `${id}: 줄 없음`);
      for (const row of rows) check(row.price, `${id} 줄 '${row.name}'`);
      const card = tools.priceCompareCard(matchService("비상주"), "가격", "", rows.map((row) => ({ name: row.name, price: row.price, url: row.url })), "c")!;
      for (const item of card.compare.items) check(item.sub, `${id} 카드 '${item.name}'`);
    }
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-text-clause: all rules passed");
}
void main();
