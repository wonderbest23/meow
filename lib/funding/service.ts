import type { KeyRing } from "../agent/vault-sealed/crypto";
import { openBillkey, openPayoutAccount, sealBillkey, sealPayoutAccount, type PayoutAccount } from "./billkey-vault";
import { FUNDING_SAFETY, kstAddDays, kstDate, kstDaysLeft, kstDeadlineEnd, type ChargeMode, type SellerModel } from "./config";
import {
  campaignProblems, cancelOrderIdFor, cardOrderId, chargeOrderIdFor, closeOutcome, expireOrderIdFor, firstPayoutAmount, FUNDING_TERMS_VERSION, holdsQuantity, normalizeBizNo,
  pledgeAgreementsFor, pledgeAmount, pledgedTotal, pledgeSettled, publishBlockers, secondPayout, settle, SUPPLY_TERMS_VERSION,
  type Campaign, type OperatorInfo, type Payout, type PayoutStage, type Pledge, type PledgeAgreement, type Problem, type Reward, type Seller,
} from "./domain";
import type { FundingPaymentPort, PayoutPort } from "./ports";
import type { FundingActor, FundingStore } from "./store";

/*
 * 보상형 펀딩 서비스 — 저장소 · 결제 포트 · 지급 포트를 받아 일을 한다(길 · 화면은 이 함수들만 부른다).
 * 돈의 규칙(규칙 시험 scripts/funding-rules.test.ts · scripts/funding-money.test.ts):
 *   - 바로 결제(기본): 참여 때 지금 결제창으로 결제 → 마감 전 취소는 그 자리에서 카드 전액 취소 → 마감 때 목표(100%) 미달이면 결제분 전부 자동 취소 → 달성이면 그대로.
 *     취소 응답을 못 받으면 나이스페이 조회로 '취소됨'을 확인하고, 그래도 모르면 '확인 필요'(cancel_pending)로 남긴다 — 마감 처리를 다시 돌리면 이어서 끝낸다(같은 취소 번호 · 멱등).
 *     하나라도 '결제됨' · '확인 필요'가 남으면 미달 모집은 '처리 끝'(settledAt)이 되지 않는다.
 *   - 결제 예약(빌링 계약 뒤에만): 미달이면 결제 0, 달성이면 예약분을 참여마다 정확히 한 번 결제.
 *   - 직접 판매(direct — 기본): 돈은 일반 카드 결제 정산으로 오늘창업 계좌에 들어온다. 달성 뒤 결제분을 나이스페이에서 하나하나 다시 확인 →
 *     정산(모은 돈 − 수수료 = 공급가) → 두 번 지급: 1차(공급가 × 1차 비율) · 2차(창업자 '보냈어요' + 청약철회 기간 뒤, 그 사이 환불을 뺀 나머지).
 *     운영자가 은행에서 직접 이체하고 [이체했어요](이체한 날 · 금액을 다시 적어 맞아야)로 기록 — 같은 지급은 한 번만, 금액이 계산과 다르면 멈춘다.
 *   - 중개형(broker — 지급대행 계약 뒤): 지급은 지급 포트(나이스페이 지급대행)로.
 *   - 응답 · 기록에 빌링키 · 카드 번호 · 정산 계좌 평문이 없다(계좌는 운영자 화면에서만 연다 — adminCampaigns).
 */
export type FundingDeps = {
  store: FundingStore;
  /** 결제 포트 — 없으면(결제 설정 없음) 참여를 받지 않는다 */
  payments: FundingPaymentPort | null;
  payout: PayoutPort;
  ring: KeyRing | null;
  feeBps: number | null;
  mode: ChargeMode;
  model: SellerModel;
  firstPayoutBps: number;
  maxGoal: number;
  /** 파는 곳(오늘창업) 표시 정보 — 사업자 정보 표에서 읽는다(없으면 직접 판매 모집을 공개할 수 없다) */
  operator: OperatorInfo | null;
  now(): Date;
  newId(): string;
};

export class FundingError extends Error {
  constructor(public readonly code: string, message: string, public readonly status = 400, public readonly problems: Problem[] = []) { super(message); }
}
const fail = (code: string, message: string, status = 400, problems: Problem[] = []): never => { throw new FundingError(code, message, status, problems); };

async function log(deps: FundingDeps, campaignId: string | null, pledgeId: string | null, actor: FundingActor, action: string, result: "ok" | "error" | "blocked", code = "") {
  await deps.store.log({ campaignId, pledgeId, actor, action, result, code });
}

const modelOf = (deps: FundingDeps, campaign: Pick<Campaign, "sellerModel">): SellerModel => campaign.sellerModel ?? deps.model;
const modeOf = (deps: FundingDeps, campaign: Pick<Campaign, "chargeMode">): ChargeMode => campaign.chargeMode ?? deps.mode;

/** 창업자 글 문제 — 직접 판매면 공급 약정 동의 · 정산 계좌가 있어야 한다 */
function problemsOf(deps: FundingDeps, campaign: Campaign): Problem[] {
  const direct = modelOf(deps, campaign) === "direct";
  return campaignProblems({ ...campaign, hasPayoutAccount: direct ? campaign.hasPayoutAccount : undefined }, deps.now(), { maxGoal: deps.maxGoal });
}

/* ── 창업자: 모집 만들기 · 고치기 · 확인 요청 ── */
export type CampaignInput = {
  title: string; summary: string; goalAmount: number; deadline: string; withdrawalNote: string; seller: Seller;
  rewards: Array<{ name: string; price: number; quantity: number; shipMonth: string; delayPromise: string }>;
  /** 공급 약정 동의 칸(켜면 판 이름 · 시각을 기록) */
  supplyAgreed: boolean;
  /** 정산 계좌 — 새로 적었을 때만(봉인해 저장하고 다시 돌려주지 않는다). null = 그대로 */
  payoutAccount: PayoutAccount | null;
};

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const int = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) ? value : 0);

/** 들어온 값을 모양에 맞춘다(길이 · 정수) — 빠진 칸 · 금지 문구는 campaignProblems 가 알려 준다. 계좌는 cleanPayoutAccount 를 거친 값만 */
export function cleanCampaignInput(raw: unknown, payoutAccount: PayoutAccount | null = null): CampaignInput {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const seller = (body.seller && typeof body.seller === "object" ? body.seller : {}) as Record<string, unknown>;
  const rewards = Array.isArray(body.rewards) ? body.rewards.slice(0, 10) : [];
  return {
    title: clip(body.title, 80), summary: clip(body.summary, 3200), goalAmount: int(body.goalAmount), deadline: clip(body.deadline, 10), withdrawalNote: clip(body.withdrawalNote, 600),
    seller: { tradeName: clip(seller.tradeName, 60), representative: clip(seller.representative, 40), bizNo: normalizeBizNo(clip(seller.bizNo, 20)), address: clip(seller.address, 200), contact: clip(seller.contact, 60) },
    rewards: rewards.map((item) => {
      const reward = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
      return { name: clip(reward.name, 60), price: int(reward.price), quantity: int(reward.quantity), shipMonth: clip(reward.shipMonth, 7), delayPromise: clip(reward.delayPromise, 300) };
    }),
    supplyAgreed: body.supplyAgreed === true,
    payoutAccount,
  };
}

