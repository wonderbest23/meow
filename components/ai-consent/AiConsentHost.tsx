"use client";

import { useEffect, useRef, useState } from "react";
import { createConsentFetch, registerConsentBridge, type ConsentAnswer } from "../../lib/consent/ai-consent-client";
import type { AiTransferNotice } from "../../lib/platform-legal/domain";
import styles from "./ai-consent.module.css";

/*
 * 첫 대화 전 AI 국외 이전 동의 카드 — 모든 화면(app/layout.tsx)에 붙는다.
 * 화면마다 고치지 않는다: window.fetch 를 한 번 감싸(lib/consent/ai-consent-client.ts) AI 길로 가는 요청을 동의 전까지 붙잡고, 이 카드를 띄운다.
 * 카드 문구(받는 곳 · 나라 · 항목 · 목적 · 보관)는 서버가 처리방침과 같은 자료(aiTransferNotice)에서 만들어 준다 — 여기서 쓰지 않는다.
 *   [동의하고 시작] → 서버에 동의 기록 → 붙잡아 둔 요청을 보낸다
 *   [동의하지 않음] → 요청을 보내지 않는다. AI 없이 할 수 있는 것을 보여 준다(화면은 그대로 쓸 수 있다)
 * 규칙 시험: scripts/ai-transfer-consent.test.ts · scripts/ui-rules.mjs(375px 넘침 · 동의 · 거부)
 */
type Status = { agreed: boolean; version: string; notice: AiTransferNotice };
type View = { step: "ask" | "declined"; status: Status; saving: boolean; failed: string | null };

export function AiConsentHost() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<View | null>(null);
  const waiter = useRef<((answer: ConsentAnswer) => void) | null>(null);
  const latest = useRef<Status | null>(null);

  useEffect(() => {
    const win = window as typeof window & { __oneulAiConsentFetch?: boolean };
    if (win.__oneulAiConsentFetch) return;
    win.__oneulAiConsentFetch = true;
    const base = window.fetch.bind(window);
    const readStatus = async (): Promise<Status | null> => {
      const response = await base("/api/consent/ai", { cache: "no-store", credentials: "same-origin" }).catch(() => null);
      if (!response?.ok) return null;
      const body = await response.json().catch(() => null) as Status | null;
      if (body) latest.current = body;
      return body;
    };
    const ask = async (): Promise<ConsentAnswer> => {
      const status = latest.current ?? await readStatus();
      if (!status) return "declined";
      return new Promise<ConsentAnswer>((resolve) => { waiter.current = resolve; setView({ step: "ask", status, saving: false, failed: null }); });
    };
    const wrapped = createConsentFetch(base, { origin: window.location.origin, status: async () => Boolean((await readStatus())?.agreed), ask });
    window.fetch = wrapped;
    registerConsentBridge({ ask, setAgreed: (value) => wrapped.setAgreed(value) });
  }, []);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (view && !node.open) node.showModal?.();
    if (!view && node.open) node.close();
  }, [view]);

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
  return <dialog ref={dialog} className={styles.sheet} aria-labelledby="ai-consent-title" data-ai-consent={view?.step ?? undefined}
    onCancel={(event) => { event.preventDefault(); if (view?.step === "ask") decline(); else close(); }}>
    {view && notice && (view.step === "ask" ? <div className={styles.body}>
      <h2 id="ai-consent-title" className={styles.title}>AI에 보내기 전에 동의해 주세요</h2>
      <p className={styles.lead}>동의하기 전에는 아무것도 AI에 보내지 않아요.</p>
      <dl className={styles.rows} data-ai-consent-row="">
        <div><dt>받는 곳</dt><dd><ul className={styles.vendors}>{notice.rows.map((row) => <li key={row.id}>
          <b data-ai-consent-to="">{row.to}</b> · <span data-ai-consent-country="">{row.country}</span><span className={styles.when}>{row.when}</span>
        </li>)}</ul></dd></div>
        <div><dt>보내는 것</dt><dd data-ai-consent-items="">{notice.rows[0]?.items}</dd></div>
        <div><dt>쓰는 곳</dt><dd>{notice.rows[0]?.purpose}</dd></div>
        <div><dt>보관</dt><dd>{notice.rows[0]?.retention}</dd></div>
      </dl>
      <p className={styles.small} data-ai-consent-server="">{notice.workServer.to} · {notice.workServer.country}: {notice.workServer.line}</p>
      <a className={styles.more} href={notice.policyHref} target="_blank" rel="noopener">자세히 보기</a>
      {view.failed && <p className={styles.failed} role="alert">{view.failed}</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={() => void agree()} disabled={view.saving} data-ai-consent-agree="">{view.saving ? "저장하는 중" : "동의하고 시작"}</button>
        <button type="button" className={styles.secondary} onClick={decline} disabled={view.saving} data-ai-consent-decline="">동의하지 않음</button>
      </div>
    </div> : <div className={styles.body}>
      <h2 id="ai-consent-title" className={styles.title}>AI 없이 할 수 있어요</h2>
      <ul className={styles.list}>{notice.freeActions.map((line) => <li key={line}>{line}</li>)}</ul>
      <p className={styles.small}>{notice.refusal} 내 설정에서 언제든 동의할 수 있어요.</p>
      <div className={styles.actions}>
        <button type="button" className={styles.primary} onClick={close} data-ai-consent-close="">확인</button>
      </div>
    </div>)}
  </dialog>;
}
