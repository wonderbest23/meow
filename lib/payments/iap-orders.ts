import { randomUUID } from "node:crypto";
import { getServerSupabase } from "../persistence";
import { LEGACY_BUNDLE_IAP_AMOUNT, LEGACY_HOMEPAGE_IAP_AMOUNT, LEGACY_IAP_TERMS_MARKER, PREVIOUS_TERMS_FROM_MS, PREVIOUS_TERMS_VERSION, TERMS_VERSION } from "./domain";
import type { IapCompletionProduct } from "./iap-products";
import { productAmount, productName } from "./plan-orders";
import { isProductionPaymentRuntime } from "./production-runtime";
import { isEditorPreviewAccount } from "../landing/editor-preview";

/*
 * 스토어(애플·구글)가 확인해 준 결제를 우리 결제 기록(payment_orders)에 남긴다.
 *
 * 카드 결제와 같은 표에 '완료(done)'로 넣기 때문에 계획서·홈페이지 열림 확인(paidPlanEntitlement 등)은 바꾸지 않아도 된다.
 * 주문번호는 스토어 거래 번호로 정한다 — 같은 영수증을 두 번 보내도 한 번만 반영되고(주문번호 unique),
 * 다른 계정이 남의 영수증을 쓰려 하면 거절한다.
 * 금액은 손님이 스토어에서 낸 값으로 남긴다(iapOrderAmount). 스토어 수수료를 뺀 정산액이 아니다 — 정산은 스토어 보고서로 본다.
 */
export type IapRecordInput = {
  platform: "ios" | "android";
  /** 애플 transactionId, 구글 orderId */
  storeTransactionId: string;
  product: IapCompletionProduct;
  planId: string;
  planType: string;
  userId: string;
  guestTokenHash: string;
  email: string | null;
  /** 애플 Production/Sandbox — 심사·테스트 결제(Sandbox)도 기록은 하되 표시해 둔다 */
  environment: string;
  raw: Record<string, unknown>;
  /** 스토어가 알려 준 결제 시각(ms) — 판매를 마친 상품의 약관 판을 고를 때 쓴다 */
  purchasedAt?: number | null;
  /** 서명을 확인한 영수증이 말하는 값 — 애플만 준다(구글 구매 조회에는 값이 없다) */
  paid?: StorePaid | null;
};

/** 스토어 영수증의 값 — 애플 price 는 그 나라 돈의 1,000배 정수다(4,900원 = 4900000) */
export type StorePaid = { price?: number | null; currency?: string | null };

export class IapOrderError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 409) { super(message); }
}

export function iapOrderId(platform: "ios" | "android", storeTransactionId: string) {
  return `IAP-${platform === "ios" ? "A" : "G"}-${storeTransactionId.replace(/[^A-Za-z0-9.-]/g, "").slice(0, 52)}`;
}

/*
 * 운영에서 애플 시험 결제(Sandbox·TestFlight)로 이용 권한을 받아도 되는 계정.
 *
 * 시험 결제는 돈이 오가지 않는다. 예전엔 운영에서도 '완료'로 저장돼, TestFlight 앱만 있으면 돈 없이 유료 기능이 열렸다.
 * 앱 심사(App Review)는 시험 결제로 구매 흐름을 확인하므로, 심사용 데모 계정 이메일을
 * IAP_SANDBOX_ALLOWED_EMAILS(쉼표 구분)에 넣어 두어야 심사 중 결제가 열린다.
 * 운영자 테스트 계정(HOMEPAGE_EDITOR_PREVIEW_EMAILS 또는 기본 목록, lib/landing/editor-preview.ts)도 허용한다.
 * 스테이징·프리런치·로컬 개발에서는 막지 않는다(isProductionPaymentRuntime).
 */
export function sandboxPurchaseAllowed(email: string | null | undefined, env: { IAP_SANDBOX_ALLOWED_EMAILS?: string } = { IAP_SANDBOX_ALLOWED_EMAILS: process.env.IAP_SANDBOX_ALLOWED_EMAILS }): boolean {
  const normalized = email?.trim().toLowerCase();
  if (!normalized) return false;
  const list = (env.IAP_SANDBOX_ALLOWED_EMAILS ?? "").split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  return list.includes(normalized) || isEditorPreviewAccount(normalized);
}

/** 이 결제를 운영에서 받아도 되는지 — 애플 시험 결제는 허용 목록 계정만. 구글 시험 결제(라이선스 테스터)는 예전 그대로 */
export function iapEnvironmentAllowed(input: Pick<IapRecordInput, "platform" | "environment" | "email">, production = isProductionPaymentRuntime()): boolean {
  if (!production || input.platform !== "ios") return true;
  if (input.environment === "Production") return true;
  return sandboxPurchaseAllowed(input.email);
}

