"use client";

import {
  SHOWCASE_EXAMPLE_NOTICE, SHOWCASE_FAIL_LINE, SHOWCASE_FULL_TEXT, SHOWCASE_REWARD_TEXT,
  showcaseAmounts, showcaseCampaignFull, showcaseCampaignOpen, showcaseDaysLeft, showcaseDeliverLabel,
  type ShowcaseCampaign,
} from "../../../../../lib/explore/showcase-data";
import type { ShowcasePledge } from "../../../../../lib/explore/showcase-store";
import type { ReactNode } from "react";
import styles from "../../showcase.module.css";

/*
 * 예시 모집 층 셋(보상형 하나 — 2026-12-09) — 숫자 · 보상 · 수수료. 실제 결제는 되지 않는다(이 기기에만 남는 체험).
 *   숫자    모은 돈(큰 숫자) + 막대 + 두 칸 격자(목표 · 참여 · 남은 날 · 최소 금액)
 *   보상    보상 단계에서 고른다(물건 · 이용권 · 멤버십 · 수업 · 이름 올리기) — 고른 금액은 확인 시트에. 참여 · 취소 단추(children)는 이 층 맨 아래. 보내는 달 · 목표 미달이면 모두 취소
 *   수수료  우리가 떼는 몫 한 줄(사업자 쪽에서만 · 예시 값)
 * 결제 · 통장 · 돈 보내기 · 신원 확인 칸은 없다(보상은 단추로만). 글은 모두 lib 표(SHOWCASE_REWARD_TEXT)에서.
 * 규칙 시험: scripts/explore-reward-only.test.ts · scripts/explore-showcase.test.ts · scripts/measured-values-5.test.ts · scripts/frame-vocabulary.test.ts · scripts/ui-rules.d/showcase-frame.mjs
 */
export const won = (value: number) => `${Math.round(value).toLocaleString("ko-KR")}원`;
export const manwon = (value: number) => (value >= 10_000 && value % 10_000 === 0 ? `${(value / 10_000).toLocaleString("ko-KR")}만 원` : won(value));
const T = SHOWCASE_REWARD_TEXT;

export default function RewardPanel({ campaign, pledge, now, amount, onAmount, children }: {
  campaign: ShowcaseCampaign; pledge: ShowcasePledge | null; now: Date; amount: number; onAmount(amount: number): void; /** 참여 · 취소 단추 */ children?: ReactNode;
}) {
  const open = showcaseCampaignOpen(campaign, now);
  const raised = campaign.raised + (pledge?.amount ?? 0), backers = campaign.backers + (pledge ? 1 : 0);
  const remaining = Math.max(0, campaign.goal - campaign.raised);
  const full = showcaseCampaignFull(campaign);
  const picking = open && !pledge && !full;
  const shown = pledge?.amount ?? amount;
  const amounts = showcaseAmounts(campaign);

  return <>
    <section className={styles.layer} data-showcase-layer="numbers">
      <h2>{T.numbers}</h2>
      <p className={styles.figure}><b>{manwon(raised)}</b><span>{T.raised} · {Math.floor((raised / campaign.goal) * 100)}%</span></p>
      <div className={styles.bar} aria-hidden="true" data-showcase-bar=""><span style={{ width: `${Math.min(100, (raised / campaign.goal) * 100)}%` }} /></div>
      <dl className={styles.grid2}>
        <div><dt>{T.goal}</dt><dd>{manwon(campaign.goal)}</dd></div>
        <div><dt>{T.backers}</dt><dd>{T.people(backers.toLocaleString("ko-KR"))}</dd></div>
        <div><dt>{T.days}</dt><dd>{!open ? T.ended : full && !pledge ? SHOWCASE_FULL_TEXT.days : T.dayCount(showcaseDaysLeft(campaign, now))}</dd></div>
        <div><dt>{T.min}</dt><dd>{full && !pledge ? SHOWCASE_FULL_TEXT.min : won(amounts[0] ?? campaign.rewards[0].amount)}</dd></div>
      </dl>
    </section>

    <section className={styles.layer} data-showcase-layer="rewards" data-showcase-panel="reward">
      <h2>{T.title}</h2>
      {full && !pledge ? <p className={styles.small} data-showcase-full="">{SHOWCASE_FULL_TEXT.note}</p> : null}
      <p className={styles.small} data-showcase-notice="">{SHOWCASE_EXAMPLE_NOTICE}</p>
      <div className={styles.rewards} role="group" aria-label={T.group}>
        {campaign.rewards.map((reward) => <button key={reward.amount} type="button" className={styles.reward} onClick={() => onAmount(reward.amount)} aria-pressed={shown === reward.amount} disabled={!picking || remaining < reward.amount} data-showcase-amount={reward.amount}>
          <b>{won(reward.amount)}</b><span>{reward.title}<small>{reward.note}</small></span>
        </button>)}
      </div>
      <p className={styles.small} data-showcase-reward-note="">{T.deliver(showcaseDeliverLabel(campaign.deliverBy))}</p>
      <p className={styles.small} data-showcase-fail="">{SHOWCASE_FAIL_LINE}</p>
      {children}
    </section>

    <section className={styles.layer} data-showcase-layer="fee">
      <h2>{T.fee}</h2>
      <p className={styles.text} data-showcase-fee="">{T.feeLine((campaign.feeRate * 100).toFixed(0))}</p>
    </section>
  </>;
}
