import type { KeyRing } from "../agent/vault-sealed/crypto";
import { openBillkey, sealBillkey } from "./billkey-vault";
import { kstDaysLeft, kstDeadlineEnd, type ChargeMode } from "./config";
import {
  campaignProblems, cancelOrderIdFor, cardOrderId, chargeOrderIdFor, closeOutcome, expireOrderIdFor, FUNDING_TERMS_VERSION, holdsQuantity, normalizeBizNo,
  PLEDGE_AGREEMENTS, pledgeAmount, pledgedTotal, publishBlockers, settle,
  type Campaign, type Payout, type Pledge, type PledgeAgreement, type Problem, type Reward, type Seller,
} from "./domain";
import type { FundingPaymentPort, PayoutPort } from "./ports";
import type { FundingActor, FundingStore } from "./store";

/*
 * 보상형 펀딩 서비스 — 저장소 · 결제 포트 · 지급 포트를 받아 일을 한다(길 · 화면은 이 함수들만 부른다).
 * 돈의 규칙(규칙 시험 scripts/funding-rules.test.ts · scripts/funding-money.test.ts):
 *   - 마감 전에는 참여를 언제든 취소 — 결제 예약이면 빌링키를 지우고(결제 0), 바로 결제면 그 결제를 전액 취소.
 *   - 마감 때 목표 이상 → 달성 → 예약분을 참여마다 정확히 한 번 결제(조건부 '결제 중' 잡기 + 참여마다 고정 주문 번호) → 지급 요청.
 *     목표 미만 → 미달 → 아무것도 결제하지 않는다(바로 결제 모드면 전부 취소).
 *   - 결제 실패 카드가 섞여도 나머지는 진행하고 실패분은 '결제 실패'로 남는다. 결과를 모르는 결제는 '결제 중'에 두고 사람이 본다.
 *   - 지급 전에 결제분을 나이스페이에서 하나하나 다시 확인한다. 지급은 지급 포트로만(오늘창업 계좌를 거치는 길 없음).
 *   - 모은 돈 = 지급 + 수수료(원 단위). 응답 · 기록에 빌링키 · 카드 번호가 없다.
 */
export type FundingDeps = {
  store: FundingStore;
  /** 결제 포트 — 없으면(결제 설정 없음) 참여를 받지 않는다 */
  payments: FundingPaymentPort | null;
  payout: PayoutPort;
  ring: KeyRing | null;
  feeBps: number | null;
  mode: ChargeMode;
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

/* ── 창업자: 모집 만들기 · 고치기 · 확인 요청 ── */
export type CampaignInput = {
  title: string; summary: string; goalAmount: number; deadline: string; withdrawalNote: string; seller: Seller;
  rewards: Array<{ name: string; price: number; quantity: number; shipMonth: string; delayPromise: string }>;
};

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "");
const int = (value: unknown) => (typeof value === "number" && Number.isSafeInteger(value) ? value : 0);

/** 들어온 값을 모양에 맞춘다(길이 · 정수) — 빠진 칸 · 금지 문구는 campaignProblems 가 알려 준다 */
export function cleanCampaignInput(raw: unknown): CampaignInput {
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
  };
}

function applyInput(deps: FundingDeps, base: Campaign, input: CampaignInput): Campaign {
  const end = kstDeadlineEnd(input.deadline);
  const rewards: Reward[] = input.rewards.map((reward, index) => ({ id: deps.newId(), campaignId: base.id, ...reward, claimed: 0, sort: index }));
  return { ...base, ...input, deadlineAt: end ? end.toISOString() : "", rewards, updatedAt: deps.now().toISOString() };
}

