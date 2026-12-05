"use client";

import { useEffect, useState } from "react";
import { consentBridge } from "../../lib/consent/ai-consent-client";
import { t, type Locale } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/client";
import styles from "../../app/plan/my/my.module.css";

/*
 * 내 설정의 'AI 국외 이전 동의' — 참고 앱 '계정 보호 → 앱 잠금' 실측 구조(저장소 밖 명세 10 §12-3):
 *   내 설정 줄    아이콘 + 이름 + 오른쪽 회색 값(15 #7D7D7D) + › → 하위 화면(/plan/my/ai-consent)   ← AiConsentValue
 *   하위 화면     흰 카드 스위치 줄(제목 17 #000 + 설명 14 #7F7F7F + 오른쪽 스위치 52, 켜짐 #5693F0 · 꺼짐 #DCDCDC) ← AiConsentSwitch
 *                 스위치 아래 가운데 한 줄 = 알림 화면 알약 아래 설명(2-7-3: 13 #B2B2B2)
 * 끄면 철회 — 서버 기록(쿠키 · 계정 기록)을 지우고, 다음에 AI 를 쓰려 할 때 동의 시트가 다시 뜬다. 켜면 같은 동의 시트(AiConsentHost)를 연다.
 * 줄 안 알약 단추(동의 철회 / 동의하기)는 실측에 없는 부품이라 쓰지 않는다. 마이페이지(/plan/me)의 줄은 AiConsentRow 그대로.
 */
type State = { agreed: boolean; agreedAt: string | null } | null;

function useConsentState() {
  const [state, setState] = useState<State>(null);
  const load = async () => {
    const body = await fetch("/api/consent/ai", { cache: "no-store" }).then((res) => res.ok ? res.json() : null).catch(() => null) as State;
    setState(body ? { agreed: Boolean(body.agreed), agreedAt: body.agreedAt ?? null } : null);
  };
  useEffect(() => { void load(); }, []);
  return { state, setState, load };
}

/** 값 글은 화면 언어 표(lib/i18n — 한국어 '동의함' · '동의 안 함') */
const valueText = (state: State, locale: Locale) => state === null ? "" : t(locale, state.agreed ? "my.consent.agreed" : "my.consent.not");

/** 내 설정 줄 오른쪽 회색 값 */
export function AiConsentValue({ className }: { className?: string }) {
  const { state } = useConsentState();
  const locale = useLocale();
  return <span className={className} data-ai-consent-setting={state === null ? "unknown" : state.agreed ? "agreed" : "not"}>{valueText(state, locale)}</span>;
}

/** 하위 화면 스위치 줄 */
export function AiConsentSwitch() {
  const { state, setState, load } = useConsentState();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const withdraw = async () => {
    const ok = await fetch("/api/consent/ai", { method: "DELETE" }).then((res) => res.ok).catch(() => false);
    if (ok) { consentBridge()?.setAgreed(false); setState({ agreed: false, agreedAt: null }); setNote("철회했어요. AI를 쓰려 할 때 다시 물어요."); }
    else setNote("지금은 철회하지 못했어요. 잠시 후 다시 눌러 주세요.");
  };
  const agree = async () => {
    const bridge = consentBridge();
    if (!bridge) { setNote("지금은 동의 창을 열지 못했어요. 잠시 후 다시 눌러 주세요."); return; }
    const answer = await bridge.ask();
    if (answer === "agreed") bridge.setAgreed(true);
    await load();
  };
  const flip = async (next: boolean) => {
    if (busy || state === null) return;
    setBusy(true); setNote(null);
    await (next ? agree() : withdraw());
    setBusy(false);
  };

  const day = state?.agreedAt ? new Date(state.agreedAt).toLocaleDateString("ko-KR") : null;
  const line = state === null ? "상태를 불러오는 중이에요" : state.agreed ? `동의함${day ? ` · ${day}` : ""}` : "꺼져 있으면 AI 기능은 쉬어요";
  return <div className={styles.pillItem} data-ai-consent-setting={state === null ? "unknown" : state.agreed ? "agreed" : "not"} aria-busy={busy || undefined}>
    <div className={styles.switchCard}>
      <label className={styles.switchRow} data-ai-consent-switch="">
        <span className={styles.switchLabel}>
          <span className={styles.switchTitle}>AI 국외 이전 동의</span>
          <span className={styles.switchText} id="ai-consent-switch-line">{line}</span>
        </span>
        <input type="checkbox" role="switch" className={styles.switch} checked={state?.agreed ?? false} disabled={state === null || busy} aria-describedby="ai-consent-switch-line" onChange={(event) => void flip(event.target.checked)} />
      </label>
    </div>
    {note && <p className={styles.pillNote} role="status">{note}</p>}
  </div>;
}
