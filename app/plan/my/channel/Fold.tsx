"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import styles from "./channel.module.css";

/*
 * 접는 한 줄 — 늘 볼 필요가 없는 것(준비 중인 받는 곳 · 올라갈 글 미리 보기 · 날짜 정해 예약)을 한 줄로 접어 둔다.
 * 접힌 동안은 안의 것을 그리지 않는다. 한 줄에 이름(label)과 지금 값(line)이 같이 보여, 펼치지 않아도 무엇이 들었는지 안다
 * (2026-12-19 사장님 "저런 형태로 운영된 페이지가 있으면 안 돼, 너무 어렵잖아" — 규칙 시험 scripts/rule-channel-places.test.ts 8).
 */
export function Fold({ name, label, line, open, onToggle, children }: { name: string; label: string; line?: string; open: boolean; onToggle(): void; children: ReactNode }) {
  return <section className={styles.fold} data-channel-fold={name} data-open={open}>
    <button type="button" className={styles.foldHead} aria-expanded={open} onClick={onToggle}>
      <span className={styles.foldText}><b>{label}</b>{line ? <span>{line}</span> : null}</span>
      <ChevronDown className={styles.foldChev} data-open={open} size={18} aria-hidden="true" />
    </button>
    {open ? children : null}
  </section>;
}
