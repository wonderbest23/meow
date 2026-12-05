import { myEquityEstimate, myRevenueShareEstimate } from "./crowdfund";
import type { ShowcaseBusiness } from "./showcase-data";

/*
 * 예상 수익 세 경우(낮게 · 보통 · 높게) — 수익 나눔형(수익배분형 · 지분형)만. 순수 함수(화면 · 시험이 같이 쓴다).
 * 새 공식은 없다: 분배 계산은 lib/explore/crowdfund.ts 의 myRevenueShareEstimate · myEquityEstimate 그대로이고, 여기서는 가정(기준 금액)만 셋으로 바꿔 넣는다.
 * 한 숫자로 단정하지 않는다 — 세 경우를 나란히 보이고, 낮게는 넣은 돈보다 적게 돌려받는 경우다(시험이 본다).
 * 가정(오늘창업이 정한 예시 값 — 법 · 통계가 아니다)
 *   수익배분형  한 달 매출 = 낮게: 예시 범위 아래 값의 70% · 보통: 범위 가운데 · 높게: 범위 위 값
 *   지분형      1년 배당 총액 = 낮게: 배당 없음 · 보통: 예시 배당 · 높게: 예시 배당의 1.5배. 배당 예시가 없는(이익 전) 사업은 세 경우를 그리지 않는다
 * 수익배분형은 세전(소득 구분은 증권 설계마다 달라 계산하지 않는다 — crowdfund.ts), 지분형 배당은 세후(배당소득 원천징수).
 */
export const SHOWCASE_LOW_REVENUE_FACTOR = 0.7;
export const SHOWCASE_HIGH_DIVIDEND_FACTOR = 1.5;
export type ShowcaseCaseId = "low" | "base" | "high";
export const SHOWCASE_CASES: ReadonlyArray<{ id: ShowcaseCaseId; label: string }> = [{ id: "low", label: "낮게" }, { id: "base", label: "보통" }, { id: "high", label: "높게" }];
export type ShowcaseCase = { id: ShowcaseCaseId; label: string; /** 가정한 기준 금액(원) — 한 달 매출 또는 1년 배당 총액 */ basis: number; /** 돌려받는 금액(원) */ back: number; /** 넣은 돈에 견준 비율 − 수익배분형: 전체 기간 손익, 지분형: 1년 배당 */ rate: number };
export type ShowcaseReturns =
  | { kind: "revenue"; months: number; shareRate: number; capMultiple: number | null; ratio: number; cases: ShowcaseCase[] }
  | { kind: "equity"; shares: number; ratio: number; cases: ShowcaseCase[] };

export function showcaseReturns(business: Pick<ShowcaseBusiness, "revenue" | "campaign">, amount: number): ShowcaseReturns | null {
  const campaign = business.campaign;
  if (!campaign || amount <= 0) return null;
  if (campaign.kind === "revenue" && business.revenue) {
    const { min, max } = business.revenue;
    const bases = [min * SHOWCASE_LOW_REVENUE_FACTOR, (min + max) / 2, max].map((manwon) => Math.round(manwon * 10_000));
    let ratio = 0;
    const cases = SHOWCASE_CASES.map((item, index) => {
      const estimate = myRevenueShareEstimate({ amount, goal: campaign.goal, monthlyBasis: bases[index], terms: campaign.terms, incomeKind: null });
      ratio = estimate.ratio;
      // 달마다 원 단위로 나누다 보면 작은 금액은 끝수가 쌓여 내 상한(넣은 돈 × 배수)을 몇 원 넘을 수 있다 — 화면에 적는 상한과 어긋나지 않게 상한에서 자른다
      const back = Math.min(estimate.totalGross, estimate.cap ?? Infinity);
      return { ...item, basis: bases[index], back, rate: back / amount - 1 };
    });
    return { kind: "revenue", months: campaign.terms.months, shareRate: campaign.terms.shareRate, capMultiple: campaign.terms.capMultiple, ratio, cases };
  }
  if (campaign.kind === "equity" && campaign.dividendExample > 0) {
    const bases = [0, campaign.dividendExample, Math.round(campaign.dividendExample * SHOWCASE_HIGH_DIVIDEND_FACTOR)];
    let shares = 0, ratio = 0;
    const cases = SHOWCASE_CASES.map((item, index) => {
      const estimate = myEquityEstimate({ amount, goal: campaign.goal, terms: campaign.terms, dividendTotal: bases[index] });
      shares = estimate.shares; ratio = estimate.ratio;
      return { ...item, basis: bases[index], back: estimate.dividendTax.net, rate: estimate.dividendTax.net / amount };
    });
    return { kind: "equity", shares, ratio, cases };
  }
  return null;
}
