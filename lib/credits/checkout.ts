import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { authConfigured } from "../account-auth";
import { agentDeps } from "../agent/remote/server";
import { requireAuthenticatedIdentity } from "../api-auth";
import { nicepayClientKey, nicepayConfigured, nicepaySdkUrl } from "../payments/nicepay-client";
import { TERMS_VERSION } from "../payments/domain";
import { getServerSupabase } from "../persistence";
import { evaluatePlatformLaunchReadiness } from "../platform-legal/domain";
import { getPlatformLegalSettings } from "../platform-legal/repository";
import { creditConfig } from "./config";
import { creditOrderName, sellableCreditProduct, TALK_CREDIT_PRODUCT, type CreditProduct } from "./orders";

/*
 * 대화 크레딧 웹 결제 준비 — 기존 나이스페이 결제 길(POST /api/payments/plan/prepare)에 상품 종류 'talk-credits' 를 더한다.
 * 계획서 · 묶음 · 홈페이지 · 도메인 결제 코드는 그대로다: 결제 준비가 product === "talk-credits" 일 때만 여기로 넘긴다.
 * 승인 · 돌아오기 · 환불은 기존 길 그대로(주문은 payment_orders 한 줄 — 승인되면 done, 환불되면 refunded → 산 크레딧은 끝난 주문에서만 읽으므로 저절로 빠진다).
 * 문: 결제와 같은 조건(로그인 · 나이스페이 열쇠 · 출시 조건 · 필수 동의 6개) + TALK_CREDITS_ENABLED · 숫자 설정 · 운영자 + 그 상품의 가격이 설정돼 있을 때만.
 */
const CARD_TERMS_KEYS = ["service", "privacy", "aiLimitations", "refund", "digitalSupply", "personalizedDigitalNoRefund"] as const;
const closed = () => NextResponse.json({ error: "product_closed", message: "이 상품은 아직 팔지 않아요." }, { status: 410 });

export async function createCreditOrder(input: { ownerId: string; guestTokenHash: string; customerEmail: string | null; product: CreditProduct }) {
  const orderId = `PB-${Date.now().toString(36)}-${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const order = { orderId, amount: input.product.price!, orderName: creditOrderName(input.product.credit) };
  const supabase = getServerSupabase();
  if (!supabase) return order;
  const now = new Date();
  const { error } = await supabase.from("payment_orders").insert({
    id: randomUUID(), order_id: orderId, guest_token_hash: input.guestTokenHash, amount: order.amount, currency: "KRW", order_name: order.orderName,
    owner_id: input.ownerId, customer_email: input.customerEmail, method: "CARD", status: "created",
    opportunity: { product: TALK_CREDIT_PRODUCT, creditProduct: input.product.id, credit: input.product.credit, terms: Object.fromEntries(CARD_TERMS_KEYS.map((key) => [key, true])) },
    founder_profile: {}, terms_version: TERMS_VERSION, terms_agreed_at: now.toISOString(), expires_at: new Date(now.getTime() + 30 * 60_000).toISOString(),
  });
  if (error) throw error;
  return order;
}

export async function prepareTalkCreditOrder(body: Record<string, unknown>): Promise<NextResponse> {
  const config = creditConfig();
  const product = config ? sellableCreditProduct(config, body.creditProduct) : null;
  if (!product) return closed();
  let identity: Awaited<ReturnType<typeof requireAuthenticatedIdentity>>;
  try { identity = await requireAuthenticatedIdentity(); } catch { return NextResponse.json({ error: "login_required", message: "로그인한 뒤에 결제할 수 있어요." }, { status: 401 }); }
  if (!identity.userId) return NextResponse.json({ error: "login_required", message: "로그인한 뒤에 결제할 수 있어요." }, { status: 401 });
  // 운영자만(스위치를 켠 동안) — 손님에게 여는 것은 약관 검토 뒤
  if (!agentDeps.isOperator(identity.email)) return closed();
  if (!nicepayConfigured()) return NextResponse.json({ error: "payments_unavailable", message: "아직 결제를 열기 전이에요." }, { status: 503 });
  const readiness = evaluatePlatformLaunchReadiness(await getPlatformLegalSettings(), { authConfigured: authConfigured(), paymentsConfigured: true });
  if (!readiness.paymentAllowed) return NextResponse.json({ error: "paid_launch_blocked", message: "아직 결제를 열기 전이에요." }, { status: 503 });
  try {
    const order = await createCreditOrder({ ownerId: identity.userId, guestTokenHash: identity.hash, customerEmail: identity.email, product });
    return NextResponse.json({ clientId: nicepayClientKey(), sdkUrl: nicepaySdkUrl(), orderId: order.orderId, amount: order.amount, goodsName: order.orderName.slice(0, 40), buyerEmail: identity.email }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch {
    return NextResponse.json({ error: "order_failed", message: "결제를 시작하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
}
