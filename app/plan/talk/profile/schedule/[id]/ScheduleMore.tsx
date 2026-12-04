"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { MoreVertical } from "lucide-react";
import { scheduleEditHref } from "../../../../../../lib/talk/profile-view";
import styles from "../../tabs.module.css";

/*
 * 예약 상세의 ⋮ 원 → 작은 흰 메뉴(참고 앱 실측 캡처 12-2-d: 두 줄 — 고치기 · 멈추기, 지우기 줄 없음).
 *   고치기   화면을 닫고 대화로 — 대화가 AI 의 먼저 말 둘(지금 설정 · 말로 바꿔 달라)을 더한다(?schedule-edit= → app/plan/talk/talk-profile.tsx). 폼은 없다(캡처 12-2-f).
 *   멈추기   toggle_scheduled_action(paused) — /api/talk/actions(AI 없음). 누른 뒤 이 화면에 머물고 새로 읽는다(구현(대입: 목록 스위치와 같은 동작)).
 *   멈춘 예약이면 둘째 줄이 '다시 켜기'(구현(대입: 실측 '일시정지' 줄 자리 · 목록 스위치 켜기와 같은 동작)).
 * 메뉴 밖을 누르거나 Esc 면 닫힌다.
 */
export function ScheduleMore({ id, paused }: { id: string; paused: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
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
  return <>
    <button type="button" className={styles.more} aria-label="더 보기" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((now) => !now)} data-profile-schedule-more=""><MoreVertical size={24} strokeWidth={2} aria-hidden="true" /></button>
    {open && <>
      <button type="button" className={styles.veil} aria-label="메뉴 닫기" onClick={() => setOpen(false)} />
      <div className={styles.menu} role="menu" data-profile-schedule-menu="">
        <button type="button" role="menuitem" onClick={() => router.replace(scheduleEditHref(id))} data-profile-schedule-menu-item="edit">고치기</button>
        <button type="button" role="menuitem" disabled={busy} onClick={() => void pause()} data-profile-schedule-menu-item={paused ? "resume" : "pause"}>{paused ? "다시 켜기" : "멈추기"}</button>
      </div>
    </>}
  </>;
}
