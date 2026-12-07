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
  logout?: (options: { provider: "google" | "apple" }) => Promise<void>;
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
/** 로그인 도구에 넘길 확인값 한 쌍 — raw 는 서버가 Supabase 에 넘기고, hashed(SHA-256 hex)는 구글이 토큰에 넣는다 */
async function loginNonce(): Promise<{ raw: string; hashed: string } | null> {
  try {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    const raw = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
    return { raw, hashed: Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("") };
  } catch { return null; }
}

export async function nativeIdToken(provider: "google" | "apple", ids: { googleWebClientId?: string; googleIosClientId?: string }): Promise<{ token: string; nonce?: string }> {
  const plugin = capacitor()?.Plugins?.SocialLogin as SocialLoginPlugin | undefined;
  if (!plugin) throw new Error("앱의 로그인 기능을 찾지 못했습니다. 앱을 최신으로 업데이트해 주세요.");
  initialized ??= plugin.initialize({
    google: { webClientId: ids.googleWebClientId, iOSClientId: ids.googleIosClientId, mode: "online" },
    apple: {},
  }).catch((error) => { initialized = null; throw error; });
  await initialized;
  // 구글 로그인 도구는 마지막 계정을 기억해 묻지 않고 그 계정으로 다시 들어간다 — 로그아웃한 손님이 다른 계정을 고를 수 없었다.
  // 로그인 창을 열기 전에 기억을 지워 늘 계정 고르기 화면이 뜨게 한다(실패해도 로그인은 이어 간다).
  if (provider === "google") await plugin.logout?.({ provider: "google" }).catch(() => undefined);
  // 새로 여는 구글 로그인은 토큰에 확인값(nonce)을 넣는다 — 서버가 같은 값을 Supabase 에 넘기지 않으면 로그인이 거절된다
  // ("Passed nonce and nonce in id_token should either both exist or not", 2026-12-07). 우리가 만든 값을 넣고 원본을 서버로 보낸다.
  const nonce = provider === "google" ? await loginNonce() : null;
  const response = await plugin.login({ provider, options: provider === "google" ? { scopes: ["email", "profile"], ...(nonce ? { nonce: nonce.hashed } : {}) } : { scopes: ["email", "name"] } });
  const token = response.result?.idToken;
  if (!token) throw new Error("로그인을 마치지 못했습니다. 다시 시도해 주세요.");
  return { token, ...(nonce ? { nonce: nonce.raw } : {}) };
}

type NativePurchasesPlugin = {
  purchaseProduct: (options: { productIdentifier: string; productType: "inapp"; quantity: number; appAccountToken: string; isConsumable: boolean; autoAcknowledgePurchases: boolean }) => Promise<{ transactionId: string; jwsRepresentation?: string; purchaseToken?: string }>;
  acknowledgePurchase: (options: { purchaseToken: string }) => Promise<void>;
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
