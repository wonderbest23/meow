"use client";

import { useCallback, useEffect, useState } from "react";
import styles from "./settings-detail.module.css";
import { useBackLayer } from "../../../lib/client/back-stack";

/*
 * 로그인된 기기 — 참고 앱 login-devices · login_session_revoke(id) · login_session_revoke_others().
 * 대입: 명세 23 C-11 '로그인된 기기'(row_group 줄: 기기 이름 16 medium + 마지막 사용 14 textSecondary · 이 기기 표시 · 맨 아래 위험 글 단추 '다른 기기 모두 로그아웃' accentDanger + 확인 창).
 * 확인 창 = 같은 묶음의 시트 틀(button.confirm_destructive — 위험 단추는 accentDanger).
 */
type Item = { id: string; label: string; lastSeen: string; current: boolean };
export function LoginDevices() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState("");
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // 안드로이드 뒤로 단추(lib/client/back-stack.ts)
  useBackLayer(ask, () => { if (!busy) setAsk(false); });
  const load = useCallback(() => fetch("/api/account/login-sessions", { cache: "no-store" }).then(async (res) => { const data = await res.json().catch(() => null) as { items?: Item[]; error?: { message?: string } } | null; if (res.ok && data?.items) setItems(data.items); else setFailed(data?.error?.message ?? "지금은 기기 목록을 읽지 못했어요."); }).catch(() => setFailed("지금은 기기 목록을 읽지 못했어요.")), []);
  useEffect(() => { void load(); }, [load]);
  const call = async (url: string, method: string, body?: unknown, done?: string) => {
    setBusy(true); setNote("");
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }).catch(() => null);
    const data = res ? await res.json().catch(() => null) as { error?: { message?: string } } | null : null;
    setBusy(false);
    setNote(res?.ok ? done ?? "" : data?.error?.message ?? "지금은 끊지 못했어요. 잠시 후 다시 눌러 주세요.");
    if (res?.ok) await load();
  };
  if (failed && !items) return <p className={styles.empty} role="alert">{failed}</p>;
  if (!items) return <p className={styles.empty} role="status">불러오는 중…</p>;
  const others = items.filter((item) => !item.current).length;
  return <div data-login-devices="">
    <div className={`${styles.card} ${styles.rows}`}>
      {items.map((item) => <div key={item.id} className={styles.row} data-device={item.current ? "current" : "other"}>
        <span className={styles.two}><b>{item.label}{item.current ? " · 이 기기" : ""}</b><span>{item.lastSeen}</span></span>
        {item.current ? null : <button type="button" className={styles.danger} style={{ width: "auto", minHeight: 44 }} onClick={() => void call("/api/account/login-sessions", "DELETE", { id: item.id }, `${item.label}에서 로그아웃했어요.`)} disabled={busy}>끊기</button>}
      </div>)}
    </div>
    <div className={styles.card} style={{ marginTop: 24 }}>
      <button type="button" className={styles.danger} onClick={() => setAsk(true)} disabled={busy || others === 0} data-revoke-others="">다른 기기 모두 로그아웃</button>
    </div>
    <p className={styles.status} role="status">{note}</p>
    {ask ? <>
      <div className={styles.scrim} onClick={() => setAsk(false)} aria-hidden="true" />
      <div className={styles.sheet} role="alertdialog" aria-modal="true" aria-label="다른 기기 모두 로그아웃">
        <div className={styles.sheetHead}><h2>다른 기기 모두 로그아웃</h2></div>
        <p className={styles.sheetMono}>이 기기만 남기고 {others}개 기기에서 로그아웃해요.</p>
        <button type="button" className={styles.sheetRow} style={{ color: "#f96e6e", fontWeight: 500 }} onClick={() => { setAsk(false); void call("/api/account/login-sessions/revoke-others", "POST", undefined, "다른 기기에서 모두 로그아웃했어요."); }}>로그아웃</button>
        <button type="button" className={styles.sheetRow} onClick={() => setAsk(false)}>취소</button>
      </div>
    </> : null}
  </div>;
}
