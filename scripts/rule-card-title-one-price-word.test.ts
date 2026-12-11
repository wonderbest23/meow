import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 가격 비교 카드 제목은 값 말(가격 · 비용 · 요금 · 기장료 …)로 두 번 끝나지 않는다.
 * 2026-12-11 손님 대화 점검 26차 B: 카드 제목이 '<서비스 이름> 가격'으로 만들어져 "법인 설립 대행 비용 가격" · "상표 출원 비용 가격" — 서비스 이름이 이미 값 말로 끝났다.
 *   제목을 만드는 곳은 한 곳(lib/providers/tools.ts priceCardTitle) — 이름이 표(data/providers/services.json cardTitle.priceEnds)의 값 말로 끝나면 '가격'을 덧붙이지 않는다.
 * 칸(실제 AI 0): 서비스 표의 모든 줄 × (서비스 이름 · 종류 · 상품 하나씩 · 종류 여럿 · 표에 없는 서비스 말) × (지역 있음 · 없음)
 *   1) 제목이 값 말 둘로 끝나지 않는다(비용 가격 · 가격 가격 · 요금 가격 · 기장료 가격 …)
 *   2) 값 말이 없는 이름(간판 제작 · 로고 디자인 · 카드 단말기)은 예전처럼 '… 가격'
 *   3) 제목은 지역 + 이름을 그대로 담는다(글자를 지우지 않는다)
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 값 말 — 시험은 표와 따로 넓게 본다(표에 빠진 말도 걸리게) */
const PRICE_WORD = "(?:가격|비용|요금|값|견적|수수료|[가-힣]*료)";
const DOUBLE = new RegExp(`${PRICE_WORD}\\s*${PRICE_WORD}$`);
const ROW = [{ name: "가 업체", price: "건당 100,000원", url: "https://a.example.kr/1" }, { name: "나 업체", price: "건당 120,000원", url: "https://b.example.kr/1" }];

async function main() {
  const tools = await import("../lib/providers/tools");
  const services = await import("../lib/providers/services");
  const table = JSON.parse(read("data/providers/services.json")) as { services: Array<{ id: string; label: string; kinds?: Array<{ label: string }>; products?: Array<{ label: string }> }> };
  const titleOf = (id: string, label: string, region: string) => {
    const row = services.PRICED_SERVICES.find((item) => item.id === id)!;
    return tools.priceCompareCard(row, label, region, ROW, "t")?.title ?? "";
  };
  const OTHER = ["인테리어 견적", "청소 비용", "사진 촬영 요금", "번역 대행료", "가격", "홈페이지 제작", "세무 기장료"];
  const cells: Array<{ id: string; label: string; region: string }> = [];
  for (const service of table.services) {
    const labels = new Set<string>();
    const row = services.PRICED_SERVICES.find((item) => item.id === service.id)!;
    if (service.label.includes("{service}")) for (const words of OTHER) labels.add(services.serviceLabel(row, words));
    else labels.add(service.label);
    for (const kind of [...(service.kinds ?? []), ...(service.products ?? [])]) labels.add(kind.label);
    const kinds = (service.kinds ?? []).map((kind) => kind.label);
    if (kinds.length > 1) labels.add(services.kindLabel(row, "", kinds));
    for (const label of labels) for (const region of ["", "서울 강남구"]) cells.push({ id: service.id, label, region });
  }

  rule("1) 모든 서비스 × 종류 × 지역 — 제목이 값 말 둘로 끝나지 않는다", () => {
    assert.ok(cells.length >= 40, `칸 ${cells.length}개`);
    for (const { id, label, region } of cells) {
      const title = titleOf(id, label, region);
      assert.ok(title, `${id} ${label}: 카드`);
      assert.doesNotMatch(title, DOUBLE, `${id}: ${title}`);
      assert.doesNotMatch(title, /가격\s*가격/, `${id}: ${title}`);
    }
    assert.equal(titleOf("corp-registration", "법인 설립 대행 비용", ""), "법인 설립 대행 비용", "26차 실제 제목");
    assert.equal(titleOf("trademark", "상표 출원 비용", "서울 강남구"), "서울 강남구 상표 출원 비용");
  });

  rule("2) 값 말이 없는 이름은 예전처럼 '… 가격'", () => {
    for (const { id, label, region } of cells) {
      if (new RegExp(`${PRICE_WORD}$`).test(label)) continue;
      assert.equal(titleOf(id, label, region), `${region ? `${region} ` : ""}${label} 가격`, `${id} ${label}`);
    }
  });

  rule("3) 제목은 지역 + 이름을 그대로 담는다", () => {
    for (const { id, label, region } of cells) assert.ok(titleOf(id, label, region).startsWith(`${region ? `${region} ` : ""}${label}`), `${id} ${label}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-card-title-one-price-word: all rules passed");
}
void main();
