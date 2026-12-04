import assert from "node:assert/strict";
import {
  CROWDFUND_FAIL_RATIO, CROWDFUND_LIMITS, CROWDFUND_MIN_UNIT, allocateByWeight, checkPledge, dividendSplit, equityStake,
  myEquityEstimate, myRevenueShareEstimate, revenueSharePlan, revenueShareRound, settleCampaign, withholding,
} from "../lib/explore/crowdfund";

/*
 * 조각투자(모의) 계산 규칙 — lib/explore/crowdfund.ts. 법정 값은 그 파일 머리 주석의 출처(국가법령정보센터, 확인 2026-12-04).
 *   (1) 분배 합계 = 분배 대상 금액(원 단위까지) — 가장 큰 나머지 방식, 같으면 앞 순서
 *   (2) 1,000원 미만 · 1,000원 단위가 아님 · 남은 금액 초과 · 한도(한 사업 1년 500만 · 전체 1년 1,000만) 초과는 막힌다
 *   (3) 모집 실패(목표의 80% 미만)면 전액 반환 · 수수료 없음
 *   (4) 수수료는 발행인 쪽에서만 · 세금은 소득세 → 지방소득세 순서(10원 미만 버림 · 배당 1천 원 미만 소액 부징수 · 이자는 제외)
 *   (5) 수익배분형 상환 상한
 */

// ── (1) 원 단위 비례 나누기 ──
{
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  assert.deepEqual(allocateByWeight(100, [1, 1, 1]), [34, 33, 33], "남은 1원은 나머지가 같으면 앞 사람");
  assert.deepEqual(allocateByWeight(10, [1, 2]), [3, 7], "3.33 · 6.67 → 나머지 큰 쪽(뒤)이 1원");
  assert.deepEqual(allocateByWeight(0, [5, 5]), [0, 0]);
  assert.deepEqual(allocateByWeight(100, [0, 0]), [0, 0], "가중치 0 이면 아무도 받지 않는다");
  assert.equal(sum(allocateByWeight(999.9, [3, 3, 3])), 999, "분배 대상 금액은 원 단위로 버린다");
  // 무작위 여러 경우 — 합계가 언제나 같고, 각자 몫은 정확한 비례값과 1원 미만 차이
  let seed = 7;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let round = 0; round < 500; round++) {
    const weights = Array.from({ length: 1 + Math.floor(rand() * 30) }, () => CROWDFUND_MIN_UNIT * (1 + Math.floor(rand() * 5000)));
    const total = Math.floor(rand() * 50_000_000);
    const out = allocateByWeight(total, weights), W = sum(weights);
    assert.equal(sum(out), total, `합계가 분배 대상 금액과 같다(경우 ${round})`);
    out.forEach((value, index) => assert.ok(Math.abs(value - (total * weights[index]) / W) < 1, `${round}: 각자 몫은 비례값과 1원 미만 차이`));
  }
  // 큰 금액(발행 한도 30억 · 3천 명)에서도 정확
  const big = allocateByWeight(2_999_999_999, Array.from({ length: 3000 }, (_, i) => 1000 * (i + 1)));
  assert.equal(sum(big), 2_999_999_999, "큰 금액도 원 단위까지 맞다");
  const shares = dividendSplit(1_000_003, [1, 120_000]);
  assert.equal(sum(shares), 1_000_003, "배당도 합계가 배당 총액");
}

