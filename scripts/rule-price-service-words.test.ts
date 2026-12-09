import assert from "node:assert/strict";

/*
 * 규칙: 가격 찾기 답의 말은 그 서비스에 맞는 말뿐이다.
 *   E) 주의 줄은 그 서비스 줄의 것 — 표에 없는 서비스가 받는 줄(other)에는 특정 서비스의 말(약정 · 해지 위약금 · 관납료 …)이 없다.
 *      2026-12-09 점검 5차 19: 로고 디자인에 '약정이 있는지 확인하세요'(표에 로고 줄이 없어 other 의 주의 줄을 받았다)
 *   I) 카드 제목 · 첫 줄은 서비스 이름 — 파는 사람의 자격(세무사 · 회계사 · 법무사 · 변리사)을 붙이지 않는다. 가격 페이지 줄에는 여러 자격 · 업체가 섞인다.
 *      2026-12-09 점검 5차 8: '세무사 기장료' 카드에 '회계법인아성(김시영 회계사)' · 13: '법무사 비용' 카드에 법무사 사무소가 아닌 대행 상품
 * 칸(실제 AI · 네트워크 0):
 *   E1) other 의 주의 줄에 특정 서비스 말이 없다 · 특정 서비스 말은 그 말이 맞는 줄(단말기 등)에만
 *   E2) 로고 부탁은 로고 줄로 가고, 그 답(찾음 · 못 찾음)에 약정 말이 없다
 *   I1) 표의 모든 서비스 이름(label)에 자격 이름이 없다 → 카드 제목 · 첫 줄에도 없다(세무 줄에 회계사가 섞여도 맞는 말)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 특정 서비스에만 맞는 주의 말 */
const SERVICE_ONLY = /약정|위약금|해지|관납료|공과금|등록면허세|기장|카드 수수료|사업자등록 주소/;
const LICENSE = /세무사|회계사|법무사|변리사/;

async function main() {
  const tools = await import("../lib/providers/tools");
  const { PRICED_SERVICES, matchService, serviceLabel } = await import("../lib/providers/services");

  await rule("E1) 표에 없는 서비스가 받는 주의 줄(other)에는 특정 서비스 말이 없다", () => {
    const other = PRICED_SERVICES.find((row) => row.id === "other")!;
    for (const line of other.cautions) assert.doesNotMatch(line, SERVICE_ONLY, `other 주의 줄: ${line}`);
    assert.ok(PRICED_SERVICES.find((row) => row.id === "card-terminal")!.cautions.some((line) => /약정/.test(line)), "약정 말은 단말기 줄에 그대로");
  });

  await rule("E2) 로고 부탁은 로고 줄 — 찾았을 때 · 못 찾았을 때 답에 약정 말이 없다", () => {
    for (const words of ["로고 제작", "가게 홍보용 로고", "로고 디자인"]) assert.equal(matchService(words).id, "logo", words);
    const row = matchService("로고 제작");
    const found = tools.priceTail(row, [{ name: "디자인 스튜디오", price: "기본형 150,000원", url: "https://d.example.kr/logo" }], [], "", { label: serviceLabel(row, "로고 제작"), region: "" });
    const none = tools.priceTail(row, [], [], "", { label: serviceLabel(row, "로고 제작"), region: "" });
    for (const text of [found, none]) assert.doesNotMatch(text, /약정|위약금/, text);
  });

  await rule("I1) 서비스 이름 · 카드 제목 · 첫 줄에 자격 이름(세무사 · 회계사 · 법무사 · 변리사)이 없다", () => {
    for (const row of PRICED_SERVICES) {
      assert.doesNotMatch(row.label, LICENSE, `${row.id} label: ${row.label}`);
      const label = serviceLabel(row, row.names[0] ?? "서비스");
      const card = tools.priceCompareCard(row, label, "광주 서구", [{ name: "회계법인아성(김시영 회계사)", price: "월 88,000원", url: "https://www.findsemusa.com/semusa/1" }], "c");
      assert.doesNotMatch(card?.title ?? "", LICENSE, `${row.id} 카드 제목: ${card?.title}`);
      assert.doesNotMatch(tools.PRICE_SAY.intro("광주 서구", label), LICENSE, `${row.id} 첫 줄`);
    }
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-service-words: all rules passed");
}
void main();
