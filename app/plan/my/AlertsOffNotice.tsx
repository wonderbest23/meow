"use client";

import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { openAppSettings } from "../../../lib/native-device";
import { appPushPermission } from "../../../lib/native-push";
import { ALERTS_OFF_TEXT, alertsOffDue, OS_SETTINGS_TARGET } from "../../../lib/push/os-settings";
import styles from "./my.module.css";

/*
 * 내 설정 › 알림 맨 위 — 운영체제에서 이 앱 알림이 꺼져 있을 때만 알약 한 줄 '알림이 꺼져 있어요 · 설정 열기 ›' + 아래 가운데 설명(작업표 04-L145).
 * 구현(대입): 줄 = 이 화면의 알약 줄(실측 2-7-3) 그대로 · 글 = 23 문서 C-11 알림 묻기 전 화면의 거절 뒤 글 · 단추 글. 누르면 참고 앱 코드 os_settings: notifications 처럼
 *   운영체제의 이 앱 알림 설정 화면(lib/native-device.ts openAppSettings("notifications")). 설정에서 돌아오면(visibilitychange) 다시 읽어 켜졌으면 줄이 사라진다.
 * 웹 브라우저 · 옛 앱은 아무것도 그리지 않는다. 운영체제 권한 창은 띄우지 않는다(권한은 알림 묻기 전 화면에서만).
 */
export function AlertsOffNotice() {
  const [due, setDue] = useState(false);
  useEffect(() => {
    let live = true;
    const look = () => { void appPushPermission().then((state) => { if (live) setDue(state ? alertsOffDue(state.permission, state.asked) : false); }); };
    look();
    const onVisible = () => { if (document.visibilityState === "visible") look(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { live = false; document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  if (!due) return null;
  return <div className={`${styles.pills} ${styles.alertsOff}`} data-alerts-off="">
    <div className={styles.pillItem}>
      <button type="button" className={`${styles.pill} ${styles.pillButton}`} aria-describedby="my-alerts-off" onClick={() => void openAppSettings(OS_SETTINGS_TARGET)}>
        <span className={styles.pillLabel}>{ALERTS_OFF_TEXT.title}</span>
        <span className={styles.pillValue}>{ALERTS_OFF_TEXT.action}<ChevronRight className={styles.chev} size={20} aria-hidden="true" /></span>
      </button>
      <p id="my-alerts-off" className={styles.pillNote}>{ALERTS_OFF_TEXT.line}</p>
    </div>
  </div>;
}
