import {
  approveNicepayPayment, cancelNicepayPaymentDetailed, lookupNicepayPayment, nicepayEdiDate, nicepayServerCall, nicepaySignData, nicepaySignatureMatches,
  type NicepayApproveResult,
} from "../payments/nicepay-client";
import type { ChargeResult, FundingPaymentPort, IssueResult, PayoutPort } from "./ports";

/*
 * 나이스페이 실제 구현 — 2026-12-08 나이스페이 공식 문서에서 **확인한 끝점 · 칸만** 쓴다(지어내지 않는다).
 * 경로는 환경 주소(…/v1) 뒤에 붙는다(nicepayServerCall). 서명 · 환경 구분(운영에서 sandbox 면 막힘)은 지금 계획서 결제와 같은 lib/payments/nicepay-client.ts 를 그대로 거친다.
 *
 * 확인한 문서: github.com/nicepayments/nicepay-manual api/payment-subscribe.md(빌링) · api/cancel.md(취소 · 망취소),
 *              developers.nicepay.co.kr/docs/pg/result-code/payout-result-code(지급대행 결과 코드).
 *   빌키확정   POST /v1/subscribe/{tid}/issue  { amount: 0, ediDate, signData = hex(sha256(tid + amount + ediDate + SecretKey)) }
 *              성공 = resultCode 0000 · status issued · bid. 응답 signature = hex(sha256(tid + bid + ediDate + SecretKey))
 *              응답을 못 받으면 GET /v1/subscribe/{tid}/issue 로 결과만 조회(상태를 바꾸지 않음). 인증 뒤 10분 안에 불러야 한다(U157).
 *   빌키승인   POST /v1/subscribe/{bid}/payments { orderId, amount, goodsName, cardQuota, useShopInterest:false, ediDate, signData = hex(sha256(orderId + bid + ediDate + SecretKey)) }
 *              성공 = resultCode 0000 · status paid · amount 같음. 결제된 orderId 로는 다시 부를 수 없다. 응답 signature = hex(sha256(tid + amount + ediDate + SecretKey))
 *   빌키삭제   POST /v1/subscribe/{bid}/expire { orderId, ediDate, signData = hex(sha256(orderId + bid + ediDate + SecretKey)) }
 *   망취소     POST /v1/payments/netcancel { orderId, ediDate, signData = hex(sha256(orderId + ediDate + SecretKey)) } — 승인 응답을 못 받았을 때만, 1시간 안
 *   취소       POST /v1/payments/{tid}/cancel — 지금 cancelNicepayPaymentDetailed 그대로
 *   승인/조회  POST · GET /v1/payments/{tid} — 지금 approveNicepayPayment · lookupNicepayPayment 그대로
 * 빌링키는 이 파일 밖으로 나갈 때 봉인된다(lib/funding/billkey-vault.ts) — 로그에 남기지 않는다.
 */

const text = (value: unknown) => (typeof value === "string" ? value : "");
const message = (raw: Record<string, unknown>, fallback: string) => text(raw.resultMsg).trim() || fallback;

async function issueOnce(tid: string): Promise<IssueResult> {
  const ediDate = nicepayEdiDate();
  const signData = nicepaySignData([tid, 0, ediDate]);
  if (!signData) return { ok: false, code: "KEYS", message: "결제 설정이 없어요" };
  const path = `/subscribe/${encodeURIComponent(tid)}/issue`;
  let raw: Record<string, unknown>;
  try { raw = (await nicepayServerCall("POST", path, { amount: 0, ediDate, signData })).raw; }
  catch {
    // 응답을 못 받음 — 같은 tid 의 확정 결과만 조회한다(문서: 결과 조회는 상태를 바꾸지 않는다)
    try { raw = (await nicepayServerCall("GET", path, undefined, 15_000)).raw; } catch { return { ok: false, code: "NETWORK", message: "나이스페이에 연결하지 못했어요" }; }
  }
  const bid = text(raw.bid);
  if (raw.resultCode !== "0000" || raw.status !== "issued" || !bid) return { ok: false, code: text(raw.resultCode) || "FAILED", message: message(raw, "카드를 등록하지 못했어요") };
  if (!nicepaySignatureMatches([tid, bid, text(raw.ediDate)], raw.signature)) return { ok: false, code: "SIGNATURE", message: "카드 등록 응답을 확인하지 못했어요" };
  return { ok: true, bid, cardLabel: text(raw.cardName).slice(0, 20) };
}

