"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createConsentFetch, registerConsentBridge, type ConsentAnswer, type ConsentFetch } from "../../lib/consent/ai-consent-client";
import { aiConsentSheetReason, aiConsentStepHref, skipMarkedNow, type AiConsentSheetReason } from "../../lib/consent/ai-consent-step";
import { AI_CONSENT_LEAD } from "../../lib/consent/ai-consent-text";
import { aiConsentEntryScreen } from "../../lib/consent/ai-routes";
import type { AiTransferNotice } from "../../lib/platform-legal/domain";
import { AiConsentSummary } from "./AiConsentSummary";
import styles from "./ai-consent.module.css";
import theme from "../workspace-theme.module.css";

/*
 * AI 국외 이전 동의 시트 — 모든 화면(app/layout.tsx)에 붙는다. 시트는 '가입 · 로그인 단계를 거칠 수 없는 길'에만 뜬다.
 * 언제(2026-12-06 사장님: "왜 안내 팝업이 가입할 때 안 나오고 … 하단 팝업 형태로 왜 뜨냐"):
 *   로그인한 계정 · 대화 화면(AI_CONSENT_ENTRY_SCREENS) → 시트 없음. 기록이 없으면 서버 문(middleware)이 화면 대신 동의 단계(/account/ai-consent)로 보낸다.
 *     서버 문이 못 본 경우(로그인 토큰이 막 갱신됨 등)에는 들어올 때 여기서 동의 단계로 보낸다. 거기서 '동의하지 않음'을 골랐으면 보내지 않고 쓴 말만 돌려준다
 *   시트로 남는 길 = lib/consent/ai-consent-step.ts 의 AI_CONSENT_SHEET_PATHS 표(로그인 전 손님 · 내 설정 스위치 · 대화 화면 밖의 AI 기능). 그 밖의 까닭으로는 열지 않는다
 * 화면마다 고치지 않는다: window.fetch 를 한 번 감싸(lib/consent/ai-consent-client.ts) AI 길로 가는 요청을 동의 전까지 붙잡는다.
 * 글(받는 곳 · 나라 · 항목 · 목적 · 보관)은 서버가 처리방침과 같은 자료(aiTransferNotice)에서 만들어 준다 — 여기서 쓰지 않는다(요약 부품 AiConsentSummary).
 *   [동의하고 시작] → 서버에 동의 기록 → 붙잡아 둔 요청을 보낸다
 *   [동의하지 않음] → 요청을 보내지 않는다. AI 없이 할 수 있는 것을 보여 준다(화면은 그대로 쓸 수 있다)
 * 모양: 위(손잡이 · 제목 · 요약)는 스크롤 칸, 단추 줄은 아래에 붙는다. 열 때 초점은 제목 — 아래 링크로 가면 아이폰 사파리가 그쪽으로 내려 열어 위가 잘렸다.
 * 규칙 시험: scripts/ai-consent-step.test.ts · scripts/ai-transfer-consent.test.ts · scripts/measured-values-2.test.ts · 화면 scripts/ui-rules.d/sheet-open-top.mjs
 */
type Status = { agreed: boolean; version: string; account?: boolean; notice: AiTransferNotice };
type View = { step: "ask" | "declined"; status: Status; saving: boolean; failed: string | null; reason: AiConsentSheetReason };

const here = () => `${window.location.pathname}${window.location.search}`;
/** 대화 화면의 계정 — 시트 대신 동의 단계로. '동의하지 않음'을 고른 세션이면 보내지 않는다(돌고 돌지 않는다) */
const toStep = () => { if (!skipMarkedNow(document.cookie)) window.location.replace(aiConsentStepHref(here())); };

