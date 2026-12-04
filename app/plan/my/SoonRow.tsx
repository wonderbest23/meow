"use client";

import { useId, useState } from "react";
import { StatusBadge } from "../../../components/status-badge";
import { SOON_LABEL } from "../../../lib/prefs/settings-menu";
import styles from "./my.module.css";

/*
 * 아직 없는 설정 줄 — 늘 '준비 중' 표시가 붙어 있고, 누르면 그 아래에 '준비 중이에요 + 지금은 어디서 할 수 있는지' 한 줄이 열린다.
 * 눌러도 아무 일이 없는 죽은 줄을 만들지 않는다(scripts/settings-menu.test.ts · scripts/ui-rules.mjs).
 */
export function SoonRow({ id, label, line, now }: { id: string; label: string; line: string; now: string }) {
  const [open, setOpen] = useState(false);
  const noteId = useId();
  return <div className={styles.soon}>
    <button type="button" className={styles.row} aria-expanded={open} aria-controls={noteId} onClick={() => setOpen((value) => !value)} data-my-soon={id}>
      <span className={styles.rowText}><b>{label}</b><span>{line}</span></span>
      <StatusBadge tone="neutral">{SOON_LABEL}</StatusBadge>
    </button>
    <p id={noteId} className={styles.soonNote} role="status" data-my-soon-note={id}>{open ? `${SOON_LABEL}이에요. ${now}` : ""}</p>
  </div>;
}
