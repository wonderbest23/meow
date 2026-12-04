"use client";

import { useEffect, useState } from "react";
import { SixCodeInput } from "../../../components/six-code-input";
import styles from "./settings-detail.module.css";

/*
 * 2단계 인증(설정 쪽) — 참고 앱 authenticator_enroll_begin → enroll_confirm(enrollment, code) · authenticator_disable(code) 와 같은 흐름.
 * 꺼짐: 안내 + [시작하기] → QR(로그인 서버가 주는 그림) + 비밀 문자열 + 6칸 코드 + [인증]. 켜짐: 6칸 코드 + [끄기].
 * 대입: 명세 23 C-11 '2단계 인증(설정 쪽)'(코드 = C-5 6칸 · QR 판 = surfaceCard 모서리 20 · 비밀 문자열 상자 = surfaceFillFaint) · 제목 typeStepTitle 22 · 바닥 단추 onboardingCta 328×62.
 */
type State = { kind: "loading" } | { kind: "off" } | { kind: "enroll"; factorId: string; qr: string; secret: string } | { kind: "on" } | { kind: "failed" };
export function TwoFactor() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  useEffect(() => { void fetch("/api/account/authenticator", { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).then((data: { enabled?: boolean } | null) => setState(data && typeof data.enabled === "boolean" ? { kind: data.enabled ? "on" : "off" } : { kind: "failed" })).catch(() => setState({ kind: "failed" })); }, []);

  const send = async (method: "POST" | "PUT" | "DELETE", body?: unknown) => {
    setBusy(true); setError("");
    const res = await fetch("/api/account/authenticator", { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }).catch(() => null);
    const data = res ? await res.json().catch(() => null) as Record<string, unknown> | null : null;
    setBusy(false);
    if (!res?.ok) { setError(((data?.error as { message?: string } | undefined)?.message) ?? "지금은 확인하지 못했어요. 잠시 후 다시 해 주세요."); return null; }
    return data;
  };
  const start = async () => { const data = await send("POST"); if (data && typeof data.factorId === "string") { setCode(""); setState({ kind: "enroll", factorId: data.factorId, qr: String(data.qr), secret: String(data.secret) }); } };
  const confirm = async () => { if (state.kind !== "enroll") return; const data = await send("PUT", { factorId: state.factorId, code }); if (data) { setCode(""); setState({ kind: "on" }); setDone("2단계 인증을 켰어요. 다음 로그인부터 인증 앱의 코드를 물어요."); } };
  const disable = async () => { const data = await send("DELETE", { code }); if (data) { setCode(""); setState({ kind: "off" }); setDone("2단계 인증을 껐어요."); } };

  if (state.kind === "loading") return <p className={styles.empty} role="status">확인하는 중…</p>;
  if (state.kind === "failed") return <p className={styles.empty} role="alert">지금은 확인하지 못했어요. 잠시 후 다시 열어 주세요.</p>;
  return <div data-two-factor={state.kind}>
    {state.kind === "off" ? <>
      <h2 className={styles.stepTitle}>{"로그인할 때\n인증 앱 코드를 한 번 더 물어요"}</h2>
      <p className={styles.stepLine}>비밀번호가 새도 내 휴대폰의 인증 앱 없이는 들어올 수 없어요. Google Authenticator 같은 인증 앱이 필요해요.</p>
      <button type="button" className={styles.cta} onClick={() => void start()} disabled={busy}>시작하기</button>
    </> : state.kind === "enroll" ? <>
      <h2 className={styles.stepTitle}>{"인증 앱에 추가한 뒤\n6자리 코드를 입력해주세요"}</h2>
      <div className={styles.qr}>
        {/* 로그인 서버가 만든 SVG 그림(data:image/svg+xml) — 다른 주소를 불러오지 않는다 */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={state.qr} alt="인증 앱에서 읽을 QR 코드" />
        <span className={styles.secret} aria-label="직접 넣을 비밀 문자열">{state.secret}</span>
      </div>
      <SixCodeInput value={code} onChange={setCode} disabled={busy} />
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <button type="button" className={styles.cta} onClick={() => void confirm()} disabled={busy || code.length !== 6}>인증</button>
    </> : <>
      <h2 className={styles.stepTitle}>{"2단계 인증을 쓰고 있어요"}</h2>
      <p className={styles.stepLine}>끄려면 인증 앱의 6자리 코드를 넣어 주세요. 인증 앱을 잃었으면 고객센터로 알려 주세요.</p>
      <SixCodeInput value={code} onChange={setCode} disabled={busy} />
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
      <button type="button" className={styles.cta} onClick={() => void disable()} disabled={busy || code.length !== 6} data-two-factor-off="">끄기</button>
    </>}
    <p className={styles.status} role="status">{done}</p>
  </div>;
}
