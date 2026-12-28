/*
 * 'AI 국외 이전 동의' 글의 이름 — 가입 양식 · 동의 단계(/account/ai-consent) · 시트가 같은 요약 부품(components/ai-consent/AiConsentSummary.tsx)으로 보여 준다.
 * 여기서 문구를 새로 짓지 않는다: 이름 넷(받는 곳 · 보내는 것 · 쓰는 곳 · 보관)과 한 줄 안내만 두고, 값은 처리방침과 같은 자료(aiTransferNotice)에서 온다.
 * 규칙 시험: scripts/ai-consent-at-signup.test.ts R3 · scripts/ai-consent-step.test.ts S5
 */
export const AI_CONSENT_SIGNUP_LABEL = "AI 국외 이전 동의";
export const AI_CONSENT_LEAD = "동의하기 전에는 아무것도 AI에 보내지 않아요.";
export const AI_CONSENT_ROW_NAMES = { to: "이전받는 자", items: "이전 항목", purpose: "이용 목적", retention: "보유 기간" } as const;
