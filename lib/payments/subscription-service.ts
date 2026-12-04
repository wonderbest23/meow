import { createHash } from "node:crypto";
import { AppleIapError, appAccountTokenFor, verifyAppleTransaction, type AppleTransaction } from "./apple-iap";
import { GooglePlayIapError, acknowledgeGoogleSubscription, verifyGoogleSubscription, type PlaySubscription } from "./google-play-iap";
import { APP_BUNDLE_ID } from "./iap-products";
import { PERIOD_LABEL, subProduct, subProductByStoreId, subProducts, type SubProduct } from "./subscription-config";
import { activeEntitlement, type Entitlement, type SubStatus, type SubscriptionStore } from "./subscription-store";

/*
 * 앱 구독 규칙(2026-12-05) — 화면(app/plan/pay/subscription) · 길(app/api/payments/iap/subscription*) · App Store 서버 알림이 부른다. 시험: scripts/app-subscription.test.ts
 * 대입: 기존 한 번 사는 인앱결제(app/api/payments/iap/start · complete)의 순서 그대로 — 시작(구매자 표시) → 스토어 결제창 → 서버 확인 → 반영 → 앱이 거래 마무리.
 *   참고 앱 요금제 시트도 같은 모양(서버 plan(platform, purchase_token, product_id) · store/purchases — 대입: 23 문서 C-11).
 * 아이폰: StoreKit 2 거래 JWS 를 애플 루트 G3 로 확인(apple-iap.ts verifyAppleTransaction), 구독 거래인지 · 만료 시각을 읽는다.
 * 안드로이드: subscriptionsv2 로 상태 · 만료 · 구매자 표시를 읽고, 반영 뒤 확인(acknowledge) 처리.
 * 갱신 · 만료 · 환불은 App Store 서버 알림(appleSubscriptionNotice)이 같은 줄을 고친다. 안드로이드 갱신은 앱을 열 때 다시 확인(refresh)한다.
 * 모두 IAP_SUB_ENABLED + 운영자 계정일 때만(손님에게 열기 전). 영수증 · 토큰은 답 · 기록에 싣지 않는다.
 */
export type SubIdentity = { userId: string; email: string | null } | null;
export type SubDeps = {
  enabled: boolean;
  isOperator(email: string | null): boolean;
  store: SubscriptionStore | null;
  products: SubProduct[];
  now(): number;
  verifyApple?: (jws: string, expect: { bundleId: string; appAccountToken: string }) => AppleSubTransaction;
  verifyGoogle?: (input: { packageName: string; purchaseToken: string; accountId: string }) => Promise<PlaySubscription & { token: string }>;
  acknowledgeGoogle?: typeof acknowledgeGoogleSubscription;
};
export type SubReply = { status: number; body: Record<string, unknown> };
export type AppleSubTransaction = AppleTransaction & { expiresDate?: number };

const reply = (status: number, error: string, message: string): SubReply => ({ status, body: { error, message } });
const NOT_FOUND = reply(404, "not_found", "찾을 수 없어요.");

function gate(identity: SubIdentity, deps: SubDeps): SubReply | { userId: string; store: SubscriptionStore } {
  if (!deps.enabled) return NOT_FOUND;
  if (!identity) return reply(401, "login_required", "로그인한 뒤에 구독할 수 있어요.");
  if (!deps.isOperator(identity.email)) return NOT_FOUND;
  if (!deps.store) return reply(503, "unavailable", "지금은 구독을 확인할 수 없어요. 잠시 뒤 다시 해 주세요.");
  return { userId: identity.userId, store: deps.store };
}

const shown = (entitlement: Entitlement | null, products: SubProduct[]) => entitlement ? {
  productId: entitlement.productId,
  label: products.find((product) => product.id === entitlement.productId)?.label ?? entitlement.productId,
  status: entitlement.status,
  expiresAt: entitlement.expiresAt,
  autoRenew: entitlement.autoRenew,
  platform: entitlement.platform,
} : null;

/** 화면이 읽는 것 — 상품(설정) · 지금 이용 중인 구독 */
export async function subscriptionState(identity: SubIdentity, deps: SubDeps): Promise<SubReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  try {
    const current = activeEntitlement(await open.store.forUser(open.userId), deps.now());
    return { status: 200, body: { products: deps.products.map((product) => ({ id: product.id, label: product.label, apple: product.apple, google: product.google, googleBasePlan: product.googleBasePlan, period: PERIOD_LABEL[product.period], priceLabel: product.priceLabel, perks: product.perks })), current: shown(current, deps.products), appAccountToken: appAccountTokenFor(open.userId) } };
  } catch { return reply(503, "unavailable", "지금은 구독을 확인할 수 없어요. 잠시 뒤 다시 해 주세요."); }
}

