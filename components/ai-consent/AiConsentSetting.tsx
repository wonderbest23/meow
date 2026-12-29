"use client";

import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { consentBridge } from "../../lib/consent/ai-consent-client";
import { t, type Locale } from "../../lib/i18n";
import { useLocale } from "../../lib/i18n/client";
import type { AiTransferNotice } from "../../lib/platform-legal/domain";
import { AiConsentSummary } from "./AiConsentSummary";
import styles from "../../app/plan/my/my.module.css";

/*
 * 내 설정의 'AI 국외 이전 동의' — 참고 앱 '계정 보호 → 앱 잠금' 실측 구조(저장소 밖 명세 10 §12-3):
 *   내 설정 줄    아이콘 + 이름 + 오른쪽 회색 값(15 #7D7D7D) + › → 하위 화면(/plan/my/ai-consent)   ← AiConsentValue
 *   하위 화면     2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json): 흰 바탕 · 파란 기운 대표 카드(파란 선 아이콘 원 + 제목 18 굵게 + 설명 13 + 오른쪽 스위치 52) ← AiConsentSwitch
 *                 스위치 아래 왼쪽 한 줄(13 회색 — 철회 · 실패 안내). 예전 모양은 실측 12-3-b 흰 카드 스위치 줄(제목 17 · 설명 14)
 * 끄면 철회 — 서버 기록(쿠키 · 계정 기록)을 지우고, 다음에 AI 를 쓰려 할 때 동의 시트가 다시 뜬다. 켜면 같은 동의 시트(AiConsentHost)를 연다.
 * 줄 안 알약 단추(동의 철회 / 동의하기)는 실측에 없는 부품이라 쓰지 않는다. 마이페이지(/plan/me)의 줄은 AiConsentRow 그대로.
 */
type State = { agreed: boolean; agreedAt: string | null; notice?: AiTransferNotice } | null;

function useConsentState() {
  const [state, setState] = useState<State>(null);
  const load = async () => {
    const body = await fetch("/api/consent/ai", { cache: "no-store" }).then((res) => res.ok ? res.json() : null).catch(() => null) as State;
    setState(body ? { agreed: Boolean(body.agreed), agreedAt: body.agreedAt ?? null, notice: body.notice } : null);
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
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const withdraw = async () => {
    const ok = await fetch("/api/consent/ai", { method: "DELETE" }).then((res) => res.ok).catch(() => false);
    if (ok) { consentBridge()?.setAgreed(false); setState((was) => ({ agreed: false, agreedAt: null, notice: was?.notice })); setNote("철회했어요. AI를 쓰려 할 때 다시 물어요."); }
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
  // 이름은 화면 제목에 한 번만 — 카드에는 지금 상태를 적는다(2026-12-29 화면 점검). 읽어 주는 이름은 스위치가 갖는다
  const line = state === null ? "불러오는 중" : state.agreed ? day : "AI 기능을 쓸 수 없어요";
  return <div className={styles.v2} data-ai-consent-setting={state === null ? "unknown" : state.agreed ? "agreed" : "not"} aria-busy={busy || undefined}>
    <label className={styles.v2Hero} data-ai-consent-switch="">
      <span className={styles.v2Badge} aria-hidden="true"><Globe size={22} /></span>
      <span className={styles.v2Text}>
        <span className={styles.v2HeroTitle}>{valueText(state, locale)}</span>
        <span className={styles.v2Line} id="ai-consent-switch-line">{line}</span>
      </span>
      <input type="checkbox" role="switch" className={styles.switch} checked={state?.agreed ?? false} disabled={state === null || busy} aria-describedby="ai-consent-switch-line" aria-label="AI 국외 이전 동의" onChange={(event) => void flip(event.target.checked)} />
    </label>
    {note && <p className={styles.v2Note} role="status">{note}</p>}
    {/* 무엇에 동의한 것인지 — 가입 양식 · 동의 단계와 같은 요약(받는 곳 · 항목 · 목적 · 기간 · 처리방침). 스위치만 있으면 이 화면에서 알 수 없었다(2026-12-29 화면 점검) */}
    {state?.notice && <div className={styles.v2Terms}><AiConsentSummary notice={state.notice} look="list" /></div>}
  </div>;
}
