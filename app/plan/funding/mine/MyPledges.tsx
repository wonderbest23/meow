"use client";

import Link from "next/link";
import { useState } from "react";
import { PLEDGE_STATUS_LABEL, won } from "../../../../lib/funding/domain";
import type { myPledges } from "../../../../lib/funding/service";
import { SubScreen } from "../../my/SubScreen";
import { cardLabel, FUNDING_COPY, shipLabel } from "../../../../lib/funding/copy";
import styles from "../funding.module.css";

type Row = Awaited<ReturnType<typeof myPledges>>[number];

const T = FUNDING_COPY.mine;

/* 내 참여 — 목록 · 상태 · [취소](마감 전, 두 번 눌러 확인) */
export default function MyPledges({ initial, result }: { initial: Row[]; result: "ok" | "fail" | null }) {
  const [rows, setRows] = useState(initial);
  const [asking, setAsking] = useState<string | null>(null);
  const [status, setStatus] = useState<string>(result ? T.result[result] : "");

  async function cancel(id: string) {
    setStatus("");
    const response = await fetch(`/api/funding/pledges/${encodeURIComponent(id)}/cancel`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    setAsking(null);
    if (!response.ok) { setStatus(typeof data.message === "string" ? data.message : T.cancelFailed); return; }
    setRows(rows.map((row) => (row.id === id ? { ...row, status: "canceled", cancelable: false } : row)));
    setStatus(T.canceled);
  }

  return <SubScreen id="funding-mine" title={FUNDING_COPY.mineTitle} tone="gray">
    <div className={styles.screen} data-funding-screen="mine">
      <p className={styles.status} role="status" data-funding-result={result ?? ""}>{status}</p>
      <section className={styles.layer}>
        {rows.length ? <ul className={styles.list}>{rows.map((row) => <li key={row.id} data-funding-pledge={row.id} data-funding-pledge-status={row.status}>
          <span className={styles.rowTop}><Link href={`/plan/funding/${encodeURIComponent(row.campaignId)}`}>{row.title}</Link><b>{won(row.amount)}</b></span>
          <p className={styles.small}>{row.rewardName} × {row.quantity} · {shipLabel(row.shipMonth)}</p>
          <p className={styles.meta}>{PLEDGE_STATUS_LABEL[row.status]}{row.cardLabel ? ` · ${cardLabel(row.cardLabel)}` : ""} · {FUNDING_COPY.campaign.deadline(row.deadline)}</p>
          {row.cancelable ? <div className={styles.actions}>{asking === row.id
            ? <><button type="button" className={styles.chip} data-tone="danger" onClick={() => cancel(row.id)} data-funding-cancel-confirm="">{T.cancelConfirm}</button><button type="button" className={styles.chip} onClick={() => setAsking(null)}>{T.keep}</button></>
            : <button type="button" className={styles.chip} onClick={() => setAsking(row.id)} data-funding-cancel="">{T.cancel}</button>}</div> : null}
        </li>)}</ul> : <div className={styles.empty}><p>{T.empty}</p></div>}
      </section>
    </div>
  </SubScreen>;
}