export function AiConsentHost() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<View | null>(null);
  const waiter = useRef<((answer: ConsentAnswer) => void) | null>(null);
  const latest = useRef<Status | null>(null);
  const consentFetch = useRef<ConsentFetch | null>(null);
  const pathname = usePathname();
  const onEntryScreen = useRef(false);

  useEffect(() => {
    const win = window as typeof window & { __oneulAiConsentFetch?: boolean };
    if (win.__oneulAiConsentFetch) { const had = window.fetch as Partial<ConsentFetch>; if (typeof had.enter === "function") consentFetch.current = had as ConsentFetch; return; }
    win.__oneulAiConsentFetch = true;
    const base = window.fetch.bind(window);
    const readStatus = async (): Promise<Status | null> => {
      const response = await base("/api/consent/ai", { cache: "no-store", credentials: "same-origin" }).catch(() => null);
      if (!response?.ok) return null;
      const body = await response.json().catch(() => null) as Status | null;
      if (body) latest.current = body;
      return body;
    };
    const ask = async (viaSetting: boolean): Promise<ConsentAnswer> => {
      const status = latest.current ?? await readStatus();
      if (!status) return "declined";
      // 시트로 남는 길(표)인지 먼저 — 로그인한 계정이 대화 화면에 있으면 시트 대신 동의 단계로
      const reason = aiConsentSheetReason({ viaSetting, account: Boolean(status.account), entryScreen: aiConsentEntryScreen(window.location.pathname) });
      if (!reason) { toStep(); return "declined"; }
      return new Promise<ConsentAnswer>((resolve) => { waiter.current = resolve; setView({ step: "ask", status, saving: false, failed: null, reason }); });
    };
    const wrapped = createConsentFetch(base, {
      origin: window.location.origin, status: async () => Boolean((await readStatus())?.agreed), ask: () => ask(false),
      entry: async () => { const status = await readStatus(); return status ? { agreed: Boolean(status.agreed), account: Boolean(status.account) } : null; },
    });
    window.fetch = wrapped;
    consentFetch.current = wrapped;
    registerConsentBridge({ ask: () => ask(true), setAgreed: (value) => wrapped.setAgreed(value) });
  }, []);

  // 대화 화면에 들어올 때 한 번 — 위 effect(붙잡기 걸기)보다 뒤에 돈다. 같은 화면 안에서 주소만 바뀌면 다시 보지 않는다
  useEffect(() => {
    const on = aiConsentEntryScreen(pathname), was = onEntryScreen.current;
    onEntryScreen.current = on;
    if (on && !was) void consentFetch.current?.enter().then((result) => { if (result === "step") toStep(); });
    if (!on && was) consentFetch.current?.leave();
  }, [pathname]);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (view && !node.open) {
      // 열 때 초점은 맨 위 제목으로(dialog 는 autofocus 가 붙은 곳에 초점을 준다) — 안쪽 스크롤은 0 에서. 아래 링크 · 단추로 가면 사파리가 그쪽으로 내려 연다
      node.querySelector("#ai-consent-title")?.setAttribute("autofocus", "");
      node.showModal?.();
    }
    if (view && node.open) {
      node.querySelector<HTMLElement>("#ai-consent-title")?.focus({ preventScroll: true });
      const top = () => { node.scrollTop = 0; const body = node.querySelector<HTMLElement>("[data-ai-consent-body]"); if (body) body.scrollTop = 0; };
      top();
      window.requestAnimationFrame(top);
    }
    if (!view && node.open) node.close();
  }, [view?.step, view]);

  const answer = (value: ConsentAnswer) => { const resolve = waiter.current; waiter.current = null; resolve?.(value); };

  const agree = async () => {
    if (!view || view.saving) return;
    setView({ ...view, saving: true, failed: null });
    const response = await fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: view.status.version }) }).catch(() => null);
    if (!response?.ok) {
      const body = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setView({ ...view, saving: false, failed: body?.error?.message ?? "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요." });
      return;
    }
    latest.current = { ...view.status, agreed: true };
    setView(null);
    answer("agreed");
  };

  const decline = () => {
    if (!view) return;
    answer("declined");
    setView({ ...view, step: "declined", saving: false, failed: null });
  };

  const close = () => { if (waiter.current) answer("declined"); setView(null); };

  const notice = view?.status.notice;
  return <dialog ref={dialog} className={`${theme.tokens} ${styles.sheet}`} aria-labelledby="ai-consent-title" data-ai-consent={view?.step ?? undefined} data-ai-consent-reason={view?.reason}
    onCancel={(event) => { event.preventDefault(); if (view?.step === "ask") decline(); else close(); }}>
    {view && notice && (view.step === "ask" ? <>
      <div className={styles.body} data-ai-consent-body="">
        <span className={styles.handle} aria-hidden="true" data-ai-consent-handle="" />
        <h2 id="ai-consent-title" className={styles.title} tabIndex={-1}>AI에 보내기 전에 동의해 주세요</h2>
        <p className={styles.lead}>{AI_CONSENT_LEAD}</p>
        <hr className={styles.rule} />
        <AiConsentSummary notice={notice} look="sheet" />
        {view.failed && <p className={styles.failed} role="alert">{view.failed}</p>}
      </div>
      <div className={styles.foot}>
        <div className={styles.actions}>
          <button type="button" className={styles.no} onClick={decline} disabled={view.saving} data-ai-consent-decline="">동의하지 않음</button>
          <button type="button" className={styles.yes} onClick={() => void agree()} disabled={view.saving} data-ai-consent-agree="">{view.saving ? "저장하는 중" : "동의하고 시작"}</button>
        </div>
      </div>
    </> : <>
      <div className={styles.body} data-ai-consent-body="">
        <span className={styles.handle} aria-hidden="true" data-ai-consent-handle="" />
        <h2 id="ai-consent-title" className={styles.title} tabIndex={-1}>AI 없이 할 수 있어요</h2>
        <p className={styles.lead}>{notice.refusal} 내 설정에서 언제든 동의할 수 있어요.</p>
        <hr className={styles.rule} />
        <ol className={styles.steps}>{notice.freeActions.map((line, index) => <li key={line}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span><span>{line}</span></li>)}</ol>
      </div>
      <div className={styles.foot}>
        <button type="button" className={styles.single} onClick={close} data-ai-consent-close="">확인</button>
      </div>
    </>)}
  </dialog>;
}