// ── (2) 청약 검사 ──
{
  const base = { investor: "general" as const, remaining: 1_000_000, open: true, issuerPastYear: 0, totalPastYear: 0 };
  assert.deepEqual(checkPledge({ ...base, amount: 1000 }), { ok: true }, "1,000원은 된다");
  assert.deepEqual(checkPledge({ ...base, amount: 2000 }), { ok: true }, "2,000원도 된다");
  assert.equal((checkPledge({ ...base, amount: 999 }) as { code: string }).code, "minimum", "1,000원 미만은 막힌다");
  assert.equal((checkPledge({ ...base, amount: 0 }) as { code: string }).code, "minimum");
  assert.equal((checkPledge({ ...base, amount: -5000 }) as { code: string }).code, "minimum");
  assert.equal((checkPledge({ ...base, amount: Number.NaN }) as { code: string }).code, "minimum");
  assert.equal((checkPledge({ ...base, amount: 1500 }) as { code: string }).code, "unit", "1,000원 단위가 아니면 막힌다");
  assert.equal((checkPledge({ ...base, amount: 1000.5 }) as { code: string }).code, "unit");
  assert.equal((checkPledge({ ...base, amount: 2_000_000 }) as { code: string }).code, "remaining", "남은 모집 금액보다 많으면 막힌다");
  assert.equal((checkPledge({ ...base, open: false, amount: 1000 }) as { code: string }).code, "closed", "모집이 끝나면 막힌다");
  const wide = { ...base, remaining: 100_000_000 };
  assert.equal(CROWDFUND_LIMITS.general.perIssuer, 5_000_000);
  assert.equal(CROWDFUND_LIMITS.general.total, 10_000_000);
  assert.deepEqual(checkPledge({ ...wide, amount: 5_000_000 }), { ok: true }, "한 사업 500만 원까지는 된다");
  assert.equal((checkPledge({ ...wide, amount: 5_001_000 }) as { code: string }).code, "per_issuer", "한 사업 500만 원 초과는 막힌다");
  assert.equal((checkPledge({ ...wide, amount: 1000, issuerPastYear: 5_000_000 }) as { code: string }).code, "per_issuer", "이미 넣은 돈과 합쳐 본다");
  assert.equal((checkPledge({ ...wide, amount: 1000, totalPastYear: 10_000_000 }) as { code: string }).code, "total", "전체 1,000만 원 초과는 막힌다");
  assert.deepEqual(checkPledge({ ...wide, amount: 1000, totalPastYear: 9_999_000 }), { ok: true }, "정확히 1,000만 원까지는 된다");
  assert.deepEqual(checkPledge({ ...wide, investor: "qualified", amount: 10_000_000 }), { ok: true }, "소득 요건 투자자는 한 사업 1,000만 원");
  assert.equal((checkPledge({ ...wide, investor: "qualified", amount: 1000, totalPastYear: 20_000_000 }) as { code: string }).code, "total", "소득 요건 투자자 전체 2,000만 원");
  assert.deepEqual(checkPledge({ ...wide, investor: "professional", amount: 90_000_000, totalPastYear: 500_000_000 }), { ok: true }, "전문투자자는 한도 없음");
}

// ── (3) 모집 마감 정산 ──
{
  assert.equal(CROWDFUND_FAIL_RATIO, 0.8);
  const failed = settleCampaign({ goal: 10_000_000, pledges: [3_000_000, 4_999_000], feeRate: 0.06 });
  assert.equal(failed.status, "failed", "목표의 80% 미만이면 실패");
  assert.deepEqual(failed.refunds, [3_000_000, 4_999_000], "실패면 넣은 돈 전액 반환");
  assert.equal(failed.fee, 0, "실패면 수수료 없음");
  assert.equal(failed.issuerReceives, 0);
  const edge = settleCampaign({ goal: 10_000_000, pledges: [8_000_000], feeRate: 0.06 });
  assert.equal(edge.status, "success", "정확히 80%면 성공");
  assert.deepEqual(edge.refunds, [0]);
  const ok = settleCampaign({ goal: 10_000_000, pledges: [5_000_000, 3_333_333], feeRate: 0.065 });
  assert.equal(ok.fee, Math.floor(8_333_333 * 0.065), "수수료는 모은 돈 × 수수료율(원 단위 버림)");
  assert.equal(ok.issuerReceives + ok.fee, ok.raised, "발행인이 받는 돈 + 수수료 = 모은 돈 — 수수료는 발행인 쪽");
}

