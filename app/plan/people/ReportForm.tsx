"use client";

import { useState, type FormEvent } from "react";
import { REPORT_LIMITS, REPORT_REASONS, REPORT_TEXT, reportError, type ReportReason, type ReportTarget } from "../../../lib/reports/report-config";
import styles from "./people.module.css";
import f from "./friends.module.css";

/*
 * 신고 칸 — 친구 시트 · 받은 요청 시트 · 친구 요청 화면이 함께 쓴다(새 모양 없이 친구 시트 부품 그대로: 단계 타일 = 까닭, 말하지 말 것 칸 = 메모, 빨강 · 회색 알약).
 * [신고하기] → POST /api/reports(서버가 저장 · 운영 알림 · 그 사람 막기). [신고 없이 막기] → 부르는 쪽이 넘긴 막기(onBlockOnly).
 * 표시: data-report-entry · data-block-entry = 면 이름(lib/reports/surfaces.ts — 규칙 시험이 본다).
 */
export function ReportForm({ surface, target, refValue, onDone, onBlockOnly, onBack, line = REPORT_TEXT.personLine, skip = REPORT_TEXT.blockOnly }: {
  /** lib/reports/surfaces.ts 의 줄 이름 */
  surface: string;
  target: ReportTarget;
  refValue: string;
  /** 신고가 접수됐다(사람은 이미 막혔다) */
  onDone(): void;
  /** 신고 없이 막기 — 성공하면 true */
  onBlockOnly(): Promise<boolean>;
  onBack(): void;
  /** 사람이 아닌 글을 신고할 때 — 첫 줄 · 신고 없이 가리는 단추의 글 */
  line?: string;
  skip?: string;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [memo, setMemo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!reason) { setError(reportError("REPORT_REASON")); return; }
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/reports", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target, ref: refValue, reason, memo }), cache: "no-store" });
      const body = await response.json().catch(() => null) as { ok?: boolean; error?: { code?: string } } | null;
      if (response.ok && body?.ok) { onDone(); return; }
      setError(reportError(body?.error?.code));
    } catch { setError(reportError(null)); }
    setBusy(false);
  };
  const blockOnly = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    if (!(await onBlockOnly())) { setError(reportError(null)); setBusy(false); }
  };

  return <form className={styles.form} onSubmit={send} data-report-form={surface}>
    <p className={f.sheetLine}>{line}</p>
    <div className={f.levels} role="radiogroup" aria-label={REPORT_TEXT.reasonGroup}>
      {REPORT_REASONS.map((row) => <button key={row.id} type="button" role="radio" aria-checked={reason === row.id} className={f.level} disabled={busy}
        onClick={() => { setReason(row.id); setError(null); }} data-report-reason={row.id}><strong>{row.label}</strong></button>)}
    </div>
    <textarea name="memo" className={f.brief} value={memo} maxLength={REPORT_LIMITS.memoMax} rows={2} aria-label={REPORT_TEXT.memo}
      placeholder={REPORT_TEXT.memo} onChange={(event) => setMemo(event.target.value)} data-report-memo="" />
    {error && <p className={f.error} role="alert" data-report-error="">{error}</p>}
    <div className={f.sheetActs}>
      <button type="submit" className={f.danger} disabled={busy} data-report-send="">{REPORT_TEXT.send}</button>
      <button type="button" className={f.plain} disabled={busy} onClick={() => void blockOnly()} data-block-entry={surface}>{skip}</button>
      <button type="button" className={f.plain} disabled={busy} onClick={onBack} data-report-back="">{REPORT_TEXT.back}</button>
    </div>
  </form>;
}
