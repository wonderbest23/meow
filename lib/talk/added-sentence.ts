/*
 * 코드가 AI 답에 덧붙이는 문장의 자리 — 한 곳.
 * 2026-12-11 손님 대화 점검 28차 17: 정책자금 답에 코드가 넣은 '아직 열기 전이라면 …' 문장이 답의 첫마디('울산에서 카페를 준비 중이시군요 …') 앞에 서서
 *   답이 말 중간부터 시작했고, 같은 '소상공인정책자금 사이트나 전화 1533-0100' 안내가 두 번 나왔다.
 * 규칙: ① 덧붙인 문장은 답의 첫 문단 앞에 서지 않는다 — 관련된 사실을 이미 말한 문단(anchor) 바로 뒤, 그런 문단이 없으면 첫 문단 바로 뒤(한 문단뿐이면 그 뒤)
 *   ② 답이 이미 준 안내(같은 사이트 이름 · 같은 전화번호)를 다시 넣지 않는 것은 부르는 쪽이 표의 짧은 문장으로 고른다(lib/facts/policy-funds.ts preOpeningTail)
 * 규칙 시험: scripts/rule-added-sentence-after-opening.test.ts
 */
export const PARAGRAPH_BREAK = /\n[ \t]*\n/;

/** 문단으로 나눈다(빈 문단은 뺀다) */
export const paragraphsOf = (text: string): string[] => text.split(PARAGRAPH_BREAK).filter((paragraph) => paragraph.trim());

/** addition 을 제 문단으로 — anchor 에 맞는 첫 문단 바로 뒤, 없으면 첫 문단 바로 뒤. 빈 답 · 빈 문장은 그대로 */
export function addAfterOpening(text: string, addition: string, anchor?: (paragraph: string) => boolean): string {
  const extra = addition.trim();
  if (!text.trim() || !extra) return text;
  const paragraphs = paragraphsOf(text);
  const found = anchor ? paragraphs.findIndex(anchor) : -1;
  const at = found >= 0 ? found : 0;
  return [...paragraphs.slice(0, at + 1), extra, ...paragraphs.slice(at + 1)].join("\n\n");
}
