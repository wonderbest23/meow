import type { Seller } from "./domain";

/*
 * 펀딩이 바깥(나이스페이)과 닿는 두 포트 — 결제 포트 · 지급 포트. 서비스(lib/funding/service.ts)는 이 모양만 안다.
 *   결제 포트   바로 결제 승인(지금 계획서 결제의 승인 길 그대로 — 기본) · 취소(전액) · 결제 조회 /
 *               빌링키 발급 · 빌링키 결제 · 빌링키 삭제(결제 예약 — 나이스페이 빌링 계약 뒤에만 쓰인다, lib/funding/config.ts fundingChargeMode)
 *               실제 구현: lib/funding/nicepay-port.ts(나이스페이 개발자 문서에서 확인한 끝점 · 칸만)
 *   지급 포트   manual(기본 — direct): 돈을 움직이지 않는다. 운영자가 은행에서 직접 이체하고 화면에 기록한다(lib/funding/service.ts recordTransfer).
 *               nicepay(broker — 나중): 나이스페이 지급대행. 요청 모양은 문서에서 확인하지 못해 실제 구현이 없다(계약 뒤).
 * 직접 판매(direct)에서는 참여금이 일반 카드 결제 정산으로 오늘창업 계좌에 들어오고, 오늘창업이 공급가를 창업자에게 두 번 나눠 보낸다(판매 당사자 — 일반 통신판매).
 * 아래 Fake* 는 시험 · 합성 미리보기용(부른 횟수를 센다). 빌링키 · 카드 번호는 응답 · 기록 · 화면에 싣지 않는다.
 */
export type ChargeOk = { ok: true; tid: string; amount: number; paidAt: string | null; cardLabel: string };
/** unknown = 결제됐는지 모름(응답이 끊기고 되돌리기도 확인 못 함) — 참여를 '결제 중'에 두고 사람이 확인한다 */
export type ChargeFail = { ok: false; code: string; message: string; unknown?: boolean };
export type ChargeResult = ChargeOk | ChargeFail;
export type IssueResult = { ok: true; bid: string; cardLabel: string } | ChargeFail;

export interface FundingPaymentPort {
  readonly kind: "nicepay" | "fake";
  /** 빌링 결제창 인증 결과(tid)로 빌링키(bid)를 받는다 */
  issueBillkey(input: { tid: string; orderId: string }): Promise<IssueResult>;
  /** 빌링키로 결제 — orderId 는 참여마다 고정(같은 번호 재결제는 나이스페이가 거절) */
  chargeBillkey(input: { bid: string; orderId: string; amount: number; goodsName: string }): Promise<ChargeResult>;
  /** 빌링키 삭제(되살릴 수 없음) */
  expireBillkey(input: { bid: string; orderId: string }): Promise<{ ok: boolean; code: string }>;
  /** 바로 결제 모드 — 일반 결제창 인증(tid)을 서버가 승인(지금 계획서 결제와 같은 길) */
  approve(input: { tid: string; amount: number }): Promise<ChargeResult>;
  /** 결제 취소(전액) — 실패 · 끊김이면 ok:false. 서비스는 실패하면 조회로 '취소됨'을 확인하고, 확인 못 하면 '확인 필요'로 남긴다 */
  cancel(input: { tid: string; amount: number; reason: string; cancelOrderId: string }): Promise<{ ok: boolean; message: string }>;
  /** 결제 조회(읽기만) — 지급 전 확인 · 취소 확인에 쓴다. status 는 나이스페이 상태 그대로(paid · cancelled · partialCancelled …) */
  lookup(input: { tid: string; amount: number }): Promise<{ paid: boolean; status: string | null }>;
}

export type PayoutRequestResult = { ok: true; ref: string } | { ok: false; code: string; message: string; notContracted?: boolean };
export interface PayoutPort {
  readonly kind: "manual" | "nicepay" | "fake";
  registerSubmall(input: { campaignId: string; seller: Seller }): Promise<{ ok: true; submallId: string } | { ok: false; code: string; message: string; notContracted?: boolean }>;
  requestPayout(input: { payoutId: string; campaignId: string; submallId: string; amount: number }): Promise<PayoutRequestResult>;
  readPayout(input: { ref: string }): Promise<{ status: "requested" | "done" | "failed"; code: string }>;
}

