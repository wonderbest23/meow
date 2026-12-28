/*
 * 규칙: 한 업체가 한 페이지에 종류가 다른 상품을 함께 공개하면 종류마다 한 줄 — 먼저 적힌 줄 때문에 물은 종류의 값이 사라지지 않는다. 종류가 분명히 다르지 않으면 예전처럼 첫 줄 하나.
 * 2026-12-27 예시 만들기: 같은 사무실의 비상주 110,000원 줄이 '같은 이름 · 같은 주소'라 빠지고 더 비싼 곳이 '가장 저렴한 곳'이 됐다(lib/providers/tools.ts checkPriceRows).
 *   1) 넘긴 순서와 상관없이 종류가 다른 두 줄이 모두 남고, 물은 종류의 가장 저렴한 곳은 정말 가장 싼 값이다
 *   2) 종류가 같거나 · 종류를 말하지 않거나 · 보증금 같은 다른 돈이면 첫 줄 하나 — 요금제 여럿이 다른 업체를 밀어내거나 같은 업체끼리 견주지 않는다(2026-12-28 독립 대조가 찾은 입력 그대로)
 *   3) 더 받은 줄이 다른 업체를 카드 밖으로 밀어내지 않는다
 *   4) 곳 수는 업체로 센다 — 줄이 둘이어도 한 곳 · 종류 표가 없는 서비스는 예전 그대로
 *   5) 쓰는 곳 — 비교 카드 길이 서비스와 물은 종류를 넘긴다
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { searchPool } from "../lib/providers/pool";
import { checkPriceRows, placeTally, priceTail, shownRanking } from "../lib/providers/tools";
import { PRICED_SERVICES } from "../lib/providers/services";

const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const SHOPS = ["가나", "다라", "마바", "사아", "자차", "카타"], url = (at: number) => `https://shop${at}.example.com/price`;
const pool = searchPool();
pool.collect([{ type: "web_search_tool_result", content: SHOPS.map((name, at) => ({ type: "web_search_result", url: url(at), title: `${name} 요금` })) }] as never);
const service = (id: string) => PRICED_SERVICES.find((item) => item.id === id)!;
const row = (at: number, price: string) => ({ name: SHOPS[at]!, price, url: url(at) });
const HOME = "비상주 사무실", office = service("office");
const orders = <T,>(items: T[]): T[][] => (items.length < 2 ? [items] : items.flatMap((item, at) => orders([...items.slice(0, at), ...items.slice(at + 1)]).map((rest) => [item, ...rest])));
const pricesOf = (rows: ReadonlyArray<{ name: string; price: string }>) => rows.map((item) => `${item.name} ${item.price}`).sort();

rule("1) 어느 순서로 넘겨도 — 종류가 다른 줄은 모두 남고, 비상주에서 가장 저렴한 곳은 110,000원", () => {
  for (const address of ["비상주 월 110,000원", "월 110,000원 (비상주)", "비상주 월 110,000원 (부가세 별도)"]) for (const rows of orders([row(0, "1인실 월 350,000원"), row(0, address), row(1, "비상주 월 150,000원")])) for (const kinds of [[], [HOME]]) {
    const { accepted } = checkPriceRows(rows, pool, { row: office, kinds });
    assert.deepEqual(pricesOf(accepted), pricesOf(rows), rows.map((item) => item.price).join(" / "));
    const said = priceTail(office, accepted, [], "", { region: "강남구", kinds });
    assert.match(said, /가장 저렴한 곳은 [^\n]*110,000원[^\n]*가나/, said);
  }
});
rule("2) 종류가 분명히 다르지 않으면 첫 줄 하나 — 카드 뒤 글도 첫 줄만 넘긴 때와 같다", () => {
  const same: Array<[string, string[]]> = [
    ["office", ["비상주 월 110,000원", "비상주 월 120,000원", "비상주 월 130,000원", "비상주 월 140,000원", "비상주 월 145,000원"]],
    ["office", ["비상주 월 110,000원", "비상주 월 110,000원 (12개월 약정)"]], ["office", ["비상주 월 110,000원", "비상주 월 110,000원 (연 1,320,000원)"]],
    ["office", ["비상주 월 11만원", "비상주 월 110,000원"]], ["office", ["비상주 월 110,000원 (부가세 별도)", "비상주 월 121,000원 (부가세 포함)"]],
    ["office", ["비상주 월 110,000원", "보증금 100,000원"]], ["office", ["비상주 월 110,000원", "1인실 보증금 100,000원"]], ["office", ["1인실 월 350,000원", "비상주 가입비 10,000원"]], ["office", ["월 350,000원", "비상주 월 110,000원"]],
    ["tax", ["월 기장료 100,000원", "조정료 50,000원"]], ["tax", ["월 100,000원", "월 70,000원"]],
  ];
  for (const [id, prices] of same) for (const kinds of id === "office" ? [[], [HOME]] : [[]]) {
    const others = [row(1, prices[0]!.replace(/\d[\d,.]*만?/, "150,000")), row(2, prices[0]!.replace(/\d[\d,.]*만?/, "160,000"))], at = service(id);
    const now = checkPriceRows([...prices.map((price) => row(0, price)), ...others], pool, { row: at, kinds }).accepted, first = checkPriceRows([row(0, prices[0]!), ...others], pool, { row: at, kinds }).accepted;
    assert.deepEqual(pricesOf(now), pricesOf(first), prices.join(" + "));
    assert.equal(priceTail(at, now, [], "", { region: "강남구", kinds }), priceTail(at, first, [], "", { region: "강남구", kinds }), prices.join(" + "));
  }
});
rule("3) 더 받은 줄이 다른 업체를 밀어내지 않는다 — 업체가 몇이든 카드에 남는 업체는 예전과 같거나 많다", () => {
  for (const id of ["office", "card-terminal"]) {
    const at = service(id), labels = (at.kinds ?? []).map((kind) => ({ label: kind.label, mark: kind.names[0]! }));
    for (let shops = 1; shops <= SHOPS.length; shops++) for (const last of labels) for (const kinds of [[], [labels[0]!.label]]) {
      const rows = Array.from({ length: shops }, (_, shop) => (shop === shops - 1 ? [last] : labels).map((kind, step) => row(shop, `${kind.mark} 월 ${11 + shop + step * 7}0,000원`))).flat();
      // 예전 규칙(서비스를 넘기지 않으면 첫 줄 하나)에 같은 줄을 넘긴 것과 견준다
      const shown = (asked?: { row: typeof at; kinds: string[] }) => new Set(shownRanking(at, checkPriceRows(rows, pool, asked).accepted, "", kinds).rows.map((item) => item.name));
      const now = shown({ row: at, kinds });
      for (const name of shown()) assert.ok(now.has(name), `${id} ${shops}곳 · 끝 업체 ${last.label} · 물은 종류 ${kinds.join()} — ${name} 이 사라짐`);
    }
  }
});
rule("4) 줄이 둘이어도 한 업체는 한 곳 · 서비스를 넘기지 않으면 예전 그대로 첫 줄 하나", () => {
  const rows = [row(0, "1인실 월 350,000원"), row(0, "비상주 월 110,000원")], { accepted } = checkPriceRows(rows, pool, { row: office, kinds: [] });
  assert.deepEqual({ rows: placeTally(accepted).rows, places: placeTally(accepted).places }, { rows: 2, places: 1 });
  assert.deepEqual(pricesOf(checkPriceRows(rows, pool).accepted), pricesOf(rows.slice(0, 1)));
});
rule("5) 쓰는 곳 — 비교 카드 길이 서비스와 물은 종류를 넘긴다", () => {
  assert.match(readFileSync(new URL("../lib/providers/tools.ts", import.meta.url), "utf8"), /checkPriceRows\(input\.rows, pool, \{ row, kinds \}\)/);
});
if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; } else console.log("\nrule-price-same-shop-rows ok");
