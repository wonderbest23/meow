/*
 * 앱(아이폰·안드로이드) 안에서 열렸는지와 앱 전용 기능.
 *
 * 앱(mobile/)은 운영 사이트를 그대로 연다. 앱 안에서는 Capacitor 가 window.Capacitor 를 넣어 주므로,
 * 웹 코드는 패키지를 따로 들이지 않고 이 전역으로 휴대폰 기능(로그인 창 등)을 부른다.
 * 웹 브라우저에서는 window.Capacitor 가 없어 모든 함수가 '앱 아님'으로 돌아간다.
 */

type CapacitorGlobal = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: Record<string, unknown>;
};

type SocialLoginPlugin = {
  initialize: (options: Record<string, unknown>) => Promise<void>;
  login: (options: { provider: "google" | "apple"; options: Record<string, unknown> }) => Promise<{ result?: { idToken?: string | null } }>;
};

function capacitor(): CapacitorGlobal | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor ?? null;
}

/** 앱 안이면 'ios'·'android', 웹 브라우저면 null */
export function nativePlatform(): "ios" | "android" | null {
  const cap = capacitor();
  if (!cap?.isNativePlatform?.()) return null;
  const platform = cap.getPlatform?.();
  return platform === "ios" || platform === "android" ? platform : null;
}

let initialized: Promise<void> | null = null;

/**
 * 휴대폰 로그인 창으로 구글·애플 ID 토큰을 받는다.
 * 구글은 앱 안 웹 화면에서 로그인을 막으므로(보안 정책) 앱에서는 이 길로만 로그인한다.
 */
export async function nativeIdToken(provider: "google" | "apple", ids: { googleWebClientId?: string; googleIosClientId?: string }): Promise<string> {
  const plugin = capacitor()?.Plugins?.SocialLogin as SocialLoginPlugin | undefined;
  if (!plugin) throw new Error("앱의 로그인 기능을 찾지 못했습니다. 앱을 최신으로 업데이트해 주세요.");
  initialized ??= plugin.initialize({
    google: { webClientId: ids.googleWebClientId, iOSClientId: ids.googleIosClientId, mode: "online" },
    apple: {},
  }).catch((error) => { initialized = null; throw error; });
  await initialized;
  const response = await plugin.login({ provider, options: provider === "google" ? { scopes: ["email", "profile"] } : { scopes: ["email", "name"] } });
  const token = response.result?.idToken;
  if (!token) throw new Error("로그인을 마치지 못했습니다. 다시 시도해 주세요.");
  return token;
}

type NativeTransaction = { transactionId: string; jwsRepresentation?: string; purchaseToken?: string; productIdentifier?: string };
type NativePurchasesPlugin = {
  purchaseProduct: (options: { productIdentifier: string; productType: "inapp" | "subs"; planIdentifier?: string; quantity: number; appAccountToken: string; isConsumable: boolean; autoAcknowledgePurchases: boolean }) => Promise<NativeTransaction>;
  acknowledgePurchase: (options: { purchaseToken: string }) => Promise<void>;
  getProducts?: (options: { productIdentifiers: string[]; productType?: "inapp" | "subs" }) => Promise<{ products: Array<{ identifier: string; priceString?: string }> }>;
  getPurchases?: (options: { productType?: "inapp" | "subs"; appAccountToken?: string; onlyCurrentEntitlements?: boolean }) => Promise<{ purchases: NativeTransaction[] }>;
  restorePurchases?: () => Promise<void>;
  manageSubscriptions?: () => Promise<void>;
};

function purchasesPlugin(): NativePurchasesPlugin {
  const plugin = capacitor()?.Plugins?.NativePurchases as NativePurchasesPlugin | undefined;
  if (!plugin) throw new Error("앱의 결제 기능을 찾지 못했습니다. 앱을 최신으로 업데이트해 주세요.");
  return plugin;
}

/**
 * 스토어 결제창을 열고, 결제가 끝나면 서버가 확인할 영수증을 돌려준다.
 * 영수증은 서버가 반영한 뒤에 finishNativePurchase 로 마무리한다 — 반영 전에 마무리하면 결제만 되고 열리지 않을 수 있다.
 * 안드로이드의 소모 처리는 서버가 한다(같은 상품을 다른 사업에 다시 살 수 있게).
 */
export async function nativePurchase(productId: string, appAccountToken: string): Promise<{ transactionId: string; jws?: string; purchaseToken?: string }> {
  const transaction = await purchasesPlugin().purchaseProduct({ productIdentifier: productId, productType: "inapp", quantity: 1, appAccountToken, isConsumable: false, autoAcknowledgePurchases: false });
  return { transactionId: transaction.transactionId, jws: transaction.jwsRepresentation, purchaseToken: transaction.purchaseToken };
}

/** 아이폰: 서버가 반영한 거래를 마무리한다(마무리하지 않은 거래는 앱을 열 때마다 다시 온다) */
export async function finishNativePurchase(transactionId: string): Promise<void> {
  await purchasesPlugin().acknowledgePurchase({ purchaseToken: transactionId });
}

/*
 * 구독(자동 갱신) — 같은 결제 부품(@capgo/native-purchases)에 상품 종류 'subs'. 안드로이드는 기본 요금제(planIdentifier)가 꼭 있어야 한다.
 * 대입: 위 한 번 사는 상품(nativePurchase)과 같은 순서 — 서버가 반영한 뒤에 finishNativePurchase(아이폰) · 안드로이드 확인은 서버가 한다.
 */
export async function nativeSubscribe(product: { apple: string; google: string; googleBasePlan: string }, appAccountToken: string): Promise<{ transactionId: string; jws?: string; purchaseToken?: string }> {
  const ios = nativePlatform() === "ios";
  const transaction = await purchasesPlugin().purchaseProduct({ productIdentifier: ios ? product.apple : product.google, productType: "subs", planIdentifier: ios ? undefined : product.googleBasePlan, quantity: 1, appAccountToken, isConsumable: false, autoAcknowledgePurchases: false });
  return { transactionId: transaction.transactionId, jws: transaction.jwsRepresentation, purchaseToken: transaction.purchaseToken };
}

/** 스토어가 알려 주는 현지 가격 글(예: ₩9,900) — 못 읽으면 빈 객체(화면은 설정의 자리 표시 가격) */
export async function nativeSubPrices(ids: string[]): Promise<Record<string, string>> {
  const plugin = purchasesPlugin();
  const result = await plugin.getProducts?.({ productIdentifiers: ids, productType: "subs" }).catch(() => null);
  return Object.fromEntries((result?.products ?? []).filter((item) => item.priceString).map((item) => [item.identifier, item.priceString!]));
}

/** 구매 복원 — 스토어의 지금 구독 영수증들(서버가 다시 확인해 이 계정에 잇는다) */
export async function nativeRestoreSubs(appAccountToken: string): Promise<Array<{ transactionId: string; jws?: string; purchaseToken?: string }>> {
  const plugin = purchasesPlugin();
  await plugin.restorePurchases?.().catch(() => undefined);
  const result = await plugin.getPurchases?.({ productType: "subs", appAccountToken, onlyCurrentEntitlements: true }).catch(() => null);
  return (result?.purchases ?? []).map((item) => ({ transactionId: item.transactionId, jws: item.jwsRepresentation, purchaseToken: item.purchaseToken }));
}

/** 스토어 구독 관리(해지 · 바꾸기)를 연다 */
export async function nativeManageSubs(): Promise<void> {
  await purchasesPlugin().manageSubscriptions?.();
}
