import { NextResponse } from "next/server";
import { requireAuthenticatedIdentity } from "../../../../../lib/api-auth";
import { createPlanOrder, paidHomepagePlanIds, domainEntitlement, productName, sellableProduct, PLAN_PRODUCT_NAME, type SellableProduct } from "../../../../../lib/payments/plan-orders";
import { planNotInMyList, purchaseBlocked } from "../../../../../lib/payments/purchase-rules";
import { nicepayClientKey, nicepayConfigured, nicepaySdkUrl } from "../../../../../lib/payments/nicepay-client";
import { evaluatePlatformLaunchReadiness } from "../../../../../lib/platform-legal/domain";
import { getPlatformLegalSettings } from "../../../../../lib/platform-legal/repository";
import { authConfigured } from "../../../../../lib/account-auth";
import { normalizePurchaseDomain, validateRegistrant } from "../../../../../lib/landing/domain-purchase";
import { checkDomainAvailability } from "../../../../../lib/landing/domain-availability";
import { cloudflareSaasConfigured } from "../../../../../lib/landing/custom-domain";
import { normalizeAlertPhone } from "../../../../../lib/notify/customer-sms";
import { prepareTalkCreditOrder } from "../../../../../lib/credits/checkout";
import { TALK_CREDIT_PRODUCT } from "../../../../../lib/credits/orders";

export const runtime = "nodejs";

const CARD_TERMS_KEYS = ["service", "privacy", "aiLimitations", "refund", "digitalSupply", "personalizedDigitalNoRefund"] as const;

