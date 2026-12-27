import type { PlanProduct } from "./plan-orders";

/*
 * 앱(아이폰·안드로이드) 인앱결제 상품.
 *
 * 앱스토어·구글 플레이 규칙: 앱 안에서 파는 디지털 상품(계획서 작성)은 스토어 결제로만 받는다.
 * 다시 생성 10회(oneulstart.regen10)는 2026-11-30, 묶음(oneulstart.bundle) · 홈페이지(oneulstart.homepage)는 2026-12-05(홈페이지 무료) 판매를 마쳤다 —
 * 여기서 빼서 앱 결제 시작 · 완료가 받지 않는다(App Store Connect · Play Console 판매 중지와 가격 변경은 대표가 한다).
 * 스토어 가격은 코드가 바꾸지 않는다 — 앱 결제 단추에는 PACKAGE_AMOUNT 가 보이고 돈은 스토어 가격으로 나가므로 두 값을 같게 맞춘다.
 * 값을 내릴 때는 스토어를 먼저, 올릴 때는 이 코드를 먼저 바꾼다 — 그 사이 손님이 화면에서 본 값보다 더 내는 일이 없다.
 * 상품 ID는 App Store Connect·Play Console에 같은 이름으로 등록한다(한 번 쓰면 바꿀 수 없다).
 * 모두 '소모성' 상품이다 — 사업(계획서)마다 새로 사기 때문이다(비소모성은 계정당 한 번만 살 수 있다).
 * 도메인 연결·구매는 앱에서 팔지 않는다(웹에서만).
 */
export const IAP_PRODUCT_IDS = {
  plan: "oneulstart.plan",
} as const satisfies Partial<Record<PlanProduct, string>>;

export type IapProduct = keyof typeof IAP_PRODUCT_IDS;

/** 앱의 번들 ID(아이폰)·패키지 이름(안드로이드) */
export const APP_BUNDLE_ID = "com.oneulstart.app";

export function iapProduct(value: unknown): IapProduct | null {
  return (Object.keys(IAP_PRODUCT_IDS) as IapProduct[]).find((key) => key === value) ?? null;
}

export function iapProductFromStoreId(storeId: string): IapProduct | null {
  return (Object.entries(IAP_PRODUCT_IDS) as Array<[IapProduct, string]>).find(([, id]) => id === storeId)?.[0] ?? null;
}

/*
 * 2026-12-05 판매를 마친 앱 상품(묶음 · 홈페이지) — 새 결제는 시작하지 않지만(iapProduct 는 받지 않음),
 * 개편 전에 결제했거나 결제 대기였던 영수증이 개편 뒤에 들어오면 확인된 영수증만 예전 값 그대로 기록한다(iapCompletionProduct).
 */
export const LEGACY_COMPLETION_IAP_PRODUCT_IDS = { bundle: "oneulstart.bundle", homepage: "oneulstart.homepage" } as const satisfies Partial<Record<PlanProduct, string>>;
export type IapCompletionProduct = IapProduct | keyof typeof LEGACY_COMPLETION_IAP_PRODUCT_IDS;
const COMPLETION_IAP_PRODUCT_IDS: Record<IapCompletionProduct, string> = { ...IAP_PRODUCT_IDS, ...LEGACY_COMPLETION_IAP_PRODUCT_IDS };

/** 앱 결제 완료가 받는 상품 — 지금 파는 상품 + 판매를 마쳤지만 이미 결제된 예전 상품 */
export function iapCompletionProduct(value: unknown): IapCompletionProduct | null {
  return (Object.keys(COMPLETION_IAP_PRODUCT_IDS) as IapCompletionProduct[]).find((key) => key === value) ?? null;
}
/** 완료 상품의 스토어 상품 ID */
export function iapCompletionStoreId(product: IapCompletionProduct): string {
  return COMPLETION_IAP_PRODUCT_IDS[product];
}

/** 판매를 마친 앱 상품 — 예전에 산 주문의 스토어 알림(환불 등)을 읽을 때만 쓴다. 새 결제는 받지 않는다 */
const RETIRED_IAP_PRODUCT_IDS = { regen: "oneulstart.regen10", ...LEGACY_COMPLETION_IAP_PRODUCT_IDS } as const satisfies Partial<Record<PlanProduct, string>>;

/** 스토어 알림의 상품 ID → 주문 상품(판매를 마친 예전 상품 포함) */
export function orderProductFromStoreId(storeId: string): PlanProduct | null {
  return iapProductFromStoreId(storeId) ?? (Object.entries(RETIRED_IAP_PRODUCT_IDS) as Array<[PlanProduct, string]>).find(([, id]) => id === storeId)?.[0] ?? null;
}
