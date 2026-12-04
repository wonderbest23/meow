"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronLeft, Shield } from "lucide-react";
import { SixCodeInput } from "../../../components/six-code-input";
import styles from "../../plan/my/settings-detail.module.css";

/*
 * 로그인 2단계 코드 — 참고 앱 2단계 인증 화면(평문 화면 정의 onboarding_second_factor, 명세 23 C-5) 그대로:
 *   위 머리 가운데 방패 18 + '2단계 인증' 18 medium · 왼쪽 뒤로 44 원(surfaceFlatButton) · 제목 22 medium 자간 −0.24 가운데 '인증 앱의 6자리 코드를\n입력해주세요'
 *   · 6칸 코드(위 52) · 오류 14 accentDanger(위 12) · [인증] 캡슐 onboardingCta 328×62 18 medium(위 40) · 아래 글 단추 15 textTertiary.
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
  return <main style={{ minHeight: "100dvh", background: "#fff", padding: "6px 16px 32px", boxSizing: "border-box" }} data-second-factor="">
    <header style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "center", gap: 4, height: 44 }}>
      <Link href="/account" aria-label="로그인으로 돌아가기" style={{ position: "absolute", left: 0, top: 0, width: 44, height: 44, borderRadius: "50%", background: "#f7f7f7", display: "grid", placeItems: "center", color: "#000" }}><ChevronLeft size={24} aria-hidden="true" /></Link>
      <Shield size={18} aria-hidden="true" /><span style={{ fontSize: 18, fontWeight: 500 }}>2단계 인증</span>
    </header>
    <div style={{ paddingTop: 76 - 52 }}>
      <h1 className={styles.stepTitle}>{"인증 앱의 6자리 코드를\n입력해주세요"}</h1>
      <SixCodeInput value={code} onChange={setCode} disabled={busy} />
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <button type="button" className={styles.cta} onClick={() => void submit()} disabled={busy || code.length !== 6}>인증</button>
      <Link href="/account/support" className={styles.textButton} style={{ textAlign: "center", textDecoration: "none", lineHeight: "39px" }}>인증 앱을 잃었어요</Link>
    </div>
  </main>;
}