/** 결제창 열기 전 — 상품 · 구매자 표시. 이미 이용 중이면 다시 사지 않게 막는다(바꾸기는 스토어 구독 관리에서) */
export async function startSubscription(identity: SubIdentity, raw: unknown, deps: SubDeps): Promise<SubReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const product = deps.products.find((item) => item.id === (raw as { product?: unknown } | null)?.product);
  if (!product) return reply(400, "product_unavailable", "지금은 고를 수 없는 구독이에요.");
  if (!(raw as { terms?: unknown } | null)?.terms) return reply(400, "terms_required", "자동 갱신 안내와 약관에 동의해 주세요.");
  try {
    if (activeEntitlement(await open.store.forUser(open.userId), deps.now())) return reply(409, "already_subscribed", "이미 구독 중이에요. 바꾸려면 구독 관리에서 해 주세요.");
  } catch { return reply(503, "unavailable", "지금은 구독을 확인할 수 없어요. 잠시 뒤 다시 해 주세요."); }
  return { status: 200, body: { apple: product.apple, google: product.google, googleBasePlan: product.googleBasePlan, appAccountToken: appAccountTokenFor(open.userId) } };
}

/** 구글 상태 → 우리 상태(대입: subscriptionsv2 subscriptionState 표) */
export function googleStatus(state: string | undefined): SubStatus {
  switch (state) {
    case "SUBSCRIPTION_STATE_ACTIVE": case "SUBSCRIPTION_STATE_CANCELED": return "active";
    case "SUBSCRIPTION_STATE_IN_GRACE_PERIOD": return "grace";
    case "SUBSCRIPTION_STATE_ON_HOLD": case "SUBSCRIPTION_STATE_PAUSED": return "retry";
    case "SUBSCRIPTION_STATE_PENDING": return "pending";
    default: return "expired";
  }
}
export const googleOriginalId = (purchaseToken: string) => `g${createHash("sha256").update(purchaseToken).digest("hex").slice(0, 48)}`;

/** 결제 뒤 — 영수증을 확인하고 이용 권한을 적는다 */
export async function completeSubscription(identity: SubIdentity, raw: unknown, deps: SubDeps): Promise<SubReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const body = (raw && typeof raw === "object" ? raw : {}) as { platform?: unknown; jws?: unknown; purchaseToken?: unknown; productId?: unknown };
  const accountToken = appAccountTokenFor(open.userId);
  const at = new Date(deps.now()).toISOString();
  try {
    if (body.platform === "ios") {
      if (typeof body.jws !== "string" || !body.jws || body.jws.length > 20_000) return reply(400, "receipt_required", "영수증을 받지 못했어요.");
      const transaction = (deps.verifyApple ?? ((jws, expect) => verifyAppleTransaction(jws, expect) as AppleSubTransaction))(body.jws, { bundleId: APP_BUNDLE_ID, appAccountToken: accountToken });
      const product = deps.products.find((item) => item.apple === transaction.productId);
      if (!product || transaction.type !== "Auto-Renewable Subscription" || !transaction.expiresDate) return reply(400, "not_subscription", "구독 영수증이 아니에요.");
      const entitlement: Entitlement = { platform: "ios", originalId: transaction.originalTransactionId || transaction.transactionId, userId: open.userId, productId: product.id, storeProduct: transaction.productId, status: transaction.expiresDate > deps.now() ? "active" : "expired", expiresAt: new Date(transaction.expiresDate).toISOString(), autoRenew: true, environment: transaction.environment, updatedAt: at };
      const owner = await open.store.find("ios", entitlement.originalId);
      if (owner && owner.userId !== open.userId) return reply(409, "other_account", "다른 계정에 연결된 구독이에요.");
      await open.store.save(entitlement);
      return { status: 200, body: { ok: true, finish: transaction.transactionId, current: shown(activeEntitlement([entitlement], deps.now()), deps.products) } };
    }
    if (body.platform === "android") {
      if (typeof body.purchaseToken !== "string" || !body.purchaseToken || body.purchaseToken.length > 1_000) return reply(400, "receipt_required", "영수증을 받지 못했어요.");
      const subscription = await (deps.verifyGoogle ?? verifyGoogleSubscription)({ packageName: APP_BUNDLE_ID, purchaseToken: body.purchaseToken, accountId: accountToken });
      const line = subscription.lineItems?.find((item) => deps.products.some((product) => product.google === item.productId));
      const product = line ? deps.products.find((item) => item.google === line.productId) : undefined;
      if (!line || !product) return reply(400, "not_subscription", "구독 영수증이 아니에요.");
      const originalId = googleOriginalId(body.purchaseToken);
      const owner = await open.store.find("android", originalId);
      if (owner && owner.userId !== open.userId) return reply(409, "other_account", "다른 계정에 연결된 구독이에요.");
      const entitlement: Entitlement = { platform: "android", originalId, userId: open.userId, productId: product.id, storeProduct: line.productId!, status: googleStatus(subscription.subscriptionState), expiresAt: line.expiryTime ?? null, autoRenew: line.autoRenewingPlan?.autoRenewEnabled !== false, environment: subscription.testPurchase ? "Test" : "Production", updatedAt: at };
      await open.store.save(entitlement);
      // 반영한 뒤에 확인 처리(3일 안에 안 하면 구글이 환불) — 대기 중(pending) 결제는 결제가 끝난 뒤
      if (entitlement.status !== "pending") await (deps.acknowledgeGoogle ?? acknowledgeGoogleSubscription)({ packageName: APP_BUNDLE_ID, subscriptionId: line.productId!, purchaseToken: body.purchaseToken, accessToken: subscription.token, acknowledgementState: subscription.acknowledgementState });
      return { status: 200, body: { ok: true, current: shown(activeEntitlement([entitlement], deps.now()), deps.products) } };
    }
    return reply(400, "platform_required", "앱에서만 구독할 수 있어요.");
  } catch (error) {
    if (error instanceof AppleIapError || error instanceof GooglePlayIapError) return reply(error instanceof GooglePlayIapError ? error.status : 400, error.code, error.message);
    return reply(503, "unavailable", "지금은 구독을 확인할 수 없어요. 잠시 뒤 다시 해 주세요.");
  }
}

