"use client";

import { Check } from "lucide-react";
import { VISITOR_NOTICE } from "../lib/cs-reply/copy";
import consentList from "./consent-list.module.css";
import styles from "./public-landing-ai-reply.module.css";

/*
 * 공개 홈페이지 문의 양식의 AI 답 초안 안내 · 고르는 칸(lib/cs-reply — 사장님이 켠 홈페이지만, components/public-landing-client.tsx).
 *   안내 근거(notice): 안내 한 줄 + '쓰지 않기'(고르면 AI 에 보내지 않음). 동의 근거(consent): 동의 안내 + '동의(선택)'(고르지 않으면 보내지 않음).
 *   자세한 다섯 가지(받는 곳 · 나라 · 항목 · 기간 · 거부)는 아래 처리방침 전문 끝에 코드가 붙인다(lib/cs-reply/transfer.ts).
 * 고르는 줄은 같은 양식의 개인정보 동의 줄과 같은 모양(공용 동의 목록의 동그란 체크 — components/consent-list.module.css)을 쓴다.
 * 화면 규칙: scripts/ui-rules.d/inquiry-reply.mjs(/dev/inquiry-reply 의 visitor 장면)
 */
export function PublicReplyNoticeBlock({ basis, refused, onChange }: { basis: "notice" | "consent"; refused: boolean; onChange: (refused: boolean) => void }) {
  const asConsent = basis === "consent";
  return <div className={styles.notice} data-ai-reply-notice={basis}>
    <p>{asConsent ? VISITOR_NOTICE.lineConsent : VISITOR_NOTICE.line}</p>
    <div className={consentList.list}>
      <label className={consentList.row}>
        <input type="checkbox" checked={asConsent ? !refused : refused} onChange={(event) => onChange(asConsent ? !event.target.checked : event.target.checked)} data-ai-reply-choice="" />
        <span className={consentList.check} aria-hidden="true" data-ai-reply-mark=""><Check /></span>
        <span className={consentList.text}><span>{asConsent ? VISITOR_NOTICE.optIn : VISITOR_NOTICE.optOut}</span><small>{asConsent ? VISITOR_NOTICE.optInNote : VISITOR_NOTICE.refusedNote}</small></span>
      </label>
    </div>
  </div>;
}
