"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { CROWDFUND_FAIL_RATIO, CROWDFUND_LIMITS, CROWDFUND_MIN_UNIT } from "../../../../../lib/explore/crowdfund";
import {
  SHOWCASE_INVEST_NOTICE, SHOWCASE_LOSS_LINE, SHOWCASE_PAYBACK_LABEL, SHOWCASE_REWARD_NOTICE, SHOWCASE_SHARE_SOON, SHOWCASE_TAX_LINE,
  SHOWCASE_FULL_TEXT, showcaseAmounts, showcaseCampaignFull, showcaseCampaignOpen, showcaseDaysLeft, showcasePayback,
  type ShowcaseBusiness, type ShowcaseCampaign,
} from "../../../../../lib/explore/showcase-data";
import { showcaseReturns } from "../../../../../lib/explore/showcase-returns";
import { SHOWCASE_INVESTOR, type ShowcasePledge } from "../../../../../lib/explore/showcase-store";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";

/*
 * 모집 층 셋 — 숫자 · 돌려받는 것(보상형) 또는 예상 수익(수익 나눔형) · 수수료. 모두 모의다: 가상 돈으로 금액만 고르고, 실제 돈은 받지 않는다.
 *   숫자        모은 돈(큰 숫자) + 막대 + 두 칸 격자(목표 · 참여 · 남은 날 · 최소 금액)
 *   보상형      보상 목록에서 고른다 — 돈이 아니라 물건 · 이용권으로 돌려받는다
 *   수익 나눔형 '준비 중' 표시. 금액 칩 · 늘리기/줄이기 → 세 경우(낮게 · 보통 · 높게)가 바로 바뀐다. 한 숫자로 단정하지 않고
 *               '원금을 잃을 수 있어요' · 세금 줄을 함께 보인다. [계산 근거]를 펼치면 매출 가정 · 분배 비율.
 *               계산은 lib/explore/showcase-returns.ts → lib/explore/crowdfund.ts(순수 함수) — 화면에서 새로 셈하지 않는다.
 *   수수료      우리가 떼는 몫 한 줄(사업자 쪽에서만 · 예시 값)
 * 결제 · 통장 · 돈 보내기 · 신원 확인 칸은 없다(금액은 단추로만). 실제로 돈을 내는 자리는 운영자 전용 스위치(lib/explore/showcase-config.ts, 기본 꺼짐) 뒤의 눌리지 않는 '준비 중' 하나뿐.
 * 규칙 시험: scripts/explore-showcase.test.ts · scripts/explore-crowdfund.test.ts · scripts/measured-values-5.test.ts · scripts/frame-vocabulary.test.ts · scripts/ui-rules.mjs '사업 구경(조각투자)'
 */
export const won = (value: number) => `${Math.round(value).toLocaleString("ko-KR")}원`;
export const manwon = (value: number) => (value >= 10_000 && value % 10_000 === 0 ? `${(value / 10_000).toLocaleString("ko-KR")}만 원` : won(value));
const pct = (ratio: number) => {
  const value = ratio * 100;
  return `${value >= 1 ? value.toFixed(1) : value >= 0.01 ? value.toFixed(3) : value.toFixed(5)}%`;
};
const signed = (rate: number) => `${rate > 0 ? "+" : ""}${(rate * 100).toFixed(1)}%`;