/* ── 가짜(시험 · 합성 미리보기) ── */
export class FakeFundingPayments implements FundingPaymentPort {
  readonly kind = "fake" as const;
  issued: Array<{ tid: string; orderId: string }> = [];
  charges: Array<{ bid: string; orderId: string; amount: number }> = [];
  approvals: Array<{ tid: string; amount: number }> = [];
  cancels: Array<{ tid: string; amount: number; cancelOrderId: string }> = [];
  expired: Array<{ bid: string; orderId: string }> = [];
  lookups: string[] = [];
  /** 이 빌링키로 결제하면 거절(한도 초과 같은 카드 실패) */
  failBids = new Set<string>();
  /** 이 tid 는 조회에서 결제됨이 아니라고 답한다 */
  unpaidTids = new Set<string>();
  /** 결제 포트가 던진다(연결 끊김) */
  throwOnCharge = false;
  /** 이 tid 는 취소 응답이 끊긴다(취소는 안 된 채) — '확인 필요' 시험 */
  dropCancelTids = new Set<string>();
  /** 이 tid 는 일부만 취소된 상태로 조회된다 */
  partialTids = new Set<string>();
  /** 이 tid 는 승인은 됐는데 응답이 끊긴다(결과 모름) — 결제 결과 확인 불가 시험 */
  unknownApproveTids = new Set<string>();
  private paid = new Map<string, { amount: number; canceled: boolean }>();
  private usedOrders = new Set<string>();
  private seq = 0;

  async issueBillkey(input: { tid: string; orderId: string }): Promise<IssueResult> {
    this.issued.push(input);
    if (!input.tid) return { ok: false, code: "U120", message: "TID가 유효하지 않습니다." };
    return { ok: true, bid: `fakebid_${input.tid}`, cardLabel: "시험카드" };
  }
  async chargeBillkey(input: { bid: string; orderId: string; amount: number; goodsName: string }): Promise<ChargeResult> {
    if (this.throwOnCharge) throw new Error("FAKE_NETWORK_DOWN");
    this.charges.push({ bid: input.bid, orderId: input.orderId, amount: input.amount });
    if (this.usedOrders.has(input.orderId)) return { ok: false, code: "DUPLICATE_ORDER", message: "이미 결제된 주문번호" };
    if (this.failBids.has(input.bid)) return { ok: false, code: "CARD_LIMIT", message: "한도 초과" };
    this.usedOrders.add(input.orderId);
    const tid = `faketid_${++this.seq}`;
    this.paid.set(tid, { amount: input.amount, canceled: false });
    return { ok: true, tid, amount: input.amount, paidAt: new Date().toISOString(), cardLabel: "시험카드" };
  }
  async expireBillkey(input: { bid: string; orderId: string }) { this.expired.push(input); return { ok: true, code: "0000" }; }
  async approve(input: { tid: string; amount: number }): Promise<ChargeResult> {
    this.approvals.push(input);
    this.paid.set(input.tid, { amount: input.amount, canceled: false });
    if (this.unknownApproveTids.has(input.tid)) return { ok: false, code: "NETWORK", message: "응답 없음", unknown: true };
    return { ok: true, tid: input.tid, amount: input.amount, paidAt: new Date().toISOString(), cardLabel: "시험카드" };
  }
  async cancel(input: { tid: string; amount: number; reason: string; cancelOrderId: string }) {
    this.cancels.push({ tid: input.tid, amount: input.amount, cancelOrderId: input.cancelOrderId });
    if (this.dropCancelTids.has(input.tid)) return { ok: false, message: "나이스페이에 연결하지 못했습니다" };
    const row = this.paid.get(input.tid);
    if (!row || row.canceled) return { ok: false, message: "취소할 결제가 없어요" };
    row.canceled = true;
    return { ok: true, message: "" };
  }
  async lookup(input: { tid: string; amount: number }) {
    this.lookups.push(input.tid);
    const row = this.paid.get(input.tid);
    const paid = Boolean(row && !row.canceled && row.amount === input.amount && !this.unpaidTids.has(input.tid));
    if (this.partialTids.has(input.tid)) return { paid: false, status: "partialCancelled" };
    return { paid, status: paid ? "paid" : row?.canceled ? "cancelled" : null };
  }
}

/** 운영자 직접 이체(direct 기본) — 바깥을 부르지 않는다. 서비스는 이 포트면 지급 줄을 '이체 전'으로 만들고 운영자 기록을 기다린다 */
export const manualPayouts: PayoutPort = {
  kind: "manual",
  async registerSubmall() { return { ok: false, code: "MANUAL", message: "운영자가 직접 이체해요" }; },
  async requestPayout() { return { ok: false, code: "MANUAL", message: "운영자가 직접 이체해요" }; },
  async readPayout() { return { status: "requested" as const, code: "MANUAL" }; },
};

export class FakePayouts implements PayoutPort {
  readonly kind = "fake" as const;
  registered: string[] = [];
  requests: Array<{ payoutId: string; campaignId: string; submallId: string; amount: number }> = [];
  async registerSubmall(input: { campaignId: string; seller: Seller }) { this.registered.push(input.campaignId); return { ok: true as const, submallId: `fakesub_${input.campaignId.slice(0, 8)}` }; }
  async requestPayout(input: { payoutId: string; campaignId: string; submallId: string; amount: number }): Promise<PayoutRequestResult> {
    this.requests.push(input);
    return { ok: true, ref: `fakepayout_${input.payoutId.slice(0, 8)}` };
  }
  async readPayout() { return { status: "done" as const, code: "0000" }; }
}