/**
 * 주문에 적을 금액 — 영수증이 원화 값을 말하면 그 값(스토어 값과 가격표가 다를 때도 실제로 낸 돈이 남는다).
 * 말하지 않으면 가격표 값, 판매를 마친 묶음 · 홈페이지는 결제했던 예전 값.
 */
export function iapOrderAmount(product: IapCompletionProduct, planType: string, paid?: StorePaid | null): number {
  const won = paid?.currency === "KRW" && typeof paid.price === "number" ? paid.price / 1000 : 0;
  if (Number.isSafeInteger(won) && won > 0) return won;
  if (product === "bundle") return LEGACY_BUNDLE_IAP_AMOUNT;
  if (product === "homepage") return LEGACY_HOMEPAGE_IAP_AMOUNT;
  return productAmount(product, planType);
}

/** 주문에 적을 약관 판 — 판매를 마친 묶음 · 홈페이지는 새 약관으로 판 적이 없어 결제 당시 판(모르면 예전 판 표시) */
export function iapTermsVersion(product: IapCompletionProduct, purchasedAt?: number | null): string {
  if (product !== "bundle" && product !== "homepage") return TERMS_VERSION;
  return typeof purchasedAt === "number" && Number.isFinite(purchasedAt) && purchasedAt >= PREVIOUS_TERMS_FROM_MS ? PREVIOUS_TERMS_VERSION : LEGACY_IAP_TERMS_MARKER;
}

/** 결제를 기록한다. 이미 같은 계정으로 기록된 거래면 그대로 성공으로 본다(재시도 안전) */
export async function recordIapPurchase(input: IapRecordInput): Promise<{ orderId: string; firstCompletion: boolean }> {
  const orderId = iapOrderId(input.platform, input.storeTransactionId);
  if (!iapEnvironmentAllowed(input)) {
    console.error("[iap-orders]", JSON.stringify({ event: "sandbox_rejected", platform: input.platform, environment: input.environment, product: input.product }));
    throw new IapOrderError("IAP_SANDBOX_NOT_ALLOWED", "시험(샌드박스) 결제라 이용 권한을 열 수 없어요. 실제 결제는 App Store 정식 앱에서 해 주세요.", 403);
  }
  const supabase = getServerSupabase();
  if (!supabase) throw new IapOrderError("IAP_STORE_UNAVAILABLE", "결제 기록 저장소에 연결하지 못했습니다.", 503);
  const now = new Date().toISOString();
  const amount = iapOrderAmount(input.product, input.planType, input.paid);
  const { error } = await supabase.from("payment_orders").insert({
    id: randomUUID(),
    order_id: orderId,
    guest_token_hash: input.guestTokenHash,
    amount,
    currency: "KRW",
    order_name: productName(input.product),
    owner_id: input.userId,
    customer_email: input.email,
    method: input.platform === "ios" ? "APPLE_IAP" : "GOOGLE_IAP",
    status: "done",
    provider_status: `${input.platform === "ios" ? "APPLE" : "GOOGLE"}_${input.environment.toUpperCase()}`,
    payment_key: `${input.platform}:${input.storeTransactionId}`.slice(0, 200),
    opportunity: { planId: input.planId, planType: input.planType, product: input.product, iap: { platform: input.platform, environment: input.environment } },
    founder_profile: {},
    terms_version: iapTermsVersion(input.product, input.purchasedAt),
    terms_agreed_at: now,
    expires_at: now,
    confirmed_at: now,
    raw_response: input.raw,
  });
  let firstCompletion = true;
  if (error) {
    if (error.code !== "23505") throw error;
    // 같은 거래가 이미 있다 — 같은 계정이면 재시도로 보고, 아니면 남의 영수증이다
    const { data } = await supabase.from("payment_orders").select("owner_id, opportunity, status").eq("order_id", orderId).maybeSingle();
    const existing = data as { owner_id?: string; opportunity?: { planId?: string; product?: string }; status?: string } | null;
    if (!existing || existing.owner_id !== input.userId) throw new IapOrderError("IAP_RECEIPT_USED", "이미 다른 계정에 반영된 결제입니다.");
    if (existing.opportunity?.planId !== input.planId || existing.opportunity?.product !== input.product) throw new IapOrderError("IAP_RECEIPT_USED", "이미 다른 사업에 반영된 결제입니다.");
    firstCompletion = false;
  }
  return { orderId, firstCompletion };
}
