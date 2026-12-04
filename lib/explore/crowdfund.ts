/*
 * 조각투자(모의) 계산 — 한국 투자형 크라우드펀딩(온라인소액투자중개)의 구조를 옮긴 순수 함수. 화면 · 시험이 같이 쓴다.
 * **모의 투자다.** 오늘창업은 온라인소액투자중개업자로 등록되어 있지 않다 — 실제 모집 · 청약 · 송금을 받으면 안 된다.
 * 그래서 이 계산은 가상 돈으로만 돌고, 결제 · 계좌 · 송금 · 본인확인 칸은 어디에도 없다(시험이 지킨다).
 *
 * 공식 자료에서 확인한 값(확인 2026-12-04, 국가법령정보센터 원문)
 *   [투자 한도]   자본시장법 제117조의10 제6항 + 같은 법 시행령 제118조의17 제4항 — 최근 1년 기준
 *                 일반 투자자: 동일 발행인 500만 원 · 전체 1,000만 원 / 소득 등 요건을 갖춘 투자자: 1,000만 원 · 2,000만 원 / 전문투자자 등: 한도 없음
 *                 https://www.law.go.kr/법령/자본시장과금융투자업에관한법률 (시행 2026. 11. 13., 법률 제21647호)
 *                 https://www.law.go.kr/법령/자본시장과금융투자업에관한법률시행령 (시행 2026. 11. 13., 대통령령 제36823호)
 *   [모집 실패]   법 제117조의10 제3항 + 시행령 제118조의16 제5항 — 청약금액이 모집예정금액의 100분의 80에 못 미치면 발행 취소(→ 청약금 전액 반환)
 *   [청약 철회]   법 제117조의10 제8항 — 청약기간 종료일까지 철회할 수 있고, 청약증거금은 지체 없이 반환
 *   [청약 기간]   시행령 제118조의16 제3항 제1호의2 — 10일 이상
 *   [발행 한도]   시행령 제118조의15 제1항 제1호 — 최근 1년 모집가액 합계 30억 원 이하(채무증권은 15억 원 한도)
 *   [원천징수]    소득세법 제129조 제1항 — 이자소득(그 밖의) 100분의 14 · 배당소득(그 밖의) 100분의 14
 *                 https://www.law.go.kr/법령/소득세법 (시행 2026. 1. 1., 법률 제21221호)
 *   [지방소득세]  지방세법 제103조의13 제1항 — 원천징수하는 소득세의 100분의 10을 개인지방소득세로 함께 특별징수
 *                 https://www.law.go.kr/법령/지방세법 (시행 2026. 1. 1., 법률 제21308호)
 *   [소액 부징수] 소득세법 제86조 제1호 — 원천징수세액이 1천 원 미만이면 징수하지 않는다(이자소득은 제외 = 이자는 적어도 뗀다)
 *   [끝수]        국고금 관리법 제47조 제1항 — 10원 미만 끝수는 계산하지 않는다(시행 2026. 1. 2.)
 * 확인하지 못한 값(지어내지 않는다 · 화면에 내보내지 않는다)
 *   - 수익배분형 분배금의 소득 구분(이자 · 배당 · 그 밖) — 증권 설계(채무증권 · 투자계약증권 등)마다 달라 세무 검토가 필요하다.
 *     그래서 수익배분형은 세전 금액만 보이고, 세금 계산 함수는 소득 구분을 넘겨받을 때만 뗀다.
 *   - 지방소득세의 소액 부징수 기준 — 여기서는 소득세(소액 부징수 반영 뒤)의 10%를 10원 미만 버림으로만 계산한다.
 *   - 중개 수수료율 — 법정 값이 없다(중개업자와 발행인의 계약). 목업 사업마다 '예시 수수료율'을 두고 발행인 쪽에서만 뗀다.
 * 오늘창업이 정한 값(법이 아니다): 최소 1,000원 · 1,000원 단위.
 *
 * 계산 순서
 *   모집 마감 → (청약 합계 < 목표 × 80%) 이면 실패: 모두 전액 반환, 수수료 없음
 *            → 성공: 발행인이 받는 돈 = 모은 돈 − 중개 수수료(발행인 부담, 원 단위 버림)
 *   분배     → 분배 대상 금액(수익배분형: 기준 금액 × 배분율, 원 단위 버림 · 상환 상한까지 / 지분형: 배당 총액)
 *            → 투자액(지분) 비율로 나눔 — 원 단위로 '가장 큰 나머지' 방식: 먼저 버림으로 나누고, 남은 원은 버린 소수가 큰 사람부터 1원씩(같으면 앞 순서)
 *              → 분배 합계 = 분배 대상 금액(원 단위까지 같다)
 *            → 사람마다 세금(원천징수): 소득세(10원 미만 버림, 배당은 1천 원 미만이면 0) → 지방소득세(소득세의 10%, 10원 미만 버림) → 세후 = 세전 − 세금
 * 규칙 시험: scripts/explore-crowdfund.test.ts
 */

