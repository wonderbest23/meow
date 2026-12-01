import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { notifyRefundRequested } from "../lib/payments/refund-request-notify";

// 환불 요청 접수 알림(2026-12-02): 메일은 늘, 운영자 문자는 결제 알림과 같은 설정일 때 중계 고정 문구('refund-requested')로
async function main() {
  const notice = { orderId: "PB-mg1abc2d-0123456789ab", orderName: "사업계획서", amount: 49000, customerEmail: "buyer@example.com", reason: "생각보다 내용이 달라요" };
  const operator = { endpoint: "https://relay.example.com/_oneulstart/support-owner-sms", secret: "s".repeat(43), mode: "live" as const, ownerPhone: "01012345678" };
  const sent: unknown[] = [], mails: Array<{ subject: string; lines: string[] }> = [];
  const email = async (subject: string, lines: string[]) => { mails.push({ subject, lines }); };

  // 문자 설정이 있으면: 중계에 상품 열쇠 · 금액 · 주문번호만, 운영자 번호로. 메일도 함께
  const on = await notifyRefundRequested(notice, { operator, email, send: async (_config, input) => { sent.push(input); return { status: "accepted", code: "OK" }; } });
  assert.equal(on.sms, "accepted:OK");
  assert.equal(sent.length, 1);
  const input = sent[0] as { eventType: string; ownerPhone: string; params: unknown; eventId: string };
  assert.equal(input.eventType, "refund-requested");
  assert.equal(input.ownerPhone, "01012345678");
  assert.deepEqual(input.params, { product: "plan", amount: 49000, orderId: notice.orderId }, "자유 글(사유 · 이메일)은 문자에 싣지 않는다");
  assert.equal(mails.length, 1);
  assert.equal(mails[0].subject, "환불 요청이 접수됐습니다");
  assert.ok(mails[0].lines.includes("처리하기: https://oneulstart.com/admin/refunds"));
  assert.ok(mails[0].lines.includes("(같은 내용을 문자로도 보냈어요)"));

  // 같은 주문은 같은 eventId — 다시 요청해도 중계가 한 번만 보낸다
  await notifyRefundRequested(notice, { operator, email, send: async (_config, again) => { sent.push(again); return { status: "accepted", code: "DUPLICATE" }; } });
  assert.equal((sent[1] as { eventId: string }).eventId, input.eventId);

  // 문자 설정이 없으면 메일만(예전과 같다)
  mails.length = 0;
  const off = await notifyRefundRequested(notice, { operator: null, email, send: async () => assert.fail("설정이 없으면 문자를 보내지 않는다") });
  assert.equal(off.sms, "disabled");
  assert.equal(mails.length, 1);
  assert.ok(!mails[0].lines.some(line => line.includes("문자")));

  // 중계가 모르거나(예전 중계) 실패해도 던지지 않고 메일에 사유를 적는다
  mails.length = 0;
  const failed = await notifyRefundRequested(notice, { operator, email, send: async () => ({ status: "rejected", code: "INVALID_REQUEST" }) });
  assert.equal(failed.sms, "rejected:INVALID_REQUEST");
  assert.ok(mails[0].lines.includes("(문자 알림은 보내지 못했어요: rejected:INVALID_REQUEST)"));
  const thrown = await notifyRefundRequested(notice, { operator, email, send: async () => { throw new Error("network"); } });
  assert.equal(thrown.sms, "error");

  // 환불 요청 접수 경로가 이 알림을 부른다
  const route = readFileSync(join(__dirname, "../app/api/plan/refund/route.ts"), "utf8");
  assert.match(route, /await notifyRefundRequested\(\{ orderId: order\.orderId, orderName: order\.orderName, amount: order\.amount, customerEmail: user\.email \?\? "", reason: input\.reason \}\);/);
  console.log("refund-request-sms ok");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
