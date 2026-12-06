"use client";

import { useEffect, useState } from "react";
import { consentBridge } from "../../lib/consent/ai-consent-client";
import styles from "./ai-consent-row.module.css";

/*
 * 내 설정의 'AI 국외 이전 동의' 줄 — 지금 상태 한 줄 + 단추 하나(동의 철회 / 동의하기).
 * 철회하면 서버 기록(쿠키 · 계정 기록)을 지우고, 다음에 AI 를 쓰려 할 때 동의 카드가 다시 뜬다. 동의하기는 같은 카드(AiConsentHost)를 연다.
 * 내 계정의 동의 표(components/account-consents/AccountConsents.tsx)가 이 줄을 AI 자리에 그대로 쓰고, '전문 보기' 주소(docHref)만 넘긴다.
 */
type State = { agreed: boolean; agreedAt: string | null } | null;

export function AiConsentRow({ docHref }: { docHref?: string } = {}) {
  const [state, setState] = useState<State>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = async () => {
    const body = await fetch("/api/consent/ai", { cache: "no-store" }).then((res) => res.ok ? res.json() : null).catch(() => null) as State;
    setState(body ? { agreed: Boolean(body.agreed), agreedAt: body.agreedAt ?? null } : null);
  };
  useEffect(() => { void load(); }, []);

  const withdraw = async () => {
    setBusy(true); setNote(null);
    const ok = await fetch("/api/consent/ai", { method: "DELETE" }).then((res) => res.ok).catch(() => false);
    if (ok) { consentBridge()?.setAgreed(false); setState({ agreed: false, agreedAt: null }); setNote("철회했어요. AI를 쓰려 할 때 다시 물어요."); }
    else setNote("지금은 철회하지 못했어요. 잠시 후 다시 눌러 주세요.");
    setBusy(false);
  };
  const agree = async () => {
    const bridge = consentBridge();
    if (!bridge) return;
    setBusy(true); setNote(null);
    const answer = await bridge.ask();
    if (answer === "agreed") bridge.setAgreed(true);
    await load();
    setBusy(false);
  };

  const day = state?.agreedAt ? new Date(state.agreedAt).toLocaleDateString("ko-KR") : null;
  return <div className={styles.row} data-ai-consent-setting={state === null ? "unknown" : state.agreed ? "agreed" : "not"}>
    <span className={styles.text}>
      <b>AI 국외 이전 동의</b>
      <span>{state === null ? "상태를 불러오는 중이에요" : state.agreed ? `동의함${day ? ` · ${day}` : ""}` : "동의하지 않음 — AI 기능은 쉬어요"}</span>
      {note && <span className={styles.note} role="status">{note}</span>}
      {docHref && <a className={styles.doc} href={docHref}>전문 보기</a>}
    </span>
    {state !== null && (state.agreed
      ? <button type="button" className={styles.button} onClick={() => void withdraw()} disabled={busy} data-ai-consent-withdraw="">동의 철회</button>
      : <button type="button" className={styles.button} onClick={() => void agree()} disabled={busy} data-ai-consent-open="">동의하기</button>)}
  </div>;
}
