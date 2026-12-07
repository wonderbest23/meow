import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { NEW_CUSTOMER_OFFERS } from "../lib/marketing/new-customer-offers";
import * as prices from "../lib/payments/domain";

/*
 * 규칙: 화면이 값과 함께 말하는 상품은 서버가 실제로 파는 상품뿐이다.
 *   판매 중 목록은 lib/marketing/new-customer-offers.ts 한 곳 — 결제 서버가 받는 상품 목록과 맞대 보고, 화면 글은 이 목록에서 읽어 대조한다.
 * 2026-12-07 점검: 첫 화면(components/home-prompt-sections.tsx) · 소개 화면(components/intro-site/intro-site.tsx) · 상담 자주 묻는 질문(lib/support-chat/faq.ts)이
 *   '도메인 구매까지 맡기면 … 29,900원'을 말했는데, 서버(app/api/payments/plan/prepare/route.ts)는 새 도메인 대신 사기를 product_closed 로 거절한다.
 * 칸: 판매 상품 3(plan · domain · domain-purchase) × 판매 여부(목록) = 서버 거절 여부(결제 준비 길)
 *     + 손님이 보는 모든 화면 파일 × 팔지 않는 상품의 값(상수 이름 · 계산된 금액 글자) — 이미 산 손님의 갱신 화면(목록의 renewalScreens)만 예외
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const root = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(join(root, dir))) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(join(root, path)).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(path);
  }
  return out;
}

/*
 * 손님이 보는 글이 들어 있는 곳 — 화면(app · components)과 상담 답 · 문구(lib).
 * 빼는 곳은 손님 화면이 아닌 것뿐: 서버 길(app/api — 판매는 위 결제 준비 대조가 본다) · 운영자 화면(app/admin) ·
 * 가격 상수 정본(lib/payments) · 약관 본문(lib/platform-legal — 이미 산 손님의 갱신 · 환불 기준을 적는 곳, 약관 작업자 담당) · 판매 중 목록 자신.
 */
const NOT_SCREENS = [/^app\/api\//, /^app\/admin\//, /^lib\/payments\//, /^lib\/platform-legal\//, /^lib\/marketing\/new-customer-offers\.ts$/];
const screens = [...walk("app"), ...walk("components"), ...walk("lib")].filter(path => !NOT_SCREENS.some(pattern => pattern.test(path)));
const won = (amount: number) => amount.toLocaleString("ko-KR");

rule("1) 판매 중 목록 = 결제 서버가 받는 상품 목록(빠진 상품 · 없는 상품 없음)", () => {
  const sellable = read("lib/payments/plan-orders.ts").match(/export const SELLABLE_PRODUCTS = \[([^\]]*)\]/)?.[1];
  assert.ok(sellable, "SELLABLE_PRODUCTS 를 찾지 못했다");
  const listed = [...sellable.matchAll(/"([^"]+)"/g)].map(match => match[1]).sort();
  assert.deepEqual(Object.keys(NEW_CUSTOMER_OFFERS).sort(), listed);
});

rule("2) 판매 여부 = 결제 준비 길의 새 주문 거절 여부(팔지 않는 상품은 product_closed, 파는 상품은 거절 없음)", () => {
  const prepare = read("app/api/payments/plan/prepare/route.ts");
  for (const [product, offer] of Object.entries(NEW_CUSTOMER_OFFERS)) {
    const closed = new RegExp(`if \\(product === "${product}"[^\\n]*\\) \\{\\s*return NextResponse\\.json\\(\\{ error: "product_closed"`).test(prepare);
    assert.equal(closed, !offer.onSale, `${product}: 목록 onSale=${offer.onSale} 인데 서버 거절=${closed}`);
    if (!offer.onSale) assert.ok(offer.closedWhy, `${product}: 안 파는 까닭 한 줄`);
  }
});

rule("3) 목록의 값 상수는 가격 정본(lib/payments/domain.ts)에 있는 숫자다", () => {
  for (const [product, offer] of Object.entries(NEW_CUSTOMER_OFFERS)) for (const name of offer.prices) {
    assert.equal(typeof (prices as Record<string, unknown>)[name], "number", `${product}: ${name}`);
  }
});

rule("4) 팔지 않는 상품의 값은 손님 화면 어디에도 없다(이미 산 손님의 갱신 화면만 예외)", () => {
  const found: string[] = [];
  for (const [product, offer] of Object.entries(NEW_CUSTOMER_OFFERS)) {
    if (offer.onSale) continue;
    const allowed = new Set(offer.renewalScreens ?? []);
    for (const screen of allowed) assert.ok(screens.includes(screen), `갱신 화면 ${screen} 이 없다(목록을 고친다)`);
    /*
     * 상수 이름 전부 + 그 상품 값(prices[0])의 금액 글자(29,900 · 29900 · 29_900).
     * 덧붙는 값(첫해 등록비 20,000 등)은 시간 · 예시 숫자와 겹쳐 글자로는 찾지 않고 상수 이름으로만 잡는다(scripts/price-single-source.test.ts 와 같은 까닭).
     */
    const amount = (prices as unknown as Record<string, number>)[offer.prices[0]];
    const words = [...offer.prices.map(name => new RegExp(`\\b${name}\\b`)), new RegExp(`(?<![\\d,])${won(amount)}(?![\\d,])`), new RegExp(`(?<![\\d_])${String(amount)}(?![\\d_])`), new RegExp(`(?<![\\d_])${String(amount).replace(/(\\d)(?=(\\d{3})+$)/g, "$1_")}(?![\\d_])`)];
    for (const screen of screens) {
      if (allowed.has(screen)) continue;
      const source = read(screen);
      for (const word of words) if (word.test(source)) found.push(`${screen}: ${product} 값 ${word.source}`);
    }
  }
  assert.deepEqual(found, [], found.join(" | "));
});

rule("5) 점검에서 나온 세 화면은 파는 값(이미 가진 도메인 연결)만 말한다", () => {
  for (const path of ["components/home-prompt-sections.tsx", "components/intro-site/intro-site.tsx", "lib/support-chat/faq.ts"]) {
    const source = read(path);
    assert.match(source, /DOMAIN_PRODUCT_AMOUNT/, `${path}: 도메인 연결 값`);
    assert.ok(!/구매까지 맡기/.test(source), `${path}: '도메인 구매까지 맡기면' 문구가 남았다`);
  }
});

if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
console.log("\n화면이 값과 함께 말하는 상품 = 서버가 파는 상품 규칙 통과");
