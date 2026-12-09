"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FUNDING_COPY } from "../../../../lib/funding/copy";
import styles from "../funding.module.css";

const T = FUNDING_COPY.manage;

/* 창업자 '보냈어요' — 달성한 모집에서 한 번. 이 날부터 청약철회 기간이 지나면 오늘창업이 2차 지급을 보낸다 */
export default function ShipButton({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  async function ship() {
    if (busy) return;
    setBusy(true); setStatus("");
    const response = await fetch(`/api/funding/campaigns/${encodeURIComponent(id)}/shipped`, { method: "POST" }).catch(() => null);
    const data = response ? await response.json().catch(() => ({})) : {};
    setBusy(false);
    if (!response?.ok) { setStatus(typeof data.message === "string" ? data.message : T.shipFailed); return; }
    router.refresh();
  }
  return <div className={styles.actions}>
    <button type="button" className={styles.chip} disabled={busy} onClick={ship} data-funding-ship="">{T.ship}</button>
    {status ? <p className={styles.problem} role="status">{status}</p> : null}
  </div>;
}
