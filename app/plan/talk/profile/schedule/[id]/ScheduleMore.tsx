"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MoreVertical } from "lucide-react";
import { useBackLayer } from "../../../../../../lib/client/back-stack";
import { useT } from "../../../../../../lib/i18n/client";
import { profileHref, scheduleDeleteText, scheduleEditHref } from "../../../../../../lib/talk/profile-view";
import { ProfileConfirm } from "../../ProfileConfirm";
import styles from "../../tabs.module.css";

/*
 * 예약 상세의 ⋮ 원 → 작은 흰 메뉴 세 줄(참고 앱 2026-12-06 실측 077 — 값 lib/measured/registry.json profile/menu.*).
 *   고치기   화면을 닫고 대화로 — 대화가 AI 의 먼저 말 둘(지금 설정 · 무엇을 바꿀지 묻기)을 더한다(?schedule-edit= → app/plan/talk/talk-profile.tsx). 폼은 없다(실측 061 · 062).
 *   멈추기   toggle_scheduled_action(paused) — /api/talk/actions(AI 없음). 확인 창 없이 바로, 이 화면에 머물고 새로 읽는다(실측 076).
 *            멈춘 예약이면 둘째 줄이 '다시 켜기'(실측 077 — 멈춘 뒤 메뉴를 다시 열면 그 줄이 바뀐다).
 *   지우기   빨간 글(실측) → 확인 창(ProfileConfirm — 취소 · 지우기, 실측 073). [지우기]에서만 delete_scheduled_action(내 예약만 — 남의 번호면 404) → 예약 목록으로.
 * 메뉴 밖을 누르거나 Esc · 뒤로 단추면 닫힌다(lib/client/back-stack.ts).
 */
export function ScheduleMore({ id, name, paused }: { id: string; name: string; paused: boolean }) {
  const router = useRouter();
  const tr = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  useBackLayer(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const key = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [open]);
  const pause = async () => {
    setBusy(true);
    const res = await fetch("/api/talk/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action_id: crypto.randomUUID(), kind: "toggle_scheduled_action", payload: { id, paused: !paused } }) }).catch(() => null);
    setBusy(false); setOpen(false);
    if (res?.ok) router.refresh();
  };
  const remove = async () => {
    setBusy(true); setFailed(false);
    const res = await fetch("/api/talk/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action_id: crypto.randomUUID(), kind: "delete_scheduled_action", payload: { id } }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) { setFailed(true); return; }
    setAsking(false);
    router.replace(profileHref("scheduled"));
  };
  return <>
    <button type="button" className={styles.more} aria-label={tr("profile.menu.open")} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((now) => !now)} data-profile-schedule-more=""><MoreVertical size={24} strokeWidth={2} aria-hidden="true" /></button>
    {open && <>
      <button type="button" className={styles.veil} aria-label={tr("profile.menu.close")} onClick={() => setOpen(false)} />
      <div className={styles.menu} role="menu" data-profile-schedule-menu="">
        <button type="button" role="menuitem" onClick={() => router.replace(scheduleEditHref(id))} data-profile-schedule-menu-item="edit">{tr("profile.menu.edit")}</button>
        <button type="button" role="menuitem" disabled={busy} onClick={() => void pause()} data-profile-schedule-menu-item={paused ? "resume" : "pause"}>{tr(paused ? "profile.menu.resume" : "profile.menu.pause")}</button>
        <button type="button" role="menuitem" className={styles.danger} data-profile-schedule-menu-item="delete" onClick={() => { setOpen(false); setAsking(true); }}>{tr("profile.menu.delete")}</button>
      </div>
    </>}
    <ProfileConfirm open={asking} text={scheduleDeleteText(name)} busy={busy} message={failed ? tr("profile.action.failed") : null} onCancel={() => setAsking(false)} onConfirm={() => void remove()} />
  </>;
}
