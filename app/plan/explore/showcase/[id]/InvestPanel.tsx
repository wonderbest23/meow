"use client";

import { useState } from "react";
import { AppButton } from "../../../../../components/app-button";
import {
  CROWDFUND_FAIL_RATIO, CROWDFUND_LIMITS, CROWDFUND_MIN_UNIT, myEquityEstimate, myRevenueShareEstimate,
} from "../../../../../lib/explore/crowdfund";
import {
  SHOWCASE_CAMPAIGN_KIND_LABEL, SHOWCASE_INVEST_AMOUNTS, SHOWCASE_INVEST_NOTICE, showcaseCampaignOpen, showcaseDaysLeft,
  type ShowcaseBusiness, type ShowcaseCampaign,
} from "../../../../../lib/explore/showcase-data";
import { SHOWCASE_INVESTOR, type ShowcasePledge } from "../../../../../lib/explore/showcase-store";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";

/*
 * 조각투자(모의) — 가상 돈으로 1,000원 단위 금액을 골라 예상 몫 · 분배를 바로 본다. 계산은 lib/explore/crowdfund.ts(순수 함수).
 * 실제 돈은 받지 않는다: 결제 · 계좌 · 송금 · 본인확인 · 연락처 입력칸이 없다(금액은 단추로만 고른다). 맨 위에 '모의 투자예요 · 실제 돈이 오가지 않아요'.
 * 수익배분형의 세금은 소득 구분을 확인하지 못해 계산하지 않는다(세전만). 지분형 배당은 배당소득 원천징수(14% + 지방 10%, 1천 원 미만 소액 부징수).
 * 값: 금액 = 둘러보기 칩 · [모의 투자하기] = 검정 알약 48 · 모은 돈 막대 = 사용량 막대(lib/talk/measured-values-5.json). 판 · 경고 띠 · 늘리기/줄이기 · [취소]는 실측 대기.
 * 규칙 시험: scripts/measured-values-5.test.ts · scripts/explore-crowdfund.test.ts · scripts/explore-showcase.test.ts · scripts/ui-rules.mjs '사업 구경(조각투자)'
 */
const won = (value: number) => `${Math.round(value).toLocaleString("ko-KR")}원`;
const manwon = (value: number) => (value >= 10_000 && value % 10_000 === 0 ? `${(value / 10_000).toLocaleString("ko-KR")}만 원` : won(value));
const pct = (ratio: number) => {
  const value = ratio * 100;
  return `${value >= 1 ? value.toFixed(1) : value >= 0.01 ? value.toFixed(3) : value.toFixed(5)}%`;
};

