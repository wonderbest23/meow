"use client";

import styles from "../app/plan/my/settings-detail.module.css";

/*
 * 6자리 코드 칸 — 참고 앱 2단계 인증 화면(평문 화면 정의 onboarding_second_factor, 명세 23 C-5) 그대로:
 *   칸 6개 · 간격 8 · 칸 49×72(좁으면 (폭−40)/6) · 바탕 surfaceInputField #F3F3F3 · 모서리 16 · 숫자 22 medium 자간 −0.22.
 *   실제 입력칸은 그 위에 투명(0.01) 숫자 키패드 · 6자리 · one-time-code(문자 자동 채움).
 */
export function SixCodeInput({ value, onChange, label = "6자리 코드", disabled }: { value: string; onChange(next: string): void; label?: string; disabled?: boolean }) {
  return <div className={styles.codeWrap} data-six-code="">
    {Array.from({ length: 6 }, (_, index) => <span key={index} className={styles.codeBox} aria-hidden="true">{value[index] ?? ""}</span>)}
    <input className={styles.codeInput} aria-label={label} inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]*" maxLength={6} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value.replace(/\D/g, "").slice(0, 6))} />
  </div>;
}
