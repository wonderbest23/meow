"use client";

import Link from "next/link";
import { useState } from "react";
import { PLEDGE_STATUS_LABEL, won } from "../../../../lib/funding/domain";
import type { ChargeMode } from "../../../../lib/funding/config";
import type { myPledges } from "../../../../lib/funding/service";
import { SubScreen } from "../../my/SubScreen";
import { cardLabel, FUNDING_COPY, shipLabel } from "../../../../lib/funding/copy";
import styles from "../funding.module.css";

type Row = Awaited<ReturnType<typeof myPledges>>[number];

const T = FUNDING_COPY.mine;

/* 내 참여 — 목록 · 상태 · [취소](마감 전, 두 번 눌러 확인) */
export default function MyPledges({ initial, result, mode }: { initial: Row[]; result: "ok" | "fail" | null; mode: ChargeMode }) {
  const [rows, setRows] = useState(initial);
  const [asking, setAsking] = useState<string | null>(null);
  const [status, setStatus] = useState<string>(result === "ok" ? T.result.ok[mode] : result === "fail" ? T.result.fail : "");

  async function cancel(id: string) {
    setStatus("");
    const response = await fetch(`/api/funding/pledges/${encodeURIComponent(id)}/cancel`, { method: "POST" });
    const data = await response.json().catch(() => ({}));
    setAsking(null);
    if (data.error === "CANCEL_PENDING") setRows(rows.map((item) => (item.id === id ? { ...item, status: "cancel_pending" } : item)));
    if (!response.ok) { setStatus(typeof data.message === "string" ? data.message : T.cancelFailed); return; }
    const row = rows.find((item) => item.id === id);
    setRows(rows.map((item) => (item.id === id ? { ...item, status: "canceled", cancelable: false } : item)));
    setStatus(T.canceled[row?.mode ?? mode]);
  }

  return <SubScreen id="funding-mine" title={FUNDING_COPY.mineTitle} tone="gray">
    <div className={styles.screen} data-funding-screen="mine">
      <p className={styles.status} role="status" data-funding-result={result ?? ""}>{status}</p>
      <section className={styles.layer}>
        {rows.length ? <ul className={styles.list}>{rows.map((row) => <li key={row.id} data-funding-pledge={row.id} data-funding-pledge-status={row.status}>
          <span className={styles.rowTop}><Link href={`/plan/funding/${encodeURIComponent(row.campaignId)}`}>{row.title}</Link><b>{won(row.amount)}</b></span>
          <p className={styles.small}>{row.rewardName} × {row.quantity} · {shipLabel(row.shipMonth)}</p>
          <p className={styles.meta}>{PLEDGE_STATUS_LABEL[row.status]}{row.cardLabel ? ` · ${cardLabel(row.cardLabel)}` : ""} · {FUNDING_COPY.campaign.deadline(row.deadline)}</p>
          {row.status === "cancel_pending" ? <p className={styles.small} data-funding-cancel-pending="">{T.pendingNote}</p> : null}
          {row.cancelable ? <div className={styles.actions}>{asking === row.id
            ? <><button type="button" className={styles.chip} data-tone="danger" onClick={() => cancel(row.id)} data-funding-cancel-confirm="">{T.cancelConfirm}</button><button type="button" className={styles.chip} onClick={() => setAsking(null)}>{T.keep}</button></>
            : <button type="button" className={styles.chip} onClick={() => setAsking(row.id)} data-funding-cancel="">{T.cancel}</button>}</div> : null}
        </li>)}</ul> : <div className={styles.empty}><p>{T.empty}</p></div>}
      </section>
    </div>
  </SubScreen>;
}