function applyInput(deps: FundingDeps, base: Campaign, input: CampaignInput): Campaign {
  const end = kstDeadlineEnd(input.deadline);
  const rewards: Reward[] = input.rewards.map((reward, index) => ({ id: deps.newId(), campaignId: base.id, ...reward, claimed: 0, sort: index }));
  const { supplyAgreed, payoutAccount: _account, ...fields } = input;
  const keepAgreement = supplyAgreed && base.supplyAgreedAt && base.supplyTermsVersion === SUPPLY_TERMS_VERSION;
  const now = deps.now().toISOString();
  return {
    ...base, ...fields, deadlineAt: end ? end.toISOString() : "", rewards, updatedAt: now,
    supplyTermsVersion: supplyAgreed ? SUPPLY_TERMS_VERSION : "", supplyAgreedAt: supplyAgreed ? (keepAgreement ? base.supplyAgreedAt : now) : null,
  };
}

async function storeAccount(deps: FundingDeps, campaign: Campaign, account: PayoutAccount | null): Promise<Campaign> {
  if (!account) return campaign;
  if (!deps.ring) return fail("VAULT_UNAVAILABLE", "지금은 정산 계좌를 저장할 수 없어요", 503);
  await deps.store.putPayoutAccount(await sealPayoutAccount(deps.ring, campaign.id, campaign.ownerHash, account));
  return { ...campaign, hasPayoutAccount: true };
}

export async function createCampaign(deps: FundingDeps, ownerHash: string, input: CampaignInput) {
  const now = deps.now().toISOString();
  const base: Campaign = {
    id: deps.newId(), ownerHash, status: "draft", title: "", summary: "", goalAmount: 0, deadline: "", deadlineAt: "",
    seller: { tradeName: "", representative: "", bizNo: "", address: "", contact: "" }, withdrawalNote: "", feeBps: null, chargeMode: null,
    sellerModel: null, firstPayoutBps: null, supplyTermsVersion: "", supplyAgreedAt: null, hasPayoutAccount: false, shippedAt: null, settledAt: null, submallId: null,
    reviewNote: "", createdAt: now, updatedAt: now, publishedAt: null, closedAt: null, rewards: [],
  };
  if (input.payoutAccount && !deps.ring) fail("VAULT_UNAVAILABLE", "지금은 정산 계좌를 저장할 수 없어요", 503);
  let campaign = applyInput(deps, base, input);
  await deps.store.insertCampaign(campaign);
  if (input.payoutAccount) {
    campaign = await storeAccount(deps, campaign, input.payoutAccount);
    await deps.store.saveDraft(campaign);
  }
  await log(deps, campaign.id, null, "owner", "campaign_create", "ok");
  if (campaign.supplyAgreedAt) await log(deps, campaign.id, null, "owner", "supply_agree", "ok", SUPPLY_TERMS_VERSION.slice(0, 40));
  return { campaign, problems: problemsOf(deps, campaign) };
}

async function ownCampaign(deps: FundingDeps, ownerHash: string, id: string) {
  const campaign = await deps.store.getCampaign(id);
  if (!campaign || campaign.ownerHash !== ownerHash) fail("NOT_FOUND", "모집을 찾지 못했어요", 404);
  return campaign as Campaign;
}

/** 초안 고치기 — 확인 대기 중이면 초안으로 되돌린 뒤 고친다. 공개 뒤에는 고칠 수 없다(참여자가 본 약속) */
export async function updateCampaign(deps: FundingDeps, ownerHash: string, id: string, input: CampaignInput) {
  const campaign = await ownCampaign(deps, ownerHash, id);
  if (campaign.status === "review") await deps.store.moveCampaign(id, ["review"], { status: "draft", updatedAt: deps.now().toISOString() });
  else if (campaign.status !== "draft") fail("NOT_EDITABLE", "공개한 모집은 고칠 수 없어요", 409);
  let next = applyInput(deps, { ...campaign, status: "draft" }, input);
  next = await storeAccount(deps, next, input.payoutAccount);
  if (!(await deps.store.saveDraft(next))) fail("NOT_EDITABLE", "지금은 고칠 수 없어요", 409);
  await log(deps, id, null, "owner", "campaign_update", "ok");
  if (next.supplyAgreedAt && next.supplyAgreedAt !== campaign.supplyAgreedAt) await log(deps, id, null, "owner", "supply_agree", "ok", SUPPLY_TERMS_VERSION.slice(0, 40));
  return { campaign: next, problems: problemsOf(deps, next) };
}

export async function requestReview(deps: FundingDeps, ownerHash: string, id: string) {
  const campaign = await ownCampaign(deps, ownerHash, id);
  const problems = problemsOf(deps, campaign);
  if (problems.length) { await log(deps, id, null, "owner", "review_request", "blocked", problems[0].field); fail("PROBLEMS", "고칠 곳이 있어요", 400, problems); }
  if (!(await deps.store.moveCampaign(id, ["draft"], { status: "review", updatedAt: deps.now().toISOString() }))) fail("NOT_DRAFT", "초안일 때만 확인을 요청할 수 있어요", 409);
  await log(deps, id, null, "owner", "review_request", "ok");
  return { ok: true as const };
}

/* ── 운영자: 확인 · 공개 / 되돌리기 ── */
export function approvalBlockers(deps: FundingDeps, campaign: Campaign): Problem[] {
  const direct = deps.model === "direct";
  return publishBlockers({ ...campaign, hasPayoutAccount: direct ? campaign.hasPayoutAccount : undefined }, deps.feeBps, deps.now(), { limits: { maxGoal: deps.maxGoal }, model: deps.model, operator: deps.operator });
}

export async function approveCampaign(deps: FundingDeps, id: string) {
  const campaign = await deps.store.getCampaign(id);
  if (!campaign) return fail("NOT_FOUND", "모집을 찾지 못했어요", 404);
  if (campaign.status !== "review") fail("NOT_IN_REVIEW", "확인 대기인 모집만 공개할 수 있어요", 409);
  const problems = approvalBlockers(deps, campaign);
  if (problems.length) { await log(deps, id, null, "operator", "approve", "blocked", problems[0].field); fail("PROBLEMS", "공개할 수 없어요", 400, problems); }
  const at = deps.now().toISOString();
  const patch = { status: "public" as const, feeBps: deps.feeBps, chargeMode: deps.mode, sellerModel: deps.model, firstPayoutBps: deps.firstPayoutBps, publishedAt: at, updatedAt: at };
  if (!(await deps.store.moveCampaign(id, ["review"], patch))) fail("NOT_IN_REVIEW", "이미 처리됐어요", 409);
  await log(deps, id, null, "operator", "approve", "ok");
  return { ok: true as const };
}

export async function rejectCampaign(deps: FundingDeps, id: string, note: string) {
  if (!(await deps.store.moveCampaign(id, ["review"], { status: "draft", reviewNote: note.slice(0, 300), updatedAt: deps.now().toISOString() }))) fail("NOT_IN_REVIEW", "확인 대기인 모집만 되돌릴 수 있어요", 409);
  await log(deps, id, null, "operator", "reject", "ok");
  return { ok: true as const };
}

