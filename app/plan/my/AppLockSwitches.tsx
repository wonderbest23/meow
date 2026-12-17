"use client";

import { useEffect, useRef, useState } from "react";
import { EyeOff, Lock } from "lucide-react";
import { APP_LOCK_SWITCHES, APP_LOCK_TOAST } from "../../../lib/prefs/settings-menu";
import { changeAppLock, NO_DEVICE_LOCK, readAppLock } from "../../../lib/native-device";
import styles from "./my.module.css";

/*
 * 앱 잠금 스위치 둘 — 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json): 흰 바탕 · 선으로 나눈 줄(앞 파란 선 아이콘 · 제목 16 + 설명 13 · 오른쪽 스위치 52 — 알림 화면과 같은 줄).
 *   예전 모양은 실측 12-3-b(흰 카드 · 제목 17 · 설명 14). 줄 차례 · 스위치(.switch, 켜짐 #5693F0)는 그대로.
 * 앱 잠금 켜기: 기기 잠금을 빌려 쓴다(앱 비밀번호 없음). 기기에 화면 잠금이 없으면 켜지지 않고 아래 검정 토스트 한 줄(실측 12-3-c).
 *   웹 · 옛 앱에서는 켤 수 없어 잠그고 왜인지 한 줄로 보인다.
 * 알림에서 내용 가리기: PUT /api/prefs/work-notices { hidden } — 알림 화면의 같은 이름 스위치와 같은 값(이름은 HIDE_CONTENT_LABEL 하나). 저장이 안 되면 앞의 값으로 되돌린다.
 */
export function AppLockSwitches({ hidden: initialHidden }: { hidden: boolean | null }) {
  const [lock, setLock] = useState<{ enabled: boolean } | null>(null);
  const [hidden, setHidden] = useState<boolean | null>(initialHidden);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [note, setNote] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let alive = true;
    void readAppLock().then((state) => { if (alive) setLock(state ? { enabled: state.enabled } : null); });
    return () => { alive = false; if (timer.current) clearTimeout(timer.current); };
  }, []);

  const showToast = (text: string) => {
    setToast(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 2000);
  };

  const flipLock = async (next: boolean) => {
    if (!lock || busy) return;
    setBusy(true);
    const result = await changeAppLock(next);
    setBusy(false);
    if (!result) { setNote("지금은 바꾸지 못했어요. 잠시 후 다시 눌러 주세요."); return; }
    setLock({ enabled: result.enabled });
    if (result.reason === NO_DEVICE_LOCK) showToast(APP_LOCK_TOAST);
  };

  const flipHidden = async (next: boolean) => {
    if (hidden === null || busy) return;
    const before = hidden;
    setHidden(next); setBusy(true); setNote("");
    const saved = await fetch("/api/prefs/work-notices", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ hidden: next }) })
      .then(async (res) => (res.ok ? ((await res.json()) as { prefs?: { hidden: boolean } }).prefs ?? null : null)).catch(() => null);
    setHidden(saved ? saved.hidden : before);
    setBusy(false);
    if (!saved) setNote("지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요.");
  };

  const [first, second] = APP_LOCK_SWITCHES;
  const off = [!lock ? "앱 잠금은 앱에서만 켤 수 있어요." : "", hidden === null ? "지금은 대신 하는 일이 꺼져 있어 알림 설정을 바꿀 수 없어요." : ""].filter(Boolean).join(" ");
  return <div className={styles.v2} data-my-app-lock={lock ? "" : "off"} aria-busy={busy || undefined}>
    <div className={styles.v2List}>
      <label className={styles.v2Row} data-my-switch={first.id}>
        <Lock className={styles.v2Icon} aria-hidden="true" />
        <span className={styles.v2Text}>
          <span className={styles.v2Title}>{first.label}</span>
          <span id="my-app-lock-line" className={styles.v2Line}>{first.line}</span>
        </span>
        <input type="checkbox" role="switch" className={styles.switch} checked={lock?.enabled ?? false} disabled={!lock || busy} aria-describedby="my-app-lock-line" onChange={(event) => void flipLock(event.target.checked)} />
      </label>
      <label className={styles.v2Row} data-my-switch={second.id}>
        <EyeOff className={styles.v2Icon} aria-hidden="true" />
        <span className={styles.v2Text}><span className={styles.v2Title}>{second.label}</span></span>
        <input type="checkbox" role="switch" className={styles.switch} checked={hidden ?? false} disabled={hidden === null || busy} onChange={(event) => void flipHidden(event.target.checked)} />
      </label>
    </div>
    <p className={styles.v2Note} role="status" data-failed={note ? "" : undefined}>{note || off}</p>
    <div className={styles.toast} role="status" aria-live="polite" data-my-toast={toast ? "" : undefined}>{toast}</div>
  </div>;
}
