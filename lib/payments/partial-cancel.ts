import { cancelNicepayPaymentDetailed, lookupNicepayPayment, type NicepayApproveResult } from "./nicepay-client";

/*
 * 부분 환불은 한 번만 — scripts/refund-partial-once.test.ts.
 *
 * 예전에는 부분 취소를 보낼 때마다 취소 요청 번호를 시간으로 새로 만들었고, '이미 취소됨' 확인은 실패한 뒤에만 했다.
 * 응답이 끊긴(시간 초과) 부분 취소가 '접수됨'으로 돌아가 다시 눌리면 같은 금액이 또 나갔다.
 *  1. 취소 요청 번호는 환불 요청 번호에서 나온다 — 다시 보내도 같은 번호.
 *  2. 보내기 전에 나이스페이의 남은 금액(balanceAmt)을 본다.
 *     남은 금액 = 주문 금액 − 이번 금액 이면 이미 된 것(다시 보내지 않음), 주문 금액 그대로면 보낸다, 그 밖이면 멈춘다.
 *  3. 남은 금액을 확인하지 못하면 보내지 않는다(두 번 나가는 것보다 한 번 더 누르게 하는 편이 낫다).
 * 전액 환불은 이 길을 타지 않는다(나이스페이가 이미 취소된 거래를 거절하고, 뒤따른 조회가 cancelled 를 본다).
 */

export type PartialCancelDeps = {
  lookup: (tid: string, orderAmount: number) => Promise<NicepayApproveResult>;
  cancel: (tid: string, reason: string, amount: number, cancelOrderId: string) => Promise<{ ok: boolean; message: string }>;
};

const nicepayDeps: PartialCancelDeps = {
  lookup: lookupNicepayPayment,
  cancel: (tid, reason, amount, cancelOrderId) => cancelNicepayPaymentDetailed(tid, reason, amount, cancelOrderId),
};

/** 환불 요청 번호 → 나이스페이 취소 요청 번호(고정, 64자 안, 영문 · 숫자 · _ 만) */
export function refundCancelOrderId(refundRequestId: string): string {
  return `refund_${refundRequestId.replace(/[^A-Za-z0-9]/g, "").slice(0, 48)}`;
}

export type PartialCancelResult = { kind: "canceled" } | { kind: "already" } | { kind: "failed"; message: string };

type Balance = { status: string | null; balance: number } | null;

async function balanceAt(deps: PartialCancelDeps, tid: string, orderAmount: number): Promise<Balance> {
  const found = await deps.lookup(tid, orderAmount).catch(() => null);
  if (!found || found.resultCode !== "0000" || found.tid !== tid) return null;
  const raw = found.raw.balanceAmt;
  if (typeof raw === "number" && Number.isFinite(raw)) return { status: found.status, balance: raw };
  // 아직 아무것도 취소되지 않은 결제는 남은 금액 = 주문 금액
  if (found.status === "paid") return { status: found.status, balance: orderAmount };
  return null;
}

const won = (amount: number) => `${amount.toLocaleString("ko-KR")}원`;

export async function cancelPartialOnce(
  input: { tid: string; orderAmount: number; amount: number; requestId: string; reason: string },
  deps: PartialCancelDeps = nicepayDeps,
): Promise<PartialCancelResult> {
  const expected = input.orderAmount - input.amount;
  const before = await balanceAt(deps, input.tid, input.orderAmount);
  if (!before) return { kind: "failed", message: "나이스페이에서 남은 금액을 확인하지 못해 두 번 취소되지 않게 멈췄습니다. 잠시 뒤 다시 눌러 주세요" };
  if (before.status === "partialCancelled" && before.balance === expected) return { kind: "already" };
  if (before.status !== "paid" || before.balance !== input.orderAmount) {
    return { kind: "failed", message: `나이스페이의 남은 금액이 ${won(before.balance)}이라 예상(${won(input.orderAmount)})과 달라 보내지 않았습니다. 나이스페이 관리자에서 취소 내역을 확인해 주세요` };
  }
  const result = await deps.cancel(input.tid, input.reason, input.amount, refundCancelOrderId(input.requestId));
  if (result.ok) return { kind: "canceled" };
  // 응답만 잃어버리고 취소는 된 경우 — 남은 금액으로 확인한다
  const after = await balanceAt(deps, input.tid, input.orderAmount);
  if (after && after.status === "partialCancelled" && after.balance === expected) return { kind: "already" };
  return { kind: "failed", message: result.message };
}