/* ── 참여자: 참여(결제창 열기) · 결제 확인 · 취소 · 내 참여 ── */
export type PledgeStart = { pledge: Pledge; window: { orderId: string; amount: number; isBill: boolean; goodsName: string } };

export async function startPledge(deps: FundingDeps, ownerHash: string, input: { campaignId: string; rewardId: string; quantity: number; agreements: Partial<Record<PledgeAgreement, boolean>> }): Promise<PledgeStart> {
  if (!deps.payments) fail("PAYMENTS_UNAVAILABLE", "아직 결제를 받을 수 없어요", 503);
  const campaign = await deps.store.getCampaign(input.campaignId);
  if (!campaign || campaign.status !== "public") return fail("CAMPAIGN_CLOSED", "지금 참여할 수 없는 모집이에요", 404);
  const mode = modeOf(deps, campaign);
  if (mode === "reserve" && !deps.ring) fail("VAULT_UNAVAILABLE", "아직 카드를 등록할 수 없어요", 503);
  if (!pledgeAgreementsFor(modelOf(deps, campaign)).every((key) => input.agreements[key] === true)) fail("AGREEMENT_REQUIRED", "확인할 것에 모두 동의해 주세요");
  if (campaign.ownerHash === ownerHash) fail("OWN_CAMPAIGN", "내 모집에는 참여할 수 없어요", 409);
  if (Date.parse(campaign.deadlineAt) <= deps.now().getTime()) fail("CLOSED", "마감된 모집이에요", 409);
  const reward = campaign.rewards.find((item) => item.id === input.rewardId);
  if (!reward) return fail("REWARD_NOT_FOUND", "보상을 다시 골라 주세요");
  const amount = (() => { try { return pledgeAmount(reward, input.quantity); } catch { return fail("QUANTITY_INVALID", "수량을 다시 골라 주세요"); } })();
  if (!(await deps.store.claimReward(reward.id, input.quantity))) { await log(deps, campaign.id, null, "backer", "pledge_start", "blocked", "SOLD_OUT"); fail("SOLD_OUT", "남은 수량이 모자라요", 409); }
  const id = deps.newId();
  const at = deps.now().toISOString();
  const pledge: Pledge = {
    id, campaignId: campaign.id, rewardId: reward.id, ownerHash, quantity: input.quantity, amount, status: "card_pending",
    orderId: cardOrderId(id), chargeOrderId: chargeOrderIdFor(id), tid: null, cardLabel: "", failureCode: "", failureMessage: "",
    termsVersion: FUNDING_TERMS_VERSION, shipAgreed: reward.shipMonth, agreedAt: at, createdAt: at, updatedAt: at,
  };
  try { await deps.store.insertPledge(pledge); }
  catch (error) { await deps.store.releaseReward(reward.id, input.quantity); throw error; }
  await log(deps, campaign.id, id, "backer", "pledge_start", "ok");
  return { pledge, window: { orderId: pledge.orderId, amount: mode === "reserve" ? 0 : amount, isBill: mode === "reserve", goodsName: `${campaign.title} · ${reward.name}`.slice(0, 40) } };
}

async function dropCardPending(deps: FundingDeps, pledge: Pledge, code: string, message: string) {
  if (await deps.store.movePledge(pledge.id, ["card_pending"], { status: "canceled", failureCode: code.slice(0, 40), failureMessage: message.slice(0, 200), updatedAt: deps.now().toISOString() })) {
    await deps.store.releaseReward(pledge.rewardId, pledge.quantity);
  }
}

/**
 * 결제창에서 돌아옴(서명 확인은 부른 길이 끝냈다) — 바로 결제면 승인해 '결제됨', 결제 예약이면 빌링키를 받아 봉인하고 '결제 예약됨'.
 * 같은 주문 번호로 두 번 와도 한 번만(이미 넘어간 참여는 그대로 돌려준다).
 * 승인 결과를 모르면(응답 끊김) 결제됐을 수 있으니 '확인 필요'로 두고 바로 취소를 시도한다 — 결제됐다면 취소되고, 아니면 조회로 끝을 확인한다.
 */
export async function confirmCard(deps: FundingDeps, input: { orderId: string; tid: string; amount: number }) {
  const pledge = await deps.store.findPledgeByOrderId(input.orderId);
  if (!pledge) return fail("NOT_FOUND", "참여를 찾지 못했어요", 404);
  if (pledge.status !== "card_pending") return { pledge, already: true };
  if (!deps.payments) return fail("PAYMENTS_UNAVAILABLE", "아직 결제를 받을 수 없어요", 503);
  const campaign = await deps.store.getCampaign(pledge.campaignId);
  const mode = campaign ? modeOf(deps, campaign) : deps.mode;
  const at = () => deps.now().toISOString();
  if (!campaign || campaign.status !== "public" || Date.parse(campaign.deadlineAt) <= deps.now().getTime()) {
    await dropCardPending(deps, pledge, "CLOSED", "마감된 모집이에요");
    return fail("CLOSED", "마감된 모집이라 참여하지 못했어요", 409);
  }
  if (mode === "reserve") {
    if (input.amount !== 0) return fail("AMOUNT_MISMATCH", "카드 등록 정보를 확인하지 못했어요");
    if (!deps.ring) return fail("VAULT_UNAVAILABLE", "아직 카드를 등록할 수 없어요", 503);
    const issued = await deps.payments.issueBillkey({ tid: input.tid, orderId: input.orderId });
    if (!issued.ok) { await dropCardPending(deps, pledge, issued.code, issued.message); await log(deps, pledge.campaignId, pledge.id, "backer", "card_registered", "error", issued.code); return fail("CARD_FAILED", "카드를 등록하지 못했어요", 402); }
    await deps.store.putBillkey(await sealBillkey(deps.ring, pledge.id, pledge.ownerHash, issued.bid));
    await deps.store.movePledge(pledge.id, ["card_pending"], { status: "reserved", cardLabel: issued.cardLabel, updatedAt: at() });
    await log(deps, pledge.campaignId, pledge.id, "backer", "card_registered", "ok");
  } else {
    if (input.amount !== pledge.amount) return fail("AMOUNT_MISMATCH", "결제 정보를 확인하지 못했어요");
    const paid = await deps.payments.approve({ tid: input.tid, amount: pledge.amount });
    if (!paid.ok) {
      await log(deps, pledge.campaignId, pledge.id, "backer", "charge", "error", paid.code);
      if (!paid.unknown) { await dropCardPending(deps, pledge, paid.code, paid.message); return fail("CHARGE_FAILED", "결제하지 못했어요", 402); }
      // 결과 모름 — 결제됐을 수 있다. '확인 필요'로 잡고 바로 되돌린다(결제됐다면 취소, 아니었다면 조회로 끝 확인)
      const tid = input.tid.slice(0, 64);
      if (await deps.store.movePledge(pledge.id, ["card_pending"], { status: "cancel_pending", tid, failureCode: "APPROVE_UNKNOWN", updatedAt: at() })) {
        await settleCancel(deps, { ...pledge, status: "cancel_pending", tid }, "backer", "결제 결과 확인 불가 — 되돌림", "canceled");
      }
      return fail("CHARGE_UNKNOWN", "결제 결과를 확인하지 못했어요. 결제됐다면 자동으로 취소돼요", 502);
    }
    await deps.store.movePledge(pledge.id, ["card_pending"], { status: "paid", tid: paid.tid, cardLabel: paid.cardLabel, updatedAt: at() });
    await log(deps, pledge.campaignId, pledge.id, "backer", "charge", "ok");
  }
  return { pledge: (await deps.store.getPledge(pledge.id))!, already: false };
}