export async function createCampaign(deps: FundingDeps, ownerHash: string, input: CampaignInput) {
  const now = deps.now().toISOString();
  const base: Campaign = {
    id: deps.newId(), ownerHash, status: "draft", title: "", summary: "", goalAmount: 0, deadline: "", deadlineAt: "",
    seller: { tradeName: "", representative: "", bizNo: "", address: "", contact: "" }, withdrawalNote: "", feeBps: null, chargeMode: null, submallId: null,
    reviewNote: "", createdAt: now, updatedAt: now, publishedAt: null, closedAt: null, rewards: [],
  };
  const campaign = applyInput(deps, base, input);
  await deps.store.insertCampaign(campaign);
  await log(deps, campaign.id, null, "owner", "campaign_create", "ok");
  return { campaign, problems: campaignProblems(campaign, deps.now()) };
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
  const next = applyInput(deps, { ...campaign, status: "draft" }, input);
  if (!(await deps.store.saveDraft(next))) fail("NOT_EDITABLE", "지금은 고칠 수 없어요", 409);
  await log(deps, id, null, "owner", "campaign_update", "ok");
  return { campaign: next, problems: campaignProblems(next, deps.now()) };
}

export async function requestReview(deps: FundingDeps, ownerHash: string, id: string) {
  const campaign = await ownCampaign(deps, ownerHash, id);
  const problems = campaignProblems(campaign, deps.now());
  if (problems.length) { await log(deps, id, null, "owner", "review_request", "blocked", problems[0].field); fail("PROBLEMS", "고칠 곳이 있어요", 400, problems); }
  if (!(await deps.store.moveCampaign(id, ["draft"], { status: "review", updatedAt: deps.now().toISOString() }))) fail("NOT_DRAFT", "초안일 때만 확인을 요청할 수 있어요", 409);
  await log(deps, id, null, "owner", "review_request", "ok");
  return { ok: true as const };
}

/* ── 운영자: 확인 · 공개 / 되돌리기 ── */
export async function approveCampaign(deps: FundingDeps, id: string) {
  const campaign = await deps.store.getCampaign(id);
  if (!campaign) return fail("NOT_FOUND", "모집을 찾지 못했어요", 404);
  if (campaign.status !== "review") fail("NOT_IN_REVIEW", "확인 대기인 모집만 공개할 수 있어요", 409);
  const problems = publishBlockers(campaign, deps.feeBps, deps.now());
  if (problems.length) { await log(deps, id, null, "operator", "approve", "blocked", problems[0].field); fail("PROBLEMS", "공개할 수 없어요", 400, problems); }
  const at = deps.now().toISOString();
  if (!(await deps.store.moveCampaign(id, ["review"], { status: "public", feeBps: deps.feeBps, chargeMode: deps.mode, publishedAt: at, updatedAt: at }))) fail("NOT_IN_REVIEW", "이미 처리됐어요", 409);
  await log(deps, id, null, "operator", "approve", "ok");
  return { ok: true as const };
}

export async function rejectCampaign(deps: FundingDeps, id: string, note: string) {
  if (!(await deps.store.moveCampaign(id, ["review"], { status: "draft", reviewNote: note.slice(0, 300), updatedAt: deps.now().toISOString() }))) fail("NOT_IN_REVIEW", "확인 대기인 모집만 되돌릴 수 있어요", 409);
  await log(deps, id, null, "operator", "reject", "ok");
  return { ok: true as const };
}

/* ── 참여자: 참여(카드 등록 시작) · 카드 확인 · 취소 · 내 참여 ── */
export type PledgeStart = { pledge: Pledge; window: { orderId: string; amount: number; isBill: boolean; goodsName: string } };

