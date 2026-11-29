import { landingEmailConfiguration, sendLandingLeadEmail, SUPPORT_FOOTER, withSupportReplyTo, type LeadEmailPayload } from "../landing/lead-email";
import { customerSmsConfig, sendRelayV4, stableEventId, type CustomerSmsConfig } from "../notify/customer-sms";
import { displayOrderName } from "./order-display";
import { formatKoreanDateTime, noticePhoneOf, paidProduct, PAYMENT_HISTORY_URL } from "./paid-notifications";

/*
 * 환불 완료 알림 — 손님에게(2026-11-29 운영 환불 시험: 결제 때는 메일과 문자가 둘 다 가는데 환불 때는 아무것도 가지 않았다).
 *   메일: 주문의 계정 이메일로. 같은 환불 요청은 Resend 가 같은 Idempotency-Key 를 한 번만 받는다.
 *   문자: 결제 화면에 휴대폰을 적은 주문만(결제 안내 문자와 같은 번호). 중계 v4 'refund-done' 고정 틀 — 문구는 중계가 만든다.
 *         예전 중계는 이 틀을 모르고 거절한다(EVENT_TYPE_INVALID) — 그때는 문자만 빠지고 메일은 그대로 간다.
 * 돈은 이미 돌아간 뒤에 부른다. 절대 던지지 않는다 — 알림 때문에 환불 처리가 실패하면 안 된다.
 */

export type RefundedOrder = { orderId: string; orderName: string; amount: number; method?: string | null; customerEmail: string | null; opportunity: Record<string, unknown> | null };
export type RefundNoticeInput = { requestId: string; order: RefundedOrder; refunded: number; full: boolean; card: boolean; at?: string };
export type RefundNoticeDependencies = {
  email: ReturnType<typeof landingEmailConfiguration>;
  sms: CustomerSmsConfig | null;
  smsTransport?: typeof fetch;
  emailTransport?: typeof fetch;
};
export type RefundNoticeResult = { buyerEmail: string; buyerSms: string };

const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;

export function buildRefundEmail(from: string, to: string, input: RefundNoticeInput): LeadEmailPayload {
  const name = displayOrderName(input.order.orderName);
  const at = formatKoreanDateTime(input.at ?? new Date().toISOString());
  return {
    from, to,
    subject: `[오늘창업] 환불이 완료됐어요 · ${name}`,
    text: [
      input.full ? "오늘창업 결제가 환불됐어요." : "오늘창업 결제의 일부가 환불됐어요.",
      "",
      `상품: ${name}`,
      `환불 금액: ${won(input.refunded)}${input.full ? "" : ` (결제 금액 ${won(input.order.amount)} 중)`}`,
      `주문번호: ${input.order.orderId}`,
      ...(at ? [`환불 처리 시각: ${at}`] : []),
      "",
      input.card ? "카드 결제는 취소로 돌려드렸어요. 카드사에 따라 실제 반영까지 영업일 기준 3~7일 걸릴 수 있어요." : "계좌로 돌려드렸어요.",
      ...(input.full ? ["환불된 상품은 더 이상 열리지 않아요."] : []),
      "",
      `결제 내역 보기: ${PAYMENT_HISTORY_URL}`,
      "",
      SUPPORT_FOOTER,
    ].join("\n"),
  };
}

export async function notifyRefundComplete(input: RefundNoticeInput, dependencies?: RefundNoticeDependencies): Promise<RefundNoticeResult> {
  const deps: RefundNoticeDependencies = dependencies ?? { email: landingEmailConfiguration(), sms: customerSmsConfig() };
  const result: RefundNoticeResult = { buyerEmail: "skipped", buyerSms: "skipped" };
  try {
    const row = { order_name: input.order.orderName, opportunity: input.order.opportunity };
    const emailTask = async () => {
      const to = input.order.customerEmail?.trim();
      if (!to || !deps.email) { result.buyerEmail = to ? "disabled" : "no_email"; return; }
      const sent = await sendLandingLeadEmail(withSupportReplyTo(buildRefundEmail(deps.email.from, to, input), deps.email), deps.email.key, `refund-receipt/${input.requestId}`, deps.emailTransport);
      result.buyerEmail = sent.ok ? "sent" : sent.code;
    };
    const smsTask = async () => {
      const phone = noticePhoneOf(row);
      if (!phone || !deps.sms) { result.buyerSms = phone ? "disabled" : "no_phone"; return; }
      const sent = await sendRelayV4(deps.sms, { eventId: await stableEventId(`refund-done:${input.requestId}`), eventType: "refund-done", recipient: phone, params: { product: paidProduct(row), amount: input.refunded, orderId: input.order.orderId } }, deps.smsTransport);
      result.buyerSms = `${sent.status}:${sent.code}`;
    };
    await Promise.allSettled([emailTask(), smsTask()]);
    console.info(`[refund-notice] buyerEmail=${result.buyerEmail} buyerSms=${result.buyerSms}`);
  } catch (error) {
    console.warn(`[refund-notice] 알림 건너뜀: ${error instanceof Error ? error.message : String(error)}`.slice(0, 200));
  }
  return result;
}