/** 빌링키를 나이스페이에서 지우고(실패해도 진행 — 우리 쪽 봉투는 지운다) 봉투를 지운다 */
async function forgetBillkey(deps: FundingDeps, pledge: Pledge) {
  const sealed = await deps.store.readBillkey(pledge.id);
  if (!sealed) return;
  if (deps.payments && deps.ring) {
    const bid = await openBillkey(deps.ring, sealed).catch(() => null);
    if (bid) { const result = await deps.payments.expireBillkey({ bid, orderId: expireOrderIdFor(pledge.id) }).catch(() => ({ ok: false, code: "NETWORK" })); await log(deps, pledge.campaignId, pledge.id, "system", "billkey_expire", result.ok ? "ok" : "error", result.code); }
  }
  await deps.store.removeBillkey(pledge.id);
}

/** 나이스페이 조회 상태 중 '돈이 나가 있지 않다'로 끝난 것(전액 취소 · 승인 실패 · 인증 만료). partialCancelled 는 여기 없다 — 일부만 취소된 채 끝내지 않는다 */
const NOT_CHARGED = new Set(["cancelled", "failed", "expired"]);

/**
 * 결제된 참여를 전액 취소한다 — '확인 필요'로 먼저 잡고(두 번 누름 · 두 번 마감 처리에도 한 번), 같은 취소 번호로 취소를 부른다.
 * 취소 응답이 실패 · 끊김이면 조회로 '취소됨'을 확인한다. 그래도 모르면 '확인 필요'에 남긴다(다시 돌리면 이어서). 끝나면 target(취소됨 · 환불됨).
 */
async function settleCancel(deps: FundingDeps, pledge: Pledge, actor: FundingActor, reason: string, target: "canceled" | "refunded"): Promise<"done" | "pending"> {
  if (pledge.status === "paid" && !(await deps.store.movePledge(pledge.id, ["paid"], { status: "cancel_pending", updatedAt: deps.now().toISOString() }))) {
    const now = await deps.store.getPledge(pledge.id);
    if (!now || now.status !== "cancel_pending") return now && pledgeSettled(now.status) ? "done" : "pending";
  }
  if (!pledge.tid || !deps.payments) { await log(deps, pledge.campaignId, pledge.id, actor, "pledge_cancel", "error", "CANCEL_UNCONFIRMED"); return "pending"; }
  let canceled = await deps.payments.cancel({ tid: pledge.tid, amount: pledge.amount, reason, cancelOrderId: cancelOrderIdFor(pledge.id) }).catch(() => ({ ok: false, message: "" }));
  if (!canceled.ok) {
    const found = await deps.payments.lookup({ tid: pledge.tid, amount: pledge.amount }).catch(() => ({ paid: false, status: null as string | null }));
    if (found.status && NOT_CHARGED.has(found.status)) canceled = { ok: true, message: "" };
  }
  if (!canceled.ok) { await log(deps, pledge.campaignId, pledge.id, actor, "pledge_cancel", "error", "CANCEL_UNCONFIRMED"); return "pending"; }
  if (await deps.store.movePledge(pledge.id, ["cancel_pending"], { status: target, updatedAt: deps.now().toISOString() })) {
    await deps.store.releaseReward(pledge.rewardId, pledge.quantity);
    await log(deps, pledge.campaignId, pledge.id, actor, target === "refunded" ? "refund" : "pledge_cancel", "ok", "PAYMENT_CANCELED");
  }
  return "done";
}

/** 참여 하나를 끝낸다 — 결제 전이면 결제 없이, 결제됐으면 전액 취소. done = 끝남 · pending = 확인 필요로 남음 · skip = 할 일 없음 */
async function voidPledge(deps: FundingDeps, pledge: Pledge, actor: FundingActor, reason: string): Promise<"done" | "pending" | "skip"> {
  const at = deps.now().toISOString();
  if (pledge.status === "card_pending" || pledge.status === "reserved" || pledge.status === "charge_failed") {
    if (!(await deps.store.movePledge(pledge.id, [pledge.status], { status: "canceled", updatedAt: at }))) return "skip";
    await forgetBillkey(deps, pledge);
    if (holdsQuantity(pledge.status)) await deps.store.releaseReward(pledge.rewardId, pledge.quantity);
    await log(deps, pledge.campaignId, pledge.id, actor, "pledge_cancel", "ok");
    return "done";
  }
  if (pledge.status === "paid" || pledge.status === "cancel_pending") return settleCancel(deps, pledge, actor, reason, "canceled");
  return "skip";
}

/** 참여자 취소 — 내 참여만 · 마감 전에만. 바로 결제면 그 자리에서 카드 전액 취소 */
export async function cancelPledge(deps: FundingDeps, ownerHash: string, pledgeId: string) {
  const pledge = await deps.store.getPledge(pledgeId);
  if (!pledge || pledge.ownerHash !== ownerHash) return fail("NOT_FOUND", "참여를 찾지 못했어요", 404);
  const campaign = await deps.store.getCampaign(pledge.campaignId);
  if (!campaign || campaign.status !== "public" || Date.parse(campaign.deadlineAt) <= deps.now().getTime()) fail("AFTER_DEADLINE", "마감 뒤에는 여기서 취소할 수 없어요 — 고객센터로 환불을 요청해 주세요", 409);
  if (!["card_pending", "reserved", "paid", "cancel_pending"].includes(pledge.status)) fail("NOT_CANCELABLE", "이미 끝난 참여예요", 409);
  const result = await voidPledge(deps, pledge, "backer", "참여자 취소(마감 전)");
  if (result === "pending") fail("CANCEL_PENDING", "취소를 아직 확인하지 못했어요 — '확인 필요'로 두었고 오늘창업이 이어서 확인해요", 502);
  if (result === "skip") fail("CANCEL_FAILED", "취소하지 못했어요 — 잠시 뒤 다시 눌러 주세요", 502);
  return { ok: true as const };
}

/* ── 마감 처리(운영자 길 — 처음에는 사람이 한 건씩). 다시 눌러도 같은 결과(멱등) ── */
export type CloseSummary = { outcome: "succeeded" | "failed"; total: number; charged: number; failed: number; unknown: number; voided: number; pending: number; done: boolean };

