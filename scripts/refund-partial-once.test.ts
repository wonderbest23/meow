import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cancelPartialOnce, refundCancelOrderId, type PartialCancelDeps } from "../lib/payments/partial-cancel";
import { nicepayCancelBody } from "../lib/payments/nicepay-client";
import type { NicepayApproveResult } from "../lib/payments/nicepay-client";

/*
 * 부분 환불은 한 번만 — 규칙:
 *   1) 취소 요청 번호(나이스페이 orderId)는 환불 요청 번호에서 나온다 — 몇 번 다시 눌러도 같은 번호(시간 · 난수 아님)
 *   2) 취소를 보내기 전에 나이스페이의 남은 금액을 먼저 본다 — 이미 이 금액만큼 취소돼 있으면 다시 보내지 않는다
 *   3) 응답이 끊겨(시간 초과) '접수됨'으로 돌아간 뒤 다시 눌러도 같은 금액이 두 번 나가지 않는다
 *   4) 남은 금액을 확인하지 못하거나 예상과 다른 금액이 취소돼 있으면 보내지 않고 멈춘다
 *   5) 전액 환불은 그대로(이 규칙은 부분 취소만)
 * 실제 나이스페이 호출 0 — 가짜 나이스페이(남은 금액을 기억)로만 돈다.
 */

const TID = "nictest00m01011234567890";
const ORDER = 49_000;

/** 남은 금액을 기억하는 가짜 나이스페이 — lost 면 취소는 되는데 응답이 끊긴다(시간 초과) */
function fakeNicepay(options: { lost?: boolean; lookupDown?: boolean; dedupeByOrderId?: boolean } = {}) {
  let balance = ORDER;
  const cancels: Array<{ amount: number; orderId: string }> = [];
  const seenOrderIds = new Set<string>();
  const deps: PartialCancelDeps = {
    async lookup(tid) {
      if (options.lookupDown) throw new Error("timeout");
      const status = balance === ORDER ? "paid" : balance === 0 ? "cancelled" : "partialCancelled";
      return { ok: status === "paid", resultCode: "0000", resultMsg: "", tid, orderId: "VL-1", amount: ORDER, status, paidAt: null, raw: { balanceAmt: balance } } satisfies NicepayApproveResult;
    },
    async cancel(_tid, _reason, amount, orderId) {
      if (options.dedupeByOrderId && seenOrderIds.has(orderId)) return { ok: false, message: "중복된 취소 주문번호" };
      seenOrderIds.add(orderId);
      balance -= amount;
      cancels.push({ amount, orderId });
      if (options.lost) return { ok: false, message: "나이스페이에 연결하지 못했습니다" };
      return { ok: true, message: "" };
    },
  };
  return { deps, cancels, balance: () => balance };
}

const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const input = { tid: TID, orderAmount: ORDER, amount: 10_000, requestId: "5b1f0c2e-8f7a-4b0e-9c51-1a2b3c4d5e6f", reason: "고객 환불 요청 처리" };

  await rule("1) 취소 요청 번호는 환불 요청 번호에서 — 다시 눌러도 같은 번호, 나이스페이 orderId 길이 안", () => {
    assert.equal(refundCancelOrderId(input.requestId), refundCancelOrderId(input.requestId));
    assert.notEqual(refundCancelOrderId(input.requestId), refundCancelOrderId("another-request"));
    assert.ok(refundCancelOrderId(input.requestId).includes(input.requestId.replaceAll("-", "").slice(0, 16)), "요청 번호가 들어 있다");
    assert.ok(refundCancelOrderId(input.requestId).length <= 64);
    assert.deepEqual(JSON.parse(nicepayCancelBody("사유", 10_000, "refund_x")), { reason: "사유", orderId: "refund_x", cancelAmt: 10_000 }, "주어진 번호를 그대로 보낸다");
  });

  await rule("2) 응답이 끊긴 부분 취소를 다시 눌러도 한 번만 — 다시 하기 전에 남은 금액을 보고 이미 된 것을 알아본다", async () => {
    const nice = fakeNicepay({ lost: true });
    const first = await cancelPartialOnce(input, nice.deps);
    // 응답은 끊겼지만 뒤따른 조회로 이미 된 것을 안다
    assert.equal(first.kind, "already");
    // 기록 단계에서 끊겨 '접수됨'으로 돌아갔다고 치고 다시 누른다
    const again = await cancelPartialOnce(input, nice.deps);
    assert.equal(again.kind, "already", "이미 된 취소를 알아본다");
    assert.equal(nice.cancels.length, 1, "같은 금액을 두 번 취소하지 않았다");
    assert.equal(nice.balance(), ORDER - 10_000);
  });

  await rule("3) 처음 · 다시 보낸 취소는 같은 번호 — 나이스페이가 번호로 거르면 그것도 막는다", async () => {
    const nice = fakeNicepay({ dedupeByOrderId: true });
    assert.equal((await cancelPartialOnce(input, nice.deps)).kind, "canceled");
    assert.deepEqual(nice.cancels.map((item) => item.orderId), [refundCancelOrderId(input.requestId)]);
  });

  await rule("4) 남은 금액을 확인하지 못하면 보내지 않는다 · 다른 금액이 이미 취소돼 있으면 멈춘다 · 전액 취소된 거래도 멈춘다", async () => {
    const down = fakeNicepay({ lookupDown: true });
    const result = await cancelPartialOnce(input, down.deps);
    assert.equal(result.kind, "failed");
    assert.equal(down.cancels.length, 0, "확인 못 하면 취소를 보내지 않는다");

    const other = fakeNicepay();
    await other.deps.cancel(TID, "", 3_000, "manual");
    const mismatch = await cancelPartialOnce(input, other.deps);
    assert.equal(mismatch.kind, "failed");
    assert.match(mismatch.kind === "failed" ? mismatch.message : "", /남은 금액/);
    assert.equal(other.cancels.length, 1, "예상과 다른 상태면 더 보내지 않는다");

    const all = fakeNicepay();
    await all.deps.cancel(TID, "", ORDER, "manual");
    assert.equal((await cancelPartialOnce(input, all.deps)).kind, "failed");
    assert.equal(all.cancels.length, 1);
  });

  await rule("5) 처음 보내는 부분 취소는 그대로 한 번 · 실패하면 실패", async () => {
    const nice = fakeNicepay();
    assert.equal((await cancelPartialOnce(input, nice.deps)).kind, "canceled");
    assert.equal(nice.cancels.length, 1);
    const refused: PartialCancelDeps = { ...fakeNicepay().deps, async cancel() { return { ok: false, message: "카드사 거절" }; } };
    const failed = await cancelPartialOnce(input, refused);
    assert.ok(failed.kind === "failed" && /카드사 거절/.test(failed.message));
  });

  await rule("6) 환불 처리는 부분 취소를 이 길로만 · 전액 취소는 예전 그대로", () => {
    const execution = readFileSync(new URL("../lib/payments/refund-execution.ts", import.meta.url), "utf8");
    assert.match(execution, /cancelPartialOnce\(/, "부분 취소는 한 번만 길로");
    assert.match(execution, /cancelNicepayPaymentDetailed\(order\.paymentKey!, [^\n]*\)/, "전액 취소 호출은 남아 있다");
    assert.doesNotMatch(execution, /cancelNicepayPaymentDetailed\([^\n]*full \? undefined : amount/, "부분 금액을 시간 번호로 보내는 옛 길이 없다");
  });

  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\nrefund-partial-once: 부분 환불은 같은 번호로 한 번만 · 다시 하기 전 남은 금액 확인");
}

void main();