export default function InvestPanel({ business, campaign, pledge, now, amount, onAmount, realSlot }: {
  business: ShowcaseBusiness; campaign: ShowcaseCampaign; pledge: ShowcasePledge | null; now: Date;
  amount: number; onAmount(amount: number): void; realSlot: boolean;
}) {
  const [basis, setBasis] = useState(false);
  const open = showcaseCampaignOpen(campaign, now);
  const raised = campaign.raised + (pledge?.amount ?? 0), backers = campaign.backers + (pledge ? 1 : 0);
  const remaining = Math.max(0, campaign.goal - campaign.raised);
  const limit = CROWDFUND_LIMITS[SHOWCASE_INVESTOR];
  const payback = showcasePayback(campaign);
  const full = showcaseCampaignFull(campaign);
  const picking = open && !pledge && !full;
  // 목표를 다 모아 고를 금액이 없으면 1만 원 기준으로 보여 준다(0원 계산을 그리지 않는다 — 아래 한 줄로 밝힌다)
  const shown = pledge?.amount ?? (amount > 0 ? amount : 10_000);
  const step = (delta: number) => onAmount(Math.max(CROWDFUND_MIN_UNIT, Math.min(remaining, amount + delta)));
  const returns = showcaseReturns(business, shown);
  const amounts = showcaseAmounts(campaign);
  const failLine = `마감 때 목표의 ${CROWDFUND_FAIL_RATIO * 100}%(${manwon(Math.ceil(campaign.goal * CROWDFUND_FAIL_RATIO))})가 안 모이면 취소되고 모두 돌려받아요`;

  return <>
    <section className={styles.layer} data-showcase-layer="numbers">
      <h2>모집</h2>
      <p className={styles.figure}><b>{manwon(raised)}</b><span>모였어요 · {Math.floor((raised / campaign.goal) * 100)}%</span></p>
      <div className={styles.bar} aria-hidden="true" data-showcase-bar=""><span style={{ width: `${Math.min(100, (raised / campaign.goal) * 100)}%` }} /></div>
      <dl className={styles.grid2}>
        <div><dt>목표</dt><dd>{manwon(campaign.goal)}</dd></div>
        <div><dt>참여</dt><dd>{backers.toLocaleString("ko-KR")}명</dd></div>
        <div><dt>남은 날</dt><dd>{!open ? "끝났어요" : full && !pledge ? SHOWCASE_FULL_TEXT.days : `${showcaseDaysLeft(campaign, now)}일`}</dd></div>
        <div><dt>최소 금액</dt><dd>{full && !pledge ? SHOWCASE_FULL_TEXT.min : won(amounts[0] ?? CROWDFUND_MIN_UNIT)}</dd></div>
      </dl>
    </section>

    <section className={styles.layer} data-showcase-layer="returns" data-showcase-panel="invest" data-showcase-payback={payback}>
      <div className={styles.layerHead}>
        <h2>{payback === "reward" ? "돌려받는 것" : "예상 수익"}</h2>
        <span className={styles.tag} data-showcase-payback-tag="">{payback === "reward" ? SHOWCASE_PAYBACK_LABEL.reward : `${SHOWCASE_PAYBACK_LABEL.share} · ${SHOWCASE_SHARE_SOON}`}</span>
      </div>
      {full && !pledge ? <p className={styles.small} data-showcase-full="">{SHOWCASE_FULL_TEXT.note}</p> : null}
      <p className={styles.small} data-showcase-invest-notice="">{payback === "reward" ? SHOWCASE_REWARD_NOTICE : SHOWCASE_INVEST_NOTICE}</p>
      {campaign.kind === "reward" ? <>
        <div className={styles.rewards} role="group" aria-label="보상">
          {campaign.rewards.map((reward) => <button key={reward.amount} type="button" className={styles.reward} onClick={() => onAmount(reward.amount)} aria-pressed={shown === reward.amount} disabled={!picking || remaining < reward.amount} data-showcase-amount={reward.amount}>
            <b>{manwon(reward.amount)}</b><span>{reward.title}<small>{reward.note}</small></span>
          </button>)}
        </div>
        <p className={styles.small} data-showcase-reward-note="">돈이 아니라 물건 · 이용권으로 받아요 · {campaign.deliverBy.replace("-", "년 ").replace(/^(\d+년 )0?/, "$1")}월 무렵 보내요</p>
      </> : <>
        {picking ? <>
          <div className={styles.pickRow} role="group" aria-label="모의 투자 금액">
            {amounts.map((value) => <button key={value} type="button" className={explore.chip} aria-pressed={amount === value} onClick={() => onAmount(value)} data-showcase-amount={value}>{won(value)}</button>)}
          </div>
          <div className={styles.stepper}>
            <button type="button" className={styles.round} onClick={() => step(-CROWDFUND_MIN_UNIT)} disabled={amount <= CROWDFUND_MIN_UNIT} aria-label="1,000원 줄이기" data-showcase-step="down">−</button>
            <output aria-live="polite" data-showcase-amount-now="">{won(amount)}</output>
            <button type="button" className={styles.round} onClick={() => step(CROWDFUND_MIN_UNIT)} disabled={amount + CROWDFUND_MIN_UNIT > remaining} aria-label="1,000원 늘리기" data-showcase-step="up">+</button>
          </div>
        </> : null}
        <div className={styles.open} data-showcase-calc={campaign.kind}>
          {returns ? <>
            <ul className={styles.cases} data-showcase-cases="">
              {returns.cases.map((item) => <li key={item.id} data-showcase-case={item.id}>
                <span>{item.label}</span><b>{won(item.back)}</b><i data-sign={item.rate < 0 ? "minus" : "plus"}>{returns.kind === "revenue" ? signed(item.rate) : `1년 ${(item.rate * 100).toFixed(1)}%`}</i>
              </li>)}
            </ul>
            <p className={styles.small}>{returns.kind === "revenue"
              ? `${won(shown)} 넣으면 ${returns.months}개월 동안 돌려받는 예상 금액이에요(세전 · 가정)`
              : `${won(shown)} = ${returns.shares.toLocaleString("ko-KR")}주 · 1년 배당 예상이에요(세후 · 가정). 넣은 돈은 주식으로 남아요`}</p>
          </> : <p className={styles.small}>{campaign.kind === "equity" ? `${won(shown)} = ${Math.floor(shown / campaign.terms.pricePerShare).toLocaleString("ko-KR")}주 · 아직 이익이 나기 전이라 예상 수익은 적지 않아요` : "예상 수익을 적지 않아요"}</p>}
        </div>
        <p className={styles.loss} data-showcase-loss="">{SHOWCASE_LOSS_LINE}</p>
        <p className={styles.small} data-showcase-tax="">{SHOWCASE_TAX_LINE}{returns?.kind === "revenue" ? " · 위 금액은 떼기 전이에요" : ""}</p>
        <button type="button" className={styles.fold} aria-expanded={basis} onClick={() => setBasis(!basis)} data-showcase-basis-toggle="">계산 근거<ChevronDown size={20} strokeWidth={2} aria-hidden="true" /></button>
        {basis ? <dl className={styles.calc} data-showcase-basis="">
          {campaign.kind === "revenue" ? <>
            {returns ? <div><dt>한 달 매출 가정</dt><dd>{returns.cases.map((item) => `${item.label} ${manwon(item.basis)}`).join(" · ")}</dd></div> : null}
            <div><dt>분배 비율</dt><dd>한 달 매출의 {(campaign.terms.shareRate * 100).toFixed(1)}%를 {campaign.terms.months}개월 동안</dd></div>
            <div><dt>내 몫</dt><dd>나누는 돈의 {pct(shown / campaign.goal)}(목표만큼 모이면)</dd></div>
            {campaign.terms.capMultiple !== null ? <div><dt>받는 돈 상한</dt><dd>넣은 돈의 {campaign.terms.capMultiple}배({won(shown * campaign.terms.capMultiple)})</dd></div> : null}
          </> : campaign.kind === "equity" ? <>
            {returns ? <div><dt>1년 배당 총액 가정</dt><dd>{returns.cases.map((item) => `${item.label} ${item.basis ? manwon(item.basis) : "없음"}`).join(" · ")}</dd></div> : null}
            <div><dt>분배 비율</dt><dd>지분율 {pct(Math.floor(shown / campaign.terms.pricePerShare) / (campaign.terms.sharesBefore + Math.floor(campaign.goal / campaign.terms.pricePerShare)))}(1주 {won(campaign.terms.pricePerShare)} · 목표만큼 모이면)</dd></div>
            <div><dt>배당</dt><dd>이익이 나고 주주총회에서 정할 때만 받아요</dd></div>
          </> : null}
          <div><dt>모집</dt><dd>{failLine}</dd></div>
          <div><dt>한도</dt><dd>한 사업에 1년 {manwon(limit.perIssuer ?? 0)} · 모두 합쳐 1년 {manwon(limit.total ?? 0)}</dd></div>
        </dl> : null}
      </>}
      {realSlot ? <span className={explore.sheetSoon} data-showcase-real-slot="">간편결제 참여 · 준비 중</span> : null}
    </section>

    <section className={styles.layer} data-showcase-layer="fee">
      <h2>수수료</h2>
      <p className={styles.text} data-showcase-fee="">모이면 사업자가 모은 돈의 {(campaign.feeRate * 100).toFixed(0)}%를 오늘창업에 내요(예시). 참여하는 분은 수수료를 내지 않아요.</p>
    </section>
  </>;
}
