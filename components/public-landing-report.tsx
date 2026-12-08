"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { HIDDEN_HOMEPAGES_KEY, HIDDEN_HOMEPAGES_MAX, REPORT_LIMITS, REPORT_REASONS, REPORT_TEXT, reportError } from "../lib/reports/report-config";
import styles from "./public-landing-report.module.css";

/*
 * 공개 홈페이지 신고 · 숨기기(lib/reports/surfaces.ts 의 homepage) — 바닥글의 접는 칸 하나(개인정보처리방침 전문과 같은 모양).
 * 로그인 전 손님도 쓴다. 신고 → POST /api/reports(운영 알림 · 저장). 신고하거나 [신고 없이 숨기기]를 누르면 이 기기에서 이 홈페이지가 숨겨진다
 * (localStorage — 막기와 같은 효과, 계정이 없어도 된다). 숨긴 홈페이지는 한 줄 + [그래도 보기].
 */
function readHidden(): string[] {
  try { const value = JSON.parse(localStorage.getItem(HIDDEN_HOMEPAGES_KEY) ?? "[]"); return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []; }
  catch { return []; }
}
function writeHidden(list: string[]) {
  try { localStorage.setItem(HIDDEN_HOMEPAGES_KEY, JSON.stringify(list.slice(-HIDDEN_HOMEPAGES_MAX))); } catch { /* 사생활 보호 모드 — 이번 화면에서만 숨긴다 */ }
}

/** 이 홈페이지를 이 기기에서 숨겼는가 · 숨기기 · 다시 보기 */
export function useHiddenHomepage(slug: string): [boolean, () => void, () => void] {
  const [hidden, setHidden] = useState(false);
  useEffect(() => { setHidden(readHidden().includes(slug)); }, [slug]);
  const hide = useCallback(() => { writeHidden([...readHidden().filter((item) => item !== slug), slug]); setHidden(true); }, [slug]);
  const show = useCallback(() => { writeHidden(readHidden().filter((item) => item !== slug)); setHidden(false); }, [slug]);
  return [hidden, hide, show];
}

export function HiddenHomepage({ onShow }: { onShow(): void }) {
  return <main className={styles.hidden} data-homepage-hidden="">
    <p>{REPORT_TEXT.hidden}</p>
    <button type="button" onClick={onShow} data-homepage-show="">{REPORT_TEXT.hiddenShow}</button>
  </main>;
}

export function HomepageReport({ slug, onHidden }: { slug: string; onHidden(): void }) {
  const [reason, setReason] = useState("");
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!reason) { setError(reportError("REPORT_REASON")); return; }
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target: "homepage", ref: slug, reason, memo }), cache: "no-store" });
      const body = await response.json().catch(() => null) as { ok?: boolean; error?: { code?: string } } | null;
      if (response.ok && body?.ok) { onHidden(); return; }
      setError(reportError(body?.error?.code));
    } catch { setError(reportError(null)); }
    setBusy(false);
  };

  return <details className={`public-privacy-policy ${styles.report}`} data-homepage-report="">
    <summary data-report-entry="homepage">{REPORT_TEXT.homepageOpen}</summary>
    <form onSubmit={send}>
      <p>{REPORT_TEXT.homepageLine}</p>
      <select name="reason" value={reason} onChange={(event) => { setReason(event.target.value); setError(null); }} aria-label={REPORT_TEXT.reasonGroup} data-report-reason="">
        <option value="" disabled>{REPORT_TEXT.reasonGroup}</option>
        {REPORT_REASONS.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
      </select>
      <textarea name="memo" value={memo} maxLength={REPORT_LIMITS.memoMax} rows={2} placeholder={REPORT_TEXT.memo} aria-label={REPORT_TEXT.memo} onChange={(event) => setMemo(event.target.value)} data-report-memo="" />
      {error && <p role="alert" className={styles.error} data-report-error="">{error}</p>}
      <div className={styles.actions}>
        <button type="submit" disabled={busy} data-report-send="">{REPORT_TEXT.send}</button>
        <button type="button" disabled={busy} onClick={onHidden} data-block-entry="homepage">{REPORT_TEXT.hideOnly}</button>
      </div>
    </form>
  </details>;
}
