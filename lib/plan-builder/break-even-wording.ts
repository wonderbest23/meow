/*
 * 본전 문구 하나로(2026-12-13 손님 눈 점검: 중고 명품 가방 계획서 '1.1 한눈에 보기' — "목표 경우에서 본전에 닿으면 대표님 몫은 0원").
 * '대표님 몫은 0원' · '대표님이 가져가는 돈은 0원'은 본전을 대표가 손해 보는 선처럼 읽히게 해 힘이 빠지고 어색하다.
 * 본전은 '본전(이익 0원)' 한 가지 말로 쓴다 — 코드가 만드는 문장(cashflow-scenarios · executive-summary)은 처음부터 그렇게 쓰고,
 * AI가 쓴 장 본문은 저장 전에 이 함수로 같은 말로 바꾼다. 문장을 지우거나 숫자를 바꾸지 않고 그 말만 바꾼다(지어내지 않는다).
 * 시험: scripts/rule-plan-numbers-one-source.test.ts
 */

/** '대표(님)(의) 몫/수입 … 0원', '(대표님이) 가져가는 돈 … 0원' — 조사는 바꿀 말에 맞춰 다시 붙인다 */
const ZERO_SHARE_SOURCE = String.raw`대표(?:님|자)?\s*(?:의\s*)?(?:몫|수입)\s*(은|는|이|가|도)?\s*0\s*원|(?:대표(?:님|자)?\s*(?:이|가|께서)\s*)?가져가는\s*돈\s*(은|는|이|가|도)?\s*0\s*원`;

/** 본문에 남은 '대표 몫 0원' 꼴의 말을 모두 찾는다(시험 · 로그용) */
export function findZeroShare(text: string): string[] {
  return [...text.matchAll(new RegExp(ZERO_SHARE_SOURCE, "g"))].map(match => match[0]);
}

const particle = (value: string | undefined) => (value === "은" || value === "는" ? "은 " : value === "이" || value === "가" ? "이 " : value === "도" ? "도 " : " ");

/** '대표님 몫은 0원' → '이익은 0원', '대표 몫 0원' → '이익 0원'. 바꾼 횟수를 함께 돌려준다 */
export function rewriteZeroShare(text: string): { text: string; count: number } {
  let count = 0;
  const next = text.replace(new RegExp(ZERO_SHARE_SOURCE, "g"), (_whole, first: string | undefined, second: string | undefined) => {
    count++;
    return `이익${particle(first ?? second)}0원`;
  });
  return { text: next, count };
}
