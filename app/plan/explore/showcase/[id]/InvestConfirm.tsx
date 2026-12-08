"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { CROWDFUND_FAIL_RATIO } from "../../../../../lib/explore/crowdfund";
import {
  SHOWCASE_CAMPAIGN_KIND_LABEL, SHOWCASE_CONFIRM_TEXT, SHOWCASE_INVEST_NOTICE, SHOWCASE_LOSS_LINE, SHOWCASE_REWARD_NOTICE, SHOWCASE_RISKS,
  showcasePayback, type ShowcaseBusiness, type ShowcaseCampaign,
} from "../../../../../lib/explore/showcase-data";
import { showcaseReturns } from "../../../../../lib/explore/showcase-returns";
import { EXPLORE_MINE_HASH } from "../../../../../lib/explore/tasks";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";

/*
 * 모의 투자 · 참여 확인 시트 — 아래 [○원 모의 투자하기]를 누르면 바로 넣지 않고 이 시트가 먼저 뜬다(2026-12-08 눌러 보기: 한 번 누르면 바로 들어갔다).
 *   묻는 쪽   금액 · 어느 사업 · 방식 / 돌려받는 것(보상형: 고른 보상 · 보내는 달 — 수익 나눔형: 예상 세 경우 · 이익 전이면 적지 않음) / 알아 둘 것(위험 2~3줄 + 모집 실패 줄) /
 *             '모의예요 · 실제 돈이 오가지 않아요' / [취소] [확인]
 *   한 뒤     무엇이 바뀌었는지(모은 돈 · 참여 · 내 모의 금액) · 어디서 다시 보는지('내 참여 · 저장' — 주소 #showcase/mine) / [내 참여 보기] [닫기]
 * 실제 돈 · 계좌 · 본인확인 칸은 없다(금액은 상세에서 단추로만 골랐다). 반응은 이 기기에만(저장소 react).
 * 틀은 찾아보기 시트 그대로(위 모서리 32 · 손잡이 · 막 · 제목 21 · 아래 검정 알약 48 — 안쪽만 스크롤, 단추 줄은 아래에 붙음)
 */
const won = (value: number) => `${Math.round(value).toLocaleString("ko-KR")}원`;
const manwon = (value: number) => (value >= 10_000 && value % 10_000 === 0 ? `${(value / 10_000).toLocaleString("ko-KR")}만 원` : won(value));