function chargeResult(raw: Record<string, unknown>, orderId: string, amount: number): ChargeResult {
  const tid = text(raw.tid);
  const card = raw.card && typeof raw.card === "object" ? raw.card as Record<string, unknown> : {};
  const ok = raw.resultCode === "0000" && raw.status === "paid" && raw.amount === amount && Boolean(tid) && text(raw.orderId) === orderId;
  if (!ok) return { ok: false, code: text(raw.resultCode) || "FAILED", message: message(raw, "결제되지 않았어요") };
  if (raw.signature !== undefined && !nicepaySignatureMatches([tid, amount, text(raw.ediDate)], raw.signature)) return { ok: false, code: "SIGNATURE", message: "결제 응답을 확인하지 못했어요", unknown: true };
  return { ok: true, tid, amount, paidAt: text(raw.paidAt) || null, cardLabel: text(card.cardName).slice(0, 20) };
}

function approveResult(result: NicepayApproveResult, amount: number): ChargeResult {
  if (!result.ok || !result.tid) return { ok: false, code: result.resultCode || "FAILED", message: result.resultMsg || "결제되지 않았어요" };
  const card = result.raw.card && typeof result.raw.card === "object" ? result.raw.card as Record<string, unknown> : {};
  return { ok: true, tid: result.tid, amount, paidAt: result.paidAt, cardLabel: text(card.cardName).slice(0, 20) };
}

export const nicepayFundingPayments: FundingPaymentPort = {
  kind: "nicepay",
  issueBillkey: ({ tid }) => issueOnce(tid),
  async chargeBillkey({ bid, orderId, amount, goodsName }) {
    const ediDate = nicepayEdiDate();
    const signData = nicepaySignData([orderId, bid, ediDate]);
    if (!signData) return { ok: false, code: "KEYS", message: "결제 설정이 없어요" };
    try {
      const { raw } = await nicepayServerCall("POST", `/subscribe/${encodeURIComponent(bid)}/payments`, {
        orderId, amount, goodsName: goodsName.slice(0, 40), cardQuota: "0", useShopInterest: false, ediDate, signData,
      });
      return chargeResult(raw, orderId, amount);
    } catch {
      // 승인 응답을 못 받음 — 문서대로 망취소(같은 orderId). 망취소가 되면 결제되지 않은 것, 안 되면 모름(사람이 확인)
      const netDate = nicepayEdiDate();
      const netSign = nicepaySignData([orderId, netDate]);
      try {
        const { raw } = await nicepayServerCall("POST", "/payments/netcancel", { orderId, ediDate: netDate, ...(netSign ? { signData: netSign } : {}) });
        if (raw.resultCode === "0000") return { ok: false, code: "NETCANCELED", message: "응답이 끊겨 결제를 되돌렸어요" };
      } catch { /* 아래로 */ }
      return { ok: false, code: "UNKNOWN", message: "결제 결과를 확인하지 못했어요 — 나이스페이 관리자에서 확인해 주세요", unknown: true };
    }
  },
  async expireBillkey({ bid, orderId }) {
    const ediDate = nicepayEdiDate();
    const signData = nicepaySignData([orderId, bid, ediDate]);
    try {
      const { raw } = await nicepayServerCall("POST", `/subscribe/${encodeURIComponent(bid)}/expire`, { orderId, ediDate, ...(signData ? { signData } : {}) });
      return { ok: raw.resultCode === "0000", code: text(raw.resultCode) || "FAILED" };
    } catch { return { ok: false, code: "NETWORK" }; }
  },
  async approve({ tid, amount }) {
    try { return approveResult(await approveNicepayPayment(tid, amount), amount); }
    catch { return { ok: false, code: "UNKNOWN", message: "결제 결과를 확인하지 못했어요", unknown: true }; }
  },
  // 전액 취소 — cancelAmt 를 보내지 않는다(문서: 빠지면 전액). 고정 취소 번호로 다시 보내도 같은 취소
  cancel: ({ tid, reason, cancelOrderId }) => cancelNicepayPaymentDetailed(tid, reason, undefined, cancelOrderId),
  async lookup({ tid, amount }) {
    try { const found = await lookupNicepayPayment(tid, amount); return { paid: found.ok, status: found.status }; }
    catch { return { paid: false, status: null }; }
  },
};

