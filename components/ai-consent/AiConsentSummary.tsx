"use client";

import { useId, useState } from "react";
import { AI_CONSENT_ROW_NAMES } from "../../lib/consent/ai-consent-text";
import type { AiTransferNotice } from "../../lib/platform-legal/domain";
import { DocLink } from "../doc-sheet";
import styles from "./ai-consent.module.css";

/*
 * AI 국외 이전 동의 — 받는 곳 · 보내는 것 · 쓰는 곳 · 보관 요약(2026-12-06 사장님: 글이 벽처럼 길고 시트 위가 잘렸다).
 * 가입 양식 · 동의 단계 화면 · 시트로 남는 길이 이 부품 하나를 쓴다. 항목과 값은 서버 자료(aiTransferNotice — 처리방침과 같은 자료) 그대로이고,
 * 보이는 모양만 바꾼다: 접힌 동안 값은 한 줄씩(긴 글은 줄임표), '자세히'를 누르면 전부 · 받는 곳마다 언제 쓰는지 · 작업 서버 줄 · 처리방침 링크가 열린다.
 * 화면 낭독은 접혀 있어도 값 전체를 읽는다(줄임은 보이는 모양만).
 *   look="sheet": 시트 실측 값(이름 15 #7F7F7F · 값 16 #000 — components/ai-consent/ai-consent.module.css 머리 주석)
 *   look="list" : 가입 양식의 동의 목록 글(작은 회색 — components/consent-list.module.css)
 * 규칙 시험: scripts/ai-consent-step.test.ts S5 · scripts/ai-transfer-consent.test.ts d)
 */
export function AiConsentSummary({ notice, look }: { notice: AiTransferNotice; look: "sheet" | "list" }) {
  const [open, setOpen] = useState(false);
  const detailId = useId();
  return <div className={look === "sheet" ? styles.summary : styles.listSummary} data-ai-consent-summary="" data-open={open || undefined}>
    <dl className={look === "sheet" ? styles.rows : styles.listRows} data-ai-consent-row="">
      <div><dt>{AI_CONSENT_ROW_NAMES.to}</dt><dd><ul className={styles.vendors}>{notice.rows.map((row) => <li key={row.id}>
        <b data-ai-consent-to="">{row.to}</b> · <span data-ai-consent-country="">{row.country}</span><span className={styles.when}>{row.when}</span>
      </li>)}</ul></dd></div>
      <div><dt>{AI_CONSENT_ROW_NAMES.items}</dt><dd className={styles.fold} data-ai-consent-items="">{notice.rows[0]?.items}</dd></div>
      <div><dt>{AI_CONSENT_ROW_NAMES.purpose}</dt><dd className={styles.fold}>{notice.rows[0]?.purpose}</dd></div>
      <div><dt>{AI_CONSENT_ROW_NAMES.retention}</dt><dd className={styles.fold}>{notice.rows[0]?.retention}</dd></div>
    </dl>
    <div id={detailId} className={styles.detail} hidden={!open} data-ai-consent-detail="">
      <p className={styles.small} data-ai-consent-server="">{notice.workServer.to} · {notice.workServer.country}: {notice.workServer.line}</p>
      <DocLink className={styles.policy} href={notice.policyHref} title="인공지능 및 국외 처리 안내">처리방침에서 전체 보기</DocLink>
    </div>
    <button type="button" className={styles.more} aria-expanded={open} aria-controls={detailId} onClick={() => setOpen(!open)} data-ai-consent-more="">{open ? "접기" : "자세히"}</button>
  </div>;
}
