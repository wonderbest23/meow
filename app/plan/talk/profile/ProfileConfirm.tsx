"use client";

import { useEffect, useRef } from "react";
import { useT } from "../../../../lib/i18n/client";
import styles from "./tabs.module.css";

/*
 * 지우기 확인 창 — 참고 앱 실측 073(값 lib/measured/registry.json profile/confirm.* · 모양 tabs.module.css .confirm).
 *   흰 카드(폭 302 · r20 · 테두리 1) · 글 한 줄(무엇을 지우는지) · 아래 단추 둘: [취소](흰 · 테두리) [지우기](검정). 막(검정 0.2)을 누르면 취소(실측 073 막 누름).
 *   모달 <dialog>(showModal) — 안드로이드 뒤로 단추 · Esc 는 cancel 을 보내고, 막지 않고 onCancel 로 닫는다(lib/client/back-stack.ts 첫 칸).
 *   지우는 요청은 부르는 쪽이 [지우기]에서만 보낸다(ScheduleMore · MemoryEdit). 글은 부르는 쪽이 준다(lib/talk/profile-view.ts scheduleDeleteText · memoryDeleteText).
 */
export function ProfileConfirm({ open, text, busy = false, message = null, onCancel, onConfirm }: { open: boolean; text: string; busy?: boolean; message?: string | null; onCancel: () => void; onConfirm: () => void }) {
  const tr = useT();
  const ref = useRef<HTMLDialogElement | null>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return <dialog ref={ref} className={styles.confirm} aria-label={text} onCancel={(event) => { event.preventDefault(); onCancel(); }} onClick={(event) => { if (event.target === event.currentTarget) onCancel(); }} data-profile-confirm="">
    <div className={styles.confirmBody}>
      <p className={styles.confirmText} data-profile-confirm-text="">{text}</p>
      {message && <p className={styles.status} role="status">{message}</p>}
      <div className={styles.confirmButtons}>
        <button type="button" disabled={busy} onClick={onCancel} data-profile-confirm-button="cancel">{tr("profile.confirm.cancel")}</button>
        <button type="button" disabled={busy} onClick={onConfirm} data-profile-confirm-button="delete">{tr("profile.confirm.delete")}</button>
      </div>
    </div>
  </dialog>;
}
