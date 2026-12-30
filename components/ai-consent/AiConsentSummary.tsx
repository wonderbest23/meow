"use client";

import { useId, useState } from "react";
import { AI_CONSENT_ROW_NAMES, tieDots } from "../../lib/consent/ai-consent-text";
import type { AiTransferNotice } from "../../lib/platform-legal/domain";
import { DocLink } from "../doc-sheet";
import styles from "./ai-consent.module.css";

/*
 * AI 국외 이전 동의 — 받는 곳 · 보내는 것 · 쓰는 곳 · 보관 요약(2026-12-06 사장님: 글이 벽처럼 길고 시트 위가 잘렸다).
 * 가입 양식 · 동의 단계 화면 · 시트로 남는 길이 이 부품 하나를 쓴다. 항목과 값은 서버 자료(aiTransferNotice — 처리방침과 같은 자료) 그대로이고,
 * 보이는 모양만 바꾼다: 접힌 동안은 받는 곳만, 펴는 단추가 안에 든 것의 이름을 말한다(이전 항목 · 이용 목적 · 보유 기간). 누르면 전부 · 받는 곳마다 언제 쓰는지 · 작업 서버 줄 · 처리방침 링크가 열린다.
 * 글을 줄임표로 자르지 않는다(2026-12-29 화면 점검: 동의할 내용이 셋 다 '…'로 잘려 읽을 수 없었다) — 접거나, 다 보이거나 둘 중 하나.
 *   whole: 이미 펴진 채로 — 묻는 화면의 '자세히'(AiConsentAsk)가 편다. 펴는 단추와 처리방침 링크는 그쪽에 있어 여기서 또 그리지 않는다
 * 동의하지 않으면 무엇이 안 되는지(notice.refusal)도 여기서 고르기 전에 읽는다 — 예전에는 거절한 뒤에만 긴 글로 나왔다(2026-12-30).
 *   look="sheet": 시트 실측 값(이름 15 #7F7F7F · 값 16 #000 — components/ai-consent/ai-consent.module.css 머리 주석)
 *   look="list" : 가입 양식의 동의 목록 글(작은 회색 — components/consent-list.module.css)
 * 규칙 시험: scripts/ai-consent-step.test.ts S5 · scripts/ai-transfer-consent.test.ts d)
 */
export function AiConsentSummary({ notice: given, look, whole = false }: { notice: AiTransferNotice; look: "sheet" | "list"; whole?: boolean }) {
  const [unfolded, setOpen] = useState(false), open = whole || unfolded;
  const detailId = useId(), notice = tieDots(given);
  return <div className={look === "sheet" ? styles.summary : styles.listSummary} data-ai-consent-summary="" data-open={open || undefined}>
    <dl className={look === "sheet" ? styles.rows : styles.listRows} data-ai-consent-row="">
      <div><dt>{AI_CONSENT_ROW_NAMES.to}</dt><dd><ul className={styles.vendors}>{notice.rows.map((row) => <li key={row.id}>
        <b data-ai-consent-to="">{row.to}</b> · <span data-ai-consent-country="">{row.country}</span><span className={styles.when}>{row.when}</span>
      </li>)}</ul></dd></div>
      <div hidden={!open}><dt>{AI_CONSENT_ROW_NAMES.items}</dt><dd data-ai-consent-items="">{notice.rows[0]?.items}</dd></div>
      <div hidden={!open}><dt>{AI_CONSENT_ROW_NAMES.purpose}</dt><dd>{notice.rows[0]?.purpose}</dd></div>
      <div hidden={!open}><dt>{AI_CONSENT_ROW_NAMES.retention}</dt><dd>{notice.rows[0]?.retention}</dd></div>
    </dl>
    <div id={detailId} className={styles.detail} hidden={!open} data-ai-consent-detail="">
      <p className={styles.small} data-ai-consent-server="">{notice.workServer.to} · {notice.workServer.country}: {notice.workServer.line}</p>
      <p className={styles.small} data-ai-consent-refusal="">{notice.refusal}</p>
      {whole ? null : <DocLink className={styles.policy} href={notice.policyHref} title="인공지능 및 국외 처리 안내">처리방침에서 전체 보기</DocLink>}
    </div>
    {whole ? null : <button type="button" className={styles.more} aria-expanded={open} aria-controls={detailId} onClick={() => setOpen(!open)} data-ai-consent-more="">{open ? "접기" : `${AI_CONSENT_ROW_NAMES.items} · ${AI_CONSENT_ROW_NAMES.purpose} · ${AI_CONSENT_ROW_NAMES.retention} 자세히`}</button>}
  </div>;
}
