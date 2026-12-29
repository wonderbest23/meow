import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "../../../../lib/account-auth";
import { listPaymentHistory } from "../../../../lib/payments/plan-orders";
import { createRefundRequest, listMyRefundRequests } from "../../../../lib/payments/refund-requests";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { notifyRefundRequested } from "../../../../lib/payments/refund-request-notify";

export const runtime = "nodejs";

// 환불 요청 — 본인 결제(done)에 한해 접수하고, 처리 현황을 조회한다.

const createSchema = z.object({
  orderId: z.string().trim().min(6).max(64),
  reason: z.string().trim().min(5).max(1000),
});

function privateJson(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}

export async function GET() {
  const user = await getAuthenticatedUser();
  if (!user) return privateJson({ error: { code: "AUTH_REQUIRED", message: "로그인이 필요해요." } }, { status: 401 });
  try {
    return privateJson({ requests: await listMyRefundRequests(user.id) });
  } catch {
    // 빈 목록으로 답하지 않는다 — 화면이 '환불 접수됨'을 지우고 '환불 요청' 단추를 다시 보였다
    return privateJson({ error: { code: "REFUND_LIST_UNAVAILABLE", message: "환불 상태를 확인하지 못했어요." } }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const limited = await enforceRateLimit("refund-request", request, { limit: 5, windowMs: 60 * 60_000 });
  if (limited) return limited;

  const user = await getAuthenticatedUser();
  if (!user) return privateJson({ error: { code: "AUTH_REQUIRED", message: "로그인이 필요해요." } }, { status: 401 });

  try {
    const parsed = createSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return privateJson({ error: { code: "INVALID_REQUEST", message: "환불할 주문을 다시 골라 주세요." } }, { status: 400 });
    const input = parsed.data;
    // 본인 주문·결제 완료 여부를 서버에서 검증한다 — 화면 값을 믿지 않는다
    const history = await listPaymentHistory(user.id);
    const order = history.find((item) => item.orderId === input.orderId);
    if (!order) return privateJson({ error: { code: "ORDER_NOT_FOUND", message: "본인 주문을 찾을 수 없어요." } }, { status: 404 });
    if (order.status !== "done") {
      return privateJson({ error: { code: "ORDER_NOT_REFUNDABLE", message: "결제 완료된 주문만 환불을 요청할 수 있어요." } }, { status: 400 });
    }
    // 앱(스토어)에서 결제한 주문은 우리가 돈을 돌려줄 수 없다 — 환불은 Apple·Google이 처리한다
    if (order.method === "APPLE_IAP" || order.method === "GOOGLE_IAP") {
      const store = order.method === "APPLE_IAP" ? "Apple(App Store)" : "Google Play";
      return privateJson({ error: { code: "STORE_REFUND_ONLY", message: `앱에서 결제한 주문은 ${store}에서 환불을 신청해 주세요.` } }, { status: 400 });
    }
    const created = await createRefundRequest({
      ownerId: user.id,
      customerEmail: user.email ?? "",
      orderId: order.orderId,
      orderName: order.orderName,
      amount: order.amount,
      reason: input.reason,
    });
    // 약관상 영업일 안에 처리해야 한다 — 운영자가 바로 알게 한다. 알림 실패는 접수 결과를 바꾸지 않는다.
    // 메일은 늘, 운영자 문자는 결제 알림과 같은 설정일 때 한 통 더(lib/payments/refund-request-notify)
    await notifyRefundRequested({ orderId: order.orderId, orderName: order.orderName, amount: order.amount, customerEmail: user.email ?? "", reason: input.reason });
    return privateJson({ request: created });
  } catch (error) {
    const code = error instanceof Error ? error.message : "REFUND_REQUEST_FAILED";
    const messages: Record<string, string> = {
      REFUND_ALREADY_REQUESTED: "이미 환불을 요청한 주문이에요. 처리 결과를 기다려 주세요.",
      REFUND_STORE_UNAVAILABLE: "지금은 환불 요청을 받을 수 없어요. 고객센터로 문의해 주세요.",
    };
    const known = messages[code];
    return privateJson(
      { error: { code, message: known ?? "환불 요청을 접수하지 못했어요. 잠시 후 다시 시도해 주세요." } },
      { status: known ? 400 : 500 },
    );
  }
}
