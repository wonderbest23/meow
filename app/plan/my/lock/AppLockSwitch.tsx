"use client";

import { useEffect, useState } from "react";
import { APP_LOCK_OPEN_KEY, APP_LOCK_TEXT, clearLock, createLock, readLock, writeLock } from "../../../../lib/app-lock";
import { restVars } from "../../../../lib/talk/cards-rest-vars";
import toast from "../../../../components/app-lock.module.css";
import styles from "../my.module.css";

/*
 * 앱 잠금 켜기 한 줄 — 참고 앱 실측(명세 10 §12-3-b: 흰 카드 스위치 줄 · 제목 17 + 설명 14). 모양은 내 설정 알림 화면의 실측 알약 줄(ScheduleAlertSwitch 와 같은 부품).
 * 켜면 이 기기 인증기로 잠금 열쇠를 만든다(lib/app-lock.ts). 못 만들면 켜지지 않고 검정 토스트 한 줄(실측 12-3-c). 끄면 열쇠 번호를 지운다.
 */
export function AppLockSwitch() {
  const [on, setOn] = useState(false), [busy, setBusy] = useState(false), [note, setNote] = useState("");
  useEffect(() => { setOn(!!readLock(window.localStorage)); }, []);
  useEffect(() => { if (!note) return; const timer = window.setTimeout(() => setNote(""), 2500); return () => window.clearTimeout(timer); }, [note]);
  const flip = async (next: boolean) => {
    if (busy) return;
    if (!next) { clearLock(window.localStorage); window.sessionStorage.removeItem(APP_LOCK_OPEN_KEY); setOn(false); return; }
    setBusy(true);
    const credential = await createLock();
    setBusy(false);
    if (!credential) { setNote(APP_LOCK_TEXT.noDeviceLock); return; }
    writeLock(window.localStorage, credential); window.sessionStorage.setItem(APP_LOCK_OPEN_KEY, "1"); setOn(true);
  };
  return <div className={styles.pills}>
    <div className={styles.pillItem} data-my-app-lock="">
      <label className={styles.pill} data-my-switch="app_lock">
        <span className={styles.pillLabel}>{APP_LOCK_TEXT.rowLabel}</span>
        <input type="checkbox" role="switch" className={styles.switch} checked={on} disabled={busy} aria-describedby="my-switch-app_lock" onChange={(event) => void flip(event.target.checked)} />
      </label>
      <p id="my-switch-app_lock" className={styles.pillNote}>{APP_LOCK_TEXT.rowLine}</p>
    </div>
    {note && <p className={toast.toast} style={restVars("lock")} role="status" data-app-lock-toast="">{note}</p>}
  </div>;
}
