"use client";

import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { APP_LOCK_OPEN_KEY, APP_LOCK_TEXT, clearLock, createLock, readLock, writeLock } from "../../../../lib/app-lock";
import { restVars } from "../../../../lib/talk/cards-rest-vars";
import toast from "../../../../components/app-lock.module.css";
import styles from "../my.module.css";

/*
 * 앱 잠금 켜기 한 줄 — 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json): 알림 화면 '알림 받기'와 같은 파란 기운 대표 카드(자물쇠 원 + 제목 18 굵게 + 설명 13 + 스위치). 예전 모양은 알약 줄 + 아래 가운데 설명.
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
  return <div className={styles.v2}>
    <div data-my-app-lock="">
      <label className={styles.v2Hero} data-my-switch="app_lock">
        <span className={styles.v2Badge} aria-hidden="true"><Lock size={22} /></span>
        <span className={styles.v2Text}>
          <span className={styles.v2HeroTitle}>{APP_LOCK_TEXT.rowLabel}</span>
          <span id="my-switch-app_lock" className={styles.v2Line}>{APP_LOCK_TEXT.rowLine}</span>
        </span>
        <input type="checkbox" role="switch" className={styles.switch} checked={on} disabled={busy} aria-describedby="my-switch-app_lock" onChange={(event) => void flip(event.target.checked)} />
      </label>
    </div>
    {note && <p className={toast.toast} style={restVars("lock")} role="status" data-app-lock-toast="">{note}</p>}
  </div>;
}
