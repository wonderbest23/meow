"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ChevronRight, KeyRound, Lock, MonitorSmartphone, ShieldCheck } from "lucide-react";
import { t } from "../../../lib/i18n";
import styles from "./settings-detail.module.css";

/*
 * 계정 보호 — 2차 시안(사장님 2026-12-16 · 값 lib/look/sub-v2-my.json · 규칙 시험 scripts/rule-sub-v2-my.test.ts). 예전 모양은 참고 앱 실측 12-3-a(흰 카드 하나에 줄 3개).
 *   맨 위 상태 카드: 방패 원 + 2단계 인증의 실제 상태 한 줄 + 가는 막대(켜짐 = 가득 · 꺼짐 = 빈 줄). 읽기 전(null) · 못 읽었을 때는 글도 막대도 그리지 않는다(모르는 것을 꺼짐으로 보이지 않게).
 *     막대가 세는 것은 2단계 인증 하나뿐 — 기기 수는 보호 상태가 아니고, 앱 잠금은 앱에서만 켜는 기능이라 웹에서 알 수 없다.
 *   아래 줄 셋은 테두리 줄 하나씩(앞 선 아이콘): 2단계 인증(값 · 꺼져 있으면 파란 '켜기' — 줄 전체가 같은 링크) · 로그인된 기기(값 'n개' ›) · 앱 잠금(값 '앱에서' · 누르는 곳 아님).
 */
export function Protection() {
  const [factor, setFactor] = useState<boolean | null>(null);
  const [devices, setDevices] = useState<number | null>(null);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    void fetch("/api/account/authenticator", { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).then((data: { enabled?: boolean } | null) => setFactor(typeof data?.enabled === "boolean" ? data.enabled : null)).catch(() => undefined).finally(() => setSettled(true));
    void fetch("/api/account/login-sessions", { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).then((data: { items?: unknown[] } | null) => setDevices(Array.isArray(data?.items) ? data!.items.length : null)).catch(() => undefined);
  }, []);
  return <div className={styles.prot} data-protection="">
    {settled && factor === null ? null : <div className={styles.protStatus} data-protection-status={factor === null ? "loading" : factor ? "on" : "off"}>
      <span className={styles.protBadge} aria-hidden="true"><ShieldCheck size={30} strokeWidth={1.8} /></span>
      <p className={styles.protTitle} role="status">{factor === null ? "" : t("ko", factor ? "protection.status.on" : "protection.status.off")}</p>
      <p className={styles.protLine}>{factor === null ? "" : t("ko", factor ? "protection.status.onLine" : "protection.status.offLine")}</p>
      {factor === null ? null : <span className={styles.protBar} aria-hidden="true" data-on={factor ? "" : undefined}><i /></span>}
    </div>}
    <Link className={styles.protRow} href="/plan/my/protection/two-factor" data-protection-row="two-factor">
      <KeyRound className={styles.protIcon} aria-hidden="true" /><span className={styles.label}>2단계 인증</span><span className={styles.value15}>{factor === null ? "" : factor ? "인증 앱 사용 중" : "꺼짐"}</span>
      {factor === false ? <span className={styles.protOn} data-protection-turn-on="">{t("ko", "protection.turnOn")}</span> : <ChevronRight className={styles.chev} aria-hidden="true" />}
    </Link>
    <Link className={styles.protRow} href="/plan/my/protection/devices" data-protection-row="devices">
      <MonitorSmartphone className={styles.protIcon} aria-hidden="true" /><span className={styles.label}>로그인된 기기</span><span className={styles.value15}>{devices === null ? "" : `${devices}개`}</span><ChevronRight className={styles.chev} aria-hidden="true" />
    </Link>
    <div className={styles.protRow} aria-disabled="true" data-protection-row="app-lock">
      <Lock className={styles.protIcon} aria-hidden="true" /><span className={styles.label}>앱 잠금</span><span className={styles.value15}>앱에서</span>
    </div>
  </div>;
}
