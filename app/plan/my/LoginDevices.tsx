"use client";

import { useCallback, useEffect, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import styles from "./settings-detail.module.css";

/*
 * 로그인된 기기 — 참고 앱 login-devices · login_session_revoke(id) · login_session_revoke_others().
 * 모양은 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json): 흰 바탕 · 선으로 나눈 줄(파란 선 아이콘 · 기기 이름 16 + 마지막 사용 13 · 줄 끝 위험 글 '끊기' 44) · 맨 아래 테두리 줄 '다른 기기 모두 로그아웃'(위험 글) + 확인 창.
 *   예전 모양은 명세 23 C-11 '로그인된 기기' 대입(회색 바탕 · 흰 카드 row_group).
 * 확인 창 = 같은 묶음의 시트 틀(button.confirm_destructive — 위험 단추는 accentDanger).
 */
type Item = { id: string; label: string; lastSeen: string; current: boolean };
export function LoginDevices() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [failed, setFailed] = useState("");
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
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
  return <div className={styles.protPage} data-login-devices="">
    <div className={styles.protList}>
      {items.map((item) => <div key={item.id} className={styles.protItem} data-device={item.current ? "current" : "other"}>
        <MonitorSmartphone className={styles.protIcon} aria-hidden="true" />
        <span className={styles.protText}><b className={styles.protName}>{item.label}{item.current ? " · 이 기기" : ""}</b><span className={styles.protSub}>{item.lastSeen}</span></span>
        {item.current ? null : <button type="button" className={styles.protCut} onClick={() => void call("/api/account/login-sessions", "DELETE", { id: item.id }, `${item.label}에서 로그아웃했어요.`)} disabled={busy}>끊기</button>}
      </div>)}
    </div>
    <button type="button" className={styles.protDanger} onClick={() => setAsk(true)} disabled={busy || others === 0} data-revoke-others="">다른 기기 모두 로그아웃</button>
    <p className={styles.protSaved} role="status">{note}</p>
    {ask ? <>
      <div className={styles.scrim} onClick={() => setAsk(false)} aria-hidden="true" />
      <div className={styles.sheet} role="alertdialog" aria-modal="true" aria-label="다른 기기 모두 로그아웃">
        <div className={styles.sheetHead}><h2>다른 기기 모두 로그아웃</h2></div>
        <p className={styles.sheetMono}>이 기기만 남기고 {others}개 기기에서 로그아웃해요.</p>
        <button type="button" className={`${styles.sheetRow} ${styles.protDangerText}`} onClick={() => { setAsk(false); void call("/api/account/login-sessions/revoke-others", "POST", undefined, "다른 기기에서 모두 로그아웃했어요."); }}>로그아웃</button>
        <button type="button" className={styles.sheetRow} onClick={() => setAsk(false)}>취소</button>
      </div>
    </> : null}
  </div>;
}
