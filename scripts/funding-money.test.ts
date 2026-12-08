import assert from "node:assert/strict";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { kstDeadlineEnd, type ChargeMode } from "../lib/funding/config";
import { FakeFundingPayments, FakePayouts } from "../lib/funding/ports";
import {
  approveCampaign, campaignView, cancelCampaign, cancelPledge, closeCampaign, confirmCard, createCampaign, forgetOwner, myCampaigns, myPledges, refundPledge, requestPayout,
  requestReview, startPledge, type CampaignInput, type FundingDeps,
} from "../lib/funding/service";
import { MemoryFundingStore } from "../lib/funding/store";

/*
 * 보상형 펀딩 돈 규칙(lib/funding/service.ts) — 가짜 결제 · 지급 포트로 부른 횟수를 센다. 실제 나이스페이 0 · 실제 돈 0 · DB 0.
 *   1) 미달이면 결제 호출 0번(결제 예약) / 바로 결제 모드면 결제분 전부 취소
 *   2) 달성이면 예약분만큼 정확히 한 번씩 — 마감 처리를 두 번 해도 한 번
 *   3) 결제 실패 카드가 섞여도 나머지는 진행 · 실패분은 '결제 실패'로 남고 수량을 푼다 · 결과를 모르는 결제는 '결제 중'에 남는다
 *   4) 마감 전에 취소한 참여는 결제되지 않는다(빌링키도 지운다)
 *   5) 모은 돈 = 지급 + 수수료(원 단위) · 지급 호출 전에 결제분을 하나하나 조회 · 확인 못 하면 지급 0번 · 지급은 모집마다 한 번
 *   6) 수량 초과 금지 · 남의 참여 취소 불가 · 내 모집 참여 불가 · 동의 없이 참여 불가
 *   7) 응답 · 기록 · 저장소 어디에도 빌링키 평문이 없다(봉투만)
 *   8) 회원 탈퇴 — 결제 전 참여 · 초안 · 빌링키는 지우고 결제된 참여는 계정 해시만 끊는다
 */
let clock = new Date("2026-12-08T03:00:00Z");
let seq = 0;
const ids = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

async function setup(mode: ChargeMode = "reserve", goal = 100_000) {
  const store = new MemoryFundingStore();
  const payments = new FakeFundingPayments();
  const payout = new FakePayouts();
  const deps: FundingDeps = { store, payments, payout, ring: await ephemeralKeyRing(), feeBps: 500, mode, now: () => clock, newId: ids };
  clock = new Date("2026-12-08T03:00:00Z");
  const input: CampaignInput = {
    title: "손으로 굽는 도자기 컵", summary: "작업실에서 하나씩 굽는 컵을 미리 주문받아요.", goalAmount: goal, deadline: "2026-12-20", withdrawalNote: "",
    seller: { tradeName: "흙과불 공방", representative: "김도예", bizNo: "1208147521", address: "서울 마포구 1", contact: "02-000-0000" },
    rewards: [{ name: "컵 하나", price: 25_000, quantity: 10, shipMonth: "2027-03", delayPromise: "새 날짜를 알리고 원하면 전액 환불" }],
  };
  const { campaign } = await createCampaign(deps, "seller", input);
  await requestReview(deps, "seller", campaign.id);
  await approveCampaign(deps, campaign.id);
  const rewardId = campaign.rewards[0].id;
  const agree = { broker: true, charge: true, cancel: true };
  const pledge = async (owner: string, quantity = 1) => {
    const started = await startPledge(deps, owner, { campaignId: campaign.id, rewardId, quantity, agreements: agree });
    await confirmCard(deps, { orderId: started.window.orderId, tid: `auth_${owner}_${seq}`, amount: started.window.amount });
    return started.pledge.id;
  };
  const pastDeadline = () => { clock = new Date(kstDeadlineEnd("2026-12-20")!.getTime() + 60_000); };
  return { store, payments, payout, deps, campaign, rewardId, agree, pledge, pastDeadline };
}

