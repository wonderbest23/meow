import type { AiTransferNotice } from "../platform-legal/domain";

/*
 * 가입 양식의 'AI 국외 이전 동의' 줄에 보이는 글 — 동의 카드(components/ai-consent/AiConsentHost.tsx)와 같은 이름 · 같은 자료(aiTransferNotice).
 * 여기서 문구를 새로 짓지 않는다: 이름 넷(받는 곳 · 보내는 것 · 쓰는 곳 · 보관)과 한 줄 안내는 카드에 있는 글 그대로이고,
 * 값은 처리방침과 같은 자료에서 온다. 규칙 시험(scripts/ai-consent-at-signup.test.ts)이 카드와 글자가 같은지 본다.
 */
export const AI_CONSENT_SIGNUP_LABEL = "AI 국외 이전 동의";
export const AI_CONSENT_LEAD = "동의하기 전에는 아무것도 AI에 보내지 않아요.";
export const AI_CONSENT_ROW_NAMES = { to: "받는 곳", items: "보내는 것", purpose: "쓰는 곳", retention: "보관" } as const;

export type AiConsentLine = { name: string; value: string };

/** 카드의 이름–값 줄과 같은 순서 · 같은 값. 받는 곳은 업체마다 한 줄(업체 · 나라 · 언제) */
export function aiConsentLines(notice: AiTransferNotice): AiConsentLine[] {
  const first = notice.rows[0];
  return [
    ...notice.rows.map((row) => ({ name: AI_CONSENT_ROW_NAMES.to, value: `${row.to} · ${row.country} ${row.when}` })),
    ...(first ? [
      { name: AI_CONSENT_ROW_NAMES.items, value: first.items },
      { name: AI_CONSENT_ROW_NAMES.purpose, value: first.purpose },
      { name: AI_CONSENT_ROW_NAMES.retention, value: first.retention },
    ] : []),
    { name: notice.workServer.to, value: `${notice.workServer.country}: ${notice.workServer.line}` },
  ];
}