export async function closeCampaign(deps: FundingDeps, id: string): Promise<CloseSummary> {
  const campaign = await deps.store.getCampaign(id);
  if (!campaign) return fail("NOT_FOUND", "모집을 찾지 못했어요", 404);
  const mode = modeOf(deps, campaign);
  if (campaign.status === "public") {
    if (Date.parse(campaign.deadlineAt) > deps.now().getTime()) fail("NOT_YET", "마감일이 지나야 처리할 수 있어요", 409);
    const total = pledgedTotal(await deps.store.listPledgesByCampaign(id), mode);
    const outcome = closeOutcome(total, campaign.goalAmount);
    if (await deps.store.moveCampaign(id, ["public"], { status: outcome, closedAt: deps.now().toISOString(), updatedAt: deps.now().toISOString() })) {
      await log(deps, id, null, "operator", outcome === "succeeded" ? "close_succeeded" : "close_failed", "ok");
    }
  }
  const after = await deps.store.getCampaign(id);
  if (!after || (after.status !== "succeeded" && after.status !== "failed")) return fail("NOT_CLOSABLE", "마감할 수 없는 모집이에요", 409);
  const pledges = await deps.store.listPledgesByCampaign(id);
  const summary: CloseSummary = { outcome: after.status, total: pledgedTotal(pledges, mode), charged: 0, failed: 0, unknown: 0, voided: 0, pending: 0, done: false };
  const tally = (result: "done" | "pending" | "skip") => { if (result === "done") summary.voided++; };
  if (after.status === "failed") {
    // 미달 — 결제 예약은 지우고, 결제분은 전액 취소(확인 필요는 이어서)
    for (const pledge of pledges) if (["card_pending", "reserved", "paid", "cancel_pending"].includes(pledge.status)) tally(await voidPledge(deps, pledge, "system", "목표 미달 — 모집 취소"));
  } else {
    for (const pledge of pledges) {
      if (pledge.status === "card_pending") { tally(await voidPledge(deps, pledge, "system", "결제 전 마감")); continue; }
      // 마감 전에 취소를 눌렀는데 확인하지 못한 참여 — 이어서 취소
      if (pledge.status === "cancel_pending") { tally(await voidPledge(deps, pledge, "system", "참여자 취소(마감 전) 이어서")); continue; }
      if (mode === "reserve" && pledge.status === "reserved") summary[await chargeOne(deps, after, pledge)]++;
    }
  }
  const rest = await deps.store.listPledgesByCampaign(id);
  const open = after.status === "failed"
    ? rest.filter((pledge) => !pledgeSettled(pledge.status))
    : rest.filter((pledge) => ["card_pending", "reserved", "charging", "cancel_pending"].includes(pledge.status));
  summary.pending = rest.filter((pledge) => pledge.status === "cancel_pending" || pledge.status === "charging").length;
  summary.done = open.length === 0;
  if (summary.done && !after.settledAt) {
    await deps.store.moveCampaign(id, [after.status], { status: after.status, settledAt: deps.now().toISOString(), updatedAt: deps.now().toISOString() });
    await log(deps, id, null, "system", "close_settled", "ok");
  }
  return summary;
}

async function chargeOne(deps: FundingDeps, campaign: Campaign, pledge: Pledge): Promise<"charged" | "failed" | "unknown"> {
  const at = () => deps.now().toISOString();
  // 먼저 '결제 중'으로 잡는다 — 이미 다른 처리가 잡았으면 건너뛴다(두 번 결제 금지)
  if (!(await deps.store.movePledge(pledge.id, ["reserved"], { status: "charging", updatedAt: at() }))) return "unknown";
  const markFailed = async (code: string, message: string) => {
    await deps.store.movePledge(pledge.id, ["charging"], { status: "charge_failed", failureCode: code.slice(0, 40), failureMessage: message.slice(0, 200), updatedAt: at() });
    await deps.store.releaseReward(pledge.rewardId, pledge.quantity);
    await log(deps, campaign.id, pledge.id, "system", "charge_failed", "error", code);
    return "failed" as const;
  };
  const sealed = await deps.store.readBillkey(pledge.id);
  const bid = sealed && deps.ring ? await openBillkey(deps.ring, sealed).catch(() => null) : null;
  if (!bid || !deps.payments) return markFailed("BILLKEY_UNAVAILABLE", "등록한 카드를 열지 못했어요");
  const reward = campaign.rewards.find((item) => item.id === pledge.rewardId);
  let result;
  try { result = await deps.payments.chargeBillkey({ bid, orderId: pledge.chargeOrderId, amount: pledge.amount, goodsName: `${campaign.title} · ${reward?.name ?? ""}` }); }
  catch { result = { ok: false as const, code: "UNKNOWN", message: "결제 결과를 확인하지 못했어요", unknown: true }; }
  if (result.ok) {
    if (result.amount !== pledge.amount) { await log(deps, campaign.id, pledge.id, "system", "charge", "error", "AMOUNT_MISMATCH"); return "unknown"; }
    await deps.store.movePledge(pledge.id, ["charging"], { status: "paid", tid: result.tid, cardLabel: result.cardLabel || pledge.cardLabel, updatedAt: at() });
    await forgetBillkey(deps, pledge); // 결제가 끝난 빌링키는 더 쓰지 않는다
    await log(deps, campaign.id, pledge.id, "system", "charge", "ok");
    return "charged";
  }
  if (result.unknown) { await log(deps, campaign.id, pledge.id, "system", "charge", "error", result.code); return "unknown"; } // '결제 중'에 남긴다 — 사람이 나이스페이에서 확인
  return markFailed(result.code, result.message);
}

/* ── 창업자: '보냈어요'(2차 지급의 시작점) ── */
export async function markShipped(deps: FundingDeps, ownerHash: string, id: string) {
  const campaign = await ownCampaign(deps, ownerHash, id);
  if (campaign.status !== "succeeded") fail("NOT_SUCCEEDED", "목표를 달성한 모집만 보냈다고 표시해요", 409);
  if (campaign.shippedAt) return { ok: true as const, already: true };
  const at = deps.now().toISOString();
  await deps.store.moveCampaign(id, ["succeeded"], { status: "succeeded", shippedAt: at, updatedAt: at });
  await log(deps, id, null, "owner", "shipped", "ok");
  return { ok: true as const, already: false };
}

/** 2차 지급을 준비할 수 있는 한국 날짜 = '보냈어요' 날 + 청약철회 기간 + 1(그 기간이 다 지난 다음 날) */
export const secondPayoutFrom = (shippedAt: string): string => kstAddDays(kstDate(new Date(shippedAt)), FUNDING_SAFETY.withdrawalDays + 1);

/* ── 지급(운영자 길) — 결제 확인 → 정산 → 1차 · 2차 ── */
type StagePlan = { gross: number; fee: number; net: number; amount: number };

/** 지금 기록으로 이 단계의 금액을 계산한다(바깥 호출 없음) */
async function planStage(deps: FundingDeps, campaign: Campaign, stage: PayoutStage, paid: Pledge[]): Promise<StagePlan> {
  const feeBps = campaign.feeBps as number;
  if (stage === 1) {
    const money = settle(paid.map((pledge) => pledge.amount), feeBps);
    return { ...money, amount: firstPayoutAmount(money.net, campaign.firstPayoutBps ?? deps.firstPayoutBps) };
  }
  const first = await deps.store.getPayout(campaign.id, 1);
  try { return secondPayout(paid.map((pledge) => pledge.amount), feeBps, first?.amount ?? 0); }
  catch { return fail("REFUND_EXCEEDS_FIRST", "1차 지급 뒤 환불이 커서 2차로 보낼 돈이 없어요 — 창업자에게서 돌려받을 금액을 먼저 정리해 주세요", 409); }
}

const samePlan = (payout: Payout, plan: StagePlan) => payout.gross === plan.gross && payout.fee === plan.fee && payout.net === plan.net && payout.amount === plan.amount;

