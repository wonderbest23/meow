"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { TalkSheet } from "../../../../components/talk-sheet";
import { phoneFrameHost } from "../../../../lib/client/phone-frame";
import type { ChargeMode } from "../../../../lib/funding/config";
import { CAMPAIGN_STATUS_LABEL, PLEDGE_AGREEMENTS, SELLER_FIELDS, won, type PledgeAgreement } from "../../../../lib/funding/domain";
import type { CampaignView } from "../../../../lib/funding/service";
import { loadNicepaySdk } from "../../../../lib/payments/nicepay-sdk";
import { SubScreen } from "../../my/SubScreen";
import { bizNoLabel, daysLabel, FUNDING_COPY, shipLabel } from "../../../../lib/funding/copy";
import styles from "../funding.module.css";

const T = FUNDING_COPY.campaign;

/*
 * 모집 화면 + 참여 확인 시트. 금액 · 주문 번호는 서버가 정한다(/api/funding/pledges) — 여기서는 나이스페이 창만 연다.
 * 결제 예약 모드면 빌링 창(amount 0 · isBill Y — 카드만 등록), 바로 결제 모드면 일반 결제창.
 */
export default function CampaignScreen({ view, mode }: { view: CampaignView; mode: ChargeMode }) {
  const router = useRouter();
  const { campaign } = view;
  const [open, setOpen] = useState(false);
  const [rewardId, setRewardId] = useState(view.rewards.find((reward) => reward.left > 0)?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [agreed, setAgreed] = useState<Record<PledgeAgreement, boolean>>({ broker: false, charge: false, cancel: false });
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const reward = view.rewards.find((item) => item.id === rewardId) ?? null;
  const percent = campaign.goalAmount > 0 ? Math.min(100, Math.floor((view.total / campaign.goalAmount) * 100)) : 0;
  const open4pledge = campaign.status === "public" && view.daysLeft >= 0 && !view.mine;
  const maxQuantity = reward ? Math.max(1, Math.min(10, reward.left)) : 1;
  const ready = Boolean(reward && reward.left >= quantity && PLEDGE_AGREEMENTS.every((key) => agreed[key]));

  async function register() {
    if (!reward || busy) return;
    setBusy(true); setStatus("");
    try {
      const response = await fetch("/api/funding/pledges", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ campaignId: campaign.id, rewardId: reward.id, quantity, agreements: agreed }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { setStatus(typeof data.message === "string" ? data.message : T.failed); setBusy(false); return; }
      if (data.done) { router.push("/plan/funding/mine?result=ok"); return; }
      await loadNicepaySdk(data.sdkUrl);
      const host = phoneFrameHost();
      if (!host.AUTHNICE) throw new Error("SDK_LOAD_FAILED");
      host.AUTHNICE.requestPay({
        clientId: data.clientId, method: "card", orderId: data.orderId, amount: data.amount, goodsName: data.goodsName, returnUrl: data.returnUrl,
        ...(data.isBill ? { isBill: "Y" } : {}),
        fnError: () => { setStatus(T.cardStopped); setBusy(false); },
      });
    } catch { setStatus(T.windowFailed); setBusy(false); }
  }

  return <SubScreen id="funding" title={FUNDING_COPY.campaignTitle} tone="gray" back={{ href: "/plan/explore", label: T.back }}>
    <div className={styles.screen} data-funding-screen="campaign">
      <section className={styles.layer} data-funding-layer="hero">
        <span className={styles.tag} data-funding-status={campaign.status}>{CAMPAIGN_STATUS_LABEL[campaign.status]}</span>
        <h1 className={styles.title}>{campaign.title}</h1>
        <p className={styles.figure}><b data-funding-total="">{won(view.total)}</b><span>{T.goal(won(campaign.goalAmount), percent)}</span></p>
        <div className={styles.bar} aria-hidden="true"><span style={{ width: `${percent}%` }} /></div>
        <p className={styles.meta}>{[T.backers(view.backers), campaign.status === "public" ? daysLabel(view.daysLeft) : T.closed, T.deadline(campaign.deadline)].join(" · ")}</p>
      </section>

      <section className={styles.notice} data-funding-notice="" role="note">
        <p className={styles.strong} data-funding-broker="">{FUNDING_COPY.broker(campaign.seller.tradeName)}</p>
        <p className={styles.small} data-funding-no-charge="">{FUNDING_COPY.noCharge(mode)}</p>
      </section>

      <section className={styles.layer} data-funding-layer="about">
        <h2>{T.about}</h2>
        <p className={styles.text}>{campaign.summary}</p>
      </section>

      <section className={styles.layer} data-funding-layer="rewards">
        <h2>{T.rewards}</h2>
        <div className={styles.rewards}>{view.rewards.map((item) => <div key={item.id} className={styles.reward} data-funding-reward={item.id}>
          <span className={styles.rewardTop}><span>{item.name}</span><b>{won(item.price)}</b></span>
          <small>{shipLabel(item.shipMonth)} · {T.left(item.left)}</small>
          <small>{T.delay(item.delayPromise)}</small>
        </div>)}</div>
      </section>

      <section className={styles.layer} data-funding-layer="seller">
        <h2>{T.seller}</h2>
        <dl className={styles.rows}>{SELLER_FIELDS.map(({ key, label }) => <div key={key}><dt>{label}</dt><dd>{key === "bizNo" ? bizNoLabel(campaign.seller.bizNo) : campaign.seller[key]}</dd></div>)}</dl>
        {campaign.withdrawalNote ? <p className={styles.small} data-funding-withdrawal="">{T.withdrawal(campaign.withdrawalNote)}</p> : null}
      </section>

      <div className={styles.dock}>
        <button type="button" className={styles.press} disabled={!open4pledge || !view.rewards.some((item) => item.left > 0)} onClick={() => setOpen(true)} data-funding-pledge-open="">{view.mine ? T.mine : open4pledge ? FUNDING_COPY.pledge : T.unavailable}</button>
      </div>
    </div>

    <TalkSheet name="funding-pledge" title={T.sheetTitle} open={open} onClose={() => { if (!busy) setOpen(false); }}>
      <div className={styles.sheetBody}>
        <div className={styles.rewards}>{view.rewards.map((item) => <button key={item.id} type="button" className={styles.reward} aria-pressed={item.id === rewardId} disabled={item.left < 1} onClick={() => { setRewardId(item.id); setQuantity(1); }} data-funding-pick={item.id}>
          <span className={styles.rewardTop}><span>{item.name}</span><b>{won(item.price)}</b></span>
          <small>{shipLabel(item.shipMonth)}</small>
        </button>)}</div>
        <div className={styles.stepper}>
          <button type="button" className={styles.round} aria-label={T.minus} disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}>−</button>
          <output aria-live="polite" data-funding-quantity="">{T.quantity(quantity, reward ? won(reward.price * quantity) : "")}</output>
          <button type="button" className={styles.round} aria-label={T.plus} disabled={quantity >= maxQuantity} onClick={() => setQuantity(quantity + 1)}>+</button>
        </div>
        <p className={styles.strong} data-funding-when="">{FUNDING_COPY.whenCharged(mode, campaign.deadline)}</p>
        <ul className={styles.bullets}>{FUNDING_COPY.rules.map((line) => <li key={line}>{line}</li>)}</ul>
        {PLEDGE_AGREEMENTS.map((key) => <label key={key} className={styles.agree}>
          <input type="checkbox" checked={agreed[key]} onChange={(event) => setAgreed({ ...agreed, [key]: event.target.checked })} data-funding-agree={key} />
          <span>{FUNDING_COPY.agree[key]}</span>
        </label>)}
        <p className={styles.problem} role="status">{status}</p>
      </div>
      <div className={styles.sheetActions}>
        <button type="button" className={styles.press} disabled={!ready || busy} onClick={register} data-funding-register="">{busy ? T.opening : FUNDING_COPY.register(mode)}</button>
      </div>
    </TalkSheet>
  </SubScreen>;
}
