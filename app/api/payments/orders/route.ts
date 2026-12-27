import { NextResponse } from "next/server";
import { requireAuthenticatedIdentity } from "../../../../lib/api-auth";
import { getPaymentOrder } from "../../../../lib/payments/repository";
import { MANUAL_TRANSFER_BANK } from "../../../../lib/payments/manual-transfer";
import { publicErrorMessage } from "../../../../lib/api-errors";
import { reorderTarget } from "../../../../lib/payments/reorder";

export async function POST(request: Request) {
  /*
   * 예전 계좌이체 신청 창구 — 사업계획서는 무료가 됐고(2026-12-27), 도메인 결제는 카드(/plan/pay)로만 받는다.
   * 이미 받은 계좌이체 주문의 조회(GET)·환불은 그대로 둔다.
   */
  void request;
  return NextResponse.json(
    { error: { code: "PAYMENT_METHOD_NOT_AVAILABLE", message: "계좌이체 신청은 끝났어요. 사업계획서는 이제 무료라 결제 없이 만들 수 있어요.", retryable: false } },
    { status: 410 },
  );
}

export async function GET(request: Request) {
  try {
    const orderId = new URL(request.url).searchParams.get("orderId")?.trim();
    if (!orderId) throw new Error("PAYMENT_ORDER_ID_REQUIRED");
    const identity = await requireAuthenticatedIdentity();
    const order = await getPaymentOrder(orderId, identity.hash);
    if (!order) {
      return NextResponse.json({ error: { code: "PAYMENT_ORDER_NOT_FOUND", message: "주문을 찾을 수 없어요." } }, { status: 404 });
    }
    return NextResponse.json({
      order: {
        orderId: order.orderId,
        amount: order.amount,
        orderName: order.orderName,
        status: order.status,
        projectId: order.projectId,
        depositorName: order.depositorName,
        expiresAt: order.expiresAt,
        confirmedAt: order.confirmedAt,
        depositReportedAt: order.depositReportedAt,
        cashReceiptType: order.cashReceiptType,
        cashReceiptStatus: order.cashReceiptStatus,
        /* 입금 기한이 지난 주문의 '새로 주문하기' — 같은 사업·같은 상품 결제 화면으로(대표 결정 r41). 모르면 null */
        reorder: reorderTarget(order.opportunity),
      },
      bankAccount: order.method === "TRANSFER" ? MANUAL_TRANSFER_BANK : null,
    }, { headers: { "Cache-Control": "private, no-store, max-age=0" } });
  } catch (error) {
    if (error instanceof Error && error.message === "ACCOUNT_LOGIN_REQUIRED") {
      return NextResponse.json({ error: { code: "ACCOUNT_LOGIN_REQUIRED", message: "주문을 확인하려면 로그인해 주세요." } }, { status: 401 });
    }
    return NextResponse.json({ error: { code: "PAYMENT_ORDER_LOAD_FAILED", message: publicErrorMessage(error, "주문을 불러오지 못했어요.") } }, { status: 400 });
  }
}
