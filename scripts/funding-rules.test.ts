import assert from "node:assert/strict";
import {
  FUNDING_SAFETY, fundingChargeMode, fundingFeeBps, fundingFirstPayoutBps, fundingMaxGoal, fundingRealEnabled, fundingSellerModel, kstAddDays, kstDate, kstDaysLeft, kstDeadlineEnd, kstMonthDay,
} from "../lib/funding/config";
import { cancelDayOf, FUNDING_COPY } from "../lib/funding/copy";
import {
  campaignProblems, canMoveCampaign, canMovePledge, chargeOrderIdFor, closeOutcome, firstPayoutAmount, forbiddenTermsIn, FORBIDDEN_TERMS, pledgeAgreementsFor, pledgeAmount, pledgeSettled,
  publishBlockers, secondPayout, settle, validBizNo, type Campaign, type OperatorInfo,
} from "../lib/funding/domain";

/*
 * 보상형 펀딩 순수 규칙(lib/funding/domain.ts · config.ts) — 실제 돈 0 · 네트워크 0.
 *   1) 금지 문구(수익 · 원금 · 이자 · 배당 · 투자금 회수 · 수익률 · 지분 …)가 든 모집은 공개할 수 없다 — 띄어 써도 걸리고, 다른 뜻 낱말(이자카야)은 안 걸린다
 *   2) 판매자 신원 다섯 칸(상호 · 대표 · 사업자등록번호 · 주소 · 연락처)이 하나라도 없으면 공개할 수 없다 · 사업자번호 검증 숫자
 *   3) 수수료율은 설정 한 곳 — 정하지 않으면 null 이고 공개할 수 없다(지어낸 기본값 없음)
 *   4) 금액은 원 단위 정수 · 정산은 모은 돈 = 지급 + 수수료(원 단위까지, 수수료 버림)
 *   5) 날짜는 한국 시간 한 곳 — 마감일의 끝은 그날 23:59:59.999 KST
 *   6) 상태 기계 — 끝난 상태에서 움직이지 않는다 · 결제 예약 → 바로 결제됨으로 건너뛰지 않는다
 *   7) 스위치 기본 꺼짐 · 결제 방식 기본 '바로 결제'(결제 예약은 빌링 계약 표시가 있어야) · 판매 모델 기본 '직접 판매'(중개는 지급대행 계약 표시가 있어야)
 *   8) 1단계 안전장치 표 한 곳(FUNDING_SAFETY) — 카드만 · 한 건씩 확인 · 30일 · 목표 상한 · 1차 비율 · 철회 기간 / 화면 글이 이 표를 읽는다
 *   9) 두 번 지급 — 1차 = 공급가 × 비율(버림), 2차 = 지금 공급가 − 1차(음수면 멈춤) · 일부 취소는 끝난 상태가 아니다
 */
const now = new Date("2026-12-08T03:00:00Z"); // 한국 12월 8일 정오
const OPERATOR: OperatorInfo = { name: "시험 상호", representative: "시험 대표", bizNo: "1234567890", mailOrderNo: "2026-시험-0001", address: "시험 주소", contact: "02-000-0000" };
const good = (): Campaign => ({
  id: "c1", ownerHash: "o1", status: "review", title: "손으로 굽는 도자기 컵", summary: "작업실에서 하나씩 굽는 컵을 미리 주문받아요.", goalAmount: 1_000_000,
  deadline: "2026-12-31", deadlineAt: kstDeadlineEnd("2026-12-31")!.toISOString(),
  seller: { tradeName: "흙과불 공방", representative: "김도예", bizNo: "1208147521", address: "서울 마포구 어딘가 1", contact: "02-000-0000" },
  withdrawalNote: "", feeBps: null, chargeMode: null, sellerModel: null, firstPayoutBps: null, supplyTermsVersion: "supply-draft", supplyAgreedAt: now.toISOString(), hasPayoutAccount: true,
  shippedAt: null, settledAt: null, submallId: null, reviewNote: "", createdAt: now.toISOString(), updatedAt: now.toISOString(), publishedAt: null, closedAt: null,
  rewards: [{ id: "r1", campaignId: "c1", name: "컵 하나", price: 25_000, quantity: 100, claimed: 0, shipMonth: "2027-03", delayPromise: "새 날짜를 알리고 원하면 전액 환불", sort: 0 }],
});

