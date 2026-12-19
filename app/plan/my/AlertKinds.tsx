"use client";

import { useEffect, useState } from "react";
import { Bell, MessagesSquare, Sun, UserCheck, UserPlus, type LucideIcon } from "lucide-react";
import { t } from "../../../lib/i18n";
import { ALERT_KIND_GROUPS, ALERT_KINDS, alertKindLocked, readAlertKinds, writeAlertKinds, type AlertKindId, type AlertKindPrefs } from "../../../lib/prefs/alert-kinds";
import styles from "./my.module.css";

/*
 * 알림 종류 다섯 줄 — 알림 화면 맨 위 묶음(표 · 저장: lib/prefs/alert-kinds.ts).
 * 모양은 2차 시안(사장님 2026-12-16 · 값 lib/look/sub-v2-my.json): 첫 줄 '알림 받기'는 큰 대표 카드, 나머지는 묶음 이름 + 선으로 나눈 줄(앞 선 아이콘 · 제목과 설명 · 오른쪽 스위치). 예전 모양은 실측 알약 줄(2-7-3).
 * 기기 알림이 아직 꺼져 있어도 줄과 저장이 있다 — 이 기기에 저장하고, 누르면 바로 저장 · 안 되면 앞 값으로 되돌리고 한 줄로 알린다.
 * '알림 받기'를 끄면 아래 넷은 잠근다(값은 그대로). 저장값은 그린 뒤 읽는다(서버가 그린 화면과 어긋나지 않게 — 읽기 전에는 잠금).
 */
const ICONS: Record<AlertKindId, LucideIcon> = { allow: Bell, friendAsk: UserPlus, friendYes: UserCheck, aiTalk: MessagesSquare, morning: Sun };
const deviceStorage = () => { try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; } };

/** shown: 알림 화면(서버)이 기능 스위치로 거른 줄 번호(lib/prefs/alert-kinds.ts shownAlertKinds) — 꺼진 기능의 줄 · 줄이 없는 묶음은 그리지 않는다 */
export function AlertKinds({ shown }: { shown: readonly AlertKindId[] }) {
  const kinds = ALERT_KINDS.filter((kind) => shown.includes(kind.id));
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

  const row = (kind: (typeof ALERT_KINDS)[number]) => {
    const Icon = ICONS[kind.id], hero = kind.group === "main";
    return <label key={kind.id} className={kind.group === "main" ? styles.v2Hero : styles.v2Row} data-my-alert-kind={kind.id}>
      {hero ? <span className={styles.v2Badge} aria-hidden="true"><Icon size={22} /></span> : <Icon className={styles.v2Icon} aria-hidden="true" />}
      <span className={styles.v2Text}>
        <span className={hero ? styles.v2HeroTitle : styles.v2Title}>{kind.label}</span>
        <span id={`my-alert-kind-${kind.id}`} className={styles.v2Line}>{kind.line}</span>
      </span>
      <input type="checkbox" role="switch" className={styles.switch} checked={values ? values[kind.id] : true} disabled={!values || alertKindLocked(values, kind.id)} aria-describedby={`my-alert-kind-${kind.id}`} onChange={(event) => flip(kind.id, event.target.checked)} />
    </label>;
  };

  return <div className={`${styles.v2} ${styles.alertKinds}`} data-my-alert-kinds={values ? "" : "loading"}>
    {kinds.map((kind) => (kind.group === "main" ? row(kind) : null))}
    {ALERT_KIND_GROUPS.map((group) => !kinds.some((kind) => kind.group === group) ? null : <section key={group} className={styles.v2Group} aria-labelledby={`my-alert-group-${group}`} data-my-alert-group={group}>
      <h2 id={`my-alert-group-${group}`} className={styles.v2GroupLabel}>{t("ko", `alerts.group.${group}`)}</h2>
      <div className={styles.v2List}>{kinds.map((kind) => (kind.group === group ? row(kind) : null))}</div>
    </section>)}
    <p className={styles.alertNote} role="status" data-failed={note === "failed" ? "" : undefined}>
      {note === "saved" ? "저장했어요" : note === "failed" ? "이 기기에 저장하지 못했어요. 잠시 후 다시 눌러 주세요." : ""}
    </p>
  </div>;
}
