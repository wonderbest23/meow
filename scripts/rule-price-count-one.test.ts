import assert from "node:assert/strict";

/*
 * 규칙: 가격 차례의 수 세는 문장(PRICE_SAY)은 어느 수에서도 우리말로 맞다 — 하나는 '1가지' · '1곳'이 아니라 '하나' · '한 곳', '모두'는 둘 이상일 때만.
 * 2026-12-10 손님 대화 점검 8차 19: 크몽 시세 한 줄인데 "1가지 모두 한 곳이 안내하는 시세라, 여러 곳 값을 비교하기는 어려워요." · 카드 한 줄 "한 곳의 안내 시세 1가지".
 * 칸(실제 AI 0): 줄 수 N = 1..5 × 서로 다른 곳 수 1..N × 줄 종류(업체 줄 · 한 사이트 안내 시세) × 문장(enough · few · short · line) 전부
 *   1) 어느 칸에도 '1가지' · '1곳' · '1개'가 없다 · '모두'는 N ≥ 2 에서만
 *   2) N = 1 안내 시세의 비교 어려움 문장은 "한 곳이 안내하는 시세 하나뿐이라, 여러 곳 값을 비교하기는 어려워요."
 *   3) 차례 전체(priceTail · priceCompareCard)도 같은 칸에서 같은 규칙 — 말풍선 · 카드 한 줄
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ONE = /(?<![\d,.])1\s?(?:가지|곳|개)/;

async function main() {
  const { PRICE_SAY, priceTail, priceCompareCard } = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services") as unknown as { PRICED_SERVICES: Array<Parameters<typeof priceTail>[0]> };
  const unit = "디자인 값";
  const sentences: Array<{ label: string; text: string; count: number }> = [];
  for (let count = 1; count <= 5; count++) for (let places = 1; places <= count; places++) for (const guide of [false, true]) {
    if (guide && places !== 1) continue; // 안내 시세는 한 사이트 줄
    const tag = `N=${count} 곳=${places} ${guide ? "안내 시세" : "업체 줄"}`;
    if (count >= 3) sentences.push({ label: `${tag} enough`, text: PRICE_SAY.enough(count, unit, places, guide), count });
    sentences.push({ label: `${tag} few`, text: PRICE_SAY.few(count, places, guide), count });
    sentences.push({ label: `${tag} short`, text: PRICE_SAY.short(count, places, guide, unit), count });
    sentences.push({ label: `${tag} line`, text: PRICE_SAY.line(unit, count, places, guide), count });
  }

  rule("1) 모든 칸 — '1가지' · '1곳' · '1개' 없음 · '모두'는 둘 이상", () => {
    assert.ok(sentences.length >= 60, `칸 ${sentences.length}`);
    for (const { label, text, count } of sentences) {
      assert.doesNotMatch(text, ONE, `${label}: ${text}`);
      if (count < 2) assert.doesNotMatch(text, /모두/, `${label}: ${text}`);
    }
  });

  rule("2) 한 줄 안내 시세의 비교 어려움 문장", () => {
    assert.equal(PRICE_SAY.short(1, 1, true, unit), "한 곳이 안내하는 시세 하나뿐이라, 여러 곳 값을 비교하기는 어려워요.");
    assert.equal(PRICE_SAY.short(3, 1, true, unit), "3가지 모두 한 곳이 안내하는 시세라, 여러 곳 값을 비교하기는 어려워요.");
  });

  rule("3) 차례 전체 — 말풍선 · 카드 한 줄", () => {
    const logo = PRICED_SERVICES.find((row) => row.id === "logo")!;
    assert.ok(logo, "로고 줄");
    for (let count = 1; count <= 5; count++) for (const guide of [false, true]) for (const said of ["로고 만들어 주는 곳 얼마인지 비교해 주세요", "로고 디자인 가격 알려 주세요"]) {
      const rows = Array.from({ length: count }, (_, i) => ({ name: `곳 ${i + 1}`, price: `${(i + 3) * 10_000}원`, url: guide ? `https://kmong.com/logo/${i}` : `https://shop${i}.example.kr/logo`, ...(guide ? { count: "guide" as const } : {}) }));
      const tail = priceTail(logo, rows, rows.map((row) => row.url), "", { label: "로고 디자인", region: "", said });
      const card = priceCompareCard(logo, "로고 디자인", "", rows, "c1");
      assert.ok(card, "카드");
      for (const text of [tail, card.compare.line]) {
        assert.doesNotMatch(text, ONE, `N=${count} ${guide ? "안내" : "업체"} '${said}': ${text}`);
        if (count < 2) assert.doesNotMatch(text, /모두/, text);
      }
    }
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-count-one: all rules passed");
}
void main();
