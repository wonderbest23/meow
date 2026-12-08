import assert from "node:assert/strict";
import { fundingChargeMode, fundingFeeBps, fundingRealEnabled, kstDate, kstDaysLeft, kstDeadlineEnd } from "../lib/funding/config";
import {
  campaignProblems, canMoveCampaign, canMovePledge, chargeOrderIdFor, closeOutcome, forbiddenTermsIn, FORBIDDEN_TERMS, pledgeAmount, publishBlockers, settle, validBizNo,
  type Campaign,
} from "../lib/funding/domain";

/*
 * 보상형 펀딩 순수 규칙(lib/funding/domain.ts · config.ts) — 실제 돈 0 · 네트워크 0.
 *   1) 금지 문구(수익 · 원금 · 이자 · 배당 · 투자금 회수 · 수익률 · 지분 …)가 든 모집은 공개할 수 없다 — 띄어 써도 걸리고, 다른 뜻 낱말(이자카야)은 안 걸린다
 *   2) 판매자 신원 다섯 칸(상호 · 대표 · 사업자등록번호 · 주소 · 연락처)이 하나라도 없으면 공개할 수 없다 · 사업자번호 검증 숫자
 *   3) 수수료율은 설정 한 곳 — 정하지 않으면 null 이고 공개할 수 없다(지어낸 기본값 없음)
 *   4) 금액은 원 단위 정수 · 정산은 모은 돈 = 지급 + 수수료(원 단위까지, 수수료 버림)
 *   5) 날짜는 한국 시간 한 곳 — 마감일의 끝은 그날 23:59:59.999 KST
 *   6) 상태 기계 — 끝난 상태에서 움직이지 않는다 · 결제 예약 → 바로 결제됨으로 건너뛰지 않는다
 *   7) 스위치 기본 꺼짐 · 결제 방식 기본 '결제 예약'
 */
const now = new Date("2026-12-08T03:00:00Z"); // 한국 12월 8일 정오
const good = (): Campaign => ({
  id: "c1", ownerHash: "o1", status: "review", title: "손으로 굽는 도자기 컵", summary: "작업실에서 하나씩 굽는 컵을 미리 주문받아요.", goalAmount: 1_000_000,
  deadline: "2026-12-31", deadlineAt: kstDeadlineEnd("2026-12-31")!.toISOString(),
  seller: { tradeName: "흙과불 공방", representative: "김도예", bizNo: "1208147521", address: "서울 마포구 어딘가 1", contact: "02-000-0000" },
  withdrawalNote: "", feeBps: null, chargeMode: null, submallId: null, reviewNote: "", createdAt: now.toISOString(), updatedAt: now.toISOString(), publishedAt: null, closedAt: null,
  rewards: [{ id: "r1", campaignId: "c1", name: "컵 하나", price: 25_000, quantity: 100, claimed: 0, shipMonth: "2027-03", delayPromise: "새 날짜를 알리고 원하면 전액 환불", sort: 0 }],
});

// 1) 금지 문구
assert.deepEqual(campaignProblems(good(), now), [], "완전한 모집은 문제 없음");
for (const { term } of FORBIDDEN_TERMS) {
  const bad = good(); bad.summary = `참여하면 ${term} 을 드려요`;
  assert.ok(campaignProblems(bad, now).some((p) => p.field === "summary" && p.message.includes("쓸 수 없어요")), `${term}: 설명에 있으면 걸린다`);
  assert.ok(publishBlockers(bad, 500, now).length > 0, `${term}: 공개 불가`);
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
  assert.ok(publishBlockers(bad, 500, now).some((p) => p.field === `seller.${key}`), `판매자 ${key} 없으면 공개 불가`);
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
assert.ok(publishBlockers(good(), null, now).some((p) => p.field === "fee"), "수수료율이 없으면 공개 불가");
assert.deepEqual(publishBlockers(good(), 500, now), [], "수수료율이 있으면 공개 가능");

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
assert.equal(fundingChargeMode({}), "reserve", "기본은 결제 예약");
assert.equal(fundingChargeMode({ FUNDING_CHARGE_MODE: "immediate" }), "immediate");

console.log("funding-rules: ok");