// 1) 금지 문구
assert.deepEqual(campaignProblems(good(), now), [], "완전한 모집은 문제 없음");
for (const { term } of FORBIDDEN_TERMS) {
  const bad = good(); bad.summary = `참여하면 ${term} 을 드려요`;
  assert.ok(campaignProblems(bad, now).some((p) => p.field === "summary" && p.message.includes("쓸 수 없어요")), `${term}: 설명에 있으면 걸린다`);
  assert.ok(publishBlockers(bad, 500, now, { operator: OPERATOR }).length > 0, `${term}: 공개 불가`);
}
assert.deepEqual(forbiddenTermsIn("투자금 회수 보장"), ["투자", "투자금회수"], "띄어 써도 걸린다");
assert.deepEqual(forbiddenTermsIn("수 익 률 10%"), ["수익", "수익률"], "글자 사이 공백도");
assert.deepEqual(forbiddenTermsIn("동네 이자카야 식사권"), [], "이자카야는 이자가 아니다");
const rewardBad = good(); rewardBad.rewards[0].name = "컵 + 매출 배당권";
assert.ok(campaignProblems(rewardBad, now).some((p) => p.field === "rewards.0.name"), "보상 이름도 검사");
const promiseBad = good(); promiseBad.rewards[0].delayPromise = "늦으면 원금에 이자를 붙여 돌려드림";
assert.ok(campaignProblems(promiseBad, now).some((p) => p.field === "rewards.0.delayPromise"), "못 지킬 때 약속도 검사");
const titleBad = good(); titleBad.title = "지분 나눠 드려요";
assert.ok(campaignProblems(titleBad, now).some((p) => p.field === "title"), "제목도 검사");

// 2) 판매자 신원
for (const key of ["tradeName", "representative", "bizNo", "address", "contact"] as const) {
  const bad = good(); bad.seller[key] = " ";
  assert.ok(publishBlockers(bad, 500, now, { operator: OPERATOR }).some((p) => p.field === `seller.${key}`), `만드는 곳 ${key} 없으면 공개 불가`);
}
assert.ok(validBizNo("120-81-47521"), "검증 숫자가 맞는 번호");
assert.ok(!validBizNo("1208147522"), "검증 숫자가 틀린 번호");
assert.ok(!validBizNo("12345"), "자리 수가 틀린 번호");
const bizBad = good(); bizBad.seller.bizNo = "1208147522";
assert.ok(campaignProblems(bizBad, now).some((p) => p.field === "seller.bizNo"), "틀린 사업자번호는 문제");

// 3) 수수료율
assert.equal(fundingFeeBps({}), null, "정하지 않으면 null");
assert.equal(fundingFeeBps({ FUNDING_FEE_RATE_BPS: "abc" }), null);
assert.equal(fundingFeeBps({ FUNDING_FEE_RATE_BPS: "500" }), 500);
assert.equal(fundingFeeBps({ FUNDING_FEE_RATE_BPS: "9999" }), null, "30% 넘으면 받지 않는다");
assert.ok(publishBlockers(good(), null, now, { operator: OPERATOR }).some((p) => p.field === "fee"), "수수료율이 없으면 공개 불가");
assert.deepEqual(publishBlockers(good(), 500, now, { operator: OPERATOR }), [], "수수료율이 있으면 공개 가능");
assert.ok(publishBlockers(good(), 500, now, { operator: null }).some((p) => p.field.startsWith("operator.")), "직접 판매는 파는 곳(오늘창업) 정보가 있어야 공개");
assert.ok(publishBlockers(good(), 500, now, { operator: { ...OPERATOR, mailOrderNo: "" } }).some((p) => p.field === "operator.mailOrderNo"), "통신판매업 신고번호가 비면 공개 불가");
assert.deepEqual(publishBlockers(good(), 500, now, { model: "broker", operator: null }), [], "중개형은 파는 곳 = 창업자");

