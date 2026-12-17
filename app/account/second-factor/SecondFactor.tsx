"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronLeft, Shield } from "lucide-react";
import { SixCodeInput } from "../../../components/six-code-input";
import { AppButton } from "../../../components/app-button";
import styles from "./second-factor.module.css";

/*
 * 로그인 2단계 코드 — 얼개는 참고 앱 2단계 인증 화면(평문 화면 정의 onboarding_second_factor, 명세 23 C-5): 위 머리(방패 + '2단계 인증' · 왼쪽 뒤로 원) · 가운데 제목 두 줄
 *   · 6칸 코드 · 오류 한 줄 · [인증] · 아래 글 링크. 모양은 우리 값(사장님 2026-12-17 남은 화면 맞추기 · lib/look/rest-v2.json): 흰 바탕 · 머리 제목 = 하위 화면 머리줄 값(19 굵게)
 *   · 제목 22 굵게 · [인증] = 공통 단추 주 종류(납작한 파란 단추). 규칙 시험: scripts/rule-rest-v2.test.ts
 * 코드가 맞으면 서버가 로그인 쿠키를 넣고(POST /api/account/factor-proof) 하던 곳(next)으로 간다.
 */
export function SecondFactor({ next }: { next: string }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setError("");
    const res = await fetch("/api/account/factor-proof", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) }).catch(() => null);
    const data = res ? await res.json().catch(() => null) as { error?: { message?: string } } | null : null;
    if (res?.ok) { window.location.assign(next); return; }
    setBusy(false); setCode("");
    setError(data?.error?.message ?? "지금은 확인하지 못했어요. 잠시 후 다시 해 주세요.");
  };
  return <main className={styles.page} data-second-factor="">
    <header className={styles.head}>
      <Link href="/account" aria-label="로그인으로 돌아가기" className={styles.back}><ChevronLeft size={24} aria-hidden="true" /></Link>
      <Shield size={18} aria-hidden="true" /><span className={styles.headTitle}>2단계 인증</span>
    </header>
    <div className={styles.body}>
      <h1 className={styles.title}>{"인증 앱의 6자리 코드를\n입력해주세요"}</h1>
      <SixCodeInput value={code} onChange={setCode} disabled={busy} />
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <AppButton variant="primary" size="large" className={styles.cta} onClick={() => void submit()} disabled={busy || code.length !== 6}>인증</AppButton>
      <Link href="/account/support" className={styles.textLink}>인증 앱을 잃었어요</Link>
    </div>
  </main>;
}
