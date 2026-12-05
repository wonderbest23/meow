"use client";

import { useEffect, useId, useState } from "react";
import { ChevronRight, Globe } from "lucide-react";
import { LOCALE_COOKIE, LOCALE_NAMES, LOCALES, isLocale, t, type Locale } from "../../../lib/i18n";
import styles from "./my.module.css";
import pick from "./LocalePicker.module.css";

/*
 * 내 설정 › 앱 사용의 '언어' 줄 — 운영자 + I18N_ENABLED=1 일 때만 그린다(page.tsx 가 정한다).
 * 다른 줄과 같은 모양(아이콘 + 이름 + 오른쪽 회색 값 + ›). 줄 전체를 덮는 기기 기본 고르기(select)라 휴대폰은 기기 목록이 뜬다 — 새 창 · 시트를 만들지 않는다.
 * 고르면 /api/locale 에 저장(쿠키)하고 화면을 다시 불러온다. 자동 = 고른 언어를 지우고 기기 언어 → 한국어.
 * 스위치가 꺼졌는데 고른 언어가 남아 있으면 LocaleCookieClear 가 지운다(화면 부품이 남은 쿠키로 다른 언어를 그리지 않게).
 */
export function LocalePicker({ locale, setting }: { locale: Locale; setting: string | null }) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const value = isLocale(setting) ? setting : "auto";
  const choose = async (next: string) => {
    setBusy(true); setFailed(false);
    const ok = await fetch("/api/locale", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ locale: next }) }).then((res) => res.ok).catch(() => false);
    if (ok) { window.location.reload(); return; }
    setBusy(false); setFailed(true);
  };
  return <div className={pick.wrap} data-my-locale="">
    <div className={pick.box}>
    <label className={styles.row} htmlFor={id} data-my-row="locale">
      <Globe className={styles.rowIcon} aria-hidden="true" />
      <span className={styles.rowLabel} data-my-row-label="">{t(locale, "my.locale.label")}</span>
      <span className={styles.rowValue} data-my-locale-value={value}>{value === "auto" ? t(locale, "my.locale.auto") : LOCALE_NAMES[value]}</span>
      <ChevronRight className={styles.chev} size={20} aria-hidden="true" />
    </label>
    <select id={id} className={pick.select} value={value} disabled={busy} onChange={(event) => void choose(event.target.value)} aria-label={t(locale, "my.locale.label")} data-my-locale-select="">
      <option value="auto">{t(locale, "my.locale.auto")}</option>
      {LOCALES.map((item) => <option key={item} value={item} lang={item}>{LOCALE_NAMES[item]}</option>)}
    </select>
    </div>
    <p className={styles.soonNote} role="status">{failed ? t(locale, "my.locale.failed") : ""}</p>
  </div>;
}

/** 스위치가 꺼졌는데 남은 고른 언어(쿠키)를 지운다 — 그리는 것은 없다 */
export function LocaleCookieClear() {
  useEffect(() => { document.cookie = `${LOCALE_COOKIE}=; Max-Age=0; path=/; SameSite=Lax`; }, []);
  return null;
}
