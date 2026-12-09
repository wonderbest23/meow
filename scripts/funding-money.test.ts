import assert from "node:assert/strict";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { kstAddDays, kstDate, kstDeadlineEnd, type ChargeMode, type SellerModel } from "../lib/funding/config";
import { SUPPLY_TERMS_VERSION, type OperatorInfo } from "../lib/funding/domain";
import { FakeFundingPayments, FakePayouts, manualPayouts, type PayoutPort } from "../lib/funding/ports";
import {
  adminCampaigns, approveCampaign, campaignView, cancelCampaign, cancelPledge, closeCampaign, confirmCard, createCampaign, forgetOwner, markShipped, myCampaigns, myPledges,
  preparePayout, recordTransfer, refundPledge, requestReview, startPledge, type CampaignInput, type FundingDeps,
} from "../lib/funding/service";
import { MemoryFundingStore } from "../lib/funding/store";

/*
 * 보상형 펀딩 돈 규칙(lib/funding/service.ts) — 가짜 결제 포트로 부른 횟수를 센다. 실제 나이스페이 0 · 실제 돈 0 · DB 0.
 * 기본 = 바로 결제(immediate) · 직접 판매(direct) · 운영자 직접 이체(manual).
 *   1) 미달 마감 뒤 '결제됨'으로 남는 참여 0개 — 결제분은 전부 전액 취소, 처리 끝(settledAt)
 *   2) 취소 응답이 없으면 '확인 필요'(cancel_pending)로 남고 처리 끝이 아니다 — 다시 돌리면 같은 취소 번호로 이어서 끝낸다(멱등)
 *   3) 일부 취소(partialCancelled)는 '처리 끝'이 아니다
 *   4) 마감 전 참여자 취소 = 그 자리에서 카드 전액 취소. 응답이 없으면 '확인 필요'
 *   5) 승인 결과를 모르면 '확인 필요'로 잡고 바로 되돌린다(결제된 채 남지 않는다)
 *   6) 달성 → 결제 확인(조회) → 정산(모은 돈 = 수수료 + 공급가) → 1차(공급가 × 1차 비율) → [이체했어요](금액 · 날짜가 맞아야, 한 번만)
 *      → 창업자 '보냈어요' + 청약철회 기간 뒤 2차(그 사이 환불을 뺀 나머지). 1차 + 2차 = 지금 공급가. 2차 뒤 정산 계좌 봉투를 지운다
 *   7) 이체 전에 환불이 생기면 [이체했어요]를 멈추고, 다시 계산하면 금액을 새로 맞춘다 · 환불이 1차보다 크면 2차를 멈춘다
 *   8) 직접 판매 지급은 바깥 지급 포트를 부르지 않는다(운영자 직접 이체) · 결제 확인을 못 하면 지급 줄을 만들지 않는다
 *   9) 정산 계좌 · 빌링키 평문이 응답 · 기록 · 저장소에 없다(운영자 목록에서만 계좌가 열린다)
 *  10) 공급 약정 동의 · 정산 계좌 · 파는 곳 정보 · 목표 상한 · 30일 — 빠지면 공개 불가
 *  11) 결제 예약(빌링 계약 뒤의 선택지) — 미달이면 결제 0번, 달성이면 참여마다 한 번 · 중개형 지급은 지급 포트로 한 번
 *  12) 수량 · 주인 · 동의 · 회원 탈퇴
 */
let clock = new Date("2026-12-08T03:00:00Z");
let seq = 0;
const ids = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
const OPERATOR: OperatorInfo = { name: "시험 상호", representative: "시험 대표", bizNo: "1234567890", mailOrderNo: "2026-시험-0001", address: "시험 주소", contact: "02-000-0000" };
const ACCOUNT = { bank: "시험은행", number: "110-555-987654", holder: "김도예" };

class SpyPayouts implements PayoutPort {
  readonly kind = "manual" as const;
  calls = 0;
  async registerSubmall(input: Parameters<PayoutPort["registerSubmall"]>[0]) { this.calls++; return manualPayouts.registerSubmall(input); }
  async requestPayout(input: Parameters<PayoutPort["requestPayout"]>[0]) { this.calls++; return manualPayouts.requestPayout(input); }
  async readPayout(input: Parameters<PayoutPort["readPayout"]>[0]) { this.calls++; return manualPayouts.readPayout(input); }
}