// 결제창을 띄우기 전 단계.
// 주문번호와 금액을 서버가 먼저 정해 두고, 클라이언트에는 그것만 넘긴다.
// (금액을 브라우저에서 만들지 않게 하려는 것)

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { planId?: string; planType?: string; product?: string; domain?: string; noticePhone?: string; registrant?: unknown; terms?: Record<string, unknown> };
  /* 결제 안내 문자 받을 휴대폰(선택) — 비우면 문자 없이 메일만. 적었는데 틀리면 결제 전에 알려 고치게 한다 */
  const rawPhone = typeof body.noticePhone === "string" ? body.noticePhone.slice(0, 30) : "";
  const noticePhone = rawPhone.trim() ? normalizeAlertPhone(rawPhone) : null;
  if (rawPhone.trim() && !noticePhone) {
    return NextResponse.json({ error: "phone_invalid", message: "휴대폰 번호를 010으로 시작하는 11자리로 적어 주세요. 비워 둬도 결제할 수 있어요." }, { status: 400 });
  }
  // 결제 전 필수 확인(약관·개인정보·AI 안내·환불 기준·제공 시점·청약철회 제한)은 계좌이체 주문과 같게 서버에서도 확인한다.
  if (!CARD_TERMS_KEYS.every((key) => body.terms?.[key] === true)) {
    return NextResponse.json({ error: "terms_required", message: "결제 전 필수 항목에 모두 동의해 주세요." }, { status: 400 });
  }
  // 계획서와 홈페이지는 별개 상품이다 — 어느 쪽 결제인지 여기서 갈린다
  /*
   * 판매를 마친 상품 — 다시 생성 10회(2026-11-30: 결제한 계획서는 AI로 다시 쓰지 않는다) · AI 수정 토큰(2026-10-08).
   * 알 수 없는 상품을 계획서 값으로 받지 않게 여기서 끊는다(예전 화면이 product=regen 으로 와도 49,000원 계획서 결제로 바뀌지 않게).
   */
  if (body.product === "regen" || body.product === "tokens") return NextResponse.json({ error: "product_closed", message: body.product === "regen" ? "다시 생성 횟수는 더 이상 팔지 않아요. 결제한 사업계획서는 글을 직접 고칠 수 있어요." : "AI 수정 토큰은 지금 판매하지 않아요." }, { status: 410 });
  // 대화 크레딧(요금제 · 충전 · 쿠폰) — 따로 떨어진 길(lib/credits/checkout.ts). 아래 계획서 · 홈페이지 · 도메인 길은 그대로
  if (body.product === TALK_CREDIT_PRODUCT) return prepareTalkCreditOrder(body as Record<string, unknown>);
  const product: SellableProduct = sellableProduct(body.product) ?? "plan";
  const planId = typeof body.planId === "string" ? body.planId.slice(0, 60) : "";
  const planType = typeof body.planType === "string" ? body.planType.slice(0, 120) : "";
  /*
   * 문서 종류(planType)는 계획서 값(종류별 가격)을 정할 때만 쓴다.
   * 홈페이지에서 여는 도메인·토큰 결제는 종류를 모르고 오므로, 예전처럼 모든 상품에 요구하면 결제가 늘 막혔다.
   */
  if (!planId || (product === "plan" && !planType)) {
    return NextResponse.json({ error: "plan_required", message: "결제할 사업 정보가 없어요. 사업계획서 화면에서 다시 시도해 주세요." }, { status: 400 });
  }
  /* 도메인 구매 대행은 살 주소가 있어야 한다(.com·.kr·.co.kr) */
  const purchaseDomain = product === "domain-purchase" ? normalizePurchaseDomain(typeof body.domain === "string" ? body.domain : "") : null;
  // 도메인 구매는 이용자 명의로 등록한다 — 결제 전에 명의자 정보를 받는다(.com 은 결제 직후 자동 등록에 그대로 쓴다)
  let renewal = false;
  const registrant = product === "domain-purchase" ? validateRegistrant(body.registrant) : null;
  if (registrant && !registrant.ok) return NextResponse.json({ error: "registrant_invalid", message: registrant.message }, { status: 400 });
  if (product === "domain-purchase" && !purchaseDomain) {
    return NextResponse.json({ error: "domain_required", message: "살 도메인 주소를 확인해 주세요. .com, .kr, .co.kr 주소만 대신 사 드릴 수 있어요." }, { status: 400 });
  }

  let identity: Awaited<ReturnType<typeof requireAuthenticatedIdentity>>;
  try {
    identity = await requireAuthenticatedIdentity();
  } catch {
    return NextResponse.json({ error: "login_required", message: "로그인한 뒤에 결제할 수 있어요." }, { status: 401 });
  }

  if (!nicepayConfigured()) {
    return NextResponse.json(
      { error: "payments_unavailable", message: "아직 결제를 열기 전이에요. 결제가 열리면 바로 결제할 수 있어요. 궁금한 점은 고객센터로 남겨 주세요." },
      { status: 503 },
    );
  }

  // 카드 결제도 계좌이체 주문과 같은 출시 조건(사업자·통신판매업 표시, 인증, 결제 설정)을 통과해야 연다.
  const readiness = evaluatePlatformLaunchReadiness(await getPlatformLegalSettings(), { authConfigured: authConfigured(), paymentsConfigured: true });
  if (!readiness.paymentAllowed) {
    return NextResponse.json(
      { error: "paid_launch_blocked", message: "아직 결제를 열기 전이에요. 결제가 열리면 바로 결제할 수 있어요. 궁금한 점은 고객센터로 남겨 주세요." },
      { status: 503 },
    );
  }

  if (!identity.userId) {
    return NextResponse.json({ error: "login_required", message: "로그인한 뒤에 결제할 수 있어요." }, { status: 401 });
  }

  if (product === "domain" || product === "domain-purchase") {
    // 지운 문서·남의 문서 번호로는 도메인도 결제하지 않는다(계획서·홈페이지와 같은 확인)
    const missing = await planNotInMyList(planId, identity.hash);
    if (missing) return missing;
    if (!(await paidHomepagePlanIds(identity.userId)).has(planId)) {
      return NextResponse.json({ error: "homepage_required", message: "홈페이지를 먼저 열어야 도메인을 연결할 수 있어요." }, { status: 409 });
    }
    const ent = await domainEntitlement(identity.userId, planId);
    // 이미 사 드린 주소를 다시 결제하면 갱신 — 새로 등록하지 않고(자동 등록·연결 알림 건너뜀) 운영자에게 '갱신'으로 알린다
    renewal = Boolean(purchaseDomain && ent.purchase?.domain === purchaseDomain);
    // 오픈 범위(2026-10-08): 새 도메인 대신 사 드리기는 받지 않는다(자동 등록 미검증·.kr 은 손으로 처리) — 이미 사 드린 주소의 갱신만
    if (product === "domain-purchase" && !renewal) {
      return NextResponse.json({ error: "product_closed", message: "도메인을 대신 사 드리는 서비스는 지금 받지 않아요. 이미 가진 도메인은 연결할 수 있어요." }, { status: 410 });
    }
    // 연결 설정(Cloudflare)이 없으면 결제만 받고 연결을 못 한다 — 결제 전에 막는다
    if (!cloudflareSaasConfigured()) {
      return NextResponse.json({ error: "domain_unavailable", message: "도메인 연결을 지금 준비하고 있어요. 잠시 후 다시 시도해 주세요." }, { status: 503 });
    }
    /* 만료 30일 전부터 갱신을 받는다 — 그 전에는 이미 산 것 */
    if (ent.active && ent.expiresAt && new Date(ent.expiresAt).getTime() - Date.now() > 30 * 86_400_000) {
      return NextResponse.json({ error: "already_paid", message: `이미 연결해 쓰고 있어요(${ent.expiresAt.slice(0, 10)}까지). 끝나기 30일 전부터 갱신할 수 있어요.` }, { status: 409 });
    }
    /* 새로 살 주소가 이미 남의 것이면 받지 않는다(우리가 사 준 주소의 갱신은 예외) */
    if (purchaseDomain && ent.purchase?.domain !== purchaseDomain && (await checkDomainAvailability(purchaseDomain)) === "taken") {
      return NextResponse.json({ error: "domain_taken", message: `${purchaseDomain} 은(는) 이미 다른 사람이 등록한 주소예요. 다른 주소를 골라 주세요.` }, { status: 409 });
    }
  } else {
    // 계획서·묶음·홈페이지 — 앱 인앱결제와 같은 규칙(lib/payments/purchase-rules.ts)
    const blocked = await purchaseBlocked(product, planId, { userId: identity.userId, hash: identity.hash });
    if (blocked) return blocked;
  }

  try {
    const order = await createPlanOrder({
      ownerId: identity.userId,
      guestTokenHash: identity.hash,
      customerEmail: identity.email,
      planId,
      planType,
      product,
      terms: Object.fromEntries(CARD_TERMS_KEYS.map((key) => [key, true])),
      ...(purchaseDomain ? { domainRequest: { domain: purchaseDomain, status: "requested" as const, ...(registrant?.ok ? { registrant: registrant.value } : {}), ...(renewal ? { renewal: true } : {}) } } : {}),
      ...(noticePhone ? { noticePhone } : {}),
    });
    return NextResponse.json(
      {
        clientId: nicepayClientKey(),
        sdkUrl: nicepaySdkUrl(),
        orderId: order.orderId,
        amount: order.amount,
        goodsName: (product === "plan" ? `${PLAN_PRODUCT_NAME} · ${planType}` : productName(product)).slice(0, 40),
        buyerEmail: identity.email,
      },
      { headers: { "Cache-Control": "private, no-store, max-age=0" } },
    );
  } catch {
    return NextResponse.json({ error: "order_failed", message: "결제를 시작하지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
}
