/*
 * 'AI 국외 이전 동의' 글의 이름 — 가입 양식 · 동의 단계(/account/ai-consent) · 시트가 같은 요약 부품(components/ai-consent/AiConsentSummary.tsx)으로 보여 준다.
 * 여기서 문구를 새로 짓지 않는다: 이름 넷(받는 곳 · 보내는 것 · 쓰는 곳 · 보관)과 가입 양식의 안내 한 줄만 두고, 값은 처리방침과 같은 자료(aiTransferNotice)에서 온다.
 * 묻는 화면(동의 단계 · 시트)은 그 자료로 만든 한 줄을 쓴다(aiConsentTo · 글 틀은 lib/i18n/messages 의 aiStep.line).
 * 규칙 시험: scripts/ai-consent-at-signup.test.ts R3 · scripts/ai-consent-step.test.ts S5
 */
export const AI_CONSENT_SIGNUP_LABEL = "AI 국외 이전 동의";
export const AI_CONSENT_LEAD = "동의하기 전에는 아무것도 AI에 보내지 않아요.";
/** 가운뎃점을 앞말에 붙인다 — 글이 다음 줄로 넘어가도 ' · '가 줄 맨 앞에 떨어지지 않게(글은 그대로, 빈칸만 안 나뉘는 빈칸으로) */
export function tieDots<T>(value: T): T {
  if (typeof value === "string") return value.replaceAll(" · ", "\u00a0· ") as T;
  if (Array.isArray(value)) return value.map(tieDots) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, tieDots(inner)])) as T;
  return value;
}
/** 묻는 화면의 한 줄에 넣는 받는 곳 · 나라 — 처리방침과 같은 자료(aiTransferNotice)에서. 회사 이름만 적고(법인 꼬리 ', PBC'는 '자세히'에), 같은 나라는 한 번. 가운뎃점은 앞 이름에 붙인다(줄 앞에 오지 않게) */
export function aiConsentTo(notice: { rows: ReadonlyArray<{ to: string; country: string }> }): { to: string; country: string } {
  const once = (names: string[]) => tieDots([...new Set(names)].join(" · "));
  return { to: once(notice.rows.map((row) => row.to.split(",")[0].trim())), country: once(notice.rows.map((row) => row.country)) };
}
export const AI_CONSENT_ROW_NAMES = { to: "이전받는 자", items: "이전 항목", purpose: "이용 목적", retention: "보유 기간" } as const;