const baseInput = (goal: number): CampaignInput => ({
  title: "손으로 굽는 도자기 컵", summary: "작업실에서 하나씩 굽는 컵을 미리 주문받아요.", goalAmount: goal, deadline: "2026-12-20", withdrawalNote: "",
  seller: { tradeName: "흙과불 공방", representative: "김도예", bizNo: "1208147521", address: "서울 마포구 1", contact: "02-000-0000" },
  rewards: [{ name: "컵 하나", price: 25_000, quantity: 10, shipMonth: "2027-03", delayPromise: "새 날짜를 알리고 원하면 전액 환불" }],
  supplyAgreed: true, payoutAccount: ACCOUNT,
});
const code = (name: string) => (error: unknown) => (error as { code?: string }).code === name;

async function setup(opts: { mode?: ChargeMode; model?: SellerModel; goal?: number } = {}) {
  const mode = opts.mode ?? "immediate", model = opts.model ?? "direct";
  const store = new MemoryFundingStore();
  const payments = new FakeFundingPayments();
  const spy = new SpyPayouts();
  const fake = new FakePayouts();
  clock = new Date("2026-12-08T03:00:00Z");
  const deps: FundingDeps = {
    store, payments, payout: model === "direct" ? spy : fake, ring: await ephemeralKeyRing(), feeBps: 500, mode, model,
    firstPayoutBps: 5000, maxGoal: 5_000_000, operator: OPERATOR, now: () => clock, newId: ids,
  };
  const { campaign } = await createCampaign(deps, "seller", baseInput(opts.goal ?? 100_000));
  await requestReview(deps, "seller", campaign.id);
  await approveCampaign(deps, campaign.id);
  const rewardId = campaign.rewards[0].id;
  const agree = { seller: true, broker: true, ship: true, charge: true, cancel: true };
  const pledge = async (owner: string, quantity = 1) => {
    const started = await startPledge(deps, owner, { campaignId: campaign.id, rewardId, quantity, agreements: agree });
    await confirmCard(deps, { orderId: started.window.orderId, tid: `auth_${owner}_${seq}`, amount: started.window.amount });
    return started.pledge.id;
  };
  const tidOf = (id: string) => store.pledges.get(id)!.tid!;
  const pastDeadline = () => { clock = new Date(kstDeadlineEnd("2026-12-20")!.getTime() + 60_000); };
  return { store, payments, spy, fake, deps, campaign, rewardId, agree, pledge, tidOf, pastDeadline };
}

