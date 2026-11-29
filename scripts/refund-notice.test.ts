import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildRefundEmail, notifyRefundComplete } from "../lib/payments/refund-notifications";

/*
 * 환불 완료 알림(손님) — 메일은 계정 이메일로, 문자는 결제 때 적은 번호가 있을 때만(중계 'refund-done').
 * 2026-11-29 운영 환불 시험에서 결제 때는 메일 · 문자가 다 갔는데 환불 때는 아무것도 가지 않았다. 바깥 네트워크 없음(가짜 전송).
 */
async function main() {
  const order = { orderId: "PB-abc123-0123456789ab", orderName: "사업계획서 플랜 빌더", amount: 49000, method: "CARD", customerEmail: "buyer@example.com", opportunity: { product: "plan", noticePhone: "01012345678" } };
  const mail = buildRefundEmail("오늘창업 <no-reply@oneulstart.com>", "buyer@example.com", { requestId: "r1", order, refunded: 49000, full: true, card: true, at: "2026-11-29T10:07:00.000Z" });
  assert.match(mail.subject, /^\[오늘창업\] 환불이 완료됐어요 · /);
  for (const text of ["환불 금액: 49,000원", "주문번호: PB-abc123-0123456789ab", "2026년 11월 29일 19:07 (한국 시간)", "카드 결제는 취소로 돌려드렸어요", "환불된 상품은 더 이상 열리지 않아요", "https://oneulstart.com/plan/me"]) assert.ok(mail.text.includes(text), text);
  const partial = buildRefundEmail("f", "t", { requestId: "r2", order, refunded: 9900, full: false, card: true });
  assert.ok(partial.text.includes("환불 금액: 9,900원 (결제 금액 49,000원 중)") && !partial.text.includes("더 이상 열리지 않아요"), "partial refund wording");

  // 메일 · 문자 둘 다 — 같은 요청은 같은 키(중복 발송 막기)
  const calls: Array<{ url: string; body: Record<string, unknown>; key: string | null }> = [];
  const transport = (async (url: string, init: RequestInit) => { calls.push({ url: String(url), body: JSON.parse(String(init.body)), key: new Headers(init.headers).get("Idempotency-Key") }); return new Response(JSON.stringify({ id: "x", status: "accepted", code: "PROVIDER_ACCEPTED" }), { status: 200 }); }) as typeof fetch;
  const deps = { email: { key: "re_test", from: "오늘창업 <no-reply@oneulstart.com>" } as never, sms: { endpoint: "https://relay.invalid/v1/notify", secret: "s".repeat(32), mode: "live" } as never, smsTransport: transport, emailTransport: transport };
  const sent = await notifyRefundComplete({ requestId: "req-1", order, refunded: 49000, full: true, card: true }, deps);
  assert.equal(sent.buyerEmail, "sent");
  const sms = calls.find(call => call.url.includes("relay.invalid"));
  assert.ok(sms, "relay called");
  assert.equal(sms!.body.eventType, "refund-done");
  assert.deepEqual(sms!.body.params, { product: "plan", amount: 49000, orderId: "PB-abc123-0123456789ab" });
  assert.equal(sms!.body.recipient, "01012345678");
  assert.equal(calls.find(call => !call.url.includes("relay.invalid"))?.key, "refund-receipt/req-1");

  // 번호를 적지 않은 주문은 문자 없이 메일만, 이메일이 없으면 메일 없이
  calls.length = 0;
  const noPhone = await notifyRefundComplete({ requestId: "req-2", order: { ...order, opportunity: { product: "plan" } }, refunded: 100, full: true, card: true }, deps);
  assert.equal(noPhone.buyerSms, "no_phone"); assert.equal(noPhone.buyerEmail, "sent");
  const noMail = await notifyRefundComplete({ requestId: "req-3", order: { ...order, customerEmail: null }, refunded: 100, full: true, card: true }, deps);
  assert.equal(noMail.buyerEmail, "no_email");

  // 전송이 터져도 던지지 않는다
  const broken = (async () => { throw new Error("down"); }) as typeof fetch;
  const failed = await notifyRefundComplete({ requestId: "req-4", order, refunded: 100, full: true, card: true }, { ...deps, smsTransport: broken, emailTransport: broken });
  assert.ok(failed.buyerEmail !== "sent", "failure is reported, not thrown");

  // 환불 처리는 요청을 '완료'로 바꾼 뒤 알린다 — 카드 취소 · 주문 닫기 앞에서 부르지 않는다
  const execution = readFileSync(new URL("../lib/payments/refund-execution.ts", import.meta.url), "utf8");
  assert.ok(execution.indexOf("await notifyRefundComplete(") > execution.indexOf('const done = await setRequestStatus(id, "processing", "done"'), "notice after the refund is recorded");
  console.log("refund-notice: buyer email + relay refund-done SMS after a completed refund; partial wording; no phone/no email; never throws");
}
main().catch(error => { console.error(error); process.exit(1); });
