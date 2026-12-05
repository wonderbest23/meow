// 나이스페이 결제창(Server 승인) 연동.
// 결제창에서 인증만 받고, 최종 승인은 서버가 직접 호출한다 —
// 브라우저에서 금액을 바꿔도 승인되지 않도록.
//
// 규격: https://github.com/nicepayments/nicepay-manual

import { createHash } from "node:crypto";
import { nicepayEnvironment } from "./nicepay-environment";
import { paymentsEnabled } from "./config";

export function nicepaySdkUrl(): string {
  return nicepayEnvironment().sdk;
}

export function nicepayClientKey(): string | null {
  try { return nicepayEnvironment().clientKey; } catch { return null; }
}

function nicepaySecretKey(): string | null {
  try { return nicepayEnvironment().secretKey; } catch { return null; }
}

/** 키가 모두 설정되어 실제 결제가 가능한 상태인지 */
export function nicepayConfigured(): boolean {
  return paymentsEnabled() && Boolean(nicepayClientKey() && nicepaySecretKey());
}

function basicAuthHeader(): string {
  const clientKey = nicepayClientKey();
  const secretKey = nicepaySecretKey();
  if (!clientKey || !secretKey) throw new Error("NICEPAY_KEYS_NOT_CONFIGURED");
  return `Basic ${Buffer.from(`${clientKey}:${secretKey}`).toString("base64")}`;
}

/**
 * 결제창이 returnUrl로 돌려준 값이 위조되지 않았는지 확인한다.
 * 규칙: hex(sha256(authToken + clientId + amount + SecretKey))
 */
export function verifyAuthSignature(input: {
  authToken: string;
  clientId: string;
  amount: number | string;
  signature: string;
}): boolean {
  const secretKey = nicepaySecretKey();
  if (!secretKey) return false;
  const expected = createHash("sha256")
    .update(`${input.authToken}${input.clientId}${input.amount}${secretKey}`)
    .digest("hex");
  // 길이가 다르면 비교하지 않는다
  if (expected.length !== input.signature.length) return false;
  // 타이밍 차이로 값이 새지 않도록 전체를 비교한다
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ input.signature.charCodeAt(i);
  return diff === 0;
}

export interface NicepayApproveResult {
  ok: boolean;
  resultCode: string;
  resultMsg: string;
  tid: string | null;
  orderId: string | null;
  /** 실제 승인된 금액 — 우리가 기대한 금액과 반드시 대조해야 한다 */
  amount: number | null;
  status: string | null;
  paidAt: string | null;
  raw: Record<string, unknown>;
}

/**
 * 나이스페이 API 호출. Workers 의 fetch 는 redirect "error" 를 받지 않고 던진다 —
 * "manual" 로 받고 3xx 는 따라가지 않고 실패로 던진다(예전 "error" 와 같은 결과).
 */
async function nicepayFetch(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, { ...init, cache: "no-store", redirect: "manual" });
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error("NICEPAY_REDIRECTED");
  }
  return response;
}

async function paymentResult(response: Response, amount: number): Promise<NicepayApproveResult> {
  const value: unknown = await response.json().catch(() => null);
  const raw = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const resultCode = typeof raw.resultCode === "string" ? raw.resultCode : "";
  const approvedAmount = typeof raw.amount === "number" ? raw.amount : null;
  const status = typeof raw.status === "string" ? raw.status : null;
  return {
    ok: response.ok && resultCode === "0000" && status === "paid" && approvedAmount === amount,
    resultCode: response.ok ? resultCode : "HTTP_ERROR",
    resultMsg: typeof raw.resultMsg === "string" ? raw.resultMsg : "",
    tid: typeof raw.tid === "string" ? raw.tid : null,
    orderId: typeof raw.orderId === "string" ? raw.orderId : null,
    amount: approvedAmount, status,
    paidAt: typeof raw.paidAt === "string" ? raw.paidAt : null, raw,
  };
}

/** Read-only recovery after an approval response is lost. Never resubmit approval. */
export async function lookupNicepayPayment(tid: string, amount: number): Promise<NicepayApproveResult> {
  const response = await nicepayFetch(`${nicepayEnvironment().api}/payments/${encodeURIComponent(tid)}`, {
    method: "GET", headers: { Authorization: basicAuthHeader() }, signal: AbortSignal.timeout(15_000),
  });
  return paymentResult(response, amount);
}

/**
 * 서버 승인. 인증된 거래(tid)를 실제 결제로 확정한다.
 * amount는 우리가 알고 있는 주문 금액을 보내며, 응답 금액도 다시 대조한다.
 */
export async function approveNicepayPayment(tid: string, amount: number): Promise<NicepayApproveResult> {
  const response = await nicepayFetch(`${nicepayEnvironment().api}/payments/${encodeURIComponent(tid)}`, {
    method: "POST",
    headers: {
      Authorization: basicAuthHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount }),
    signal: AbortSignal.timeout(20_000),
  });

  return paymentResult(response, amount);
}

/** 승인된 결제를 취소한다(금액 불일치 등으로 되돌려야 할 때). */
export async function cancelNicepayPayment(tid: string, reason: string): Promise<boolean> {
  return (await cancelNicepayPaymentDetailed(tid, reason)).ok;
}

/** 취소 요청 본문 — cancelOrderId 를 주면 그 번호(부분 환불은 환불 요청 번호에서 나온 고정 번호), 없으면 예전처럼 시간 번호 */
export function nicepayCancelBody(reason: string, cancelAmount?: number, cancelOrderId?: string): string {
  return JSON.stringify({ reason, orderId: cancelOrderId ?? `cancel_${Date.now()}`, ...(cancelAmount ? { cancelAmt: cancelAmount } : {}) });
}

/**
 * 결제 취소 — 결과와 실패 사유를 함께 돌려준다(관리자 환불 화면에 그대로 보여 준다).
 * cancelAmount 를 주면 그 금액만 부분 취소, 없으면 전액 취소.
 * cancelOrderId 는 다시 보내도 같은 취소로 보이게 하는 고정 번호(부분 환불 — lib/payments/partial-cancel.ts).
 */
export async function cancelNicepayPaymentDetailed(tid: string, reason: string, cancelAmount?: number, cancelOrderId?: string): Promise<{ ok: boolean; message: string }> {
  try {
    const response = await nicepayFetch(`${nicepayEnvironment().api}/payments/${encodeURIComponent(tid)}/cancel`, {
      method: "POST",
      headers: { Authorization: basicAuthHeader(), "Content-Type": "application/json" },
      body: nicepayCancelBody(reason, cancelAmount, cancelOrderId),
      signal: AbortSignal.timeout(20_000),
    });
    const raw = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.ok && raw.resultCode === "0000") return { ok: true, message: "" };
    const providerMessage = typeof raw.resultMsg === "string" && raw.resultMsg.trim() ? raw.resultMsg.trim() : `응답 코드 ${String(raw.resultCode ?? response.status)}`;
    return { ok: false, message: providerMessage };
  } catch {
    return { ok: false, message: "나이스페이에 연결하지 못했습니다" };
  }
}