/**
 * 지급 준비 — 결제분을 나이스페이에서 하나하나 다시 확인하고, 이 단계 금액을 계산해 지급 줄을 만든다(한 단계에 한 줄).
 * 직접 판매: 줄은 '이체 전'으로 남고 운영자가 은행에서 보낸 뒤 recordTransfer 로 기록한다. 이체 전 줄은 다시 누르면 금액을 새로 맞춘다(그 사이 환불).
 * 중개형: 지급 포트(나이스페이 지급대행)로 요청한다.
 */
export async function preparePayout(deps: FundingDeps, campaignId: string, stage: PayoutStage = 1) {
  const campaign = await deps.store.getCampaign(campaignId);
  if (!campaign) return fail("NOT_FOUND", "모집을 찾지 못했어요", 404);
  if (campaign.status !== "succeeded") fail("NOT_SUCCEEDED", "목표를 달성한 모집만 지급해요", 409);
  if (campaign.feeBps === null) fail("FEE_UNSET", "수수료율이 정해지지 않았어요", 409);
  const pledges = await deps.store.listPledgesByCampaign(campaignId);
  if (pledges.some((pledge) => ["reserved", "charging", "card_pending", "cancel_pending"].includes(pledge.status))) fail("CHARGES_PENDING", "아직 결제 · 취소가 끝나지 않은 참여가 있어요(마감 처리를 다시 눌러 주세요)", 409);
  const model = modelOf(deps, campaign);
  if (stage === 2) {
    const first = await deps.store.getPayout(campaignId, 1);
    if (!first || !["sent", "requested", "done"].includes(first.status)) fail("FIRST_NOT_SENT", "1차 지급을 먼저 마쳐 주세요", 409);
    if (!campaign.shippedAt) fail("NOT_SHIPPED", "창업자가 '보냈어요'를 누른 뒤에 2차를 보내요", 409);
    const from = secondPayoutFrom(campaign.shippedAt as string);
    if (kstDate(deps.now()) < from) fail("WITHDRAWAL_PERIOD", `청약철회 기간(${FUNDING_SAFETY.withdrawalDays}일)이 지나야 해요 — ${from}부터`, 409);
  }
  const paid = pledges.filter((pledge) => pledge.status === "paid");
  if (stage === 1 && !paid.length) fail("NOTHING_PAID", "결제된 참여가 없어요", 409);
  if (!deps.payments) return fail("PAYMENTS_UNAVAILABLE", "결제 확인을 할 수 없어요", 503);
  // 지급 전에 결제분을 나이스페이에서 하나하나 다시 확인한다
  for (const pledge of paid) {
    const found = pledge.tid ? await deps.payments.lookup({ tid: pledge.tid, amount: pledge.amount }) : { paid: false, status: null };
    if (!found.paid) { await log(deps, campaignId, pledge.id, "operator", "payout_prepare", "blocked", "PAYMENT_NOT_CONFIRMED"); fail("PAYMENT_NOT_CONFIRMED", "나이스페이에서 결제를 확인하지 못한 참여가 있어 지급하지 않았어요", 409); }
  }
  const plan = await planStage(deps, campaign, stage, paid);
  const at = deps.now().toISOString();
  let payout = await deps.store.getPayout(campaignId, stage);
  if (!payout) {
    const fresh: Payout = { id: deps.newId(), campaignId, stage, ...plan, status: model === "direct" ? "ready" : "waiting_contract", transferredOn: "", transferredAmount: null, providerRef: "", resultCode: "", createdAt: at, updatedAt: at };
    payout = (await deps.store.insertPayout(fresh)) ? fresh : await deps.store.getPayout(campaignId, stage);
    if (!payout) return fail("PAYOUT_FAILED", "지급 기록을 만들지 못했어요", 500);
    await log(deps, campaignId, null, "operator", "payout_prepare", "ok", `stage${stage}`);
  }
  if (["sent", "requested", "done"].includes(payout.status)) return { payout, already: true };
  if (!samePlan(payout, plan)) {
    if (payout.status !== "ready" || !(await deps.store.repricePayout(payout.id, plan))) fail("PAYOUT_MISMATCH", "지급 금액이 기록과 달라 멈췄어요", 409);
    await log(deps, campaignId, null, "operator", "payout_reprice", "ok", `stage${stage}`);
    payout = (await deps.store.getPayout(campaignId, stage))!;
  }
  if (model === "direct") return { payout, already: false };
  // 중개형(broker) — 나이스페이 지급대행
  let submallId = campaign.submallId;
  if (!submallId) {
    const registered = await deps.payout.registerSubmall({ campaignId, seller: campaign.seller });
    if (!registered.ok) { await log(deps, campaignId, null, "operator", "payout_request", "blocked", registered.code); return { payout, already: false, waiting: registered.message }; }
    submallId = registered.submallId;
    await deps.store.moveCampaign(campaignId, ["succeeded"], { status: "succeeded", submallId, updatedAt: at });
  }
  const sent = await deps.payout.requestPayout({ payoutId: payout.id, campaignId, submallId, amount: payout.amount });
  if (!sent.ok) {
    await deps.store.updatePayout(payout.id, ["waiting_contract", "failed"], { status: sent.notContracted ? "waiting_contract" : "failed", resultCode: sent.code.slice(0, 20), updatedAt: at });
    await log(deps, campaignId, null, "operator", "payout_request", "error", sent.code);
    return { payout: (await deps.store.getPayout(campaignId, stage))!, already: false, waiting: sent.message };
  }
  await deps.store.updatePayout(payout.id, ["waiting_contract", "failed"], { status: "requested", providerRef: sent.ref.slice(0, 80), resultCode: "", updatedAt: at });
  await log(deps, campaignId, null, "operator", "payout_request", "ok", `stage${stage}`);
  return { payout: (await deps.store.getPayout(campaignId, stage))!, already: false };
}

/**
 * [이체했어요] — 운영자가 은행에서 보낸 뒤 이체한 날 · 금액을 다시 적는다. 금액이 보낼 금액과 같아야 하고, 지금 계산과도 같아야 기록한다.
 * 같은 지급은 한 번만(이체 전 → 이체함, 조건부). 2차까지 기록하면 봉인한 정산 계좌를 지운다(더 쓸 일이 없다).
 */
