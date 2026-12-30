"use client";

import { useEffect, useState } from "react";
import { DEFAULT_LOGO } from "../site-header";
import theme from "../workspace-theme.module.css";
import accountStyles from "../../app/account/Account.module.css";
import { consentBridge } from "../../lib/consent/ai-consent-client";
import { AI_CONSENT_STEP_API, aiConsentAgreePress } from "../../lib/consent/ai-consent-step";
import { safeNextPath } from "../../lib/http/safe-next";
import { useT } from "../../lib/i18n/client";
import type { MessageKey } from "../../lib/i18n/messages/ko";
import type { AiTransferNotice } from "../../lib/platform-legal/domain";
import { AiConsentButtons, AiConsentDone, AiConsentLine, AiConsentMore } from "./AiConsentAsk";
import styles from "./ai-consent-step.module.css";

/*
 * AI 국외 이전 동의 단계 — 로그인 직후, 대화 화면에 들어가기 전에 한 화면(2026-12-06 사장님: "왜 안내 팝업이 가입할 때 안 나오고 … 하단 팝업 형태로 왜 뜨냐").
 * 간편 가입(구글 · 카카오 · 애플) · 동의 기록이 없는 계정을 서버 문(middleware → lib/consent/ai-consent-step.ts)이 여기로 보낸다. 앱 · 웹 같은 화면.
 * 모양은 ChatGPT 휴대폰 화면 그대로(2026-12-30 사장님: "디자인도 한줄 깔끔하게딱 나오게해 … GPT그대로카피해버려" — 값은 lib/look/consent-ask.json):
 *   왼쪽 위 로고 · 큰 제목 한 줄 · 설명 한 줄 · 넓은 단추 둘 · 아래 작은 링크 둘(자세히 · 처리방침). 묻는 부분은 시트와 같은 부품(AiConsentAsk).
 * 글은 서버 자료(GET /api/consent/ai 의 notice = 처리방침과 같은 aiTransferNotice) 그대로 — 여기서 짓지 않는다.
 *   [동의하고 시작] → 체크 칸 없이 바로 동의 기록(POST /api/consent/ai, 보여 준 문구 버전) → 가려던 곳으로
 *   [동의하지 않고 계속] → '동의하지 않음' 표시(이 세션만 — AI 길은 닫힌 그대로) → AI 없이 할 수 있는 것 → [확인] → 가려던 곳으로
 * 규칙 시험: scripts/ai-consent-step.test.ts S5 · scripts/rule-consent-one-tap.test.ts · scripts/rule-no-silent-press.test.ts · 화면 scripts/ui-rules.d/ai-consent-step.mjs
 */
type Status = { agreed: boolean; version: string; account?: boolean; notice: AiTransferNotice };
/* 안내 글은 번역 표 열쇠로 들고 있다가 그릴 때 읽는다(서버가 준 글은 그대로) */
const LOAD_FAILED: MessageKey = "aiStep.loadFailed", SAVE_FAILED: MessageKey = "aiStep.saveFailed";
const OWN: readonly string[] = [LOAD_FAILED, SAVE_FAILED];

export function AiConsentStep({ next }: { next: string | null }) {
  const tr = useT();
  const back = safeNextPath(next) ?? "/plan";
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    void fetch("/api/consent/ai", { cache: "no-store", credentials: "same-origin" })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: Status | null) => {
        if (!alive) return;
        if (!body?.notice?.rows?.length) { setProblem(LOAD_FAILED); return; }
        // 그사이 다른 탭 · 기기에서 동의했다 — 묻지 않고 가려던 곳으로
        if (body.agreed) { window.location.replace(back); return; }
        setStatus(body);
      })
      .catch(() => { if (alive) setProblem(LOAD_FAILED); });
    return () => { alive = false; };
  }, [back]);

  const agree = async () => {
    if (aiConsentAgreePress({ ready: Boolean(status), busy }) !== "save" || !status) return;
    setBusy(true); setProblem(null);
    const response = await fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: status.version }) }).catch(() => null);
    if (!response?.ok) {
      const body = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setProblem(body?.error?.message ?? SAVE_FAILED);
      setBusy(false);
      return;
    }
    consentBridge()?.setAgreed(true);
    window.location.replace(back);
  };

  const decline = async () => {
    if (!status || busy) return;
    setBusy(true); setProblem(null);
    await fetch(AI_CONSENT_STEP_API, { method: "POST", credentials: "same-origin" }).catch(() => null);
    setBusy(false);
    setDeclined(true);
  };

  const notice = status?.notice;
  const said = problem && OWN.includes(problem) ? tr(problem as MessageKey) : problem;
  return <main className={`${theme.tokens} ${accountStyles.page} account-page plan-ui`} data-ai-consent-step={declined ? "declined" : notice ? "ask" : "loading"}>
    <section className={styles.step} aria-labelledby="ai-consent-step-title">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className={styles.logo} src={DEFAULT_LOGO.src} alt={tr("aiStep.logo")} width={DEFAULT_LOGO.width} height={DEFAULT_LOGO.height} />
      <header className={styles.head}>
        <h1 id="ai-consent-step-title" className={styles.title}>{tr(declined ? "aiStep.title.declined" : "aiStep.title")}</h1>
        {!notice ? null : declined ? <p className={styles.sub}>{tr("aiStep.later")}</p> : <AiConsentLine notice={notice} />}
      </header>
      {!notice ? <p className={problem ? styles.problem : styles.loading} role={problem ? "alert" : "status"}>{said ?? tr("aiStep.loading")}</p>
        : declined ? <>
          <ol className={styles.steps}>{notice.freeActions.map((line, index) => <li key={line}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span><span>{line}</span></li>)}</ol>
          <AiConsentDone place="step" onDone={() => window.location.replace(back)} />
        </> : <>
          <AiConsentButtons place="step" saving={busy} onAgree={() => void agree()} onDecline={() => void decline()} />
          {problem ? <p className={styles.problem} role="alert">{said}</p> : null}
          <AiConsentMore notice={notice} place="step" />
        </>}
    </section>
  </main>;
}
