import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { paidPrices } from "../lib/marketing/new-customer-offers";
import * as paymentDomain from "../lib/payments/domain";
import { BUNDLE_PRODUCT_NAME, DOMAIN_PRODUCT_AMOUNT, DOMAIN_PURCHASE_PRODUCT_AMOUNT, DOMAIN_PURCHASE_REGISTRATION_AMOUNT, HOMEPAGE_AI_FILL_DAILY_LIMIT, PACKAGE_AMOUNT, PLAN_FREE_DAILY_LIMIT, PLAN_LAST_SOLD_TERMS_VERSION, TERMS_VERSION } from "../lib/payments/domain";
import * as planOrders from "../lib/payments/plan-orders";
import { productAmount, SELLABLE_PRODUCTS } from "../lib/payments/plan-orders";
import { createLegalDocument, defaultPlatformLegalSettings } from "../lib/platform-legal/domain";

// 가격 개편(2026-12-05 대표 결정 "가격 추천대로 해"): 계획서 9,900(계획서 쓰기 Sonnet 전환 전제) · 홈페이지 무료(AI 채우기 하루 상한) ·
// 묶음 · 홈페이지 단독 판매 종료 · 도메인 연결 9,900 + 실제 등록비. 다시 생성 10회는 2026-11-30 판매 종료
// 2026-12-27 대표 결정 "계획서 자체가 무료": 사업계획서도 팔지 않는다. 9,900원은 예전 주문을 읽고 끝맺는 값으로만 남는다
assert.equal(PACKAGE_AMOUNT, 9_900, "예전에 판 값은 바꾸지 않는다(이미 낸 주문 · 영수증의 금액)");
assert.equal(HOMEPAGE_AI_FILL_DAILY_LIMIT, 3);
for (const gone of ["HOMEPAGE_PRODUCT_AMOUNT", "BUNDLE_PRODUCT_AMOUNT", "PACKAGE_LIST_AMOUNT"]) assert.equal(gone in paymentDomain, false, `${gone} 이 남았다`);
assert.equal(BUNDLE_PRODUCT_NAME, "사업계획서 + 홈페이지", "예전 묶음 주문을 읽는 이름은 그대로");
// 다시 생성 포함 횟수 · 추가 상품 · 포함량 약관 판은 없어졌다(2026-11-30) — 예전 주문을 읽는 이름만 남는다
for (const gone of ["REGEN_INCLUDED", "LEGACY_REGEN_INCLUDED", "REGEN_PACK_COUNT", "REGEN_PACK_AMOUNT", "ALLOWANCE_TERMS_FROM", "isCurrentAllowanceTerms"]) assert.equal(gone in paymentDomain, false, `${gone} 이 남았다`);
assert.equal(paymentDomain.REGEN_PACK_NAME, "다시 생성 10회", "예전 주문 이름은 그대로");
assert.equal(TERMS_VERSION, "2027-01-12-homepage-make");
assert.equal(PLAN_LAST_SOLD_TERMS_VERSION, "2026-12-07-agent-terms", "계획서를 마지막으로 팔던 약관 판");
// 2026-12-28 대표 결정 "이 값으로 시작": 홈페이지 제작 99,000 · 홈페이지 관리 19,000
assert.deepEqual([...SELLABLE_PRODUCTS], ["domain", "domain-purchase", "homepage-make", "homepage-care"]);
assert.deepEqual([paymentDomain.HOMEPAGE_MAKE_PRODUCT_AMOUNT, paymentDomain.HOMEPAGE_CARE_PRODUCT_AMOUNT], [99_000, 19_000]);
// 문서 유형마다 값을 매기던 표가 없다 — 어떤 유형도 값이 되살아나지 않는다
for (const gone of ["PLAN_TYPE_PRICING", "PLAN_DEFAULT_PRICE", "planPrice", "PLAN_PRODUCT_AMOUNT"]) assert.equal(gone in planOrders, false, `${gone} 이 남았다`);
assert.equal(productAmount("domain"), DOMAIN_PRODUCT_AMOUNT);
// 공개 문서(약관·사업자 정보)의 가격도 같은 값을 쓴다
const terms = JSON.stringify(createLegalDocument("terms", defaultPlatformLegalSettings));
for (const text of ["9,900원", "사업계획서 작성·직접 수정·파일 다운로드: 무료(로그인 필요)", `하루 ${PLAN_FREE_DAILY_LIMIT}편까지`, "만들기·수정·공개: 무료(로그인 필요)", `하루 ${HOMEPAGE_AI_FILL_DAILY_LIMIT}회까지`, "7. 사업계획서 수정", "작성을 시작한 뒤에는 인공지능으로 본문을 다시 쓰거나, 바꾼 답으로 새로 작성하지 않습니다.", "고친 글은 Word·PDF 다운로드에 그대로 들어갑니다."]) assert.ok(terms.includes(text), text);
// 19,000원 · 99,000원은 새 상품(2026-12-28 홈페이지 관리 · 홈페이지 제작)의 값으로만 나온다 — 그 줄을 빼면 옛 값과 똑같이 없어야 한다
const termsWithoutWork = [`${paymentDomain.HOMEPAGE_MAKE_PRODUCT_NAME}: 99,000원`, `${paymentDomain.HOMEPAGE_CARE_PRODUCT_NAME}: 19,000원`].reduce((text, line) => { assert.ok(text.includes(line), line); return text.replaceAll(line, ""); }, terms);
for (const stale of ["49,000원", "19,000원", "59,000원", "79,000원", "199,000원", "사업계획서 + 홈페이지:", "같은 사업의 사업계획서를 결제한 경우에만", "다시 생성 10회 추가", "7. 다시 생성 횟수", "69,000원", "99,000원", "4,900원", "무료 체험은 사업자등록", "무료로 써 보는 체험은 제공하지 않습니다", "결제 전에 첫 항목 하나를 먼저 작성해", "회원당 문서 3개까지"]) assert.ok(!termsWithoutWork.includes(stale), stale);
assert.ok(!terms.includes("149,000원"));

