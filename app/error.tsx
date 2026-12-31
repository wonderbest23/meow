"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { retryScreen } from "../lib/client/retry-screen";
import styles from "./not-found.module.css";

/*
 * 화면에서 예상하지 못한 오류가 났을 때 — 예전엔 Next 기본 영어 화면("Application error…")이 떴다.
 * 404 화면과 같은 모양으로, 다시 시도하거나 내 사업으로 돌아갈 수 있게 한다.
 */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className={styles.page}>
      {/* 404 화면과 같이 위에 로고(누르면 처음 화면) — 카드만 떠 있으면 어느 사이트인지 알기 어려웠다 */}
      <Link href="/" className={styles.brand} aria-label="오늘창업 처음 화면"><img src="/today-startup-logo-2026-sm.webp" width="384" height="96" alt="오늘창업" /></Link>
      <section className={styles.card} aria-labelledby="app-error-title">
        <p className={styles.code}>잠시 문제가 생겼어요</p>
        <h1 id="app-error-title">화면을 불러오지 못했어요</h1>
        <p>저장한 내용은 그대로 있어요.</p>
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => retryScreen(error, reset)}>다시 시도</button>
          <Link href="/plan" className={styles.secondary}>내 사업 보기<ChevronRight size={18} aria-hidden="true" /></Link>
        </div>
      </section>
    </main>
  );
}
