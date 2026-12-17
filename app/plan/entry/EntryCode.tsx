"use client";

import { useState } from "react";
import { AppButton } from "../../../components/app-button";
import { ENTRY_MESSAGES } from "../../../lib/entry/gate";
import styles from "./entry.module.css";

/*
 * 초대 코드 넣기 — 받으면 대화로 돌아간다. 틀리면 까닭 한 줄. 코드는 이 기기에 남기지 않는다.
 * 대입: 첫 화면 실측 모양 — 가운데 한 줄 · 입력 한 칸 · 단추 하나(lib/entry/gate.ts)
 */
export function EntryCode() {
  const [code, setCode] = useState("");
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    if (busy || !code.trim()) return;
    setBusy(true); setWhy("");
    try {
      const res = await fetch("/api/entry", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: code.trim() }) });
      const body = await res.json().catch(() => null) as { ok?: boolean; error?: { message?: string } } | null;
      if (res.ok && body?.ok) { window.location.assign("/plan/talk"); return; }
      setWhy(body?.error?.message || ENTRY_MESSAGES.badCode);
    } catch { setWhy("연결이 고르지 않아요. 다시 눌러 주세요."); } finally { setBusy(false); }
  }
  return <main className={styles.page}>
    <p className={styles.line}>{ENTRY_MESSAGES.invite}</p>
    <form className={styles.form} onSubmit={(event) => { event.preventDefault(); void send(); }}>
      <input className={styles.input} value={code} onChange={(event) => setCode(event.target.value)} placeholder="초대 코드" autoComplete="off" autoCapitalize="characters" maxLength={32} aria-label="초대 코드" />
      <AppButton type="submit" variant="primary" size="large" loading={busy} disabled={!code.trim()}>들어가기</AppButton>
    </form>
    {why && <p className={styles.why} role="alert">{why}</p>}
  </main>;
}
