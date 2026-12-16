"use client";

import { useState } from "react";
import { CalendarClock } from "lucide-react";
import styles from "./my.module.css";

/*
 * 알림 설정의 한 줄 — 예약한 일 알림(참고 앱 알림 설정의 system_owned_actions 칸, 명세 04 의 3절). 모양은 같은 화면의 줄(2차 시안 2026-12-16 · lib/look/sub-v2-my.json) 그대로 — WorkAlerts 묶음 안의 한 줄.
 * 끄면 예약한 일이 끝나거나 실패했다는 메일 · 기기 알림을 보내지 않는다(확인이 필요한 일 · 멈춘 일은 그대로 간다 — lib/schedule/notices.ts).
 * 누르면 바로 저장(PUT /api/talk/notification-settings), 안 되면 앞의 값으로 되돌리고 설명 자리에 까닭 한 줄. 운영자 + TALK_SCHEDULE_ENABLED 일 때만 이 줄이 보인다(page 가 고른다).
 */
const LABEL = "예약한 일 알림";
const LINE = "예약해 둔 일이 끝나거나 못 끝내면 알려요";
const FAILED = "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요.";

export function ScheduleAlertSwitch({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const flip = async (next: boolean) => {
    if (busy) return;
    const before = on;
    setOn(next); setBusy(true); setFailed(false);
    const saved = await fetch("/api/talk/notification-settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ system_owned_actions: next }) })
      .then(async (res) => (res.ok ? ((await res.json()) as { system_owned_actions?: boolean }).system_owned_actions : undefined)).catch(() => undefined);
    setOn(typeof saved === "boolean" ? saved : before);
    setBusy(false); setFailed(typeof saved !== "boolean");
  };
  return <div data-my-schedule-alerts="" aria-busy={busy || undefined}>
    <label className={styles.v2Row} data-my-switch="system_owned_actions">
      <CalendarClock className={styles.v2Icon} aria-hidden="true" />
      <span className={styles.v2Text}>
        <span className={styles.v2Title}>{LABEL}</span>
        <span id="my-switch-system_owned_actions" className={styles.v2Line} data-failed={failed ? "" : undefined} role="status">{failed ? FAILED : LINE}</span>
      </span>
      <input type="checkbox" role="switch" className={styles.switch} checked={on} disabled={busy} aria-describedby="my-switch-system_owned_actions" onChange={(event) => void flip(event.target.checked)} />
    </label>
  </div>;
}
