/*
 * 규칙: 한 업체가 한 페이지에 상품을 여럿 공개하면 값이 다른 줄은 모두 남는다 — 먼저 적힌 비싼 줄만 남아 싼 값이 사라지지 않는다.
 * 2026-12-27 예시 만들기: 같은 사무실의 비상주 110,000원 줄이 '같은 이름 · 같은 주소'라 빠지고 350,000원이 '가장 저렴한 곳'이 됐다(lib/providers/tools.ts checkPriceRows).
 *   1) 넘긴 순서와 상관없이 두 줄이 모두 남고, 가장 저렴한 곳은 정말 가장 싼 값이다
 *   2) 같은 값을 말만 바꿔 두 번 넘긴 줄은 예전처럼 한 번
 *   3) 곳 수는 업체로 센다 — 줄이 둘이어도 한 곳
 */
import assert from "node:assert/strict";
import { searchPool } from "../lib/providers/pool";
import { checkPriceRows, placeTally, priceTail } from "../lib/providers/tools";
import { PRICED_SERVICES } from "../lib/providers/services";

const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const HERE = "https://office.example.com/price", THERE = "https://center.example.com/price";
const pool = searchPool();
pool.collect([{ type: "web_search_tool_result", content: [{ type: "web_search_result", url: HERE, title: "가나오피스 요금" }, { type: "web_search_result", url: THERE, title: "다라센터 요금" }] }] as never);
const office = PRICED_SERVICES.find((item) => item.id === "office")!;
const room = { name: "가나오피스", price: "1인실 월 350,000원", url: HERE }, address = { name: "가나오피스", price: "비상주 월 110,000원", url: HERE }, other = { name: "다라센터", price: "비상주 월 150,000원", url: THERE };
const orders = <T,>(items: T[]): T[][] => (items.length < 2 ? [items] : items.flatMap((item, at) => orders([...items.slice(0, at), ...items.slice(at + 1)]).map((rest) => [item, ...rest])));

rule("1) 어느 순서로 넘겨도 — 값이 다른 줄은 모두 남고, 가장 저렴한 곳은 110,000원", () => {
  for (const rows of orders([room, address, other])) {
    const { accepted } = checkPriceRows(rows, pool), said = priceTail(office, accepted, ["office.example.com"], "", { region: "강남구" });
    assert.deepEqual(accepted.map((row) => row.price).sort(), [room, address, other].map((row) => row.price).sort(), rows.map((row) => row.price).join(" / "));
    assert.match(said, /가장 저렴한 곳은 비상주 월 110,000원인 가나오피스/, said);
  }
});
rule("2) 같은 값을 말만 바꿔 두 번 넘기면 한 번", () => {
  for (const price of ["비상주 월 110,000원", "비상주 110,000원/월", "월 110000원 (비상주)"]) assert.equal(checkPriceRows([address, { ...address, price }], pool).accepted.length, 1, price);
});
rule("3) 줄이 둘이어도 한 업체는 한 곳", () => {
  const { accepted } = checkPriceRows([room, address], pool);
  assert.deepEqual({ rows: placeTally(accepted).rows, places: placeTally(accepted).places }, { rows: 2, places: 1 });
});
if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; } else console.log("\nrule-price-same-shop-rows ok");