// 홈페이지 주소(도메인) 비용 — 약관에만 있고 첫 화면 요금표·자주 묻는 질문에 없었다(점검 2026-11-16). 값은 결제 상수 그대로
assert.equal(DOMAIN_PRODUCT_AMOUNT, 9_900);
assert.equal(DOMAIN_PURCHASE_PRODUCT_AMOUNT, DOMAIN_PRODUCT_AMOUNT + DOMAIN_PURCHASE_REGISTRATION_AMOUNT, "도메인 구매 = 연결 + 실제 첫해 등록비");
for (const text of ["내 도메인 연결 + 호스팅 1년: 9,900원", "도메인 구매 + 연결·호스팅 1년: 29,900원"]) assert.ok(terms.includes(text), text);
const homeSections = readFileSync("components/home-prompt-sections.tsx", "utf8");
const priceBlock = homeSections.slice(homeSections.indexOf('id="price"'), homeSections.indexOf('id="faq"'));
const faqBlock = homeSections.slice(homeSections.indexOf('id="faq"'));
for (const [name, block] of [["요금표", priceBlock], ["자주 묻는 질문", faqBlock]] as const) {
  // 요금표는 지금 파는 상품의 목록(paidPrices)을 그대로 그린다 — 도메인 연결은 언제나 들어 있다
  assert.match(block, name === "요금표" ? /paidPrices\(sells\)\.map\(.*won\(item\.amount\)/ : /won\(DOMAIN_PRODUCT_AMOUNT\)/, `첫 화면 ${name}에 도메인 연결 비용이 없다`);
  for (const sells of [false, true]) assert.ok(paidPrices(sells).some(item => item.name === "도메인 연결" && item.amount === DOMAIN_PRODUCT_AMOUNT), "요금표의 도메인 연결 값");
  // 도메인 대신 사기는 새 주문을 받지 않는다(결제 준비 길 product_closed) — 첫 화면은 그 값을 말하지 않는다(scripts/rule-advertised-products-on-sale.test.ts)
  assert.doesNotMatch(block, /DOMAIN_PURCHASE_PRODUCT_AMOUNT/, `첫 화면 ${name}이 팔지 않는 도메인 구매 값을 말한다`);
}
// '출시 기념가' 표현은 모든 곳에서 뺐다(대표 결정 2026-11-17)
assert.equal("LAUNCH_PRICE_LABEL" in paymentDomain, false, "LAUNCH_PRICE_LABEL 상수가 남았다");
for (const path of ["components/home-prompt-sections.tsx", "app/plan/pay/PlanCheckout.tsx", "lib/support-chat/faq.ts", "lib/payments/domain.ts", "lib/platform-legal/domain.ts"]) {
  const source = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
  assert.ok(!source.includes("출시 기념가") && !source.includes("LAUNCH_PRICE_LABEL"), `${path}: '출시 기념가' 표현이 남았다`);
}

console.log(JSON.stringify({ passed: 44 }));