async function main() {
// 1) 미달 — 결제 0번
{
  const t = await setup("reserve", 100_000);
  await t.pledge("a"); await t.pledge("b"); // 50,000 < 100,000
  t.pastDeadline();
  const summary = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(summary.outcome, "failed");
  assert.equal(t.payments.charges.length, 0, "미달이면 결제 호출 0번");
  assert.equal(t.payments.approvals.length, 0);
  assert.ok([...t.store.pledges.values()].every((p) => p.status === "canceled"), "예약은 모두 취소");
  assert.equal(t.store.billkeys.size, 0, "빌링키 봉투도 지운다");
  assert.equal(t.payments.expired.length, 2, "나이스페이 빌링키 삭제도 시도");
  assert.equal(t.payout.requests.length, 0, "지급 0번");
  await assert.rejects(requestPayout(t.deps, t.campaign.id), /달성한 모집만/);
}
{
  const t = await setup("immediate", 100_000);
  await t.pledge("a"); await t.pledge("b");
  assert.equal(t.payments.approvals.length, 2, "바로 결제 모드는 참여 때 승인");
  t.pastDeadline();
  const summary = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(summary.outcome, "failed");
  assert.equal(t.payments.cancels.length, 2, "바로 결제 모드 미달 = 결제분 전부 취소");
  assert.ok([...t.store.pledges.values()].every((p) => p.status === "canceled"));
  assert.equal(t.payments.charges.length, 0);
}

// 2) 달성 — 참여마다 정확히 한 번(두 번 마감 처리해도)
{
  const t = await setup("reserve", 50_000);
  const [a, b, c] = [await t.pledge("a"), await t.pledge("b", 2), await t.pledge("c")];
  await assert.rejects(closeCampaign(t.deps, t.campaign.id), /마감일이 지나야/, "마감 전에는 처리 불가");
  t.pastDeadline();
  const first = await closeCampaign(t.deps, t.campaign.id);
  const second = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(first.outcome, "succeeded");
  assert.equal(first.charged, 3);
  assert.equal(second.charged, 0, "두 번째 마감 처리는 결제하지 않는다");
  assert.equal(t.payments.charges.length, 3, "결제 호출 = 예약 수");
  assert.deepEqual(t.payments.charges.map((x) => x.amount).sort(), [25_000, 25_000, 50_000].sort(), "금액은 참여 금액 그대로");
  assert.equal(new Set(t.payments.charges.map((x) => x.orderId)).size, 3, "참여마다 다른 고정 주문 번호");
  for (const id of [a, b, c]) assert.equal(t.store.pledges.get(id)!.status, "paid");
  assert.equal(t.store.billkeys.size, 0, "결제가 끝난 빌링키는 지운다");

  // 5) 지급 — 결제 확인 → 정산 → 지급 한 번
  const lookupsBefore = t.payments.lookups.length;
  const paid = await requestPayout(t.deps, t.campaign.id);
  assert.equal(t.payments.lookups.length - lookupsBefore, 3, "지급 전에 결제분 셋을 모두 조회");
  assert.equal(paid.payout.gross, 100_000);
  assert.equal(paid.payout.fee, 5_000);
  assert.equal(paid.payout.gross, paid.payout.fee + paid.payout.net, "모은 돈 = 지급 + 수수료");
  assert.equal(t.payout.requests.length, 1);
  assert.equal(t.payout.requests[0].amount, paid.payout.net, "지급 요청 금액 = 정산 지급액");
  const again = await requestPayout(t.deps, t.campaign.id);
  assert.equal(again.already, true);
  assert.equal(t.payout.requests.length, 1, "지급은 모집마다 한 번");
  await assert.rejects(refundPledge(t.deps, a, "변심"), /지급을 요청해/, "지급 뒤에는 여기서 환불하지 않는다");
}

// 3) 실패 카드 섞임 · 결과 모름
{
  const t = await setup("reserve", 50_000);
  const a = await t.pledge("a"); const b = await t.pledge("b"); const c = await t.pledge("c");
  t.payments.failBids.add([...t.payments.issued].map((x) => `fakebid_${x.tid}`)[1]); // b 의 카드
  t.pastDeadline();
  const summary = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(summary.charged, 2); assert.equal(summary.failed, 1);
  assert.equal(t.store.pledges.get(a)!.status, "paid");
  assert.equal(t.store.pledges.get(b)!.status, "charge_failed", "실패분 상태가 남는다");
  assert.equal(t.store.pledges.get(b)!.failureCode, "CARD_LIMIT");
  assert.equal(t.store.pledges.get(c)!.status, "paid", "실패 뒤 참여도 진행");
  assert.equal(t.store.campaigns.get(t.campaign.id)!.rewards[0].claimed, 2, "실패분 수량은 푼다");
  const view = await campaignView(t.deps, t.campaign.id, null);
  assert.ok(view && view.total === 50_000);
  const paid = await requestPayout(t.deps, t.campaign.id);
  assert.equal(paid.payout.gross, 50_000, "지급은 결제된 것만");
}
{
  const t = await setup("reserve", 25_000);
  const a = await t.pledge("a");
  t.payments.throwOnCharge = true;
  t.pastDeadline();
  const summary = await closeCampaign(t.deps, t.campaign.id);
  assert.equal(summary.unknown, 1);
  assert.equal(t.store.pledges.get(a)!.status, "charging", "결과를 모르면 '결제 중'에 남는다(사람이 확인)");
  t.payments.throwOnCharge = false;
  await closeCampaign(t.deps, t.campaign.id);
  assert.equal(t.payments.charges.length, 0, "'결제 중'인 참여는 다시 결제하지 않는다");
  await assert.rejects(requestPayout(t.deps, t.campaign.id), /결제가 끝나지 않은/, "결제 중이 남으면 지급하지 않는다");
}

// 4) 마감 전 취소 = 결제 안 됨
{
  const t = await setup("reserve", 25_000);
  const a = await t.pledge("a"); const b = await t.pledge("b");
  await cancelPledge(t.deps, "a", a);
  assert.equal(t.store.pledges.get(a)!.status, "canceled");
  assert.ok(!t.store.billkeys.has(a), "취소하면 빌링키 봉투를 지운다");
  t.pastDeadline();
  await closeCampaign(t.deps, t.campaign.id);
  assert.equal(t.payments.charges.length, 1, "취소한 참여는 결제되지 않는다");
  assert.equal(t.store.pledges.get(b)!.status, "paid");
  await assert.rejects(cancelPledge(t.deps, "b", b), /마감 뒤/, "마감 뒤에는 참여자 취소 불가");
}
{
  const t = await setup("immediate", 25_000);
  const a = await t.pledge("a");
  await cancelPledge(t.deps, "a", a);
  assert.equal(t.payments.cancels.length, 1, "바로 결제 모드의 마감 전 취소 = 결제 취소");
  assert.equal(t.store.pledges.get(a)!.status, "canceled");
}

// 5) 지급 전 결제 확인 실패 → 지급 0번
{
  const t = await setup("reserve", 25_000);
  await t.pledge("a");
  t.pastDeadline();
  await closeCampaign(t.deps, t.campaign.id);
  const tid = [...t.store.pledges.values()][0].tid!;
  t.payments.unpaidTids.add(tid);
  await assert.rejects(requestPayout(t.deps, t.campaign.id), /확인하지 못한/);
  assert.equal(t.payout.requests.length, 0, "결제 확인 못 하면 지급 호출 0번");
  assert.equal(t.payout.registered.length, 0);
}

// 6) 수량 · 주인 · 동의
{
  const t = await setup("reserve", 25_000);
  await t.pledge("a", 9);
  await assert.rejects(startPledge(t.deps, "b", { campaignId: t.campaign.id, rewardId: t.rewardId, quantity: 2, agreements: t.agree }), /남은 수량/, "수량 초과 금지");
  await t.pledge("b", 1);
  assert.equal(t.store.campaigns.get(t.campaign.id)!.rewards[0].claimed, 10);
  await assert.rejects(startPledge(t.deps, "c", { campaignId: t.campaign.id, rewardId: t.rewardId, quantity: 1, agreements: t.agree }), /남은 수량/);
  const someone = [...t.store.pledges.values()].find((p) => p.ownerHash === "a")!;
  await assert.rejects(cancelPledge(t.deps, "b", someone.id), /찾지 못했어요/, "남의 참여는 취소 불가(없는 것처럼)");
  assert.equal(t.store.pledges.get(someone.id)!.status, "reserved");
  await assert.rejects(startPledge(t.deps, "seller", { campaignId: t.campaign.id, rewardId: t.rewardId, quantity: 1, agreements: t.agree }), /내 모집/);
  await assert.rejects(startPledge(t.deps, "d", { campaignId: t.campaign.id, rewardId: t.rewardId, quantity: 1, agreements: { broker: true, charge: true } }), /동의/);
  await cancelPledge(t.deps, "a", someone.id);
  assert.equal(t.store.campaigns.get(t.campaign.id)!.rewards[0].claimed, 1, "취소하면 수량을 푼다");
}
// 공개 전 · 수수료 미정
{
  const store = new MemoryFundingStore();
  const deps: FundingDeps = { store, payments: new FakeFundingPayments(), payout: new FakePayouts(), ring: await ephemeralKeyRing(), feeBps: null, mode: "reserve", now: () => clock, newId: ids };
  const { campaign, problems } = await createCampaign(deps, "s", { title: "참여하면 수익 배분", summary: "", goalAmount: 0, deadline: "", withdrawalNote: "", seller: { tradeName: "", representative: "", bizNo: "", address: "", contact: "" }, rewards: [] });
  assert.ok(problems.some((p) => p.message.includes("쓸 수 없어요")) && problems.some((p) => p.field === "seller.tradeName"));
  await assert.rejects(requestReview(deps, "s", campaign.id), /고칠 곳/, "문제가 있으면 확인 요청 불가");
  await assert.rejects(startPledge(deps, "x", { campaignId: campaign.id, rewardId: "r", quantity: 1, agreements: { broker: true, charge: true, cancel: true } }), /참여할 수 없는/, "초안에는 참여 불가");
  assert.equal(await campaignView(deps, campaign.id, "x"), null, "남에게 초안은 안 보인다");
}

// 7) 빌링키 평문 없음
{
  const t = await setup("reserve", 25_000);
  const a = await t.pledge("a");
  const bid = `fakebid_${t.payments.issued[0].tid}`;
  const sealed = t.store.billkeys.get(a)!;
  assert.ok(!JSON.stringify(sealed).includes(bid), "저장된 봉투에 빌링키 평문이 없다");
  const surfaces = JSON.stringify([await myPledges(t.deps, "a"), await campaignView(t.deps, t.campaign.id, "a"), await myCampaigns(t.deps, "seller"), t.store.events, [...t.store.pledges.values()]]);
  assert.ok(!surfaces.includes(bid), "응답 · 기록 · 참여 줄에 빌링키가 없다");
  assert.ok(!/\d{6}\*{6}\d{4}/.test(surfaces), "카드 번호 모양이 없다");
  const mine = (await myPledges(t.deps, "a"))[0] as Record<string, unknown>;
  for (const key of ["orderId", "chargeOrderId", "tid", "ownerHash"]) assert.ok(!(key in mine), `내 참여 응답에 ${key} 없음`);
  const view = await campaignView(t.deps, t.campaign.id, "a") as unknown as { campaign: Record<string, unknown> };
  assert.ok(!("ownerHash" in view.campaign) && !("submallId" in view.campaign), "모집 응답에 판매자 계정 해시 · 서브몰 없음");
}

// 모집 취소 · 탈퇴
{
  const t = await setup("reserve", 25_000);
  await t.pledge("a");
  await cancelCampaign(t.deps, { kind: "owner", ownerHash: "seller" }, t.campaign.id);
  assert.ok([...t.store.pledges.values()].every((p) => p.status === "canceled"), "모집 취소 = 예약 모두 결제 없이 끝");
  assert.equal(t.payments.charges.length, 0);
}
{
  const t = await setup("reserve", 25_000);
  const paidId = await t.pledge("a");
  t.pastDeadline();
  await closeCampaign(t.deps, t.campaign.id);
  // 다른 모집에 결제 전 참여 하나
  clock = new Date("2026-12-08T03:00:00Z");
  const other = await setup("reserve", 25_000);
  const pendingId = await other.pledge("a");
  const draft = await createCampaign(other.deps, "a", { title: "초안", summary: "", goalAmount: 0, deadline: "", withdrawalNote: "", seller: { tradeName: "", representative: "", bizNo: "", address: "", contact: "" }, rewards: [] });
  const result = await forgetOwner(other.deps, "a");
  assert.equal(other.store.pledges.get(pendingId)!.status, "canceled", "결제 전 참여는 취소");
  assert.equal(other.store.pledges.get(pendingId)!.ownerHash, "deleted");
  assert.ok(!other.store.campaigns.has(draft.campaign.id), "초안 모집은 지운다");
  assert.equal(other.store.billkeys.size, 0, "빌링키 봉투는 지운다");
  assert.ok(result.removed >= 2);
  await forgetOwner(t.deps, "a");
  assert.equal(t.store.pledges.get(paidId)!.status, "paid", "결제된 참여는 남긴다(법정 보관)");
  assert.equal(t.store.pledges.get(paidId)!.ownerHash, "deleted", "계정 해시만 끊는다");
}

console.log("funding-money: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