export const CROWDFUND_MIN_UNIT = 1_000; // 오늘창업이 정한 값(법이 아니다)
export const CROWDFUND_FAIL_RATIO = 0.8; // 법 제117조의10③ · 시행령 제118조의16⑤
export const CROWDFUND_MIN_DAYS = 10; // 시행령 제118조의16③ 1의2
export const CROWDFUND_ISSUE_LIMIT = { total: 3_000_000_000, debt: 1_500_000_000 }; // 시행령 제118조의15①1

export type InvestorKind = "general" | "qualified" | "professional";
/** 최근 1년 투자 한도(원). null = 한도 없음 — 법 제117조의10⑥ · 시행령 제118조의17④ */
export const CROWDFUND_LIMITS: Record<InvestorKind, { perIssuer: number | null; total: number | null }> = {
  general: { perIssuer: 5_000_000, total: 10_000_000 },
  qualified: { perIssuer: 10_000_000, total: 20_000_000 },
  professional: { perIssuer: null, total: null },
};

export type IncomeKind = "interest" | "dividend";
/** 원천징수세율 — 소득세법 제129조①1라 · ①2나. 지방소득세는 그 10%(지방세법 제103조의13①) */
export const WITHHOLDING_RATE: Record<IncomeKind, number> = { interest: 0.14, dividend: 0.14 };
export const LOCAL_TAX_RATIO = 0.1;
export const SMALL_TAX_EXEMPT_BELOW = 1_000; // 소득세법 제86조1호(이자소득은 제외)

const floorTo = (value: number, unit: number) => Math.floor(value / unit) * unit;
const won = (value: number) => Math.floor(value + 1e-9); // 원 단위 버림(부동소수 오차 보정)

/* ── 청약 한 건 검사: 1,000원 단위 · 남은 모집 금액 · 투자 한도 ── */
export type PledgeCheck = { ok: true } | { ok: false; code: "unit" | "minimum" | "remaining" | "per_issuer" | "total" | "closed"; message: string };
export function checkPledge(input: {
  amount: number; investor: InvestorKind; remaining: number; open: boolean;
  /** 최근 1년, 이 발행인에게 이미 넣은 돈(이번 건 제외) */ issuerPastYear: number;
  /** 최근 1년, 모든 발행인에게 넣은 돈(이번 건 제외) */ totalPastYear: number;
}): PledgeCheck {
  const { amount, investor, remaining, open, issuerPastYear, totalPastYear } = input;
  if (!open) return { ok: false, code: "closed", message: "모집이 끝났어요." };
  if (!Number.isFinite(amount) || amount < CROWDFUND_MIN_UNIT) return { ok: false, code: "minimum", message: `${CROWDFUND_MIN_UNIT.toLocaleString("ko-KR")}원부터 넣을 수 있어요.` };
  if (!Number.isInteger(amount) || amount % CROWDFUND_MIN_UNIT !== 0) return { ok: false, code: "unit", message: `${CROWDFUND_MIN_UNIT.toLocaleString("ko-KR")}원 단위로 넣을 수 있어요.` };
  if (amount > remaining) return { ok: false, code: "remaining", message: "남은 모집 금액보다 많아요." };
  const limit = CROWDFUND_LIMITS[investor];
  if (limit.perIssuer !== null && issuerPastYear + amount > limit.perIssuer) return { ok: false, code: "per_issuer", message: `한 사업에 1년 ${(limit.perIssuer / 10_000).toLocaleString("ko-KR")}만 원까지예요.` };
  if (limit.total !== null && totalPastYear + amount > limit.total) return { ok: false, code: "total", message: `모든 사업을 합쳐 1년 ${(limit.total / 10_000).toLocaleString("ko-KR")}만 원까지예요.` };
  return { ok: true };
}

