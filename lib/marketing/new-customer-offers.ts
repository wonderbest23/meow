import { DOMAIN_PRODUCT_AMOUNT, HOMEPAGE_CARE_DAYS, HOMEPAGE_CARE_PRODUCT_AMOUNT, HOMEPAGE_CARE_PRODUCT_NAME, HOMEPAGE_MAKE_PRODUCT_AMOUNT, HOMEPAGE_MAKE_PRODUCT_NAME, HOMEPAGE_WORK_SALE_FROM } from "../payments/domain";
import type { SellableProduct } from "../payments/plan-orders";

/*
 * 새 손님에게 지금 실제로 파는 상품 — 화면(첫 화면 · 소개 화면 · 자주 묻는 질문 · 상담 답)이 값과 함께 말해도 되는 상품은 onSale 인 것뿐이다.
 *   결제 서버가 받는 상품 목록(lib/payments/plan-orders.ts SELLABLE_PRODUCTS)의 모든 상품이 여기 한 줄씩 있다(Record 라 빠지면 타입 검사가 막는다).
 *   onSale: false 인 상품은 서버(app/api/payments/plan/prepare/route.ts)가 새 주문을 product_closed 로 거절한다 — 시험이 둘을 맞대 본다.
 *   prices: 그 상품의 값 상수 이름(lib/payments/domain.ts). 팔지 않는 상품의 값은 renewalScreens(이미 산 손님의 갱신 화면) 밖에서 쓰지 않는다.
 * 2026-12-07 점검: 첫 화면 · 소개 화면 · 자주 묻는 질문이 '도메인 구매까지 맡기면 29,900원'을 말했는데, 서버는 새 도메인 대신 사기를 받지 않는다.
 * 규칙 시험: scripts/rule-advertised-products-on-sale.test.ts
 */
export interface NewCustomerOffer {
  onSale: boolean;
  prices: readonly string[];
  /** 파는 첫날 — 그 전에는 서버가 not_open_yet 으로 거절하고, 화면은 서버가 '판다'고 한 때만 값을 보인다(scripts/rule-homepage-make.test.ts) */
  from?: string;
  /** 팔지 않는 상품 — 왜 안 파는지 한 줄 */
  closedWhy?: string;
  /** 팔지 않는 상품을 이미 산 손님만 보는 갱신 화면(값을 보여도 된다) */
  renewalScreens?: readonly string[];
}

export const NEW_CUSTOMER_OFFERS: Record<SellableProduct, NewCustomerOffer> = {
  domain: { onSale: true, prices: ["DOMAIN_PRODUCT_AMOUNT"] },
  "domain-purchase": {
    onSale: false,
    prices: ["DOMAIN_PURCHASE_PRODUCT_AMOUNT", "DOMAIN_PURCHASE_REGISTRATION_AMOUNT"],
    closedWhy: "오픈 범위(2026-10-08): 새 도메인 대신 사 드리기는 받지 않는다 — 이미 사 드린 주소의 갱신만",
    renewalScreens: ["app/plan/pay/PlanCheckout.tsx", "components/landing-domain-connector.tsx"],
  },
  "homepage-make": { onSale: true, from: HOMEPAGE_WORK_SALE_FROM, prices: ["HOMEPAGE_MAKE_PRODUCT_AMOUNT", "HOMEPAGE_MAKE_ADDRESS_AMOUNT"] },
  "homepage-care": { onSale: true, from: HOMEPAGE_WORK_SALE_FROM, prices: ["HOMEPAGE_CARE_PRODUCT_AMOUNT"] },
};

/**
 * 첫 화면 · 소개 화면의 유료 상품 요금 — 위 목록에서 지금 파는 것 모두(시험이 맞대 본다: scripts/rule-paid-offer-moments.test.ts).
 * sells — 홈페이지 제작 · 관리를 지금 파는지. 서버(app/page.tsx)가 정한다(파는 날 · 앱 안이 아님)
 */
export const paidPrices = (sells: boolean): Array<{ name: string; unit: string; amount: number }> => [
  { name: "도메인 연결", unit: "1년", amount: DOMAIN_PRODUCT_AMOUNT },
  ...(sells ? [
    { name: HOMEPAGE_MAKE_PRODUCT_NAME, unit: "대행", amount: HOMEPAGE_MAKE_PRODUCT_AMOUNT },
    { name: HOMEPAGE_CARE_PRODUCT_NAME, unit: `${HOMEPAGE_CARE_DAYS}일`, amount: HOMEPAGE_CARE_PRODUCT_AMOUNT },
  ] : []),
];
