"use client";

import { useEffect, useId, useRef } from "react";
import { showcaseCategoryLabel, type ShowcaseBusiness } from "../../../../../lib/explore/showcase-data";
import explore from "../../explore.module.css";
import styles from "../../showcase.module.css";

/*
 * 하는 사람 프로필 시트 — 상세의 '하는 사람' 줄을 누르면 아래에서 올라온다. 틀은 둘러보기 상세 시트 그대로(위 모서리 32 · 손잡이 · 막 · 제목 21 · 아래 검정 알약 48).
 * 얼굴은 사진이 아니라 이름 첫 글자 원(사람 탭 얼굴 40). 이름은 가명이고, 이력 · 사업 수 모두 지어낸 예시다.
 * 브라우저의 dialog(showModal) — 초점이 시트 안에서 돌고 Esc · 바깥 누르기 · [닫기]로 닫힌다.
 */
export function OwnerSheet({ business, stageLine, onClose }: { business: ShowcaseBusiness; stageLine: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  return <dialog ref={ref} className={explore.sheet} aria-labelledby={titleId} data-showcase-owner-sheet=""
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={explore.sheetInner}>
      <span className={explore.handle} aria-hidden="true" />
      <div className={explore.sheetHead}>
        <span className={styles.face} aria-hidden="true">{business.owner.slice(0, 1)}</span>
        <h2 id={titleId} className={explore.sheetTitle}>{business.owner}</h2>
      </div>
      <p className={explore.sheetLine}>가명이에요 · 예시로 만든 사람이에요</p>
      <dl className={`${styles.rows} ${styles.sheetRows}`}>
        <div><dt>이력</dt><dd>{business.ownerProfile.career}</dd></div>
        <div><dt>지금까지 한 사업</dt><dd>{business.ownerProfile.ventures}개</dd></div>
        <div><dt>지금 하는 사업</dt><dd>{business.name} · {showcaseCategoryLabel(business.category)}</dd></div>
        <div><dt>지금 단계</dt><dd>{stageLine}</dd></div>
        <div><dt>지역</dt><dd>{business.region}</dd></div>
      </dl>
      <div className={explore.sheetFoot}>
        <button type="button" className={`${explore.sheetStart} ${styles.press}`} onClick={onClose} data-showcase-owner-close="">닫기</button>
      </div>
    </div>
  </dialog>;
}
