import assert from "node:assert/strict";

/*
 * 규칙: 가격 차례의 첫 줄은 목적어가 하나 — '가격을 공개한 곳에서 X를 찾아봤어요.'(X 의 을/를 은 끝 글자 받침으로). 넓힌 차례 · 못 찾은 차례도 같은 어순.
 * 2026-12-10 손님 대화 점검 7차 11 · 13 · 14 · 16 · 19: 모든 첫 줄이 "상표 출원 비용을 가격을 공개한 곳에서 찾아봤어요." — 목적격 조사 둘이 잇달아 왔다.
 * 칸: 1) 서비스 표의 모든 줄 × 종류 × 지역 있음/없음 — 세 모양(찾음 · 넓힘 · 못 찾음)의 정확한 글  2) 어느 첫 줄에도 '을 가격을' · '를 가격을' 이 없다  3) 받침(을/를)
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
async function main() {
  const { PRICE_SAY } = await import("../lib/providers/tools");
  const { PRICED_SERVICES } = await import("../lib/providers/services");
  const eul = (word: string) => { const code = word.at(-1)!.charCodeAt(0) - 0xac00; return code >= 0 && code <= 11171 && code % 28 ? "을" : "를"; };
  const labels = PRICED_SERVICES.flatMap((row) => [row.label.replace("{service}", "꽃 배달"), ...(row.kinds ?? []).map((kind) => kind.label)]);

  rule("1) 세 모양의 정확한 글 — 찾음 · 넓힘 · 못 찾음", () => {
    for (const label of labels) for (const region of ["", "부산 서면"]) {
      const what = `${region ? `${region} ` : ""}${label}`;
      assert.equal(PRICE_SAY.intro(region, label), `가격을 공개한 곳에서 ${what}${eul(what)} 찾아봤어요.`);
      assert.equal(PRICE_SAY.noneIntro(region, label, ""), `가격을 공개한 곳에서 ${what}${eul(what)} 찾아봤지만, 가격을 올려 둔 곳은 없었어요.`);
    }
    assert.equal(PRICE_SAY.widenedIntro("서울 성수동", "서울 전체", "비상주 사무실"), "서울 성수동에는 가격을 올린 곳이 없어서, 서울 전체에서 비상주 사무실을 찾아봤어요.");
  });
  rule("2) 목적격 조사가 잇달아 오지 않는다", () => {
    for (const label of labels) for (const line of [PRICE_SAY.intro("광주 서구", label), PRICE_SAY.noneIntro("광주 서구", label, ""), PRICE_SAY.widenedIntro("광주 서구", "광주 전체", label)]) assert.doesNotMatch(line, /[을를] 가격을/, line);
  });
  rule("3) 받침 — 을/를", () => {
    assert.match(PRICE_SAY.intro("", "상표 출원 비용"), /비용을 찾아봤어요\.$/);
    assert.match(PRICE_SAY.intro("", "로고 디자인"), /디자인을 찾아봤어요\.$/);
    assert.match(PRICE_SAY.intro("", "카드 단말기 · 키오스크"), /키오스크를 찾아봤어요\.$/);
  });
  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-price-intro-order: all rules passed");
}
void main();