export async function recordTransfer(deps: FundingDeps, campaignId: string, stage: PayoutStage, input: { transferredOn: string; amount: number }) {
  const campaign = await deps.store.getCampaign(campaignId);
  if (!campaign) return fail("NOT_FOUND", "모집을 찾지 못했어요", 404);
  if (modelOf(deps, campaign) !== "direct") fail("NOT_MANUAL", "직접 이체하는 모집이 아니에요", 409);
  const payout = await deps.store.getPayout(campaignId, stage);
  if (!payout) return fail("NOT_PREPARED", "보낼 금액을 먼저 계산해 주세요", 409);
  if (payout.status === "sent") fail("ALREADY_RECORDED", "이미 이체했다고 기록했어요", 409);
  if (payout.status !== "ready") fail("NOT_READY", "이체 전 지급만 기록해요", 409);
  if (!kstDeadlineEnd(input.transferredOn) || input.transferredOn > kstDate(deps.now())) fail("DATE_INVALID", "이체한 날을 다시 골라 주세요(오늘까지)");
  if (!Number.isSafeInteger(input.amount) || input.amount !== payout.amount) { await log(deps, campaignId, null, "operator", "payout_sent", "blocked", "AMOUNT_MISMATCH"); fail("AMOUNT_MISMATCH", "적은 금액이 보낼 금액과 달라요 — 다시 확인해 주세요", 409); }
  const paid = (await deps.store.listPledgesByCampaign(campaignId)).filter((pledge) => pledge.status === "paid");
  if (!samePlan(payout, await planStage(deps, campaign, stage, paid))) { await log(deps, campaignId, null, "operator", "payout_sent", "blocked", "PAYOUT_MISMATCH"); fail("PAYOUT_MISMATCH", "그 사이 환불이 있어 금액이 바뀌었어요 — [보낼 금액 계산]을 다시 눌러 주세요", 409); }
  if (!(await deps.store.updatePayout(payout.id, ["ready"], { status: "sent", transferredOn: input.transferredOn, transferredAmount: input.amount, updatedAt: deps.now().toISOString() }))) fail("ALREADY_RECORDED", "이미 이체했다고 기록했어요", 409);
  await log(deps, campaignId, null, "operator", "payout_sent", "ok", `stage${stage}`);
  if (stage === 2) await deps.store.removePayoutAccount(campaignId);
  return { payout: (await deps.store.getPayout(campaignId, stage))! };
}

/** 운영자 환불(달성 뒤 · 2차 지급 전) — 결제를 전액 취소. 1차 뒤의 환불은 2차에서 빠진다 */
export async function refundPledge(deps: FundingDeps, pledgeId: string, reason: string) {
  const pledge = await deps.store.getPledge(pledgeId);
  if (!pledge) return fail("NOT_FOUND", "참여를 찾지 못했어요", 404);
  if ((pledge.status !== "paid" && pledge.status !== "cancel_pending") || !pledge.tid) fail("NOT_PAID", "결제된 참여만 환불해요", 409);
  const payouts = await deps.store.listPayouts(pledge.campaignId);
  if (payouts.some((payout) => payout.stage === 2 && ["sent", "requested", "done"].includes(payout.status))) fail("PAYOUT_SENT", "2차 지급 뒤라 여기서 환불할 수 없어요 — 창업자와 먼저 정리한 뒤 따로 처리해 주세요", 409);
  if (!deps.payments) return fail("PAYMENTS_UNAVAILABLE", "결제 설정이 없어요", 503);
  if ((await settleCancel(deps, pledge, "operator", reason.slice(0, 100) || "환불", "refunded")) === "pending") fail("REFUND_PENDING", "환불을 아직 확인하지 못했어요 — '확인 필요'로 두었어요. 잠시 뒤 다시 눌러 주세요", 502);
  return { ok: true as const };
}

/** 창업자 · 운영자 모집 취소(마감 전) — 살아 있는 참여를 모두 결제 없이(또는 전액 취소로) 끝낸다 */
export async function cancelCampaign(deps: FundingDeps, actor: { kind: "owner"; ownerHash: string } | { kind: "operator" }, id: string) {
  const campaign = actor.kind === "owner" ? await ownCampaign(deps, actor.ownerHash, id) : await deps.store.getCampaign(id);
  if (!campaign) return fail("NOT_FOUND", "모집을 찾지 못했어요", 404);
  if (campaign.status === "public" && Date.parse(campaign.deadlineAt) <= deps.now().getTime()) fail("AFTER_DEADLINE", "마감이 지난 모집은 마감 처리로 끝내요", 409);
  if (!(await deps.store.moveCampaign(id, ["draft", "review", "public"], { status: "canceled", closedAt: deps.now().toISOString(), updatedAt: deps.now().toISOString() }))) fail("NOT_CANCELABLE", "이미 끝난 모집이에요", 409);
  let pending = 0;
  for (const pledge of await deps.store.listPledgesByCampaign(id)) if ((await voidPledge(deps, pledge, actor.kind === "owner" ? "owner" : "operator", "모집 취소")) === "pending") pending++;
  await deps.store.removePayoutAccount(id);
  await log(deps, id, null, actor.kind === "owner" ? "owner" : "operator", "cancel", "ok");
  return { ok: true as const, pending };
}

/* ── 읽기 ── */
export type CampaignView = {
  campaign: Omit<Campaign, "ownerHash" | "submallId" | "reviewNote" | "hasPayoutAccount"> & { reviewNote?: string };
  total: number; backers: number; daysLeft: number; mine: boolean;
  model: SellerModel; mode: ChargeMode; operator: OperatorInfo | null; maxGoal: number;
  rewards: Array<Reward & { left: number }>;
};

export async function campaignView(deps: FundingDeps, id: string, viewer: string | null): Promise<CampaignView | null> {
  const campaign = await deps.store.getCampaign(id);
  if (!campaign) return null;
  const mine = Boolean(viewer && campaign.ownerHash === viewer);
  if (!mine && !["public", "succeeded", "failed"].includes(campaign.status)) return null;
  const pledges = await deps.store.listPledgesByCampaign(id);
  const mode = modeOf(deps, campaign);
  const counted = pledges.filter((pledge) => (mode === "reserve" ? ["reserved", "charging", "paid"] : ["paid"]).includes(pledge.status));
  const { ownerHash: _o, submallId: _s, hasPayoutAccount: _h, reviewNote, ...shown } = campaign;
  return {
    campaign: { ...shown, ...(mine ? { reviewNote } : {}) } as CampaignView["campaign"],
    total: pledgedTotal(pledges, mode), backers: new Set(counted.map((pledge) => pledge.ownerHash)).size,
    daysLeft: campaign.deadlineAt ? kstDaysLeft(new Date(campaign.deadlineAt), deps.now()) : 0, mine,
    model: modelOf(deps, campaign), mode, operator: deps.operator, maxGoal: deps.maxGoal,
    rewards: campaign.rewards.map((reward) => ({ ...reward, left: Math.max(0, reward.quantity - reward.claimed) })),
  };
}

/** 찾아보기 › 사업 구경 › 펀딩 · 투자의 실제 모집 띠 — 지금 모집 중인 것만(마감 가까운 순, 열 개까지) */
export async function publicCampaigns(deps: FundingDeps) {
  const out = [];
  for (const campaign of await deps.store.listCampaignsByStatus(["public"])) {
    if (Date.parse(campaign.deadlineAt) <= deps.now().getTime()) continue;
    const total = pledgedTotal(await deps.store.listPledgesByCampaign(campaign.id), modeOf(deps, campaign));
    out.push({ id: campaign.id, title: campaign.title, maker: campaign.seller.tradeName, goalAmount: campaign.goalAmount, total, percent: campaign.goalAmount ? Math.floor((total / campaign.goalAmount) * 100) : 0, daysLeft: kstDaysLeft(new Date(campaign.deadlineAt), deps.now()) });
  }
  return out.slice(0, 10);
}
export type PublicCampaignRow = Awaited<ReturnType<typeof publicCampaigns>>[number];

