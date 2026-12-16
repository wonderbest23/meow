"use client";

import { clearAllShownNotices } from "../../../lib/push/web-client";
import { useState, type ReactNode } from "react";
import { Activity, ClipboardCheck, EyeOff, type LucideIcon } from "lucide-react";
import { t } from "../../../lib/i18n";
import { WORK_ALERT_SWITCHES, type WorkAlertSwitch } from "../../../lib/prefs/settings-menu";
import styles from "./my.module.css";

/*
 * 대신 하는 일 알림 — 스위치 세 개(작업 알림 · 진행 중 알림 · 알림에서 내용 가리기). 우리에게만 있는 설정.
 * 모양은 2차 시안(사장님 2026-12-16 · 값 lib/look/sub-v2-my.json): 묶음 이름 + 선으로 나눈 줄(앞 선 아이콘 · 제목과 설명 · 오른쪽 스위치 52×32). 예전 모양은 실측 알약 줄(2-7-3).
 * 누르면 바로 저장한다(PUT /api/prefs/work-notices). 저장이 안 되면 앞의 값으로 되돌리고 한 줄로 알린다(됐다고 보이지 않게). 작업 알림을 끄면 아래 둘은 쓸 일이 없어 잠근다(값은 그대로).
 * initial 이 null 이면 대신 하는 일이 꺼진 서버 — 스위치는 잠그고 왜인지 한 줄로 보인다(눌러도 아무 말 없는 줄이 아니다).
 * 저장 · 읽는 쪽: lib/prefs/work-notice-prefs.ts(운영 표 work_notice_prefs, 표가 없으면 메모리) — 작업 알림 보내기가 같은 저장을 읽는다.
 */
type Values = Record<WorkAlertSwitch, boolean>;
const ICONS: Record<WorkAlertSwitch, LucideIcon> = { enabled: ClipboardCheck, progress: Activity, hidden: EyeOff };

export function WorkAlerts({ initial, children }: { initial: Values | null; /** 같은 묶음에 붙는 다른 알림 줄(예약한 일 알림 — ScheduleAlertSwitch) */ children?: ReactNode }) {
  const [values, setValues] = useState<Values | null>(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<"saved" | "failed" | null>(null);

  const flip = async (key: WorkAlertSwitch, next: boolean) => {
    if (!values || busy) return;
    const before = values;
    setValues({ ...values, [key]: next }); setBusy(true); setNote(null);
    const saved = await fetch("/api/prefs/work-notices", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ [key]: next }) })
      .then(async (res) => (res.ok ? ((await res.json()) as { prefs?: Values }).prefs ?? null : null)).catch(() => null);
    setValues(saved ? { enabled: saved.enabled, progress: saved.progress, hidden: saved.hidden } : before);
    setBusy(false); setNote(saved ? "saved" : "failed");
    // 내용 숨김을 켜면 이미 뜬 알림을 모두 닫는다(참고 앱 3절 — lib/push/web-client.ts)
    if (saved?.hidden && key === "hidden") void clearAllShownNotices();
  };

  return <div className={`${styles.v2} ${styles.v2Group}`} data-my-work-alerts={values ? "" : "off"} aria-busy={busy || undefined}>
    <h2 className={styles.v2GroupLabel}>{t("ko", "alerts.group.work")}</h2>
    <div className={styles.v2List}>
      {WORK_ALERT_SWITCHES.map((item) => {
        const locked = !values || busy || (item.id !== "enabled" && !values.enabled);
        const Icon = ICONS[item.id];
        return <label key={item.id} className={styles.v2Row} data-my-switch={item.id}>
          <Icon className={styles.v2Icon} aria-hidden="true" />
          <span className={styles.v2Text}>
            <span className={styles.v2Title}>{item.label}</span>
            <span id={`my-switch-${item.id}`} className={styles.v2Line}>{item.line}</span>
          </span>
          <input type="checkbox" role="switch" className={styles.switch} checked={values ? values[item.id] : false} disabled={locked} aria-describedby={`my-switch-${item.id}`} onChange={(event) => void flip(item.id, event.target.checked)} />
        </label>;
      })}
      {children}
    </div>
    <p className={styles.alertNote} role="status" data-failed={note === "failed" ? "" : undefined}>
      {!values ? "지금은 대신 하는 일이 꺼져 있어 바꿀 수 없어요." : note === "saved" ? "저장했어요" : note === "failed" ? "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요." : ""}
    </p>
  </div>;
}