/* ── 원 단위 비례 나누기 — 가장 큰 나머지 방식. 합계 = total(원 단위까지) ── */
export function allocateByWeight(total: number, weights: readonly number[]): number[] {
  const pool = won(total);
  const sum = weights.reduce((acc, weight) => acc + Math.max(0, weight), 0);
  if (pool <= 0 || sum <= 0) return weights.map(() => 0);
  // 정수 계산 — 큰 금액에서도 소수 오차가 없게 BigInt 로 몫과 나머지를 구한다
  const P = BigInt(pool), S = BigInt(Math.round(sum));
  const parts = weights.map((weight, index) => {
    const W = BigInt(Math.round(Math.max(0, weight)));
    return { index, base: (P * W) / S, rest: (P * W) % S };
  });
  let left = pool - parts.reduce((acc, part) => acc + Number(part.base), 0);
  const order = [...parts].sort((a, b) => (b.rest > a.rest ? 1 : b.rest < a.rest ? -1 : a.index - b.index));
  const out = parts.map((part) => Number(part.base));
  for (const part of order) { if (left <= 0) break; out[part.index] += 1; left -= 1; }
  return out;
}

/* ── 세금(원천징수) — 소득세 → 지방소득세 순서. 소득 구분을 모르면(null) 떼지 않고 null 을 돌려준다 ── */
export type TaxResult = { gross: number; incomeTax: number; localTax: number; net: number };
export function withholding(gross: number, kind: IncomeKind): TaxResult {
  const g = won(gross);
  let incomeTax = floorTo(g * WITHHOLDING_RATE[kind], 10);
  if (kind !== "interest" && incomeTax < SMALL_TAX_EXEMPT_BELOW) incomeTax = 0;
  const localTax = floorTo(incomeTax * LOCAL_TAX_RATIO, 10);
  return { gross: g, incomeTax, localTax, net: g - incomeTax - localTax };
}

/* ── 모집 마감 정산 — 실패면 전액 반환, 성공이면 발행인 쪽에서 수수료 ── */
export type Settlement =
  | { status: "failed"; raised: number; refunds: number[]; fee: 0; issuerReceives: 0 }
  | { status: "success"; raised: number; refunds: number[]; fee: number; issuerReceives: number };
export function settleCampaign(input: { goal: number; pledges: readonly number[]; feeRate: number }): Settlement {
  const raised = input.pledges.reduce((acc, amount) => acc + amount, 0);
  if (raised < input.goal * CROWDFUND_FAIL_RATIO) return { status: "failed", raised, refunds: [...input.pledges], fee: 0, issuerReceives: 0 };
  const fee = won(raised * input.feeRate);
  return { status: "success", raised, refunds: input.pledges.map(() => 0), fee, issuerReceives: raised - fee };
}
export const campaignSucceeds = (goal: number, raised: number) => raised >= goal * CROWDFUND_FAIL_RATIO;

