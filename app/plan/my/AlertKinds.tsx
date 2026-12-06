"use client";

import { useEffect, useState } from "react";
import { ALERT_KINDS, alertKindLocked, readAlertKinds, writeAlertKinds, type AlertKindId, type AlertKindPrefs } from "../../../lib/prefs/alert-kinds";
import styles from "./my.module.css";

/*
 * 알림 종류 다섯 줄 — 알림 화면 맨 위 묶음(표 · 저장: lib/prefs/alert-kinds.ts). 모양은 같은 화면의 실측 알약 줄(2-7-3) 그대로.
 * 기기 알림이 아직 꺼져 있어도 줄과 저장이 있다 — 이 기기에 저장하고, 누르면 바로 저장 · 안 되면 앞 값으로 되돌리고 한 줄로 알린다.
 * '알림 받기'를 끄면 아래 넷은 잠근다(값은 그대로). 저장값은 그린 뒤 읽는다(서버가 그린 화면과 어긋나지 않게 — 읽기 전에는 잠금).
 */
const deviceStorage = () => { try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; } };

export function AlertKinds() {
  const [values, setValues] = useState<AlertKindPrefs | null>(null);
  const [note, setNote] = useState<"saved" | "failed" | null>(null);
  useEffect(() => { setValues(readAlertKinds(deviceStorage())); }, []);

  const flip = (id: AlertKindId, on: boolean) => {
    if (!values) return;
    const before = values, next = { ...values, [id]: on };
    const saved = writeAlertKinds(deviceStorage(), next);
    setValues(saved ? next : before);
    setNote(saved ? "saved" : "failed");
  };

  return <div className={styles.alertKinds} data-my-alert-kinds={values ? "" : "loading"}>
    <div className={styles.pills}>
      {ALERT_KINDS.map((kind) => <div key={kind.id} className={styles.pillItem}>
        <label className={styles.pill} data-my-alert-kind={kind.id}>
          <span className={styles.pillLabel}>{kind.label}</span>
          <input type="checkbox" role="switch" className={styles.switch} checked={values ? values[kind.id] : true} disabled={!values || alertKindLocked(values, kind.id)} aria-describedby={`my-alert-kind-${kind.id}`} onChange={(event) => flip(kind.id, event.target.checked)} />
        </label>
        <p id={`my-alert-kind-${kind.id}`} className={styles.pillNote}>{kind.line}</p>
      </div>)}
    </div>
    <p className={styles.alertNote} role="status" data-failed={note === "failed" ? "" : undefined}>
      {note === "saved" ? "저장했어요" : note === "failed" ? "이 기기에 저장하지 못했어요. 잠시 후 다시 눌러 주세요." : ""}
    </p>
  </div>;
}
