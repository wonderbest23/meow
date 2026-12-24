"use client";

import { useEffect, useId, useRef } from "react";
import { useT } from "../../../lib/i18n/client";
import { HUB_TEXT as TEXT } from "../../../lib/startup-hub/text";
import StartupMatchProfile from "./StartupMatchProfile";
import type { TasteBox } from "./use-taste";
import explore from "./explore.module.css";

/*
 * 내게 맞추기 — 세 화면(맡길 일 · 사업 구경 · 창업 정보)이 같이 쓰는 조건 하나. 고르는 순간 바로 순서가 바뀐다(저장 단추 없음).
 * 이 기기에만 남고 서버로 가지 않는다. [지우기]는 고른 것과 본 것(배운 순서)을 함께 지운다.
 */
export default function FitSheet({ taste, onClose }: { taste: TasteBox; onClose(): void }) {
  const t = useT();
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    titleRef.current?.focus({ preventScroll: true });
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  return <dialog ref={ref} className={explore.sheet} aria-labelledby={titleId} data-explore-fit=""
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={explore.sheetInner}>
      <span className={explore.handle} aria-hidden="true" />
      <h2 id={titleId} ref={titleRef} tabIndex={-1} className={`${explore.sheetTitle} ${explore.fitTitle}`}>{TEXT.fitTitle}</h2>
      <div className={explore.sheetBody}>
        <p className={explore.sheetLine}>{TEXT.fitLine}</p>
        <StartupMatchProfile profile={taste.profile} onChange={taste.setProfile} onClear={taste.clear} onClose={onClose} t={t} />
      </div>
    </div>
  </dialog>;
}
