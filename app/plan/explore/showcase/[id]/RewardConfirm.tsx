"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import {
  SHOWCASE_CONFIRM_TEXT, SHOWCASE_EXAMPLE_NOTICE, SHOWCASE_REWARD_TEXT, SHOWCASE_RISKS,
  showcaseDeliverLabel, showcaseRewardFor, type ShowcaseBusiness, type ShowcaseCampaign,
} from "../../../../../lib/explore/showcase-data";
import { EXPLORE_MINE_HASH } from "../../../../../lib/explore/tasks";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";
import { manwon, won } from "./RewardPanel";

/*
 * 예시 참여 확인 시트(보상형 하나) — 아래 [○원 예시로 참여하기]를 누르면 바로 넣지 않고 이 시트가 먼저 뜬다(2026-12-08 눌러 보기: 한 번 누르면 바로 들어갔다).
 *   묻는 쪽   금액 · 어느 사업 / 받는 것(고른 보상 · 보내는 달) / 알아 둘 것(위험 + 목표 미달이면 모두 취소) / '예시 모집이에요 · 실제 결제는 되지 않아요' / [취소] [확인]
 *   한 뒤     무엇이 바뀌었는지(모은 돈 · 참여 · 내 예시 참여) · 어디서 다시 보는지('내 참여 · 저장' — 주소 #showcase/mine) / [내 참여 보기] [닫기]
 * 실제 돈 · 계좌 · 본인확인 칸은 없다(보상은 상세에서 단추로만 골랐다). 반응은 이 기기에만(저장소 react). 글은 모두 lib 표에서.
 * 틀은 찾아보기 시트 그대로(위 모서리 32 · 손잡이 · 막 · 제목 21 · 아래 검정 알약 48 — 안쪽만 스크롤, 단추 줄은 아래에 붙음)
 */
const T = SHOWCASE_CONFIRM_TEXT;

export function RewardConfirm({ business, campaign, amount, onConfirm, onClose }: {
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
  const reward = showcaseRewardFor(campaign, amount);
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
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className={explore.sheetTitle}>{done ? T.done(won(amount)) : T.title}</h2>
      </div>
      <div className={explore.sheetBody}>
        {done ? <>
          <p className={styles.small} data-showcase-confirm-note="">{SHOWCASE_EXAMPLE_NOTICE}</p>
          <p className={styles.noteHead}>{T.changed}</p>
          <dl className={styles.noteRows} data-showcase-confirm-changed="">
            <div><dt>{T.raised}</dt><dd>{manwon(campaign.raised)} → {manwon(campaign.raised + amount)}</dd></div>
            <div><dt>{T.backers}</dt><dd>{SHOWCASE_REWARD_TEXT.people(campaign.backers.toLocaleString("ko-KR"))} → {SHOWCASE_REWARD_TEXT.people((campaign.backers + 1).toLocaleString("ko-KR"))}</dd></div>
            <div data-showcase-note-sum=""><dt>{T.mine}</dt><dd>{won(amount)}</dd></div>
          </dl>
          <p className={styles.small} data-showcase-confirm-where="">{T.where}</p>
        </> : <>
          <p className={styles.confirmAmount} data-showcase-confirm-amount=""><b>{won(amount)}</b><span>{business.name} · {T.example}</span></p>
          <p className={styles.noteHead}>{T.back}</p>
          <p className={styles.text} data-showcase-confirm-back="reward">{reward ? <><b>{reward.title}</b> · {reward.note}<br /></> : null}{SHOWCASE_REWARD_TEXT.deliver(showcaseDeliverLabel(campaign.deliverBy))}</p>
          <p className={styles.noteHead}>{T.risks}</p>
          <ul className={styles.bullets} data-showcase-confirm-risks="">
            {SHOWCASE_RISKS.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className={styles.loss} data-showcase-confirm-notice="">{SHOWCASE_EXAMPLE_NOTICE}</p>
          {error ? <p className={styles.status} role="alert" data-showcase-confirm-error="">{error}</p> : null}
        </>}
      </div>
      <div className={`${explore.sheetFoot} ${styles.confirmFoot}`}>
        {done ? <>
          <button type="button" className={`${explore.chip} ${styles.confirmSoft}`} onClick={onClose} data-showcase-confirm-close="">{T.close}</button>
          <Link href={`/plan/explore${EXPLORE_MINE_HASH}`} className={explore.sheetStart} data-showcase-confirm-mine="">{T.toMine}</Link>
        </> : <>
          <button type="button" className={`${explore.chip} ${styles.confirmSoft}`} onClick={onClose} data-showcase-confirm="cancel">{T.cancel}</button>
          <button type="button" className={`${explore.sheetStart} ${styles.press}`} onClick={confirm} disabled={busy} data-showcase-confirm="ok">{T.ok}</button>
        </>}
      </div>
    </div>
  </dialog>;
}