/*
 * App Store 서버 알림 → 구독 줄 고치기(대입: 애플 알림 종류 표 V2). 줄은 원래 거래 번호로 찾는다(완료 때 적힌 것).
 *   SUBSCRIBED · DID_RENEW · OFFER_REDEEMED · DID_CHANGE_RENEWAL_PREF   active + 새 만료 시각
 *   DID_FAIL_TO_RENEW / GRACE_PERIOD                                    grace(유예 중 이용 이어 줌)
 *   DID_FAIL_TO_RENEW(그 밖)                                            retry(결제 재시도 — 이용 멈춤)
 *   EXPIRED · GRACE_PERIOD_EXPIRED                                      expired
 *   REFUND · REVOKE                                                     revoked
 *   DID_CHANGE_RENEWAL_STATUS                                           자동 갱신 켜짐/꺼짐만(만료 전까지 이용)
 * 줄이 없으면(앱에서 완료하기 전에 알림이 먼저 옴) 'unknown' — 완료 때 영수증으로 적힌다.
 */
export async function appleSubscriptionNotice(transaction: AppleSubTransaction, type: string, subtype: string, store: SubscriptionStore, now: number): Promise<string> {
  const row = await store.find("ios", transaction.originalTransactionId || transaction.transactionId);
  if (!row) return "subscription_unknown";
  const expiresAt = transaction.expiresDate ? new Date(transaction.expiresDate).toISOString() : row.expiresAt;
  let next: Entitlement = { ...row, expiresAt, storeProduct: transaction.productId || row.storeProduct, updatedAt: new Date(now).toISOString() };
  switch (type) {
    case "SUBSCRIBED": case "DID_RENEW": case "OFFER_REDEEMED": case "DID_CHANGE_RENEWAL_PREF": next = { ...next, status: "active" }; break;
    case "DID_FAIL_TO_RENEW": next = { ...next, status: subtype === "GRACE_PERIOD" ? "grace" : "retry" }; break;
    case "EXPIRED": case "GRACE_PERIOD_EXPIRED": next = { ...next, status: "expired", autoRenew: false }; break;
    case "REFUND": case "REVOKE": next = { ...next, status: "revoked", autoRenew: false }; break;
    case "DID_CHANGE_RENEWAL_STATUS": next = { ...next, autoRenew: subtype !== "AUTO_RENEW_DISABLED" }; break;
    default: return "subscription_recorded";
  }
  await store.save(next);
  return `subscription_${next.status}`;
}

export { subProduct, subProductByStoreId, subProducts };