/*
 * 지급대행(서브몰 등록 · 지급 요청 · 결과 읽기) — **문서 확인 못 함 — 계약 뒤.**
 * developers.nicepay.co.kr 공개 문서에는 지급대행 결과 코드 표만 있고 요청 끝점 · 칸이 없다(2026-12-08 확인).
 * 계약 때 받는 연동 문서를 보고 이 세 함수를 채운다. 그 전에는 돈을 움직이지 않고 '계약 전'으로만 답한다.
 */
export const nicepayPayouts: PayoutPort = {
  kind: "nicepay",
  async registerSubmall() { return { ok: false, code: "NOT_CONTRACTED", message: "나이스페이 지급대행 계약 전이에요", notContracted: true }; },
  async requestPayout() { return { ok: false, code: "NOT_CONTRACTED", message: "나이스페이 지급대행 계약 전이에요", notContracted: true }; },
  async readPayout() { return { status: "requested" as const, code: "NOT_CONTRACTED" }; },
};

/** 지급대행 결과 코드(문서에서 확인 — 결과 읽기를 채울 때 그대로 쓴다). retry = 같은 요청을 나중에 다시 해도 되는 것 */
export const PAYOUT_RESULT_CODES: Readonly<Record<string, { meaning: string; retry: boolean }>> = {
  "0000": { meaning: "성공", retry: false },
  "0101": { meaning: "요청 전문 형식 오류", retry: false },
  "0102": { meaning: "전문 ID(sid) 오류", retry: false },
  "0210": { meaning: "필수 항목 누락", retry: false },
  "0260": { meaning: "항목 길이 오류", retry: false },
  "0270": { meaning: "잘못된 값", retry: false },
  "1000": { meaning: "가맹점 인증 실패", retry: false },
  "1001": { meaning: "요청일이 영업일이 아님", retry: true },
  "1002": { meaning: "(정책 변경으로 쓰지 않음)", retry: false },
  "1003": { meaning: "예금주 · 은행 · 계좌 확인 실패", retry: false },
  "1101": { meaning: "지급대행 미가입 가맹점", retry: false },
  "1102": { meaning: "잔액 정보 없음", retry: false },
  "1103": { meaning: "중복 지급 요청", retry: false },
  "1104": { meaning: "지급 요청 내역 없음(요청 취소)", retry: false },
  "1105": { meaning: "등록되지 않은 서브몰", retry: false },
  "1106": { meaning: "이미 등록된 서브몰", retry: false },
  "1107": { meaning: "당일 요청 마감 시각(10:30) 지남", retry: true },
  "8001": { meaning: "DB 연결 실패", retry: true },
  "8002": { meaning: "조회 실패", retry: true },
  "8003": { meaning: "등록 실패", retry: true },
  "8004": { meaning: "수정 실패", retry: true },
  "8005": { meaning: "삭제 실패", retry: true },
  "9001": { meaning: "외부 시스템 통신 오류", retry: true },
  "9999": { meaning: "기타 오류", retry: true },
};
