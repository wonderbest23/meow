"use client";

import { useId, useState } from "react";
import { StatusBadge } from "../../../components/status-badge";
import { SOON_LABEL, type MenuIcon as MenuIconName } from "../../../lib/prefs/settings-menu";
import { MenuIcon } from "./MenuIcon";
import styles from "./my.module.css";

/*
 * 아직 없는 설정 줄 — 다른 줄과 같은 모양(아이콘 + 이름)에 › 대신 '준비 중' 표시. 누르면 그 아래에 '준비 중이에요 + 지금은 어디서 할 수 있는지' 한 줄이 열린다.
 * 눌러도 아무 일이 없는 죽은 줄을 만들지 않는다(scripts/settings-menu.test.ts · scripts/ui-rules.mjs).
 */
export function SoonRow({ id, label, icon, now, badge = SOON_LABEL, line = `${SOON_LABEL}이에요. ${now}` }: { id: string; label: string; icon: MenuIconName; now: string; /** 화면 언어의 '준비 중'(lib/i18n — 한국어는 SOON_LABEL 그대로) */ badge?: string; /** 누르면 열리는 한 줄(한국어 '준비 중이에요. 지금은 …') */ line?: string }) {
  const [open, setOpen] = useState(false);
  const noteId = useId();
  return <div className={styles.soon}>
    <button type="button" className={styles.row} aria-expanded={open} aria-controls={noteId} onClick={() => setOpen((value) => !value)} data-my-soon={id}>
      <MenuIcon name={icon} className={styles.rowIcon} />
      <span className={styles.rowLabel} data-my-row-label="">{label}</span>
      <StatusBadge tone="neutral">{badge}</StatusBadge>
    </button>
    <p id={noteId} className={styles.soonNote} role="status" data-my-soon-note={id}>{open ? line : ""}</p>
  </div>;
}
