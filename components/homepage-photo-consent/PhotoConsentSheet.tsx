"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { HOMEPAGE_PHOTO_POLICY_HREF, HOMEPAGE_PHOTO_TRANSFER } from "../../lib/platform-legal/domain";
import { useT } from "../../lib/i18n/client";
import { DocLink } from "../doc-sheet";
import styles from "../ai-consent/ai-consent.module.css";
import own from "./photo-consent.module.css";
import theme from "../workspace-theme.module.css";

/*
 * 홈페이지 AI 사진 — 구글로 보내기 전에 받는 동의 시트(2026-12-17 사장님 결정: 손님이 홈페이지에서 AI 사진을 처음 만들 때만 묻는다).
 * 틀 · 제목 · 이름–값 네 줄 · 단추 줄은 AI 국외 이전 동의 시트 것(components/ai-consent/ai-consent.module.css).
 * 안쪽 차례(2026-12-17 사장님 "약관처럼 글만 길다" → 바나나 시안 A): 사진 예시 셋 → 핵심 한 줄(어디로 무엇을 보내는지, 접지 않는다) → 자세히 보기(네 줄 · 처리방침) — photo-consent.module.css
 * 네 줄의 값(받는 곳 · 보내는 것 · 쓰는 곳 · 보관)은 처리방침과 같은 자료(lib/platform-legal/domain.ts HOMEPAGE_PHOTO_TRANSFER)에서 온다 — 여기서 문구를 짓지 않는다.
 * 그 밖의 화면 글은 문구 표(homepage.photoConsent.*). 열려 있을 때만 그리고, AI 동의 시트처럼 화면 틀 밖(body 바로 아래)에 붙는다.
 *   열면   첫 초점은 제목(아래 링크 · 단추로 가면 사파리가 그쪽으로 내려 연다) · Tab 은 시트 안에서만(dialog 모달)
 *   닫으면 연 단추로 초점을 돌려준다 · Esc 는 닫기만(거절을 적지 않는다 — 거절은 [괜찮아요]를 눌렀을 때만)
 * 규칙 시험: scripts/homepage-photo-consent.test.ts ⑤
 */
export function PhotoConsentSheet({ open, saving, failed, onAgree, onDecline, onClose }: { open: boolean; saving: boolean; failed: string; onAgree: () => void; onDecline: () => void; onClose: () => void }) {
  const tr = useT();
  const dialog = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!node.open) node.showModal();
    node.querySelector<HTMLElement>("[data-photo-consent-title]")?.focus({ preventScroll: true });
    const body = node.querySelector<HTMLElement>("[data-photo-consent-body]");
    if (body) body.scrollTop = 0;
    return () => {
      if (node.open) node.close();
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <dialog ref={dialog} className={`${theme.tokens} ${styles.sheet}`} aria-labelledby={titleId} data-photo-consent="" onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}>
      <div className={styles.body} data-photo-consent-body="">
        <span className={styles.handle} aria-hidden="true" />
        <h2 id={titleId} className={styles.title} tabIndex={-1} data-photo-consent-title="">{tr("homepage.photoConsent.title")}</h2>
        <p className={styles.lead}>{tr("homepage.photoConsent.lead")}</p>
        <ul className={own.examples} data-photo-consent-examples="">
          <li><img src="/home/ai-photo-example-menu.webp" alt="" width={288} height={288} decoding="async" /><span>{tr("homepage.photoConsent.example.menu")}</span></li>
          <li><img src="/home/ai-photo-example-shop.webp" alt="" width={288} height={288} decoding="async" /><span>{tr("homepage.photoConsent.example.shop")}</span></li>
          <li><img className={own.logo} src="/home/ai-photo-example-logo.webp" alt="" width={288} height={288} decoding="async" /><span>{tr("homepage.photoConsent.example.logo")}</span></li>
        </ul>
        <p className={own.note}>{tr("homepage.photoConsent.examplesNote")}</p>
        <p className={own.point} data-photo-consent-point="">
          <strong>{tr("homepage.photoConsent.point", { to: HOMEPAGE_PHOTO_TRANSFER.country })}</strong>
          <span>{tr("homepage.photoConsent.pointSub")}</span>
        </p>
        <details className={own.details} data-photo-consent-details="">
          <summary>{tr("homepage.photoConsent.detail")}</summary>
          <div className={own.inside}>
            <dl className={styles.rows} data-photo-consent-rows="">
              <div><dt>{tr("homepage.photoConsent.row.to")}</dt><dd>{HOMEPAGE_PHOTO_TRANSFER.to} · {HOMEPAGE_PHOTO_TRANSFER.country}</dd></div>
              <div><dt>{tr("homepage.photoConsent.row.items")}</dt><dd>{HOMEPAGE_PHOTO_TRANSFER.items}</dd></div>
              <div><dt>{tr("homepage.photoConsent.row.purpose")}</dt><dd>{HOMEPAGE_PHOTO_TRANSFER.purpose}</dd></div>
              <div><dt>{tr("homepage.photoConsent.row.retention")}</dt><dd>{HOMEPAGE_PHOTO_TRANSFER.retention}</dd></div>
            </dl>
            <DocLink className={styles.policy} href={HOMEPAGE_PHOTO_POLICY_HREF} title={tr("homepage.photoConsent.policyTitle")}>{tr("homepage.photoConsent.policy")}</DocLink>
          </div>
        </details>
        <p className={styles.small} data-photo-consent-keep="">{tr("homepage.photoConsent.keep")}</p>
        {failed && <p className={styles.failed} role="alert">{failed}</p>}
      </div>
      <div className={styles.foot}>
        {/* 단추 — 앱의 주 단추 · 가는 테 보조 단추(2026-12-18 사장님: 알약 · 빨간 글 대신 · 2026-12-25 새 모양: 검정 네모). '직접 할게요'도 거절을 적는다 */}
        <div className={own.actions}>
          <button type="button" className={own.secondary} onClick={onDecline} disabled={saving} data-photo-consent-decline="">{tr("homepage.photoConsent.decline")}</button>
          <button type="button" className={own.primary} onClick={onAgree} disabled={saving} data-photo-consent-agree="">{saving ? tr("homepage.photoConsent.saving") : tr("homepage.photoConsent.agree")}</button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
