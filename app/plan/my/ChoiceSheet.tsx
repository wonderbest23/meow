"use client";

import { useEffect, type ReactNode } from "react";
import { Check, X } from "lucide-react";
import styles from "./settings-detail.module.css";
import { useBackLayer } from "../../../lib/client/back-stack";

/*
 * 고르는 시트 — 대입: 참고 앱 phoneCarrierPicker(kind=card · 내용 높이만큼 · 줄 누르면 결과 들고 닫힘, 명세 23 B) + card_header_bar + phone_region_row(52 · 고른 줄 체크 14).
 * 뒤를 누르거나 ✕ · Esc 면 닫힌다.
 */
export function ChoiceSheet<T extends string>({ title, line, options, value, onPick, onClose, footer }: { title: string; line?: string; options: ReadonlyArray<{ id: T; label: string; line?: string }>; value: T | null; onPick(id: T): void; onClose(): void; footer?: ReactNode }) {
  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts)
  useBackLayer(true, onClose);
  useEffect(() => { const key = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key); }, [onClose]);
  return <>
    <div className={styles.scrim} onClick={onClose} aria-hidden="true" data-sheet-scrim="" />
    <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={title} data-choice-sheet="">
      <div className={styles.sheetHead}><h2>{title}</h2><button type="button" className={styles.close} onClick={onClose} aria-label="닫기"><X size={24} aria-hidden="true" /></button></div>
      {line ? <p className={styles.sheetMono}>{line}</p> : null}
      <div role="radiogroup" aria-label={title}>
        {options.map((option) => <button key={option.id} type="button" role="radio" aria-checked={option.id === value} className={styles.sheetRow} onClick={() => onPick(option.id)} data-choice={option.id}>
          {option.line ? <span className={styles.two}><b>{option.label}</b><span>{option.line}</span></span> : <span className={styles.label}>{option.label}</span>}
          {option.id === value ? <Check className={styles.check} aria-hidden="true" /> : null}
        </button>)}
      </div>
      {footer}
    </div>
  </>;
}