// 4) 금액 · 정산
assert.equal(pledgeAmount({ price: 25_000 }, 3), 75_000);
assert.throws(() => pledgeAmount({ price: 25_000 }, 0));
assert.throws(() => pledgeAmount({ price: 25_000 }, 1.5));
const priceBad = good(); priceBad.rewards[0].price = 1000.5;
assert.ok(campaignProblems(priceBad, now).some((p) => p.field === "rewards.0.price"), "원 미만 값은 문제");
for (const [amounts, bps] of [[[10_001, 20_003, 33_333], 500], [[1, 1, 1], 333], [[999_999], 1234], [[25_000, 25_000], 0]] as const) {
  const money = settle(amounts, bps);
  assert.equal(money.gross, amounts.reduce((a, b) => a + b, 0), "모은 돈 = 결제 합");
  assert.equal(money.gross, money.fee + money.net, "모은 돈 = 지급 + 수수료(원 단위)");
  assert.ok(Number.isInteger(money.fee) && Number.isInteger(money.net), "정수");
  assert.equal(money.fee, Math.floor((money.gross * bps) / 10_000), "수수료는 버림");
}
assert.throws(() => settle([100.5], 500), /AMOUNT/);
assert.throws(() => settle([100], -1), /FEE/);

// 5) 한국 시간
assert.equal(kstDeadlineEnd("2026-12-31")!.toISOString(), "2026-12-31T14:59:59.999Z");
assert.equal(kstDeadlineEnd("2026-02-30"), null);
assert.equal(kstDate(new Date("2026-12-08T15:30:00Z")), "2026-12-09", "UTC 15:30 = 한국 다음 날");
assert.equal(kstDaysLeft(kstDeadlineEnd("2026-12-08")!, now), 0, "마감 당일 0");
assert.equal(kstDaysLeft(kstDeadlineEnd("2026-12-10")!, now), 2);
const past = good(); past.deadline = "2026-12-07";
assert.ok(campaignProblems(past, now).some((p) => p.field === "deadline"), "지난 마감일은 문제");

// 6) 상태 기계
assert.ok(canMoveCampaign("review", "public") && !canMoveCampaign("draft", "public"), "초안은 확인 없이 공개되지 않는다");
for (const end of ["succeeded", "failed", "canceled"] as const) for (const to of ["draft", "review", "public", "succeeded", "failed", "canceled"] as const) assert.ok(!canMoveCampaign(end, to), `${end} → ${to} 금지`);
assert.ok(!canMovePledge("reserved", "paid"), "예약은 '결제 중'을 거쳐야 결제됨");
assert.ok(!canMovePledge("canceled", "reserved") && !canMovePledge("refunded", "paid"), "끝난 참여는 움직이지 않는다");
assert.equal(closeOutcome(999_999, 1_000_000), "failed");
assert.equal(closeOutcome(1_000_000, 1_000_000), "succeeded", "목표와 같으면 달성(100%)");
assert.equal(chargeOrderIdFor("a1b2-c3"), chargeOrderIdFor("a1b2-c3"), "결제 주문 번호는 참여마다 고정");
assert.ok(chargeOrderIdFor("x".repeat(100)).length <= 64, "64자 안");

// 7) 스위치 · 방식
assert.equal(fundingRealEnabled({}), false, "기본 꺼짐");
assert.equal(fundingRealEnabled({ FUNDING_REAL_ENABLED: "1" }), true);
assert.equal(fundingChargeMode({}), "immediate", "기본은 바로 결제(지금 연결된 일반 카드 결제)");
assert.equal(fundingChargeMode({ FUNDING_CHARGE_MODE: "reserve" }), "immediate", "빌링 계약 표시 없이는 결제 예약을 고를 수 없다");
assert.equal(fundingChargeMode({ FUNDING_CHARGE_MODE: "reserve", FUNDING_BILLING_CONTRACTED: "1" }), "reserve", "빌링 계약 뒤에만 결제 예약");
assert.equal(fundingSellerModel({}), "direct", "기본은 직접 판매");
assert.equal(fundingSellerModel({ FUNDING_SELLER_MODEL: "broker" }), "direct", "지급대행 계약 표시 없이는 중개형을 고를 수 없다");
assert.equal(fundingSellerModel({ FUNDING_SELLER_MODEL: "broker", FUNDING_PAYOUT_CONTRACTED: "1" }), "broker");