export function InvestConfirm({ business, campaign, amount, onConfirm, onClose }: {
  business: ShowcaseBusiness; campaign: ShowcaseCampaign; amount: number;
  /** 확인 — 저장소에 넣는다. 막히면 까닭 글 */
  onConfirm(): Promise<{ ok: true } | { ok: false; message: string }>;
  onClose(): void;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const titleId = useId();
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    titleRef.current?.focus({ preventScroll: true });
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  useEffect(() => { if (done) titleRef.current?.focus({ preventScroll: true }); }, [done]);
  const payback = showcasePayback(campaign);
  const verb = payback === "reward" ? "참여" : "투자";
  const reward = campaign.kind === "reward" ? campaign.rewards.find((item) => item.amount === amount) ?? null : null;
  const returns = showcaseReturns(business, amount);
  const deliver = campaign.kind === "reward" ? campaign.deliverBy.replace("-", "년 ").replace(/^(\d+년 )0?/, "$1") + "월" : "";
  const confirm = async () => {
    setBusy(true);
    const result = await onConfirm();
    setBusy(false);
    if (result.ok) { setDone(true); setError(""); } else setError(result.message);
  };

  return <dialog ref={ref} className={explore.sheet} aria-labelledby={titleId} data-showcase-confirm-sheet={done ? "done" : "ask"}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={explore.sheetInner}>
      <span className={explore.handle} aria-hidden="true" />
      <div className={explore.sheetHead}>
        <span className={explore.sheetIcon} aria-hidden="true">{business.emoji}</span>
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className={explore.sheetTitle}>{done ? SHOWCASE_CONFIRM_TEXT.done(won(amount), verb) : SHOWCASE_CONFIRM_TEXT.title(verb)}</h2>
      </div>
      <div className={explore.sheetBody}>
        {done ? <>
          <p className={styles.small} data-showcase-confirm-note="">{payback === "reward" ? SHOWCASE_REWARD_NOTICE : SHOWCASE_INVEST_NOTICE}</p>
          <p className={styles.noteHead}>{SHOWCASE_CONFIRM_TEXT.changed}</p>
          <dl className={styles.noteRows} data-showcase-confirm-changed="">
            <div><dt>모은 돈</dt><dd>{manwon(campaign.raised)} → {manwon(campaign.raised + amount)}</dd></div>
            <div><dt>참여</dt><dd>{campaign.backers.toLocaleString("ko-KR")}명 → {(campaign.backers + 1).toLocaleString("ko-KR")}명</dd></div>
            <div data-showcase-note-sum=""><dt>내 모의 {verb}</dt><dd>{won(amount)}</dd></div>
          </dl>
          <p className={styles.small} data-showcase-confirm-where="">{SHOWCASE_CONFIRM_TEXT.where}</p>
        </> : <>
          <p className={styles.confirmAmount} data-showcase-confirm-amount=""><b>{won(amount)}</b><span>{business.name} · {SHOWCASE_CAMPAIGN_KIND_LABEL[campaign.kind]} · 예시</span></p>
          <p className={styles.noteHead}>{SHOWCASE_CONFIRM_TEXT.back}</p>
          {campaign.kind === "reward"
            ? <p className={styles.text} data-showcase-confirm-back="reward">{reward ? <><b>{reward.title}</b> · {reward.note}<br /></> : null}돈이 아니라 물건 · 이용권으로 받아요 · {deliver} 무렵 보내요</p>
            : returns ? <>
              <ul className={styles.cases} data-showcase-confirm-back="cases">{returns.cases.map((item) => <li key={item.id}><span>{item.label}</span><b>{won(item.back)}</b></li>)}</ul>
              <p className={styles.small}>{returns.kind === "revenue" ? `${returns.months}개월 동안 돌려받는 예상 금액이에요(세전 · 가정)` : `1년 배당 예상이에요(세후 · 가정) · 넣은 돈은 주식으로 남아요`}</p>
            </> : <p className={styles.text} data-showcase-confirm-back="none">아직 이익이 나기 전이라 예상 수익은 적지 않아요</p>}
          <p className={styles.noteHead}>{SHOWCASE_CONFIRM_TEXT.risks}</p>
          <ul className={styles.bullets} data-showcase-confirm-risks="">
            {payback === "share" ? <li><b>{SHOWCASE_LOSS_LINE}</b></li> : null}
            {SHOWCASE_RISKS[payback].map((line) => <li key={line}>{line}</li>)}
            <li>마감 때 목표의 {CROWDFUND_FAIL_RATIO * 100}%가 안 모이면 취소되고 모두 돌려받아요</li>
          </ul>
          <p className={styles.loss} data-showcase-confirm-notice="">{payback === "reward" ? SHOWCASE_REWARD_NOTICE : SHOWCASE_INVEST_NOTICE}</p>
          {error ? <p className={styles.status} role="alert" data-showcase-confirm-error="">{error}</p> : null}
        </>}
      </div>
      <div className={`${explore.sheetFoot} ${styles.confirmFoot}`}>
        {done ? <>
          <button type="button" className={`${explore.chip} ${styles.confirmSoft}`} onClick={onClose} data-showcase-confirm-close="">{SHOWCASE_CONFIRM_TEXT.close}</button>
          <Link href={`/plan/explore${EXPLORE_MINE_HASH}`} className={explore.sheetStart} data-showcase-confirm-mine="">{SHOWCASE_CONFIRM_TEXT.toMine}</Link>
        </> : <>
          <button type="button" className={`${explore.chip} ${styles.confirmSoft}`} onClick={onClose} data-showcase-confirm="cancel">{SHOWCASE_CONFIRM_TEXT.cancel}</button>
          <button type="button" className={`${explore.sheetStart} ${styles.press}`} onClick={confirm} disabled={busy} data-showcase-confirm="ok">{SHOWCASE_CONFIRM_TEXT.ok}</button>
        </>}
      </div>
    </div>
  </dialog>;
}