export async function startPledge(deps: FundingDeps, ownerHash: string, input: { campaignId: string; rewardId: string; quantity: number; agreements: Partial<Record<PledgeAgreement, boolean>> }): Promise<PledgeStart> {
  if (!deps.payments) fail("PAYMENTS_UNAVAILABLE", "아직 결제를 받을 수 없어요", 503);
  if (deps.mode === "reserve" && !deps.ring) fail("VAULT_UNAVAILABLE", "아직 카드를 등록할 수 없어요", 503);
  if (!PLEDGE_AGREEMENTS.every((key) => input.agreements[key] === true)) fail("AGREEMENT_REQUIRED", "확인할 것에 모두 동의해 주세요");
  const campaign = await deps.store.getCampaign(input.campaignId);
  if (!campaign || campaign.status !== "public") return fail("CAMPAIGN_CLOSED", "지금 참여할 수 없는 모집이에요", 404);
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
    termsVersion: FUNDING_TERMS_VERSION, agreedAt: at, createdAt: at, updatedAt: at,
  };
  try { await deps.store.insertPledge(pledge); }
  catch (error) { await deps.store.releaseReward(reward.id, input.quantity); throw error; }
  await log(deps, campaign.id, id, "backer", "pledge_start", "ok");
  const mode = campaign.chargeMode ?? deps.mode;
  return { pledge, window: { orderId: pledge.orderId, amount: mode === "reserve" ? 0 : amount, isBill: mode === "reserve", goodsName: `${campaign.title} · ${reward.name}`.slice(0, 40) } };
}

async function dropCardPending(deps: FundingDeps, pledge: Pledge, code: string, message: string) {
  if (await deps.store.movePledge(pledge.id, ["card_pending"], { status: "canceled", failureCode: code.slice(0, 40), failureMessage: message.slice(0, 200), updatedAt: deps.now().toISOString() })) {
    await deps.store.releaseReward(pledge.rewardId, pledge.quantity);
  }
}

/**
 * 결제창에서 돌아옴(서명 확인은 부른 길이 끝냈다) — 결제 예약이면 빌링키를 받아 봉인하고 '결제 예약됨', 바로 결제면 승인해 '결제됨'.
 * 같은 주문 번호로 두 번 와도 한 번만(이미 넘어간 참여는 그대로 돌려준다).
 */