// 8) 1단계 안전장치 표
assert.deepEqual({ ...FUNDING_SAFETY }, { cardOnly: true, operatorReview: true, maxDays: 30, defaultMaxGoal: 5_000_000, defaultFirstPayoutBps: 5000, withdrawalDays: 7 }, "안전장치 표 값");
assert.equal(fundingMaxGoal({}), FUNDING_SAFETY.defaultMaxGoal, "목표 상한 기본 500만 원");
assert.equal(fundingMaxGoal({ FUNDING_MAX_GOAL: "3000000" }), 3_000_000);
assert.equal(fundingMaxGoal({ FUNDING_MAX_GOAL: "abc" }), FUNDING_SAFETY.defaultMaxGoal, "이상한 값은 기본값");
assert.equal(fundingFirstPayoutBps({}), 5000, "1차 기본 50%");
assert.equal(fundingFirstPayoutBps({ FUNDING_FIRST_PAYOUT_BPS: "7000" }), 7000);
assert.equal(fundingFirstPayoutBps({ FUNDING_FIRST_PAYOUT_BPS: "9500" }), 5000, "90% 넘으면 받지 않는다");
const atLimit = good(); atLimit.deadline = kstAddDays(kstDate(now), FUNDING_SAFETY.maxDays);
assert.ok(!campaignProblems(atLimit, now).some((p) => p.field === "deadline"), "30일째 마감은 된다");
const tooLong = good(); tooLong.deadline = kstAddDays(kstDate(now), FUNDING_SAFETY.maxDays + 1);
assert.ok(campaignProblems(tooLong, now).some((p) => p.field === "deadline"), "31일은 안 된다");
const overGoal = good(); overGoal.goalAmount = 5_000_001;
assert.ok(campaignProblems(overGoal, now).some((p) => p.field === "goalAmount"), "기본 상한 넘으면 안 된다");
assert.ok(!campaignProblems(overGoal, now, { maxGoal: 10_000_000 }).some((p) => p.field === "goalAmount"), "상한 설정을 따른다");
const noSupply = good(); noSupply.supplyAgreedAt = null;
assert.ok(campaignProblems(noSupply, now).some((p) => p.field === "supply"), "공급 약정 동의가 없으면 문제");
const noAccount = good(); noAccount.hasPayoutAccount = false;
assert.ok(campaignProblems(noAccount, now).some((p) => p.field === "payoutAccount"), "정산 계좌가 없으면 문제");
assert.ok(FUNDING_COPY.form.limits("500만 원").includes(`${FUNDING_SAFETY.maxDays}일`) && FUNDING_COPY.form.limits("500만 원").includes("500만 원"), "만들기 화면이 상한 · 기간을 보여 준다");
assert.equal(FUNDING_COPY.whenCharged("immediate", "2026-12-20"), "지금 결제되고, 목표에 못 미치면 12월 21일에 전액 취소돼요.", "참여 시트의 결제 시점 줄 — 마감 다음 날");
assert.equal(cancelDayOf("2026-12-31"), "1월 1일");
assert.equal(kstMonthDay("2027-03-05"), "3월 5일");
assert.deepEqual(pledgeAgreementsFor("direct"), ["seller", "ship", "charge", "cancel"], "직접 판매 동의 = 파는 곳 확인 · 보내는 달 · 결제 시점 · 취소 규칙");

// 9) 두 번 지급
assert.equal(firstPayoutAmount(95_000, 5000), 47_500);
assert.equal(firstPayoutAmount(99_999, 5000), 49_999, "버림");
for (const [paid, bps, first] of [[[25_000, 25_000, 25_000], 500, 35_625], [[10_001, 3], 333, 0], [[1_000_000], 1234, 400_000]] as const) {
  const second = secondPayout(paid, bps, first);
  assert.equal(second.gross, second.fee + second.net);
  assert.equal(first + second.amount, second.net, "1차 + 2차 = 지금 공급가");
}
assert.throws(() => secondPayout([10_000], 500, 20_000), /REFUND_EXCEEDS_FIRST/, "환불이 1차보다 크면 멈춘다");
assert.deepEqual(secondPayout([], 500, 0), { gross: 0, fee: 0, net: 0, amount: 0 }, "모두 환불되고 1차도 0이면 0");
assert.ok(!pledgeSettled("cancel_pending") && !pledgeSettled("paid") && pledgeSettled("canceled") && pledgeSettled("refunded"), "확인 필요 · 결제됨은 끝난 상태가 아니다");
assert.ok(canMovePledge("paid", "cancel_pending") && canMovePledge("cancel_pending", "canceled") && !canMovePledge("cancel_pending", "paid"), "확인 필요에서 결제됨으로 되돌아가지 않는다");

console.log("funding-rules: ok");
