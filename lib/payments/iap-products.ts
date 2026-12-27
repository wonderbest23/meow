import type { PlanProduct } from "./plan-orders";

/*
 * 앱(아이폰·안드로이드) 인앱결제 상품 — 지금 앱에서 새로 파는 것은 없다.
 * 다시 생성 10회(oneulstart.regen10)는 2026-11-30, 묶음(oneulstart.bundle) · 홈페이지(oneulstart.homepage)는 2026-12-05(홈페이지 무료),
 * 사업계획서(oneulstart.plan)는 2026-12-27(계획서 무료) 판매를 마쳤다. 스토어의 상품은 그대로 두어도 된다 — 결제를 시작하는 길(app/api/payments/iap/start)이 닫혀 있다.
 * 상품 ID는 App Store Connect·Play Console에 등록한 이름 그대로다(한 번 쓰면 바꿀 수 없다). 도메인 연결·구매는 앱에서 팔지 않는다(웹에서만).
 */

/** 앱의 번들 ID(아이폰)·패키지 이름(안드로이드) */
export const APP_BUNDLE_ID = "com.oneulstart.app";

/*
 * 판매를 마쳤지만 완료는 받는 앱 상품 — 새 결제는 시작하지 않는다. 닫기 전에 결제했거나 결제 대기였던 영수증이 뒤에 들어오면
 * 확인된 영수증만 예전 값 그대로 기록한다(iap-orders.ts).
 */
const COMPLETION_IAP_PRODUCT_IDS = { plan: "oneulstart.plan", bundle: "oneulstart.bundle", homepage: "oneulstart.homepage" } as const satisfies Partial<Record<PlanProduct, string>>;
export type IapCompletionProduct = keyof typeof COMPLETION_IAP_PRODUCT_IDS;

/** 앱 결제 완료가 받는 상품 — 이미 결제된 예전 상품 */
export function iapCompletionProduct(value: unknown): IapCompletionProduct | null {
  return (Object.keys(COMPLETION_IAP_PRODUCT_IDS) as IapCompletionProduct[]).find((key) => key === value) ?? null;
}
/** 완료 상품의 스토어 상품 ID */
export function iapCompletionStoreId(product: IapCompletionProduct): string {
  return COMPLETION_IAP_PRODUCT_IDS[product];
}

/** 스토어 알림(환불 등)을 읽을 때 쓰는 이름표 — 완료를 받지 않는 다시 생성 10회까지 */
const RETIRED_IAP_PRODUCT_IDS = { regen: "oneulstart.regen10", ...COMPLETION_IAP_PRODUCT_IDS } as const satisfies Partial<Record<PlanProduct, string>>;

/** 스토어 알림의 상품 ID → 주문 상품 */
export function orderProductFromStoreId(storeId: string): PlanProduct | null {
  return (Object.entries(RETIRED_IAP_PRODUCT_IDS) as Array<[PlanProduct, string]>).find(([, id]) => id === storeId)?.[0] ?? null;
}
