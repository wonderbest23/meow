"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { APP_LOCK_AFTER_MS, APP_LOCK_OPEN_KEY, APP_LOCK_TEXT, checkLock, readLock } from "../lib/app-lock";
import { restVars } from "../lib/talk/cards-rest-vars";
import styles from "./app-lock.module.css";
import { useBackLock } from "../lib/client/back-stack";

/*
 * 잠긴 앱 화면 — 앱 잠금을 켠 기기(lib/app-lock.ts)에서만 그린다. 켜지 않았으면 아무것도 그리지 않는다.
 * 구현(실측) — 명세 10 §12-18: 잠기면 앱 내용 대신 빈 흰 화면 + 곧바로 시스템 본인 확인 창(앱이 그린 잠금 화면 없음). 웹의 시스템 창 = WebAuthn(구현(다른 길)).
 * 브라우저가 누름 없이 창을 못 띄우거나 손님이 취소하면 그때만 [잠금 해제] 화면 — 구현(앱 코드) 23-앱코드값 C-1(방패 44 · 제목 17 · 검정 캡슐 44). 값은 lib/talk/cards-rest-values.json lock.
 * 열 때 · 숨겼다가 1분 넘어 돌아올 때 잠근다. 확인되면 이번 창 동안 열림.
 */
export function AppLockGate() {
  const [locked, setLocked] = useState(false);
  const [why, setWhy] = useState("");
  const [asking, setAsking] = useState(true);
  // 안드로이드 뒤로 단추로 잠금을 넘지 못한다 — 잠긴 동안 뒤로는 앱 내리기(lib/client/back-stack.ts)
  useBackLock(locked);
  useEffect(() => {
    const lockIfNeeded = () => { if (readLock(window.localStorage) && window.sessionStorage.getItem(APP_LOCK_OPEN_KEY) !== "1") setLocked(true); };
    lockIfNeeded();
    let hiddenAt = 0;
    const seen = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt >= APP_LOCK_AFTER_MS) { window.sessionStorage.removeItem(APP_LOCK_OPEN_KEY); lockIfNeeded(); }
    };
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, []);
  const unlock = useCallback(async () => {
    const lock = readLock(window.localStorage);
    if (!lock) { setLocked(false); return; }
    setWhy("");
    const ok = await checkLock(lock.credential);
    setAsking(false);
    if (ok) { window.sessionStorage.setItem(APP_LOCK_OPEN_KEY, "1"); setLocked(false); } else setWhy(APP_LOCK_TEXT.failed);
  }, []);
  /* 잠기면 곧바로 시스템 확인 창(실측 12-18) — 못 띄우면(누름 필요 · 취소) [잠금 해제] 화면 */
  useEffect(() => { if (!locked) return; setAsking(true); setWhy(""); void unlock(); }, [locked, unlock]);
  if (!locked) return null;
  return <AppLockScreen why={why} asking={asking} onUnlock={() => void unlock()} />;
}

/** 잠긴 화면 모양만(확인 화면 /dev/talk-cards 도 이것을 그린다) */
export function AppLockScreen({ why, asking = false, onUnlock }: { why: string; asking?: boolean; onUnlock(): void }) {
  if (asking) return <div className={styles.screen} style={restVars("lock")} role="dialog" aria-modal="true" aria-label={APP_LOCK_TEXT.lockedTitle} data-app-lock="" data-app-lock-asking="" />;
  return <div className={styles.screen} style={restVars("lock")} role="dialog" aria-modal="true" aria-labelledby="app-lock-title" data-app-lock="">
    <ShieldCheck className={styles.icon} aria-hidden="true" data-app-lock-icon="" />
    <h1 id="app-lock-title" className={styles.title}>{APP_LOCK_TEXT.lockedTitle}</h1>
    <button type="button" className={styles.go} onClick={onUnlock} data-app-unlock="">{APP_LOCK_TEXT.unlock}</button>
    <p className={styles.why} role="status">{why}</p>
  </div>;
}
