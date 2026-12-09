import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { CAMPAIGN_STATUS_LABEL, won } from "../../../../lib/funding/domain";
import { myCampaigns } from "../../../../lib/funding/service";
import { fundingDeps, fundingIdentity } from "../../../../lib/funding/server";
import { SubScreen } from "../../my/SubScreen";
import { daysLabel, FUNDING_COPY } from "../../../../lib/funding/copy";
import styles from "../funding.module.css";
import ShipButton from "./ShipButton";
import { kstDate } from "../../../../lib/funding/config";

export const metadata: Metadata = { title: FUNDING_COPY.meta.manage };
const T = FUNDING_COPY.manage;
export const dynamic = "force-dynamic";

/* 창업자 현황 — 내 모집 · 모인 금액 · 참여 수 · 고칠 곳. 스위치가 꺼졌거나 표가 없으면 화면 없음(404) */
export default async function FundingManagePage() {
  const deps = await fundingDeps();
  if (!deps) notFound();
  const identity = await fundingIdentity();
  if (!identity) return <TalkSideLogin title={FUNDING_COPY.manageTitle} next="/plan/funding/manage" />;
  const rows = await myCampaigns(deps, identity.ownerHash);
  return <SubScreen id="funding-manage" title={FUNDING_COPY.manageTitle} tone="gray">
    <div className={styles.screen} data-funding-screen="manage">
      <section className={styles.layer}>
        {rows.length ? <ul className={styles.list}>{rows.map((row) => <li key={row.id} data-funding-campaign={row.id} data-funding-campaign-status={row.status}>
          <span className={styles.rowTop}><Link href={row.status === "draft" || row.status === "review" ? `/plan/funding/new?id=${encodeURIComponent(row.id)}` : `/plan/funding/${encodeURIComponent(row.id)}`}>{row.title || T.untitled}</Link><b>{CAMPAIGN_STATUS_LABEL[row.status]}</b></span>
          <p className={styles.small}>{T.progress(won(row.total), won(row.goalAmount), row.pledges)}{row.status === "public" ? ` · ${daysLabel(row.daysLeft)}` : ""}{row.failed ? T.chargeFailed(row.failed) : ""}</p>
          {row.status === "draft" && row.problems.length ? <p className={styles.problem}>{T.fixCount(row.problems.length)}</p> : null}
          {row.reviewNote && row.status === "draft" ? <p className={styles.problem}>{T.reviewNote(row.reviewNote)}</p> : null}
          {row.status === "review" ? <p className={styles.meta}>{T.reviewing}</p> : null}
          {row.payouts.map((payout) => <p key={payout.stage} className={styles.meta} data-funding-payout={payout.stage}>{T.payout(payout.stage, won(payout.amount), payout.transferredOn)}</p>)}
          {row.shippedAt ? <p className={styles.meta} data-funding-shipped="">{T.shipped(kstDate(new Date(row.shippedAt)))}</p> : null}
          {row.canShip ? <ShipButton id={row.id} /> : null}
        </li>)}</ul> : <div className={styles.empty}><p>{T.empty}</p></div>}
      </section>
      <div className={styles.dock}><Link className={styles.press} href="/plan/funding/new" data-funding-new="">{T.create}</Link></div>
    </div>
  </SubScreen>;
}
