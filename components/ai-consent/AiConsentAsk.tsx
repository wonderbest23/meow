"use client";

import { useId, useState } from "react";
import { aiConsentTo } from "../../lib/consent/ai-consent-text";
import { useT } from "../../lib/i18n/client";
import type { AiTransferNotice } from "../../lib/platform-legal/domain";
import { DocLink } from "../doc-sheet";
import { AiConsentSummary } from "./AiConsentSummary";
import ask from "./ai-consent-ask.module.css";

/*
 * AI 국외 이전 동의를 묻는 부분 — 동의 단계 화면(AiConsentStep)과 시트(AiConsentHost)가 이 셋을 같이 쓴다. 한쪽만 고쳐지지 않는다.
 *   한 줄(무엇을 · 어디에 · 어느 나라)  →  단추 둘(누르면 바로)  →  작은 링크 둘(자세히 · 처리방침)
 * 동의할 것이 하나라 체크 칸이 없다: 단추 이름이 '동의하고 시작'인데 칸까지 누르게 하면 같은 동의를 두 번 한다(2026-12-30 사장님).
 *   동의가 여럿인 가입 양식 · 결제는 그대로 줄마다 따로 체크한다(components/consent-list.tsx).
 * 거절은 동의와 같은 크기의 단추다. 받는 곳 · 나라는 접지 않고, 나머지(항목 · 목적 · 보유 기간)는 '자세히' 한 번에 다 펼친다.
 * 모양은 ChatGPT 화면을 잰 값(lib/look/consent-ask.json). 규칙 시험: scripts/rule-consent-one-tap.test.ts
 */
type Place = "step" | "sheet";

export function AiConsentLine({ notice, className }: { notice: AiTransferNotice; className?: string }) {
  const tr = useT();
  return <p className={`${ask.whole} ${className ?? ask.line}`} data-ai-consent-line="">{tr("aiStep.line", aiConsentTo(notice))}</p>;
}

export function AiConsentButtons({ place, saving, onAgree, onDecline }: { place: Place; saving: boolean; onAgree: () => void; onDecline: () => void }) {
  const tr = useT(), step = place === "step";
  return <div className={ask.buttons} data-place={place}>
    <button type="button" className={`${ask.pill} ${ask.no}`} onClick={onDecline} disabled={saving} {...(step ? { "data-ai-consent-step-decline": "" } : { "data-ai-consent-decline": "" })}>{tr("aiStep.decline")}</button>
    <button type="button" className={`${ask.pill} ${ask.yes}`} onClick={onAgree} disabled={saving} {...(step ? { "data-ai-consent-step-agree": "" } : { "data-ai-consent-agree": "" })}>{tr(saving ? "aiStep.saving" : "aiStep.agree")}</button>
  </div>;
}

/** 거절한 뒤 안내의 [확인] — 같은 검정 단추 하나 */
export function AiConsentDone({ place, onDone }: { place: Place; onDone: () => void }) {
  const tr = useT();
  return <div className={ask.buttons} data-place={place}>
    <button type="button" className={`${ask.pill} ${ask.yes}`} onClick={onDone} {...(place === "step" ? { "data-ai-consent-step-continue": "" } : { "data-ai-consent-close": "" })}>{tr("aiStep.ok")}</button>
  </div>;
}

export function AiConsentMore({ notice, place }: { notice: AiTransferNotice; place: Place }) {
  const tr = useT(), id = useId();
  const [open, setOpen] = useState(false);
  return <div className={ask.more} data-place={place} data-ai-consent-links="">
    <div className={ask.links}>
      <button type="button" className={ask.link} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} data-ai-consent-more="">{tr(open ? "aiStep.fold" : "aiStep.more")}</button>
      <DocLink className={ask.link} href={notice.policyHref} title={tr("aiStep.policyTitle")}>{tr("aiStep.policy")}</DocLink>
    </div>
    <div id={id} className={ask.details} hidden={!open}><AiConsentSummary notice={notice} look={place === "sheet" ? "sheet" : "list"} whole /></div>
  </div>;
}
