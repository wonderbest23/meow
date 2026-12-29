import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
/* 공개 저장소: 입금 계좌번호 · 예금주를 코드 기본값으로 두지 않는다 — 운영 비밀값에서만(2026-12-01) */
{
  const transfer = readFileSync(new URL("../lib/payments/manual-transfer.ts", import.meta.url), "utf8");
  for (const key of ["BANK_NAME", "ACCOUNT_NUMBER", "ACCOUNT_HOLDER"]) assert.match(transfer, new RegExp(`process\\.env\\.MANUAL_TRANSFER_${key}\\?\\.trim\\(\\) \\|\\| ""`), `${key} 기본값 없음`);
  assert.doesNotMatch(transfer, /\d{3,4}-\d{2}-\d{5,7}/, "계좌번호 모양의 숫자가 코드에 없음");
  // 공개 설정 파일(wrangler.jsonc)에도 두지 않는다 — 여기 적은 값은 누구나 읽는다(2026-12-07)
  const publicConfig = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  assert.doesNotMatch(publicConfig, /"MANUAL_TRANSFER_[A-Z_]+"\s*:/, "입금 계좌 설정은 공개 설정 파일이 아니라 운영 비밀값에");
  // 안내 · 관리 화면의 '결제 가능'은 카드 결제 설정으로(계좌이체 설정을 보지 않음 — 계좌이체는 열지 않기로 결정)
  for (const file of ["app/api/platform/readiness/route.ts", "app/api/admin/legal/route.ts"]) {
    const source = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(source, /paymentsConfigured: nicepayConfigured\(\)/, file);
    assert.doesNotMatch(source, /manualTransferPaymentConfigured/, file);
  }
  // 손님이 보는 약관 두 화면은 결제 준비 상태를 아예 말하지 않는다(2026-12-29 — 운영자 화면만)
  for (const file of ["app/plan/info/page.tsx", "components/platform-legal-page.tsx"]) assert.doesNotMatch(readFileSync(new URL(`../${file}`, import.meta.url), "utf8"), /paymentsConfigured|LaunchReadiness|manualTransferPaymentConfigured/, file);
}
import {
  PACKAGE_AMOUNT,
  confirmPaymentSchema,
  createPaymentOrderSchema,
  manualTransferCustomerSchema,
} from "../lib/payments/domain";
import {
  cancelManualTransferOrder,
  completeManualTransferOrder,
  completePaymentOrder,
  createPaymentOrder,
  getPaymentOrder,
  markManualCashReceiptIssued,
  recordPaymentEvent,
  refundManualTransferOrder,
  reportManualTransferDeposit,
  syncPaymentFromProvider,
} from "../lib/payments/repository";
import { ensurePaidStarterLanding } from "../lib/landing/auto-publish";
import { getPublishedLandingBySlug } from "../lib/landing/repository";
import { getProject } from "../lib/project-repository";
import { approveNicepayPayment, cancelNicepayPayment, lookupNicepayPayment } from "../lib/payments/nicepay-client";