/* ── (a) 수익배분형 — 기준 금액(매출 또는 이익) × 배분율을 투자액 비율로. 상환 상한(투자 원금 × 배수)까지만 ── */
export type RevenueShareTerms = { basis: "revenue" | "profit"; shareRate: number; months: number; capMultiple: number | null };
/** 한 번(한 달) 분배 — paidSoFar = 지금까지 모두에게 나눠 준 세전 합계. 상한에 닿으면 그만큼만 */
export function revenueShareRound(input: { basisAmount: number; terms: RevenueShareTerms; pledges: readonly number[]; paidSoFar: number }): { pool: number; capped: boolean; payouts: number[] } {
  const raised = input.pledges.reduce((acc, amount) => acc + amount, 0);
  let pool = won(Math.max(0, input.basisAmount) * input.terms.shareRate);
  let capped = false;
  if (input.terms.capMultiple !== null) {
    const capLeft = Math.max(0, won(raised * input.terms.capMultiple) - input.paidSoFar);
    if (pool >= capLeft) { pool = capLeft; capped = true; }
  }
  return { pool, capped, payouts: allocateByWeight(pool, input.pledges) };
}
/** 기간 전체 — 매달 같은 기준 금액이라고 가정한 예상(모든 투자자 세전 합 · 상한에 닿은 달) */
export function revenueSharePlan(input: { monthlyBasis: number; terms: RevenueShareTerms; pledges: readonly number[] }): { perMonth: number[][]; totals: number[]; capMonth: number | null } {
  const totals = input.pledges.map(() => 0);
  const perMonth: number[][] = [];
  let paid = 0, capMonth: number | null = null;
  for (let month = 1; month <= input.terms.months; month++) {
    const round = revenueShareRound({ basisAmount: input.monthlyBasis, terms: input.terms, pledges: input.pledges, paidSoFar: paid });
    perMonth.push(round.payouts);
    round.payouts.forEach((value, index) => { totals[index] += value; });
    paid += round.pool;
    if (round.capped) { capMonth = month; break; }
  }
  return { perMonth, totals, capMonth };
}

/* ── (b) 지분형 — 새 주식 = 투자액 ÷ 주당 발행가. 지분율 = 내 주식 ÷ (기존 주식 + 새 주식). 배당은 지분율대로 ── */
export type EquityTerms = { pricePerShare: number; sharesBefore: number };
/** 넣을 수 있는 금액은 주당 발행가의 배수여야 한다(나머지는 받지 않는다) */
export const sharesFor = (amount: number, terms: EquityTerms) => Math.floor(amount / terms.pricePerShare);
export function equityStake(input: { amount: number; raised: number; terms: EquityTerms }): { shares: number; newShares: number; totalShares: number; ratio: number } {
  const shares = sharesFor(input.amount, input.terms), newShares = sharesFor(input.raised, input.terms);
  const totalShares = input.terms.sharesBefore + newShares;
  return { shares, newShares, totalShares, ratio: totalShares > 0 ? shares / totalShares : 0 };
}
/** 배당 총액을 주주(주식 수) 비율로 — 합계 = 배당 총액 */
export const dividendSplit = (dividendTotal: number, holdings: readonly number[]) => allocateByWeight(dividendTotal, holdings);

/* ── 화면용 한 사람 예상 — 나 + 나머지 투자자(한 덩어리)로 나눠 '내 몫'을 같은 규칙으로 계산한다 ── */
export function myRevenueShareEstimate(input: { amount: number; goal: number; monthlyBasis: number; terms: RevenueShareTerms; incomeKind: IncomeKind | null }) {
  const others = Math.max(0, input.goal - input.amount);
  const plan = revenueSharePlan({ monthlyBasis: input.monthlyBasis, terms: input.terms, pledges: [input.amount, others] });
  const firstMonth = plan.perMonth[0]?.[0] ?? 0, total = plan.totals[0];
  return {
    ratio: input.goal > 0 ? input.amount / input.goal : 0,
    monthGross: firstMonth, totalGross: total, capMonth: plan.capMonth,
    cap: input.terms.capMultiple !== null ? won(input.amount * input.terms.capMultiple) : null,
    monthTax: input.incomeKind ? withholding(firstMonth, input.incomeKind) : null,
  };
}
export function myEquityEstimate(input: { amount: number; goal: number; terms: EquityTerms; dividendTotal: number }) {
  const stake = equityStake({ amount: input.amount, raised: input.goal, terms: input.terms });
  const others = stake.totalShares - stake.shares;
  const [mine] = dividendSplit(input.dividendTotal, [stake.shares, others]);
  return { ...stake, dividendGross: mine, dividendTax: withholding(mine, "dividend") };
}