// ── (4) 세금 순서 · 끝수 · 소액 부징수 ──
{
  const t = withholding(100_000, "dividend");
  assert.deepEqual(t, { gross: 100_000, incomeTax: 14_000, localTax: 1_400, net: 84_600 }, "배당 10만 원: 소득세 14% → 지방 10%");
  const odd = withholding(12_345, "interest");
  assert.equal(odd.incomeTax, 1_720, "소득세 1,728.3 → 10원 미만 버림 1,720");
  assert.equal(odd.localTax, 170, "지방소득세는 버린 소득세의 10%(172 → 170) — 소득세 먼저");
  assert.equal(odd.net, 12_345 - 1_720 - 170);
  const small = withholding(7_000, "dividend");
  assert.deepEqual([small.incomeTax, small.localTax, small.net], [0, 0, 7_000], "배당 소득세 980원 → 1천 원 미만 소액 부징수, 지방도 0");
  const smallInterest = withholding(7_000, "interest");
  assert.deepEqual([smallInterest.incomeTax, smallInterest.localTax], [980, 90], "이자소득은 소액 부징수에서 빠진다");
  assert.deepEqual(withholding(0, "dividend"), { gross: 0, incomeTax: 0, localTax: 0, net: 0 });
  // 1,000원 지분형 투자자: 배당이 작아 세금 0
  const tiny = myEquityEstimate({ amount: 1_000, goal: 20_000_000, terms: { pricePerShare: 1_000, sharesBefore: 150_000 }, dividendTotal: 4_000_000 });
  assert.equal(tiny.shares, 1);
  assert.equal(tiny.totalShares, 170_000);
  assert.equal(tiny.dividendTax.incomeTax, 0);
  assert.equal(tiny.dividendTax.net, tiny.dividendGross);
  assert.ok(Math.abs(tiny.ratio - 1 / 170_000) < 1e-12, "지분율 = 내 주식 ÷ (기존 + 새 주식)");
  const stake = equityStake({ amount: 2_500, raised: 10_000_000, terms: { pricePerShare: 1_000, sharesBefore: 40_000 } });
  assert.equal(stake.shares, 2, "주당 발행가 배수만 주식이 된다");
  // 수익배분형 세금: 소득 구분을 모르면(null) 떼지 않는다(지어내지 않는다)
  const unknown = myRevenueShareEstimate({ amount: 10_000, goal: 10_000_000, monthlyBasis: 7_500_000, terms: { basis: "revenue", shareRate: 0.03, months: 24, capMultiple: 1.5 }, incomeKind: null });
  assert.equal(unknown.monthTax, null, "수익배분형 소득 구분을 모르면 세금 계산 없음");
}

// ── (5) 수익배분형 · 상환 상한 ──
{
  const terms = { basis: "revenue" as const, shareRate: 0.03, months: 24, capMultiple: 1.5 };
  const pledges = [1_000, 2_000, 9_997_000];
  const round = revenueShareRound({ basisAmount: 7_500_000, terms, pledges, paidSoFar: 0 });
  assert.equal(round.pool, 225_000, "분배 대상 = 매출 × 배분율");
  assert.equal(round.payouts.reduce((a, b) => a + b, 0), 225_000, "한 달 분배 합계 = 분배 대상");
  assert.equal(round.capped, false);
  // 상한: 모은 돈 1,000만 × 1.5 = 1,500만. 매달 225,000 → 66.67달. 기간을 늘려 상한에 닿게
  const long = revenueSharePlan({ monthlyBasis: 7_500_000, terms: { ...terms, months: 100 }, pledges });
  assert.equal(long.capMonth, 67, "67번째 달에 상한에 닿는다");
  assert.equal(long.totals.reduce((a, b) => a + b, 0), 15_000_000, "모두에게 준 돈 합계 = 모은 돈 × 상한 배수(원 단위까지)");
  assert.equal(long.perMonth.length, 67, "상한에 닿으면 더 나누지 않는다");
  assert.equal(long.perMonth[66].reduce((a, b) => a + b, 0), 15_000_000 - 66 * 225_000, "마지막 달은 남은 상한만큼만");
  long.totals.forEach((value, index) => assert.ok(value <= pledges[index] * 1.5 + 67, "각자 받은 돈 ≤ 투자금 × 배수(달마다 1원 미만 반올림 차이)"));
  const noCap = revenueSharePlan({ monthlyBasis: 7_500_000, terms: { ...terms, capMultiple: null }, pledges });
  assert.equal(noCap.capMonth, null, "상한 없으면 기간 끝까지");
  assert.equal(noCap.perMonth.length, 24);
  const loss = revenueShareRound({ basisAmount: -100, terms, pledges, paidSoFar: 0 });
  assert.equal(loss.pool, 0, "기준 금액이 0 이하면 나누지 않는다");
  const after = revenueShareRound({ basisAmount: 7_500_000, terms, pledges, paidSoFar: 15_000_000 });
  assert.deepEqual([after.pool, after.capped], [0, true], "상한을 다 채운 뒤에는 0");
  const mine = myRevenueShareEstimate({ amount: 1_000, goal: 10_000_000, monthlyBasis: 7_500_000, terms, incomeKind: "interest" });
  assert.ok(mine.monthGross === 22 || mine.monthGross === 23, `1,000원 몫(0.01%) — 한 달 약 22.5원(${mine.monthGross})`);
  assert.equal(mine.cap, 1_500, "상한 = 1,000원 × 1.5");
  assert.ok(mine.monthTax && mine.monthTax.gross === mine.monthGross, "소득 구분을 넘기면 세금도 계산한다");
}

console.log("explore-crowdfund: ok");