async function main() {
const opportunity = {
  id: "payment-test",
  title: "초기 창업 결제 확인",
  oneLiner: "서버 주문 검증",
  sector: "서비스",
  model: "디지털 서비스",
  customer: "초기 창업자",
  capital: "소액" as const,
  launchTime: "21일",
  revenue: "패키지",
  stage: "검증",
  riasec: [],
  founder: [],
  market: 70,
  novelty: 60,
  feasibility: 80,
  regulation: 20,
  skills: [],
  risk: "결제",
  firstTest: "주문",
  color: "#000",
};

assert.equal(createPaymentOrderSchema.safeParse({
  opportunity,
  founderProfile: {},
  method: "CARD",
  terms: { service: true, privacy: true, refund: false, aiLimitations: true },
}).success, false, "필수 약관 일부 미동의 주문은 거절해야 합니다.");
assert.equal(createPaymentOrderSchema.safeParse({
  opportunity,
  founderProfile: {},
  method: "CARD",
  terms: { service: true, privacy: true, refund: true, aiLimitations: true, digitalSupply: true },
}).success, false, "맞춤 제작 후 단순 변심 환불 제한에 별도 동의하지 않은 주문은 거절해야 합니다.");
assert.equal(createPaymentOrderSchema.safeParse({
  opportunity,
  founderProfile: {},
  method: "CARD",
  terms: { service: true, privacy: true, refund: true, aiLimitations: true, digitalSupply: true, personalizedDigitalNoRefund: true },
}).success, true, "모든 필수 항목과 맞춤 제작 환불 제한에 동의한 주문은 통과해야 합니다.");
assert.equal(manualTransferCustomerSchema.safeParse({
  depositorName: "김테스트",
  phone: "010-1234-5678",
  cashReceiptType: "PERSONAL",
  cashReceiptIdentifier: "010-1234-5678",
}).success, true, "개인 구매자는 휴대전화로 소득공제용 현금영수증을 신청할 수 있어야 합니다.");
assert.equal(manualTransferCustomerSchema.safeParse({
  depositorName: "김테스트",
  phone: "010-1234-5678",
  cashReceiptType: "BUSINESS",
  cashReceiptIdentifier: "12345",
}).success, false, "지출증빙 번호가 올바르지 않으면 주문을 거절해야 합니다.");

const guestTokenHash = "guest-hash-payment-test";
const order = await createPaymentOrder({
  guestTokenHash,
  ownerId: null,
  customerEmail: null,
  opportunity,
  founderProfile: { source: "test" },
  method: "CARD",
});
assert.equal(order.amount, PACKAGE_AMOUNT, "금액은 클라이언트 입력이 아니라 서버 상수여야 합니다.");
assert.equal(await getPaymentOrder(order.orderId, "other-guest"), null, "다른 브라우저 주문을 읽으면 안 됩니다.");
assert.equal(confirmPaymentSchema.safeParse({
  paymentKey: "valid-payment-key",
  orderId: order.orderId,
  amount: PACKAGE_AMOUNT - 1,
}).success, true, "스키마 통과 후 서버 저장 금액과 별도로 비교해야 합니다.");

const provider = {
  paymentKey: `test_${order.orderId}`,
  orderId: order.orderId,
  orderName: order.orderName,
  status: "TEST_DONE",
  totalAmount: order.amount,
  balanceAmount: order.amount,
  method: "카드",
  approvedAt: new Date().toISOString(),
};
const first = await completePaymentOrder({ order, provider, testPaid: true });
const starterLanding = await ensurePaidStarterLanding(first.project, guestTokenHash);
const publishedLanding = await getPublishedLandingBySlug(starterLanding.site.slug);
assert.equal(starterLanding.site.status, "published", "결제 완료 후 홈페이지가 바로 공개되어야 합니다.");
assert.equal(starterLanding.site.publishedVersion, 1);
assert.equal(publishedLanding?.config.leadCaptureEnabled, false, "사업자·개인정보 설정 전에는 개인정보를 받지 않아야 합니다.");
assert.ok(publishedLanding?.config.heroImageUrl, "업종별 대표 이미지가 포함되어야 합니다.");
assert.equal(starterLanding.publicPath, `/launch/${starterLanding.site.slug}`);
const completedOrder = await getPaymentOrder(order.orderId, guestTokenHash);
assert.ok(completedOrder?.projectId);
const second = await completePaymentOrder({
  order: completedOrder!,
  provider,
  testPaid: true,
});
assert.equal(first.project.id, second.project.id, "승인 재시도는 같은 프로젝트를 반환해야 합니다.");
assert.equal(first.project.paymentStatus, "test_paid");

const canceled = await syncPaymentFromProvider(completedOrder!, {
  ...provider,
  status: "CANCELED",
  balanceAmount: 0,
});
assert.equal(canceled.status, "canceled");
assert.equal((await getProject(first.project.id, guestTokenHash))?.paymentStatus, "refunded");

assert.equal(await recordPaymentEvent("same-transmission", "PAYMENT_STATUS_CHANGED", {}), true);
assert.equal(await recordPaymentEvent("same-transmission", "PAYMENT_STATUS_CHANGED", {}), false);

const transferGuestHash = "guest-hash-manual-transfer";
const transferOrder = await createPaymentOrder({
  guestTokenHash: transferGuestHash,
  ownerId: null,
  customerEmail: "buyer@example.com",
  opportunity: { ...opportunity, id: "manual-transfer-test", title: "계좌이체 창업 자료" },
  founderProfile: { source: "manual-transfer-test" },
  method: "TRANSFER",
  customer: {
    depositorName: "김테스트",
    phone: "010-1234-5678",
    cashReceiptType: "PERSONAL",
    cashReceiptIdentifier: "010-1234-5678",
  },
});
assert.equal(transferOrder.status, "awaiting_deposit");
assert.equal(transferOrder.cashReceiptStatus, "requested");
assert.equal(await getPaymentOrder(transferOrder.orderId, "other-guest"), null, "다른 사용자는 계좌이체 주문도 읽을 수 없어야 합니다.");

const reported = await reportManualTransferDeposit(transferOrder.orderId, transferGuestHash);
assert.equal(reported.status, "deposit_reported");
assert.ok(reported.depositReportedAt);

const manualCompleted = await completeManualTransferOrder(reported, "테스트 입금 확인");
assert.equal(manualCompleted.order.status, "done");
assert.equal(manualCompleted.project.paymentStatus, "paid");
const manualCompletedAgain = await completeManualTransferOrder(manualCompleted.order, "중복 확인");
assert.equal(manualCompletedAgain.project.id, manualCompleted.project.id, "관리자가 확인을 다시 눌러도 프로젝트는 하나만 생성해야 합니다.");

const receiptIssued = await markManualCashReceiptIssued(transferOrder.orderId, "홈택스 발급 완료");
assert.equal(receiptIssued.cashReceiptStatus, "issued");
assert.ok(receiptIssued.cashReceiptIssuedAt);
await assert.rejects(
  () => refundManualTransferOrder(transferOrder.orderId, ""),
  /REFUND_EXCEPTION_REASON_REQUIRED/,
  "제작 시작 후 환급은 법정 예외 사유를 기록해야 합니다.",
);
const refunded = await refundManualTransferOrder(transferOrder.orderId, "약정한 핵심 결과물 미제공 확인, 실제 계좌 환급 완료");
assert.equal(refunded.status, "refunded");
assert.equal((await getProject(manualCompleted.project.id, transferGuestHash))?.paymentStatus, "refunded");

const noIdentifierOrder = await createPaymentOrder({
  guestTokenHash: "guest-hash-no-receipt-number",
  ownerId: null,
  customerEmail: null,
  opportunity: { ...opportunity, id: "manual-transfer-no-number" },
  founderProfile: {},
  method: "TRANSFER",
  customer: { depositorName: "박테스트", phone: "010-9999-8888", cashReceiptType: "NONE", cashReceiptIdentifier: "" },
});
assert.equal(noIdentifierOrder.cashReceiptStatus, "requested", "구매자 번호가 없어도 현금영수증 발급 업무는 남아야 합니다.");
assert.equal(noIdentifierOrder.cashReceiptIdentifier, null);
const canceledTransfer = await cancelManualTransferOrder(noIdentifierOrder.orderId, "입금 전 고객 취소");
assert.equal(canceledTransfer.status, "canceled");

/*
 * 승인 뒤 기록 저장이 실패하면 돈만 빠져나간다.
 * 응답 유실을 실패나 자동 취소로 단정하지 않고 주문 확인 경로로 보낸다.
 */
{
  const src = readFileSync(new URL("../app/api/payments/plan/return/route.ts", import.meta.url), "utf8");
  assert.ok(src.includes("reconcileNicepayOrder"), "승인과 복구가 같은 처리 경로를 사용해야 한다");
  assert.ok(src.includes('status: "pending"'), "통신 오류는 확인 중으로 남겨야 한다");
  assert.ok(!src.includes("cancelNicepayPayment"), "DB 응답 유실만으로 승인된 주문을 취소하지 않는다");
}

/*
 * Cloudflare Workers 의 fetch 는 redirect "error" 를 받지 않고 던진다(문자 발송에서 운영 로그로 확인).
 * 나이스페이 승인·조회·취소는 "manual" 로 보내고, 3xx 는 따라가지 않고 실패로 남긴다.
 */
{
  const savedEnv = { ...process.env };
  const savedFetch = globalThis.fetch;
  Object.assign(process.env, { NICEPAY_ENVIRONMENT: "sandbox", NICEPAY_SANDBOX_CLIENT_KEY: "fixture-client", NICEPAY_SANDBOX_SECRET_KEY: "fixture-secret" });
  delete process.env.NICEPAY_CLIENT_KEY; delete process.env.NICEPAY_SECRET_KEY;
  const calls: Array<{ url: string; method?: string; redirect?: RequestRedirect; cache?: RequestCache; signal: boolean }> = [];
  let reply = () => Response.json({ resultCode: "0000", tid: "tid-1", orderId: "order-1", amount: 100, currency: "KRW", status: "paid" });
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method, redirect: init?.redirect, cache: init?.cache, signal: Boolean(init?.signal) });
    if (init?.redirect !== "manual") throw new TypeError('Invalid redirect value, must be one of "follow" or "manual"');
    return reply();
  }) as typeof fetch;
  try {
    assert.equal((await approveNicepayPayment("tid-1", 100)).ok, true, "Workers 가 받는 redirect 값으로 승인해야 한다");
    assert.equal((await lookupNicepayPayment("tid-1", 100)).ok, true, "Workers 가 받는 redirect 값으로 조회해야 한다");
    reply = () => Response.json({ resultCode: "0000" });
    assert.equal(await cancelNicepayPayment("tid-1", "테스트"), true, "Workers 가 받는 redirect 값으로 취소해야 한다");
    assert.deepEqual(calls.map(call => [call.method, call.redirect, call.cache, call.signal]), [
      ["POST", "manual", "no-store", true], ["GET", "manual", "no-store", true], ["POST", "manual", "no-store", true],
    ], "시간 제한·캐시 금지는 그대로 유지한다");

    calls.length = 0;
    reply = () => new Response(null, { status: 302, headers: { Location: "https://redirect.invalid/payments" } });
    await assert.rejects(() => approveNicepayPayment("tid-1", 100), /NICEPAY_REDIRECTED/, "승인 응답이 3xx 면 성공으로 보지 않는다");
    await assert.rejects(() => lookupNicepayPayment("tid-1", 100), /NICEPAY_REDIRECTED/, "조회 응답이 3xx 면 성공으로 보지 않는다");
    assert.equal(await cancelNicepayPayment("tid-1", "테스트"), false, "취소 응답이 3xx 면 취소되지 않은 것으로 본다");
    assert.equal(calls.length, 3, "다른 주소로 보내라는 답은 따라가지 않는다");
    assert.ok(calls.every(call => !call.url.includes("redirect.invalid")));
  } finally {
    globalThis.fetch = savedFetch;
    for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
    Object.assign(process.env, savedEnv);
  }
}

console.log(JSON.stringify({
  passed: 46,
  sample: {
    orderAmount: order.amount,
    orderStatus: canceled.status,
    projectIdStable: first.project.id === second.project.id,
    refunded: (await getProject(first.project.id, guestTokenHash))?.paymentStatus,
    starterHomepage: starterLanding.publicPath,
    manualTransferStatus: refunded.status,
    cashReceipt: receiptIssued.cashReceiptStatus,
  },
}, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