export default function InvestPanel({ business, campaign, pledge, now, onPledge }: {
  business: ShowcaseBusiness; campaign: ShowcaseCampaign; pledge: ShowcasePledge | null; now: Date;
  onPledge(amount: number | null): void;
}) {
  const [amount, setAmount] = useState<number>(pledge?.amount ?? CROWDFUND_MIN_UNIT);
  const open = showcaseCampaignOpen(campaign, now);
  const raised = campaign.raised + (pledge?.amount ?? 0), backers = campaign.backers + (pledge ? 1 : 0);
  const remaining = Math.max(0, campaign.goal - campaign.raised);
  const limit = CROWDFUND_LIMITS[SHOWCASE_INVESTOR];
  const step = (delta: number) => setAmount((value) => Math.max(CROWDFUND_MIN_UNIT, Math.min(remaining, value + delta)));
  const failLine = Math.ceil(campaign.goal * CROWDFUND_FAIL_RATIO);

  let rows: Array<[string, string]> = [];
  let taxNote = "";
  if (campaign.kind === "revenue" && business.revenue) {
    const monthlyBasis = ((business.revenue.min + business.revenue.max) / 2) * 10_000;
    const estimate = myRevenueShareEstimate({ amount, goal: campaign.goal, monthlyBasis, terms: campaign.terms, incomeKind: null });
    rows = [
      ["내 몫(목표만큼 모이면)", pct(estimate.ratio)],
      ["나누는 돈", `한 달 매출의 ${(campaign.terms.shareRate * 100).toFixed(1)}% · ${campaign.terms.months}개월`],
      ["매달 예상 분배(세전)", won(estimate.monthGross)],
      [`${estimate.capMonth ?? campaign.terms.months}개월 합계(세전)`, won(estimate.totalGross)],
      ...(estimate.cap !== null ? [["받는 돈 상한", `${won(estimate.cap)}(투자금 × ${campaign.terms.capMultiple})`] as [string, string]] : []),
    ];
    taxNote = "예상 분배는 한 달 매출이 예시 범위의 가운데 값일 때예요. 세금은 증권 설계에 따라 달라 빼고 계산했어요.";
  } else if (campaign.kind === "equity") {
    const estimate = myEquityEstimate({ amount, goal: campaign.goal, terms: campaign.terms, dividendTotal: campaign.dividendExample });
    rows = [
      ["받는 주식(1주 1,000원)", `${estimate.shares.toLocaleString("ko-KR")}주`],
      ["예상 지분율(목표만큼 모이면)", pct(estimate.ratio)],
      ...(campaign.dividendExample > 0 ? [
        ["1년 배당 총액(예시)", manwon(campaign.dividendExample)],
        ["내 배당(세전)", won(estimate.dividendTax.gross)],
        ["세금(소득세 · 지방소득세)", won(estimate.dividendTax.incomeTax + estimate.dividendTax.localTax)],
        ["내 배당(세후)", won(estimate.dividendTax.net)],
      ] as Array<[string, string]> : []),
    ];
    taxNote = campaign.dividendExample > 0
      ? "배당은 이익이 나고 주주총회에서 정할 때만 받아요. 배당 세금은 14%와 그 10%(지방소득세)이고, 소득세가 1천 원 미만이면 떼지 않아요."
      : "아직 이익이 나기 전이라 배당 예시는 없어요. 배당은 이익이 나고 주주총회에서 정할 때만 받아요.";
  }

  return <div className={styles.panel} data-showcase-panel="invest">
    <h3>모의 조각투자 · {SHOWCASE_CAMPAIGN_KIND_LABEL[campaign.kind]}</h3>
    <p className={styles.notice} data-showcase-invest-notice="">{SHOWCASE_INVEST_NOTICE}</p>
    <div className={styles.bar} aria-hidden="true"><span style={{ width: `${Math.min(100, (raised / campaign.goal) * 100)}%` }} /></div>
    <dl className={styles.calc}>
      <div><dt>모은 돈 / 목표</dt><dd>{manwon(raised)} / {manwon(campaign.goal)}</dd></div>
      <div><dt>참여</dt><dd>{backers.toLocaleString("ko-KR")}명</dd></div>
      <div><dt>남은 금액</dt><dd>{manwon(Math.max(0, campaign.goal - raised))}</dd></div>
      <div><dt>마감</dt><dd>{open ? `${showcaseDaysLeft(campaign, now)}일 남음 · ${campaign.endsAt}` : "모집이 끝났어요"}</dd></div>
    </dl>
    {open && !pledge ? <>
      <div className={styles.pickRow} role="group" aria-label="모의 투자 금액">
        {SHOWCASE_INVEST_AMOUNTS.filter((value) => value <= remaining).map((value) => <button key={value} type="button" className={explore.chip} aria-pressed={amount === value} onClick={() => setAmount(value)} data-showcase-amount={value}>{won(value)}</button>)}
      </div>
      <div className={styles.stepper}>
        <AppButton variant="secondary" size="small" onClick={() => step(-CROWDFUND_MIN_UNIT)} disabled={amount <= CROWDFUND_MIN_UNIT} aria-label="1,000원 줄이기" data-showcase-step="down">−</AppButton>
        <output aria-live="polite" data-showcase-amount-now="">{won(amount)}</output>
        <AppButton variant="secondary" size="small" onClick={() => step(CROWDFUND_MIN_UNIT)} disabled={amount + CROWDFUND_MIN_UNIT > remaining} aria-label="1,000원 늘리기" data-showcase-step="up">+</AppButton>
      </div>
    </> : null}
    {rows.length ? <dl className={styles.calc} data-showcase-calc={campaign.kind}>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl> : null}
    {taxNote ? <p className={styles.small}>{taxNote}</p> : null}
    <p className={styles.small}>마감 때 목표의 80%({manwon(failLine)})에 못 미치면 발행이 취소되고 넣은 돈을 모두 돌려받아요. 마감 전까지는 언제든 취소할 수 있어요. 모이면 사업자는 중개 수수료(예시 {(campaign.feeRate * 100).toFixed(0)}%)를 뺀 돈을 받아요.</p>
    <p className={styles.small}>한 사업에 1년 {manwon(limit.perIssuer ?? 0)}, 모든 사업을 합쳐 1년 {manwon(limit.total ?? 0)}까지 넣을 수 있어요(일반 투자자).</p>
    {pledge ? <div className={styles.actions}>
      <p className={styles.status} data-showcase-pledge="">모의 투자 {won(pledge.amount)}</p>
      {open ? <AppButton variant="secondary" size="small" onClick={() => onPledge(null)} data-showcase-action="invest-cancel">모의 투자 취소</AppButton> : null}
    </div> : open ? <button type="button" className={`${explore.sheetStart} ${styles.press}`} onClick={() => onPledge(amount)} data-showcase-action="invest">{won(amount)} 모의 투자하기</button> : null}
  </div>;
}
