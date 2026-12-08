"use client";

import { useCallback, useEffect, useState } from "react";
import { Flag, RefreshCw } from "lucide-react";
import AdminNav from "../AdminNav";
import AdminLogin from "../AdminLogin";
import styles from "../generation/page.module.css";
import { ADMIN_REPORTS_TEXT as T, reportReasonLabel } from "../../../lib/reports/report-config";
import type { AdminReportView } from "../../../lib/reports/reports";

function date(value?: string | null) { return value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString("ko-KR") : "-"; }

/*
 * 신고함 — 손님이 다른 계정 · 공개 홈페이지를 신고한 줄(lib/reports/reports.ts · 표 content_reports). 운영자 전용(관리자 로그인).
 * 신고가 들어오면 운영 알림 메일이 오고, 여기서 확인한 뒤 '처리함'을 누른다. 신고한 사람은 이미 그 상대를 막았다(사람) · 이 기기에서 숨겼다(홈페이지).
 * 글은 lib/reports/report-config.ts 의 ADMIN_REPORTS_TEXT 한 곳.
 */
export default function ReportsAdminPage() {
  const [reports, setReports] = useState<AdminReportView[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [login, setLogin] = useState(false);

  const load = useCallback(async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/reports", { cache: "no-store" });
      const data = await response.json();
      setLogin(response.status === 401);
      if (!response.ok) throw new Error(data.error?.message ?? T.loadFailed);
      setReports(data.reports); setNote(data.note ?? null);
    } catch (e) { setError(e instanceof Error ? e.message : T.loadFailed); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function mark(item: AdminReportView, status: "open" | "handled") {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/reports", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id, status }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message ?? T.updateFailed);
      setReports((current) => current?.map((row) => (row.id === item.id ? data.report : row)) ?? null);
    } catch (e) { setError(e instanceof Error ? e.message : T.updateFailed); }
    finally { setBusy(false); }
  }

  const open = reports?.filter((item) => item.status === "open").length ?? 0;
  if (login) return <AdminLogin title={T.nav} description={T.loginLine} Icon={Flag} onLoggedIn={() => { setLogin(false); setError(""); void load(); }} />;
  return <main className={styles.page} data-admin-reports="">
    <AdminNav title={T.nav} subtitle={T.subtitle} />
    <div className={styles.content}>
      <div className={styles.toolbar}>
        <button title={T.refresh} aria-label={T.refresh} disabled={busy} onClick={() => void load()}><RefreshCw size={18} /></button>
        {reports && <small>{T.count(open, reports.length)}</small>}
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {note && <p className={styles.empty}>{note}</p>}
      {reports && <section className={styles.section}>
        <header><h2>{T.listTitle}</h2></header>
        <div className={`${styles.table} ${styles.cards}`}><table>
          <thead><tr><th>{T.colTarget}</th><th>{T.colReason}</th><th>{T.colMemo}</th><th>{T.colStatus}</th><th></th></tr></thead>
          <tbody>{reports.map((item) => <tr key={item.id} data-admin-report={item.status}>
            <td data-label={T.colTarget}><strong>{item.targetLabel}</strong><small>{T.targets[item.target]} · {item.target === "homepage" ? <a href={`/launch/${encodeURIComponent(item.targetRef)}`} target="_blank" rel="noreferrer">{item.targetRef}</a> : item.targetRef}</small></td>
            <td data-label={T.colReason}>{reportReasonLabel(item.reason)}<small>{item.reporterKind === "account" ? T.account : T.visitor} · {date(item.createdAt)}</small></td>
            <td data-label={T.colMemo} style={{ maxWidth: 260, whiteSpace: "pre-wrap" }}>{item.memo || "-"}</td>
            <td data-label={T.colStatus}>{item.status === "open" ? <strong className={styles.failure}>{T.open}</strong> : <strong>{T.handled}</strong>}{item.handledAt && <small>{date(item.handledAt)}</small>}</td>
            <td data-label={T.colAction}><div className={styles.actions}><button disabled={busy} style={{ whiteSpace: "nowrap", width: "auto", padding: "0 12px", height: 36, borderRadius: 6 }} onClick={() => void mark(item, item.status === "open" ? "handled" : "open")}>{item.status === "open" ? T.markHandled : T.markOpen}</button></div></td>
          </tr>)}</tbody>
        </table></div>
        {reports.length === 0 && <p className={styles.empty}>{T.empty}</p>}
      </section>}
    </div>
  </main>;
}
