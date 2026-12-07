"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import styles from "./settings-detail.module.css";

/*
 * 계정 보호 — 참고 앱 실측 12-3-a: 흰 카드 하나에 줄 3개(52 · 구분선) — 2단계 인증(값 ›) · 로그인된 기기(값 'n개' ›) · 앱 잠금(값 ›). 값 글 ≈15 회색.
 * 앱 잠금은 기기 잠금을 빌려 쓰는 앱 기능이라 웹에서는 켜고 끌 것이 없다 — 값 '앱에서'만(꺾쇠 없음).
 */
export function Protection() {
  const [factor, setFactor] = useState<boolean | null>(null);
  const [devices, setDevices] = useState<number | null>(null);
  useEffect(() => {
    void fetch("/api/account/authenticator", { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).then((data: { enabled?: boolean } | null) => setFactor(typeof data?.enabled === "boolean" ? data.enabled : null)).catch(() => undefined);
    void fetch("/api/account/login-sessions", { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).then((data: { items?: unknown[] } | null) => setDevices(Array.isArray(data?.items) ? data!.items.length : null)).catch(() => undefined);
  }, []);
  return <div className={`${styles.card} ${styles.rows}`} data-protection="">
    <Link className={styles.row} href="/plan/my/protection/two-factor" data-protection-row="two-factor">
      <span className={styles.label}>2단계 인증</span><span className={styles.value15}>{factor === null ? "" : factor ? "인증 앱 사용 중" : "꺼짐"}</span><ChevronRight className={styles.chev} aria-hidden="true" />
    </Link>
    <Link className={styles.row} href="/plan/my/protection/devices" data-protection-row="devices">
      <span className={styles.label}>로그인된 기기</span><span className={styles.value15}>{devices === null ? "" : `${devices}개`}</span><ChevronRight className={styles.chev} aria-hidden="true" />
    </Link>
    <div className={styles.row} aria-disabled="true" data-protection-row="app-lock">
      <span className={styles.label}>앱 잠금</span><span className={styles.value15}>앱에서</span>
    </div>
  </div>;
}