/** 내 참여 — 화면에 보낼 칸만(주문 번호 · 거래 번호 · 빌링키 없음) */
export async function myPledges(deps: FundingDeps, ownerHash: string) {
  const pledges = await deps.store.listPledgesByOwner(ownerHash);
  const campaigns = new Map<string, Campaign | null>();
  for (const pledge of pledges) if (!campaigns.has(pledge.campaignId)) campaigns.set(pledge.campaignId, await deps.store.getCampaign(pledge.campaignId));
  return pledges.filter((pledge) => pledge.status !== "card_pending" || deps.now().getTime() - Date.parse(pledge.createdAt) < 30 * 60_000).map((pledge) => {
    const campaign = campaigns.get(pledge.campaignId) ?? null;
    const reward = campaign?.rewards.find((item) => item.id === pledge.rewardId);
    const cancelable = Boolean(campaign && campaign.status === "public" && Date.parse(campaign.deadlineAt) > deps.now().getTime() && ["card_pending", "reserved", "paid", "cancel_pending"].includes(pledge.status));
    return {
      id: pledge.id, campaignId: pledge.campaignId, title: campaign?.title ?? "", rewardName: reward?.name ?? "", shipMonth: reward?.shipMonth ?? "",
      quantity: pledge.quantity, amount: pledge.amount, status: pledge.status, cardLabel: pledge.cardLabel, deadline: campaign?.deadline ?? "",
      campaignStatus: campaign?.status ?? "canceled", mode: campaign ? modeOf(deps, campaign) : deps.mode, cancelable, createdAt: pledge.createdAt,
    };
  });
}

/** 창업자 현황 — 내 모집과 모인 금액 · 참여 수 · 문제 · '보냈어요' · 지급(금액 · 이체한 날 — 계좌 없음) */
export async function myCampaigns(deps: FundingDeps, ownerHash: string) {
  const out = [];
  for (const campaign of await deps.store.listCampaignsByOwner(ownerHash)) {
    const pledges = await deps.store.listPledgesByCampaign(campaign.id);
    const mode = modeOf(deps, campaign);
    out.push({
      id: campaign.id, title: campaign.title, status: campaign.status, goalAmount: campaign.goalAmount, deadline: campaign.deadline, reviewNote: campaign.reviewNote,
      total: pledgedTotal(pledges, mode), pledges: pledges.filter((pledge) => ["reserved", "charging", "paid"].includes(pledge.status)).length,
      failed: pledges.filter((pledge) => pledge.status === "charge_failed").length,
      daysLeft: campaign.deadlineAt ? kstDaysLeft(new Date(campaign.deadlineAt), deps.now()) : 0,
      problems: campaign.status === "draft" ? problemsOf(deps, campaign) : [],
      canShip: campaign.status === "succeeded" && !campaign.shippedAt, shippedAt: campaign.shippedAt,
      payouts: (await deps.store.listPayouts(campaign.id)).map((payout) => ({ stage: payout.stage, amount: payout.amount, status: payout.status, transferredOn: payout.transferredOn })),
    });
  }
  return out;
}

/** 운영자 목록 — 확인 대기 · 모집 중 · 마감된 모집. 정산 계좌는 여기서만 연다(달성한 직접 판매 모집 — 2차 기록 전까지) */
export async function adminCampaigns(deps: FundingDeps) {
  const rows = [];
  for (const campaign of await deps.store.listCampaignsByStatus(["review", "public", "succeeded", "failed"])) {
    const pledges = await deps.store.listPledgesByCampaign(campaign.id);
    const direct = modelOf(deps, campaign) === "direct";
    let account: PayoutAccount | null = null;
    if (direct && campaign.status === "succeeded" && deps.ring) {
      const sealed = await deps.store.readPayoutAccount(campaign.id);
      account = sealed ? await openPayoutAccount(deps.ring, sealed).catch(() => null) : null;
    }
    rows.push({
      id: campaign.id, title: campaign.title, status: campaign.status, goalAmount: campaign.goalAmount, deadline: campaign.deadline, seller: campaign.seller,
      model: modelOf(deps, campaign), supplyAgreedAt: campaign.supplyAgreedAt, supplyTermsVersion: campaign.supplyTermsVersion,
      total: pledgedTotal(pledges, modeOf(deps, campaign)), paidCount: pledges.filter((pledge) => pledge.status === "paid").length,
      refunded: pledges.filter((pledge) => pledge.status === "refunded").reduce((sum, pledge) => sum + pledge.amount, 0),
      pending: pledges.filter((pledge) => pledge.status === "charging" || pledge.status === "cancel_pending").length,
      failed: pledges.filter((pledge) => pledge.status === "charge_failed").length,
      deadlinePassed: Boolean(campaign.deadlineAt) && Date.parse(campaign.deadlineAt) <= deps.now().getTime(),
      settledAt: campaign.settledAt, shippedAt: campaign.shippedAt, secondFrom: campaign.shippedAt ? secondPayoutFrom(campaign.shippedAt) : "",
      payouts: await deps.store.listPayouts(campaign.id), account,
      blockers: campaign.status === "review" ? approvalBlockers(deps, campaign) : [],
    });
  }
  return rows;
}
export type AdminCampaignRow = Awaited<ReturnType<typeof adminCampaigns>>[number];

/* ── 회원 탈퇴 ── */
/**
 * 지우는 것: 초안 · 확인 대기 모집(정산 계좌 봉투도 함께), 결제 전 참여(예약 · 결제 전)와 그 빌링키(나이스페이에서도 삭제 시도).
 * 공개 중인 내 모집은 취소(참여자 결제를 전액 취소 · 예약을 결제 없이 끝냄). 끝난(미달 · 취소) 모집의 정산 계좌 봉투는 지운다.
 * 남기는 것: 결제 · 환불된 참여와 끝난 모집(전자상거래법 대금결제 · 공급 기록) — 계정 해시만 끊는다(지금 결제 표와 같은 규칙).
 *   달성한 모집의 정산 계좌 봉투는 2차 지급까지 남긴다(받을 돈이 남아 있다) — 2차 기록 때 지운다.
 */
export async function forgetOwner(deps: FundingDeps, ownerHash: string) {
  if (!(await deps.store.available())) return { removed: 0, kept: 0 };
  let removed = 0;
  for (const pledge of await deps.store.listPledgesByOwner(ownerHash)) {
    if (["card_pending", "reserved", "charge_failed"].includes(pledge.status) && (await voidPledge(deps, pledge, "system", "회원 탈퇴")) === "done") removed++;
  }
  for (const campaign of await deps.store.listCampaignsByOwner(ownerHash)) {
    if (campaign.status === "draft" || campaign.status === "review") { await deps.store.removePayoutAccount(campaign.id); await deps.store.deleteCampaign(campaign.id); removed++; continue; }
    if (campaign.status === "public") {
      await deps.store.moveCampaign(campaign.id, ["public"], { status: "canceled", closedAt: deps.now().toISOString(), updatedAt: deps.now().toISOString() });
      for (const pledge of await deps.store.listPledgesByCampaign(campaign.id)) await voidPledge(deps, pledge, "system", "판매자 탈퇴로 모집 취소");
    }
    if (campaign.status === "public" || campaign.status === "failed" || campaign.status === "canceled") await deps.store.removePayoutAccount(campaign.id);
  }
  const kept = await deps.store.anonymizeOwner(ownerHash);
  return { removed, kept };
}