async function main() {
// 1) 바로 결제 · 미달 — 결제분 전부 전액 취소, '결제됨' 0개, 처리 끝
{
  const t = await setup({ goal: 100_000 });
  await t.pledge("a"); await t.pledge("b");
  assert.equal(t.payments.approvals.length, 2, "바로 결제는 참여 때 승인");
  assert.equal(t.payments.charges.length + t.payments.issued.length, 0, "바로 결제는 빌링(카드 등록 · 빌링 결제)을 부르지 않는다");
  t.pastDeadline();
  const summary = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(summary.outcome, "failed");
  assert.equal(t.payments.cancels.length, 2, "결제분 전부 취소");
  assert.equal([...t.store.pledges.values()].filter((p) => p.status === "paid").length, 0, "미달 마감 뒤 '결제됨' 0개");
  assert.ok(summary.done, "처리 끝");
  assert.ok(t.store.campaigns.get(t.campaign.id)!.settledAt, "처리 끝 시각");
  await assert.rejects(preparePayout(t.deps, t.campaign.id, 1), /달성한 모집만/);
}

// 2) 취소 응답 없음 → '확인 필요' → 다시 돌리면 같은 취소 번호로 끝(멱등)
{
  const t = await setup({ goal: 100_000 });
  const a = await t.pledge("a"); const b = await t.pledge("b");
  t.payments.dropCancelTids.add(t.tidOf(b));
  t.pastDeadline();
  const first = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(t.store.pledges.get(a)!.status, "canceled");
  assert.equal(t.store.pledges.get(b)!.status, "cancel_pending", "응답 없는 취소는 '확인 필요'");
  assert.equal(first.done, false, "확인 필요가 남으면 처리 끝이 아니다");
  assert.equal(first.pending, 1);
  assert.equal(t.store.campaigns.get(t.campaign.id)!.settledAt, null);
  t.payments.dropCancelTids.clear();
  const second = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(t.store.pledges.get(b)!.status, "canceled", "다시 돌리면 이어서 끝낸다");
  assert.ok(second.done);
  const cancelsForB = t.payments.cancels.filter((c) => c.tid === t.tidOf(b));
  assert.equal(cancelsForB.length, 2);
  assert.equal(new Set(cancelsForB.map((c) => c.cancelOrderId)).size, 1, "같은 취소 번호(멱등)");
  const before = t.payments.cancels.length;
  await closeCampaign(t.deps, t.campaign.id);
  assert.equal(t.payments.cancels.length, before, "끝난 뒤 다시 돌려도 취소를 더 부르지 않는다");
  assert.equal(t.store.campaigns.get(t.campaign.id)!.rewards[0].claimed, 0, "수량은 한 번만 푼다");
}
// 취소 응답은 끊겼지만 실제로는 취소됐으면 — 조회로 '취소됨'을 확인해 끝낸다
{
  const t = await setup({ goal: 100_000 });
  const a = await t.pledge("a");
  t.payments.dropCancelTids.add(t.tidOf(a));
  t.pastDeadline();
  await closeCampaign(t.deps, t.campaign.id);
  t.payments.dropCancelTids.clear();
  await t.payments.cancel({ tid: t.tidOf(a), amount: 25_000, reason: "", cancelOrderId: "x" }); // 나이스페이 쪽에서는 취소됨
  const again = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(t.store.pledges.get(a)!.status, "canceled", "조회가 cancelled 면 끝");
  assert.ok(again.done);
}

// 3) 일부 취소는 '처리 끝'이 아니다
{
  const t = await setup({ goal: 100_000 });
  const a = await t.pledge("a");
  t.payments.dropCancelTids.add(t.tidOf(a)); t.payments.partialTids.add(t.tidOf(a));
  t.pastDeadline();
  const summary = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(t.store.pledges.get(a)!.status, "cancel_pending", "일부 취소는 '취소됨'이 아니다");
  assert.equal(summary.done, false, "일부 취소는 처리 끝으로 세지 않는다");
  assert.equal(t.store.campaigns.get(t.campaign.id)!.settledAt, null);
}

// 4) 마감 전 참여자 취소 = 그 자리에서 카드 전액 취소 · 응답 없으면 확인 필요
{
  const t = await setup({ goal: 25_000 });
  const a = await t.pledge("a");
  await cancelPledge(t.deps, "a", a);
  assert.equal(t.payments.cancels.length, 1);
  assert.equal(t.payments.cancels[0].amount, 25_000, "전액 취소");
  assert.equal(t.store.pledges.get(a)!.status, "canceled");
  const b = await t.pledge("b");
  t.payments.dropCancelTids.add(t.tidOf(b));
  await assert.rejects(cancelPledge(t.deps, "b", b), code("CANCEL_PENDING"));
  assert.equal(t.store.pledges.get(b)!.status, "cancel_pending");
  assert.equal((await myPledges(t.deps, "b"))[0].status, "cancel_pending", "내 참여에 '확인 필요'로 보인다");
  t.payments.dropCancelTids.clear();
  await cancelPledge(t.deps, "b", b);
  assert.equal(t.store.pledges.get(b)!.status, "canceled", "다시 누르면 끝난다");
  t.pastDeadline();
  await assert.rejects(cancelPledge(t.deps, "b", b), /마감 뒤/);
}
// 마감 전에 '확인 필요'로 남은 참여는 달성 마감에서도 이어서 취소한다(돈이 남지 않게)
{
  const t = await setup({ goal: 25_000 });
  await t.pledge("a"); const b = await t.pledge("b");
  t.payments.dropCancelTids.add(t.tidOf(b));
  await cancelPledge(t.deps, "b", b).catch(() => undefined);
  t.payments.dropCancelTids.clear();
  t.pastDeadline();
  const summary = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(summary.outcome, "succeeded");
  assert.equal(t.store.pledges.get(b)!.status, "canceled");
  assert.ok(summary.done);
}

// 5) 승인 결과 모름 → 확인 필요 → 바로 되돌림
{
  const t = await setup({ goal: 25_000 });
  const started = await startPledge(t.deps, "a", { campaignId: t.campaign.id, rewardId: t.rewardId, quantity: 1, agreements: t.agree });
  t.payments.unknownApproveTids.add("auth_unknown");
  await assert.rejects(confirmCard(t.deps, { orderId: started.window.orderId, tid: "auth_unknown", amount: 25_000 }), code("CHARGE_UNKNOWN"));
  assert.equal(t.store.pledges.get(started.pledge.id)!.status, "canceled", "결과 모름 → 되돌려 끝(결제된 채 남지 않는다)");
  assert.equal(t.payments.cancels.length, 1);
  assert.equal(t.store.campaigns.get(t.campaign.id)!.rewards[0].claimed, 0);
}

// 6) 달성 → 1차 → 이체 기록 → 보냈어요 → 철회 기간 → 2차
{
  const t = await setup({ goal: 50_000 });
  const [a, , c] = [await t.pledge("a"), await t.pledge("b"), await t.pledge("c"), await t.pledge("d")];
  t.pastDeadline();
  const closed = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(closed.outcome, "succeeded"); assert.ok(closed.done);
  const lookups = t.payments.lookups.length;
  const first = await preparePayout(t.deps, t.campaign.id, 1);
  assert.equal(t.payments.lookups.length - lookups, 4, "지급 전에 결제분 넷을 모두 조회");
  assert.deepEqual([first.payout.gross, first.payout.fee, first.payout.net, first.payout.amount], [100_000, 5_000, 95_000, 47_500], "모은 돈 − 수수료 = 공급가, 1차 = 50%");
  assert.equal(first.payout.status, "ready");
  assert.equal(t.spy.calls, 0, "직접 판매는 바깥 지급 포트를 부르지 않는다");
  await assert.rejects(recordTransfer(t.deps, t.campaign.id, 1, { transferredOn: kstDate(clock), amount: 47_000 }), code("AMOUNT_MISMATCH"), "금액이 다르면 기록하지 않는다");
  await assert.rejects(recordTransfer(t.deps, t.campaign.id, 1, { transferredOn: kstAddDays(kstDate(clock), 3), amount: 47_500 }), code("DATE_INVALID"), "앞날은 안 된다");
  const sent = await recordTransfer(t.deps, t.campaign.id, 1, { transferredOn: kstDate(clock), amount: 47_500 });
  assert.equal(sent.payout.status, "sent"); assert.equal(sent.payout.transferredAmount, 47_500);
  await assert.rejects(recordTransfer(t.deps, t.campaign.id, 1, { transferredOn: kstDate(clock), amount: 47_500 }), code("ALREADY_RECORDED"), "같은 지급은 한 번만");
  assert.equal((await preparePayout(t.deps, t.campaign.id, 1)).already, true);
  await assert.rejects(preparePayout(t.deps, t.campaign.id, 2), code("NOT_SHIPPED"));
  await markShipped(t.deps, "seller", t.campaign.id);
  clock = new Date(clock.getTime() + 3 * 86_400_000);
  await assert.rejects(preparePayout(t.deps, t.campaign.id, 2), code("WITHDRAWAL_PERIOD"), "청약철회 기간 안에는 2차 없음");
  await refundPledge(t.deps, a, "청약철회");
  assert.equal(t.store.pledges.get(a)!.status, "refunded");
  clock = new Date(clock.getTime() + 6 * 86_400_000);
  const second = await preparePayout(t.deps, t.campaign.id, 2);
  assert.deepEqual([second.payout.gross, second.payout.fee, second.payout.net, second.payout.amount], [75_000, 3_750, 71_250, 23_750], "2차 = 지금 공급가 − 1차(환불분 빠짐)");
  assert.equal(first.payout.amount + second.payout.amount, second.payout.net, "1차 + 2차 = 지금 공급가");
  assert.ok(t.store.accounts.has(t.campaign.id), "2차 기록 전에는 계좌 봉투가 남는다");
  await recordTransfer(t.deps, t.campaign.id, 2, { transferredOn: kstDate(clock), amount: 23_750 });
  assert.ok(!t.store.accounts.has(t.campaign.id), "2차 기록 뒤 정산 계좌 봉투를 지운다");
  await assert.rejects(refundPledge(t.deps, c, "변심"), code("PAYOUT_SENT"), "2차 뒤에는 여기서 환불하지 않는다");
  assert.equal(t.spy.calls, 0);
}

// 7) 이체 전 환불 → [이체했어요] 멈춤 → 다시 계산하면 새 금액 · 환불이 1차보다 크면 2차 멈춤
{
  const t = await setup({ goal: 50_000 });
  const a = await t.pledge("a"); await t.pledge("b");
  t.pastDeadline();
  await closeCampaign(t.deps, t.campaign.id);
  const first = await preparePayout(t.deps, t.campaign.id, 1);
  assert.equal(first.payout.amount, 23_750);
  await refundPledge(t.deps, a, "변심");
  await assert.rejects(recordTransfer(t.deps, t.campaign.id, 1, { transferredOn: kstDate(clock), amount: 23_750 }), code("PAYOUT_MISMATCH"), "그 사이 환불이면 멈춘다");
  const repriced = await preparePayout(t.deps, t.campaign.id, 1);
  assert.deepEqual([repriced.payout.gross, repriced.payout.amount], [25_000, 11_875], "다시 계산하면 금액을 새로 맞춘다");
  await recordTransfer(t.deps, t.campaign.id, 1, { transferredOn: kstDate(clock), amount: 11_875 });
}
{
  const t = await setup({ goal: 50_000 });
  const a = await t.pledge("a"); const b = await t.pledge("b");
  t.pastDeadline();
  await closeCampaign(t.deps, t.campaign.id);
  await preparePayout(t.deps, t.campaign.id, 1);
  await recordTransfer(t.deps, t.campaign.id, 1, { transferredOn: kstDate(clock), amount: 23_750 });
  await markShipped(t.deps, "seller", t.campaign.id);
  await refundPledge(t.deps, a, "청약철회"); await refundPledge(t.deps, b, "청약철회");
  clock = new Date(clock.getTime() + 9 * 86_400_000);
  await assert.rejects(preparePayout(t.deps, t.campaign.id, 2), code("REFUND_EXCEEDS_FIRST"), "1차보다 환불이 크면 2차를 멈춘다");
}

// 8) 결제 확인 못 하면 지급 줄 0
{
  const t = await setup({ goal: 25_000 });
  const a = await t.pledge("a");
  t.pastDeadline();
  await closeCampaign(t.deps, t.campaign.id);
  t.payments.unpaidTids.add(t.tidOf(a));
  await assert.rejects(preparePayout(t.deps, t.campaign.id, 1), /확인하지 못한/);
  assert.equal((await t.store.listPayouts(t.campaign.id)).length, 0, "지급 줄을 만들지 않는다");
}

// 9) 계좌 · 빌링키 평문 없음(운영자 목록에서만 계좌)
{
  const t = await setup({ goal: 25_000 });
  await t.pledge("a");
  t.pastDeadline();
  await closeCampaign(t.deps, t.campaign.id);
  await preparePayout(t.deps, t.campaign.id, 1);
  const sealed = JSON.stringify(t.store.accounts.get(t.campaign.id));
  assert.ok(sealed && !sealed.includes("987654"), "저장된 봉투에 계좌 평문이 없다");
  const surfaces = JSON.stringify([await myPledges(t.deps, "a"), await campaignView(t.deps, t.campaign.id, "seller"), await campaignView(t.deps, t.campaign.id, "a"), await myCampaigns(t.deps, "seller"), t.store.events, [...t.store.campaigns.values()], [...t.store.payouts.values()]]);
  assert.ok(!surfaces.includes("987654"), "창업자 · 참여자 응답 · 기록 · 모집 줄 · 지급 줄에 계좌 번호가 없다");
  const view = await campaignView(t.deps, t.campaign.id, "seller") as unknown as { campaign: Record<string, unknown> };
  for (const key of ["ownerHash", "submallId", "hasPayoutAccount"]) assert.ok(!(key in view.campaign), `모집 응답에 ${key} 없음`);
  const mine = (await myPledges(t.deps, "a"))[0] as Record<string, unknown>;
  for (const key of ["orderId", "chargeOrderId", "tid", "ownerHash"]) assert.ok(!(key in mine), `내 참여 응답에 ${key} 없음`);
  const admin = await adminCampaigns(t.deps);
  assert.deepEqual(admin.find((row) => row.id === t.campaign.id)!.account, ACCOUNT, "운영자 목록에서만 계좌가 열린다");
}
{
  const t = await setup({ mode: "reserve", model: "broker", goal: 25_000 });
  const a = await t.pledge("a");
  const bid = `fakebid_${t.payments.issued[0].tid}`;
  assert.ok(!JSON.stringify(t.store.billkeys.get(a)).includes(bid), "빌링키 봉투에 평문이 없다");
  assert.ok(!JSON.stringify([await myPledges(t.deps, "a"), t.store.events, [...t.store.pledges.values()]]).includes(bid), "응답 · 기록 · 참여 줄에 빌링키가 없다");
}

// 10) 공개 막기 — 공급 약정 · 계좌 · 파는 곳 · 상한 · 30일
{
  const t = await setup({ goal: 25_000 });
  const { campaign, problems } = await createCampaign(t.deps, "s2", { ...baseInput(25_000), supplyAgreed: false, payoutAccount: null });
  assert.ok(problems.some((p) => p.field === "supply"), "공급 약정 동의 없음");
  assert.ok(problems.some((p) => p.field === "payoutAccount"), "정산 계좌 없음");
  await assert.rejects(requestReview(t.deps, "s2", campaign.id), /고칠 곳/);
  const agreed = await createCampaign(t.deps, "s3", baseInput(25_000));
  assert.equal(agreed.campaign.supplyTermsVersion, SUPPLY_TERMS_VERSION, "공급 약정 판 이름");
  assert.ok(agreed.campaign.supplyAgreedAt, "동의 시각");
  assert.ok(t.store.events.some((e) => e.campaignId === agreed.campaign.id && e.action === "supply_agree"), "동의를 기록");
  const big = await createCampaign(t.deps, "s4", baseInput(6_000_000));
  assert.ok(big.problems.some((p) => p.field === "goalAmount"), "목표 상한(기본 500만 원) 초과");
  const long = await createCampaign(t.deps, "s5", { ...baseInput(25_000), deadline: kstAddDays(kstDate(clock), 31) });
  assert.ok(long.problems.some((p) => p.field === "deadline"), "30일 넘는 모집은 열 수 없다");
  const noOperator: FundingDeps = { ...t.deps, operator: null };
  const draft = await createCampaign(noOperator, "s6", baseInput(25_000));
  await requestReview(noOperator, "s6", draft.campaign.id);
  await assert.rejects(approveCampaign(noOperator, draft.campaign.id), (e: unknown) => Boolean((e as { problems?: Array<{ field: string }> }).problems?.some((p) => p.field.startsWith("operator."))), "파는 곳 정보 없이 직접 판매 공개 불가");
  const noFee: FundingDeps = { ...t.deps, feeBps: null };
  const draft2 = await createCampaign(noFee, "s7", baseInput(25_000));
  await requestReview(noFee, "s7", draft2.campaign.id);
  await assert.rejects(approveCampaign(noFee, draft2.campaign.id), /공개할 수 없어요/, "수수료율 미정이면 공개 불가");
}

// 11) 결제 예약(빌링 계약 뒤) · 중개형 지급
{
  const t = await setup({ mode: "reserve", model: "broker", goal: 100_000 });
  await t.pledge("a"); await t.pledge("b");
  t.pastDeadline();
  await closeCampaign(t.deps, t.campaign.id);
  assert.equal(t.payments.charges.length, 0, "예약 · 미달이면 결제 0번");
  assert.equal(t.store.billkeys.size, 0, "빌링키 봉투도 지운다");
}
{
  const t = await setup({ mode: "reserve", model: "broker", goal: 50_000 });
  await t.pledge("a"); await t.pledge("b", 2); await t.pledge("c");
  t.pastDeadline();
  const first = await closeCampaign(t.deps, t.campaign.id);
  await closeCampaign(t.deps, t.campaign.id);
  assert.equal(first.charged, 3);
  assert.equal(t.payments.charges.length, 3, "참여마다 정확히 한 번(두 번 마감 처리해도)");
  const paid = await preparePayout(t.deps, t.campaign.id, 1);
  assert.equal(t.fake.requests.length, 1, "중개형은 지급 포트로");
  assert.equal(t.fake.requests[0].amount, paid.payout.amount);
  await preparePayout(t.deps, t.campaign.id, 1);
  assert.equal(t.fake.requests.length, 1, "지급은 단계마다 한 번");
}

// 12) 수량 · 주인 · 동의 · 탈퇴
{
  const t = await setup({ goal: 25_000 });
  await t.pledge("a", 9);
  await assert.rejects(startPledge(t.deps, "b", { campaignId: t.campaign.id, rewardId: t.rewardId, quantity: 2, agreements: t.agree }), /남은 수량/);
  const someone = [...t.store.pledges.values()].find((p) => p.ownerHash === "a")!;
  await assert.rejects(cancelPledge(t.deps, "b", someone.id), /찾지 못했어요/, "남의 참여는 취소 불가");
  await assert.rejects(startPledge(t.deps, "seller", { campaignId: t.campaign.id, rewardId: t.rewardId, quantity: 1, agreements: t.agree }), /내 모집/);
  await assert.rejects(startPledge(t.deps, "d", { campaignId: t.campaign.id, rewardId: t.rewardId, quantity: 1, agreements: { seller: true, charge: true, cancel: true } }), /동의/, "보내는 달 동의 없이 참여 불가");
  await assert.rejects(startPledge(t.deps, "d", { campaignId: t.campaign.id, rewardId: t.rewardId, quantity: 1, agreements: { broker: true, ship: true, charge: true, cancel: true } }), /동의/, "직접 판매는 '파는 곳 = 오늘창업' 확인이 필요");
  assert.equal(someone.shipAgreed, "2027-03", "참여 때 보내는 달을 기록");
}
{
  const t = await setup({ goal: 25_000 });
  await t.pledge("a");
  const result = await cancelCampaign(t.deps, { kind: "owner", ownerHash: "seller" }, t.campaign.id);
  assert.equal(result.pending, 0);
  assert.ok([...t.store.pledges.values()].every((p) => p.status === "canceled"), "모집 취소 = 결제분 전액 취소");
  assert.ok(!t.store.accounts.has(t.campaign.id), "모집 취소 = 계좌 봉투 지움");
}
{
  const t = await setup({ goal: 25_000 });
  const paidId = await t.pledge("a");
  t.pastDeadline();
  await closeCampaign(t.deps, t.campaign.id);
  clock = new Date("2026-12-08T03:00:00Z");
  const draft = await createCampaign(t.deps, "a", baseInput(25_000));
  await forgetOwner(t.deps, "a");
  assert.ok(!t.store.campaigns.has(draft.campaign.id), "초안 모집은 지운다");
  assert.ok(!t.store.accounts.has(draft.campaign.id), "초안의 계좌 봉투도 지운다");
  assert.equal(t.store.pledges.get(paidId)!.status, "paid", "결제된 참여는 남긴다(법정 보관)");
  assert.equal(t.store.pledges.get(paidId)!.ownerHash, "deleted");
  await forgetOwner(t.deps, "seller");
  assert.ok(t.store.accounts.has(t.campaign.id), "달성한 모집의 계좌 봉투는 2차 지급까지 남긴다");
}

console.log("funding-money: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
