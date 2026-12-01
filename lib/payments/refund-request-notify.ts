import { notifyOperator } from "../ops-alerts";
import { operatorRelayConfig, sendRelayV4, stableEventId, type CustomerSmsConfig, type CustomerSmsResult } from "../notify/customer-sms";
import { paidProduct } from "./paid-notifications";

/*
 * 환불 요청 접수 알림(2026-12-02 사장님: 환불 요청이 오면 문자·메일로 바로 알기) — 약관상 영업일 안에 처리해야 한다.
 * 메일은 늘 보내고(예전 그대로), 운영자 문자는 결제 알림과 같은 설정(operatorRelayConfig)일 때 중계 고정 문구로 한 통 더.
 * 같은 주문의 요청은 같은 eventId 라 다시 보내도 중계가 한 번만 보낸다. 알림 실패는 접수 결과를 바꾸지 않는다(던지지 않음).
 */
export type RefundRequestNotice = { orderId: string; orderName: string; amount: number; customerEmail: string; reason: string };
export type RefundRequestNotifyDeps = {
  operator: (CustomerSmsConfig & { ownerPhone: string }) | null;
  send: (config: CustomerSmsConfig, input: Parameters<typeof sendRelayV4>[1]) => Promise<CustomerSmsResult>;
  email: (subject: string, lines: string[]) => Promise<void>;
};

export async function notifyRefundRequested(notice: RefundRequestNotice, deps: RefundRequestNotifyDeps = { operator: operatorRelayConfig(), send: (config, input) => sendRelayV4(config, input), email: notifyOperator }): Promise<{ email: "sent"; sms: string }> {
  let sms = "disabled";
  if (deps.operator) {
    try {
      const sent = await deps.send(deps.operator, {
        eventId: await stableEventId(`refund-requested:${notice.orderId}`), eventType: "refund-requested", ownerPhone: deps.operator.ownerPhone,
        params: { product: paidProduct({ order_name: notice.orderName, opportunity: null }), amount: notice.amount, orderId: notice.orderId },
      });
      sms = `${sent.status}:${sent.code}`;
    } catch { sms = "error"; }
  }
  await deps.email("환불 요청이 접수됐습니다", [
    `주문: ${notice.orderName} (${notice.orderId})`,
    `금액: ${notice.amount.toLocaleString("ko-KR")}원`,
    `고객: ${notice.customerEmail || "(이메일 없음)"}`,
    `사유: ${notice.reason.slice(0, 800)}`,
    "",
    "처리하기: https://oneulstart.com/admin/refunds",
    ...(sms === "disabled" ? [] : sms.startsWith("accepted") || sms.startsWith("test_accepted") ? ["(같은 내용을 문자로도 보냈어요)"] : [`(문자 알림은 보내지 못했어요: ${sms})`]),
  ]);
  console.info("[refund-request] notified", JSON.stringify({ sms }));
  return { email: "sent", sms };
}