export async function confirmCard(deps: FundingDeps, input: { orderId: string; tid: string; amount: number }) {
  const pledge = await deps.store.findPledgeByOrderId(input.orderId);
  if (!pledge) return fail("NOT_FOUND", "참여를 찾지 못했어요", 404);
  if (pledge.status !== "card_pending") return { pledge, already: true };
  if (!deps.payments) return fail("PAYMENTS_UNAVAILABLE", "아직 결제를 받을 수 없어요", 503);
  const campaign = await deps.store.getCampaign(pledge.campaignId);
  const mode = campaign?.chargeMode ?? deps.mode;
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
    if (!paid.ok) { if (!paid.unknown) await dropCardPending(deps, pledge, paid.code, paid.message); await log(deps, pledge.campaignId, pledge.id, "backer", "charge", "error", paid.code); return fail("CHARGE_FAILED", "결제하지 못했어요", 402); }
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

/** 참여 하나를 결제 없이 끝낸다(예약 · 카드 등록 전) 또는 결제를 전액 취소하고 끝낸다(바로 결제) */
async function voidPledge(deps: FundingDeps, pledge: Pledge, actor: FundingActor, reason: string): Promise<boolean> {
  const at = deps.now().toISOString();
  if (pledge.status === "card_pending" || pledge.status === "reserved" || pledge.status === "charge_failed") {
    if (!(await deps.store.movePledge(pledge.id, [pledge.status], { status: "canceled", updatedAt: at }))) return false;
    await forgetBillkey(deps, pledge);
    if (holdsQuantity(pledge.status)) await deps.store.releaseReward(pledge.rewardId, pledge.quantity);
    await log(deps, pledge.campaignId, pledge.id, actor, "pledge_cancel", "ok");
    return true;
  }
  if (pledge.status === "paid" && pledge.tid && deps.payments) {
    const canceled = await deps.payments.cancel({ tid: pledge.tid, amount: pledge.amount, reason, cancelOrderId: cancelOrderIdFor(pledge.id) });
    if (!canceled.ok) { await log(deps, pledge.campaignId, pledge.id, actor, "pledge_cancel", "error", "PAYMENT_CANCEL_FAILED"); return false; }
    await deps.store.movePledge(pledge.id, ["paid"], { status: "canceled", updatedAt: at });
    await deps.store.releaseReward(pledge.rewardId, pledge.quantity);
    await log(deps, pledge.campaignId, pledge.id, actor, "pledge_cancel", "ok", "PAYMENT_CANCELED");
    return true;
  }
  return false;
}

/** 참여자 취소 — 내 참여만 · 마감 전에만 */
export async function cancelPledge(deps: FundingDeps, ownerHash: string, pledgeId: string) {
  const pledge = await deps.store.getPledge(pledgeId);
  if (!pledge || pledge.ownerHash !== ownerHash) return fail("NOT_FOUND", "참여를 찾지 못했어요", 404);
  const campaign = await deps.store.getCampaign(pledge.campaignId);
  if (!campaign || campaign.status !== "public" || Date.parse(campaign.deadlineAt) <= deps.now().getTime()) fail("AFTER_DEADLINE", "마감 뒤에는 여기서 취소할 수 없어요 — 고객센터로 환불을 요청해 주세요", 409);
  if (!["card_pending", "reserved", "paid"].includes(pledge.status)) fail("NOT_CANCELABLE", "이미 끝난 참여예요", 409);
  if (!(await voidPledge(deps, pledge, "backer", "참여자 취소(마감 전)"))) fail("CANCEL_FAILED", "취소하지 못했어요 — 잠시 뒤 다시 눌러 주세요", 502);
  return { ok: true as const };
}

/* ── 마감 처리(운영자 길 — 처음에는 사람이 한 건씩) ── */
export type CloseSummary = { outcome: "succeeded" | "failed"; total: number; charged: number; failed: number; unknown: number; voided: number };

export async function closeCampaign(deps: FundingDeps, id: string): Promise<CloseSummary> {
  const campaign = await deps.store.getCampaign(id);
  if (!campaign) return fail("NOT_FOUND", "모집을 찾지 못했어요", 404);
  const mode = campaign.chargeMode ?? deps.mode;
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
  const summary: CloseSummary = { outcome: after.status, total: pledgedTotal(pledges, mode), charged: 0, failed: 0, unknown: 0, voided: 0 };
  if (after.status === "failed") {
    // 미달 — 결제하지 않는다. 예약은 지우고, 바로 결제분은 전액 취소
    for (const pledge of pledges) if (["card_pending", "reserved", "paid"].includes(pledge.status) && (await voidPledge(deps, pledge, "system", "목표 미달 — 모집 취소"))) summary.voided++;
    return summary;
  }
  // 달성 — 결제 예약분만 참여마다 한 번
  if (mode === "reserve") {
    for (const pledge of pledges) {
      if (pledge.status === "card_pending") { if (await voidPledge(deps, pledge, "system", "카드 등록 전 마감")) summary.voided++; continue; }
      if (pledge.status !== "reserved") continue;
      const result = await chargeOne(deps, after, pledge);
      summary[result]++;
    }
  } else {
    for (const pledge of pledges) if (pledge.status === "card_pending" && (await voidPledge(deps, pledge, "system", "결제 전 마감"))) summary.voided++;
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

/* ── 지급(운영자 길) — 결제 확인 → 정산 → 지급 포트 ── */
export async function requestPayout(deps: FundingDeps, campaignId: string) {
  const campaign = await deps.store.getCampaign(campaignId);
  if (!campaign) return fail("NOT_FOUND", "모집을 찾지 못했어요", 404);
  if (campaign.status !== "succeeded") fail("NOT_SUCCEEDED", "목표를 달성한 모집만 지급해요", 409);
  if (campaign.feeBps === null) fail("FEE_UNSET", "수수료율이 정해지지 않았어요", 409);
  const pledges = await deps.store.listPledgesByCampaign(campaignId);
  if (pledges.some((pledge) => pledge.status === "reserved" || pledge.status === "charging" || pledge.status === "card_pending")) fail("CHARGES_PENDING", "아직 결제가 끝나지 않은 참여가 있어요", 409);
  const paid = pledges.filter((pledge) => pledge.status === "paid");
  if (!paid.length) fail("NOTHING_PAID", "결제된 참여가 없어요", 409);
  if (!deps.payments) return fail("PAYMENTS_UNAVAILABLE", "결제 확인을 할 수 없어요", 503);
  // 지급 전에 결제분을 나이스페이에서 하나하나 다시 확인한다
  for (const pledge of paid) {
    const found = pledge.tid ? await deps.payments.lookup({ tid: pledge.tid, amount: pledge.amount }) : { paid: false, status: null };
    if (!found.paid) { await log(deps, campaignId, pledge.id, "operator", "payout_request", "blocked", "PAYMENT_NOT_CONFIRMED"); fail("PAYMENT_NOT_CONFIRMED", "나이스페이에서 결제를 확인하지 못한 참여가 있어 지급하지 않았어요", 409); }
  }
  const money = settle(paid.map((pledge) => pledge.amount), campaign.feeBps as number);
  const at = deps.now().toISOString();
  let payout = await deps.store.getPayout(campaignId);
  if (!payout) {
    const fresh: Payout = { id: deps.newId(), campaignId, ...money, status: "waiting_contract", providerRef: "", resultCode: "", createdAt: at, updatedAt: at };
    if (!(await deps.store.insertPayout(fresh))) payout = await deps.store.getPayout(campaignId);
    else payout = fresh;
  }
  if (!payout) return fail("PAYOUT_FAILED", "지급 기록을 만들지 못했어요", 500);
  if (payout.status === "requested" || payout.status === "done") return { payout, already: true };
  if (payout.gross !== money.gross || payout.fee !== money.fee || payout.net !== money.net) fail("PAYOUT_MISMATCH", "지급 금액이 기록과 달라 멈췄어요", 409);
  let submallId = campaign.submallId;
  if (!submallId) {
    const registered = await deps.payout.registerSubmall({ campaignId, seller: campaign.seller });
    if (!registered.ok) { await log(deps, campaignId, null, "operator", "payout_request", "blocked", registered.code); return { payout, already: false, waiting: registered.message }; }
    submallId = registered.submallId;
    await deps.store.moveCampaign(campaignId, ["succeeded"], { status: "succeeded", submallId, updatedAt: at });
  }
  const sent = await deps.payout.requestPayout({ payoutId: payout.id, campaignId, submallId, amount: payout.net });
  if (!sent.ok) {
    await deps.store.updatePayout(payout.id, ["waiting_contract", "failed"], { status: sent.notContracted ? "waiting_contract" : "failed", resultCode: sent.code.slice(0, 20), updatedAt: at });
    await log(deps, campaignId, null, "operator", "payout_request", "error", sent.code);
    return { payout: (await deps.store.getPayout(campaignId))!, already: false, waiting: sent.message };
  }
  await deps.store.updatePayout(payout.id, ["waiting_contract", "failed"], { status: "requested", providerRef: sent.ref.slice(0, 80), resultCode: "", updatedAt: at });
  await log(deps, campaignId, null, "operator", "payout_request", "ok");
  return { payout: (await deps.store.getPayout(campaignId))!, already: false };
}

/** 운영자 환불(달성 뒤 · 지급 요청 전) — 결제를 전액 취소 */
export async function refundPledge(deps: FundingDeps, pledgeId: string, reason: string) {
  const pledge = await deps.store.getPledge(pledgeId);
  if (!pledge) return fail("NOT_FOUND", "참여를 찾지 못했어요", 404);
  if (pledge.status !== "paid" || !pledge.tid) fail("NOT_PAID", "결제된 참여만 환불해요", 409);
  const payout = await deps.store.getPayout(pledge.campaignId);
  if (payout && (payout.status === "requested" || payout.status === "done")) fail("PAYOUT_SENT", "이미 지급을 요청해 여기서 환불할 수 없어요 — 판매자와 따로 처리해 주세요", 409);
  if (!deps.payments) return fail("PAYMENTS_UNAVAILABLE", "결제 설정이 없어요", 503);
  const canceled = await deps.payments.cancel({ tid: pledge.tid as string, amount: pledge.amount, reason: reason.slice(0, 100) || "환불", cancelOrderId: cancelOrderIdFor(pledge.id) });
  if (!canceled.ok) { await log(deps, pledge.campaignId, pledge.id, "operator", "refund", "error", "CANCEL_FAILED"); fail("REFUND_FAILED", canceled.message || "환불하지 못했어요", 502); }
  await deps.store.movePledge(pledge.id, ["paid"], { status: "refunded", updatedAt: deps.now().toISOString() });
  await deps.store.releaseReward(pledge.rewardId, pledge.quantity);
  await log(deps, pledge.campaignId, pledge.id, "operator", "refund", "ok");
  return { ok: true as const };
}

/** 창업자 · 운영자 모집 취소(마감 전) — 살아 있는 참여를 모두 결제 없이 끝낸다 */
export async function cancelCampaign(deps: FundingDeps, actor: { kind: "owner"; ownerHash: string } | { kind: "operator" }, id: string) {
  const campaign = actor.kind === "owner" ? await ownCampaign(deps, actor.ownerHash, id) : await deps.store.getCampaign(id);
  if (!campaign) return fail("NOT_FOUND", "모집을 찾지 못했어요", 404);
  if (campaign.status === "public" && Date.parse(campaign.deadlineAt) <= deps.now().getTime()) fail("AFTER_DEADLINE", "마감이 지난 모집은 마감 처리로 끝내요", 409);
  if (!(await deps.store.moveCampaign(id, ["draft", "review", "public"], { status: "canceled", closedAt: deps.now().toISOString(), updatedAt: deps.now().toISOString() }))) fail("NOT_CANCELABLE", "이미 끝난 모집이에요", 409);
  for (const pledge of await deps.store.listPledgesByCampaign(id)) await voidPledge(deps, pledge, actor.kind === "owner" ? "owner" : "operator", "모집 취소");
  await log(deps, id, null, actor.kind === "owner" ? "owner" : "operator", "cancel", "ok");
  return { ok: true as const };
}

/* ── 읽기 ── */
export type CampaignView = {
  campaign: Omit<Campaign, "ownerHash" | "submallId" | "reviewNote"> & { reviewNote?: string };
  total: number; backers: number; daysLeft: number; mine: boolean;
  rewards: Array<Reward & { left: number }>;
};

export async function campaignView(deps: FundingDeps, id: string, viewer: string | null): Promise<CampaignView | null> {
  const campaign = await deps.store.getCampaign(id);
  if (!campaign) return null;
  const mine = Boolean(viewer && campaign.ownerHash === viewer);
  if (!mine && !["public", "succeeded", "failed"].includes(campaign.status)) return null;
  const pledges = await deps.store.listPledgesByCampaign(id);
  const mode = campaign.chargeMode ?? deps.mode;
  const counted = pledges.filter((pledge) => (mode === "reserve" ? ["reserved", "charging", "paid"] : ["paid"]).includes(pledge.status));
  const { ownerHash: _o, submallId: _s, reviewNote, ...shown } = campaign;
  return {
    campaign: { ...shown, ...(mine ? { reviewNote } : {}) } as CampaignView["campaign"],
    total: pledgedTotal(pledges, mode), backers: new Set(counted.map((pledge) => pledge.ownerHash)).size,
    daysLeft: campaign.deadlineAt ? kstDaysLeft(new Date(campaign.deadlineAt), deps.now()) : 0, mine,
    rewards: campaign.rewards.map((reward) => ({ ...reward, left: Math.max(0, reward.quantity - reward.claimed) })),
  };
}

/** 내 참여 — 화면에 보낼 칸만(주문 번호 · 거래 번호 · 빌링키 없음) */
export async function myPledges(deps: FundingDeps, ownerHash: string) {
  const pledges = await deps.store.listPledgesByOwner(ownerHash);
  const campaigns = new Map<string, Campaign | null>();
  for (const pledge of pledges) if (!campaigns.has(pledge.campaignId)) campaigns.set(pledge.campaignId, await deps.store.getCampaign(pledge.campaignId));
  return pledges.filter((pledge) => pledge.status !== "card_pending" || deps.now().getTime() - Date.parse(pledge.createdAt) < 30 * 60_000).map((pledge) => {
    const campaign = campaigns.get(pledge.campaignId) ?? null;
    const reward = campaign?.rewards.find((item) => item.id === pledge.rewardId);
    const cancelable = Boolean(campaign && campaign.status === "public" && Date.parse(campaign.deadlineAt) > deps.now().getTime() && ["card_pending", "reserved", "paid"].includes(pledge.status));
    return {
      id: pledge.id, campaignId: pledge.campaignId, title: campaign?.title ?? "", rewardName: reward?.name ?? "", shipMonth: reward?.shipMonth ?? "",
      quantity: pledge.quantity, amount: pledge.amount, status: pledge.status, cardLabel: pledge.cardLabel, deadline: campaign?.deadline ?? "",
      campaignStatus: campaign?.status ?? "canceled", cancelable, createdAt: pledge.createdAt,
    };
  });
}

/** 창업자 현황 — 내 모집과 모인 금액 · 참여 수 · 문제 */
export async function myCampaigns(deps: FundingDeps, ownerHash: string) {
  const out = [];
  for (const campaign of await deps.store.listCampaignsByOwner(ownerHash)) {
    const pledges = await deps.store.listPledgesByCampaign(campaign.id);
    const mode = campaign.chargeMode ?? deps.mode;
    out.push({
      id: campaign.id, title: campaign.title, status: campaign.status, goalAmount: campaign.goalAmount, deadline: campaign.deadline, reviewNote: campaign.reviewNote,
      total: pledgedTotal(pledges, mode), pledges: pledges.filter((pledge) => ["reserved", "charging", "paid"].includes(pledge.status)).length,
      failed: pledges.filter((pledge) => pledge.status === "charge_failed").length,
      daysLeft: campaign.deadlineAt ? kstDaysLeft(new Date(campaign.deadlineAt), deps.now()) : 0,
      problems: campaign.status === "draft" ? campaignProblems(campaign, deps.now()) : [],
    });
  }
  return out;
}

/* ── 회원 탈퇴 ── */
/**
 * 지우는 것: 초안 · 확인 대기 모집, 결제 전 참여(예약 · 카드 등록 전)와 그 빌링키(나이스페이에서도 삭제 시도).
 * 공개 중인 내 모집은 취소(참여자 예약을 결제 없이 끝냄).
 * 남기는 것: 결제 · 환불된 참여와 끝난 모집(전자상거래법 대금결제 · 공급 기록) — 계정 해시만 끊는다(지금 결제 표와 같은 규칙).
 */
export async function forgetOwner(deps: FundingDeps, ownerHash: string) {
  if (!(await deps.store.available())) return { removed: 0, kept: 0 };
  let removed = 0;
  for (const pledge of await deps.store.listPledgesByOwner(ownerHash)) {
    if (["card_pending", "reserved", "charge_failed"].includes(pledge.status) && (await voidPledge(deps, pledge, "system", "회원 탈퇴"))) removed++;
  }
  for (const campaign of await deps.store.listCampaignsByOwner(ownerHash)) {
    if (campaign.status === "draft" || campaign.status === "review") { await deps.store.deleteCampaign(campaign.id); removed++; continue; }
    if (campaign.status === "public") {
      await deps.store.moveCampaign(campaign.id, ["public"], { status: "canceled", closedAt: deps.now().toISOString(), updatedAt: deps.now().toISOString() });
      for (const pledge of await deps.store.listPledgesByCampaign(campaign.id)) await voidPledge(deps, pledge, "system", "판매자 탈퇴로 모집 취소");
    }
  }
  const kept = await deps.store.anonymizeOwner(ownerHash);
  return { removed, kept };
}
