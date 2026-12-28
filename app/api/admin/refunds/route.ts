import { NextResponse } from "next/server";
import { z } from "zod";
import { getRefundRequest, listAllRefundRequests } from "../../../../lib/payments/refund-requests";
import { refundBasis } from "../../../../lib/payments/refund-basis";
import { RefundError, completeRefundRequest, recoverStuckRefund, rejectRefundRequest } from "../../../../lib/payments/refund-execution";
import { scheduleDomainAutoRegistration } from "../../../../lib/payments/paid-notice-schedule";
import { hasAdminSession } from "../../../../lib/support-chat/admin-auth";

export const runtime = "nodejs";

// 어드민 환불 접수함 — 목록 조회와 처리(환불 완료: 카드 취소까지 / 거절).

const patchSchema = z.object({
  id: z.string().uuid(),
  /** recover — '처리 중'에 멈춘 요청 마무리 */
  status: z.enum(["done", "rejected", "recover"]),
  note: z.string().trim().max(500).default(""),
  /** 환불 금액(원). 비우면 요청 금액 전액 */
  amount: z.number().int().positive().optional(),
  /** 옛 계좌이체 주문 — 관리자가 계좌로 직접 돌려준 뒤 기록만 */
  manualTransfer: z.boolean().optional(),
});

function privateJson(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}

async function authorize() {
  if (await hasAdminSession("support")) return null;
  return privateJson({ error: { code: "ADMIN_AUTH_REQUIRED", message: "관리자 로그인이 필요해요." } }, { status: 401 });
}

export async function GET(request: Request) {
  const unauthorized = await authorize();
  if (unauthorized) return unauthorized;
  // ?basis=요청id — 그 요청의 환불 판단 근거(결제일·사용량·약관대로 계산한 제안 금액)
  const basisFor = new URL(request.url).searchParams.get("basis");
  if (basisFor) {
    if (!z.string().uuid().safeParse(basisFor).success) return privateJson({ error: { code: "BAD_REQUEST", message: "요청을 다시 골라 주세요." } }, { status: 400 });
    try { return privateJson({ basis: await refundBasis(basisFor) }); }
    catch (error) { console.error("[admin/refunds] basis failed", error); return privateJson({ basis: null }); }
  }
  try {
    return privateJson({ requests: await listAllRefundRequests() });
  } catch (error) {
    console.error("[admin/refunds] list failed", error);
    return privateJson({ error: { code: "REFUND_LIST_FAILED", message: "환불 요청을 불러오지 못했어요. 잠시 후 새로고침해 주세요." } }, { status: 503 });
  }
}

export async function PATCH(request: Request) {
  const unauthorized = await authorize();
  if (unauthorized) return unauthorized;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return privateJson({ error: { code: "BAD_REQUEST", message: "처리 내용을 확인해 주세요(금액은 숫자, 메모는 500자 이내)." } }, { status: 400 });
  const input = parsed.data;
  try {
    if (input.status === "rejected") {
      const rejected = await rejectRefundRequest(input.id, input.note);
      // 환불 요청 때문에 세워 둔 도메인 등록을 이어서 시작한다(도메인이 든 주문이 아니면 아무 일도 하지 않는다)
      scheduleDomainAutoRegistration(rejected.orderId);
      return privateJson({ request: rejected });
    }
    if (input.status === "recover") return privateJson({ request: await recoverStuckRefund(input.id) });
    const current = await getRefundRequest(input.id);
    return privateJson({ request: await completeRefundRequest(input.id, { amount: input.amount ?? current?.amount ?? 0, note: input.note, manualTransfer: input.manualTransfer }) });
  } catch (error) {
    if (error instanceof RefundError) return privateJson({ error: { code: "REFUND_UPDATE_FAILED", message: error.message } }, { status: error.status });
    console.error("[admin/refunds] update failed", error);
    return privateJson({ error: { code: "REFUND_UPDATE_FAILED", message: "환불을 처리하지 못했어요. 새로고침한 뒤 상태를 확인해 주세요." } }, { status: 500 });
  }
}
