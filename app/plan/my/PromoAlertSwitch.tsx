"use client";

import { useState } from "react";
import styles from "./my.module.css";

/*
 * 알림 설정의 한 줄 — 광고 알림 받기(참고 앱 광고 알림 category=ad_notice · [광고성 정보 수신거부] 단추가 이 줄로 온다 — 구현(앱 코드: n10.java:478–480)).
 * 기본은 꺼짐. 켜는 것은 손님이 이 스위치를 직접 누를 때뿐(명시적 동의 · 앱 심사 4.5.4), 끄기는 늘 된다. 저장은 계정 단위(PUT /api/push/promo).
 * 모양은 같은 화면의 예약한 일 알림 줄(ScheduleAlertSwitch)과 같은 알약. 운영자 + PUSH_ENABLED 일 때만 이 줄이 보인다(page 가 고른다).
 */
const LABEL = "광고 알림 받기";
const LINE = "새 기능 · 할인 소식을 앱 알림으로 받아요. 언제든 끌 수 있어요";
const FAILED = "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요.";

export function PromoAlertSwitch({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const flip = async (next: boolean) => {
    if (busy) return;
    const before = on;
    setOn(next); setBusy(true); setFailed(false);
    const saved = await fetch("/api/push/promo", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ promo: next }) })
      .then(async (res) => (res.ok ? ((await res.json()) as { promo?: boolean }).promo : undefined)).catch(() => undefined);
    setOn(typeof saved === "boolean" ? saved : before);
    setBusy(false); setFailed(typeof saved !== "boolean");
  };
  return <div className={styles.pillItem} id="promo" data-my-promo-alerts="" aria-busy={busy || undefined}>
    <label className={styles.pill} data-my-switch="promo">
      <span className={styles.pillLabel}>{LABEL}</span>
      <input type="checkbox" role="switch" className={styles.switch} checked={on} disabled={busy} aria-describedby="my-switch-promo" onChange={(event) => void flip(event.target.checked)} />
    </label>
    <p id="my-switch-promo" className={styles.pillNote} role="status">{failed ? FAILED : LINE}</p>
  </div>;
}
