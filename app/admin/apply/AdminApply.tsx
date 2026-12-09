"use client";

import { useCallback, useEffect, useState } from "react";
import { ClipboardList, RefreshCw } from "lucide-react";
import AdminNav from "../AdminNav";
import AdminLogin from "../AdminLogin";
import styles from "../generation/page.module.css";
import { APPLY_NEXT, type ApplyRequest, type ApplyState } from "../../../lib/apply/domain";
import { fieldsFor, optionName, type ApplyField } from "../../../lib/apply/fields";
import { formatKoreanPhone, telHref } from "../../../lib/contact-links";
import { useT } from "../../../lib/i18n/client";
import type { MessageKey } from "../../../lib/i18n";

/*
 * 관리자 신청 목록 — 사무실 계약 신청 · 세무사 상담 신청(lib/apply). 칸 이름 · 순서는 표(lib/apply/fields.ts)에서.
 * 새 신청이 오면 문자 · 메일로 '새 신청 1건'만 온다 — 이름 · 연락처는 여기서 본다. 전화한 뒤 연락함 → 넘김 → 끝, 메모.
 * 다음 차례(이번에 만들지 않음): 신청에 계약서 PDF 를 붙여 손님에게 서명 링크(lib/sign-link) 보내기.
 */
const when = (value: string) => (Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString("ko-KR") : "-");

export default function AdminApply() {
  const tr = useT();
  const [rows, setRows] = useState<ApplyRequest[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [login, setLogin] = useState(false);
  const [memos, setMemos] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState("");

  const load = useCallback(async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/admin/apply", { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      setLogin(response.status === 401);
      if (!response.ok) throw new Error(data.error?.message ?? "");
      setRows(data.requests);
    } catch (e) { setError((e instanceof Error && e.message) || tr("apply.admin.failed")); }
    finally { setBusy(false); }
  }, [tr]);
  useEffect(() => { void load(); }, [load]);

  const patch = async (body: Record<string, unknown>) => {
    if (busy) return null;
    setBusy(true); setError(""); setSaved("");
    try {
      const response = await fetch("/api/admin/apply", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error?.message ?? "");
      setRows((current) => current?.map((row) => (row.id === data.request.id ? data.request : row)) ?? null);
      return data.request as ApplyRequest;
    } catch (e) { setError((e instanceof Error && e.message) || tr("apply.admin.failed")); void load(); return null; }
    finally { setBusy(false); }
  };
  const move = (row: ApplyRequest, state: ApplyState) => void patch({ id: row.id, expected: row.state, state });
  const saveMemo = async (row: ApplyRequest) => { if (await patch({ id: row.id, memo: memos[row.id] ?? row.memo })) setSaved(row.id); };

  const shown = (field: ApplyField, value: string) => {
    if (!value) return "-";
    if (field.type === "tel") return formatKoreanPhone(value);
    if (field.type === "select") return optionName(field, value) ?? tr(`apply.o.${field.id}.${value}` as MessageKey);
    return value;
  };

  if (login) return <AdminLogin title={tr("apply.admin.title")} description={tr("apply.admin.subtitle")} Icon={ClipboardList} onLoggedIn={() => { setLogin(false); setError(""); void load(); }} />;
  return <main className={styles.page}>
    <AdminNav title={tr("apply.admin.title")} subtitle={tr("apply.admin.subtitle")} />
    <div className={styles.content}>
      <div className={styles.toolbar}>
        <button title={tr("apply.admin.refresh")} aria-label={tr("apply.admin.refresh")} disabled={busy} onClick={() => void load()}><RefreshCw size={18} /></button>
        <small>{tr("apply.admin.next")}</small>
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {rows && <section className={styles.section} data-admin-apply="">
        {rows.length === 0 && <p className={styles.empty}>{tr("apply.admin.empty")}</p>}
        {rows.map((row) => {
          const tel = telHref(row.values.phone ?? "");
          return <article key={row.id} className={styles.section} data-admin-apply-row={row.state} style={{ padding: 16, marginBottom: 12 }}>
            <header style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "baseline" }}>
              <h2 style={{ margin: 0 }}>{tr(`apply.admin.kind.${row.kind}`)}</h2>
              <strong className={row.state === "new" ? styles.failure : undefined}>{tr(`apply.admin.state.${row.state}`)}</strong>
              <small>{tr("apply.admin.created")} {when(row.createdAt)}</small>
            </header>
            <dl style={{ display: "grid", gridTemplateColumns: "minmax(96px, max-content) 1fr", gap: "6px 12px", margin: "12px 0" }}>
              {fieldsFor(row.kind).map((field) => <div key={field.id} style={{ display: "contents" }}>
                <dt style={{ color: "var(--app-muted)" }}>{tr(`apply.f.${field.id}` as MessageKey)}</dt>
                <dd style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{field.type === "tel" && tel ? <a href={tel}>{shown(field, row.values[field.id] ?? "")}</a> : shown(field, row.values[field.id] ?? "")}</dd>
              </div>)}
            </dl>
            <div className={styles.actions} style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {APPLY_NEXT[row.state].map((next) => <button key={next} disabled={busy} style={{ whiteSpace: "nowrap", width: "auto", padding: "0 12px", height: 36, borderRadius: 6 }} onClick={() => move(row, next)} data-admin-apply-move={next}>{tr(`apply.admin.move.${next}` as MessageKey)}</button>)}
            </div>
            <label style={{ display: "grid", gap: 6, marginTop: 12 }}>
              <span>{tr("apply.admin.memo")}</span>
              <textarea value={memos[row.id] ?? row.memo} maxLength={1000} rows={2} onChange={(event) => setMemos((current) => ({ ...current, [row.id]: event.target.value }))} data-admin-apply-memo="" />
            </label>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8 }}>
              <button disabled={busy} style={{ width: "auto", padding: "0 12px", height: 36, borderRadius: 6 }} onClick={() => void saveMemo(row)}>{tr("apply.admin.memoSave")}</button>
              {saved === row.id ? <small role="status">{tr("apply.admin.saved")}</small> : null}
            </div>
          </article>;
        })}
      </section>}
    </div>
  </main>;
}
