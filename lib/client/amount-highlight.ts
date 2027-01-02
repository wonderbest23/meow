/*
 * 계획서 본문의 금액 · 비율을 노란 형광펜으로 칠한다(2026-11-15 사장님 — 쪽집게 강의처럼 숫자가 먼저 보이게).
 * 규칙으로만 찾는다(AI 호출 없음). 글자를 감싸지 않고 CSS Custom Highlight 로 칠해서 편집기 · 저장되는 글은 그대로다.
 * shortcut: 이 기능이 없는 옛 브라우저에서는 칠하지 않는다, 그런 손님이 보이면 <mark> 로 감싸는 방식으로 바꾼다
 */
export const AMOUNT_HIGHLIGHT = "plan-amount";
/*
 * 금액 꼴은 이 한 곳 — 2026-12-20 손님 대화 점검: '계약서 제7조 원상복구 조항'의 '7조 원'이 금액처럼 굵게 보였다.
 *   '조'는 돈 단위(7조 원)이면서 조항 번호(제7조)이고, '원'은 돈이면서 낱말의 첫 글자(원상복구 · 원칙 · 원래 · 원인)다. 그래서 두 가지를 함께 본다.
 *   NOT_CLAUSE — 낱말 첫머리(앞이 한글이 아님)의 '제'에 붙은 조항 · 차수 번호(제N조 · 제 N 조 · 제N항 · 제N호 · 제N회)는 금액을 시작하지 않는다.
 *               '제'로 끝나는 낱말(결제 · 공제 · 소득공제 · 경제 · 규제 · 과제 · 예제)과 '제 300만 원'(나의)은 조항 번호가 아니다(2026-12-20 PR #961 대조 — '결제 9,900원'이 굵게 안 보였다).
 *   WON_END   — '원' 뒤에 '원'으로 시작하는 다른 낱말의 첫머리(WON_WORD)가 오면 금액이 아니다. 받을 말을 닫힌 표로 두면 표 밖의 뒷말(마다 · 당 · 넘게 · 수준 · 할인 · 환불 · 한도 …)이
 *               붙은 진짜 금액을 놓친다(같은 대조) — 막는 표는 실제로 금액으로 잘못 읽힌 낱말만 좁게 둔다(규칙 시험의 낱말 표와 같다).
 *   '조'를 돈 단위로 읽는 다른 꼴(lib/startup-info/highlight.ts)도 이 NOT_CLAUSE · WON_END 를 가져다 쓴다. 규칙 시험: scripts/rule-key-values.test.ts 8 · scripts/rule-amount-shape.test.ts
 */
const WON_WORD = ["상(?!당)", "칙", "래", "인(?![데가지]|\\s|$)", "하", "했", "본", "문", "격", "장", "료", "리", "형", "서", "고", "작", "천", "룸", "두", "활", "가(?!량)", "만(?=[하한히])"];
export const NOT_CLAUSE = "(?!(?<=(?<![가-힣])제\\s?)\\d{1,3}\\s?[조항호회])";
/** 숫자 가운데(1,000 · 7.5 · 12조의 2)에서는 금액을 시작하지 않는다 — 쉼표 · 마침표가 숫자 뒤에 있을 때만 숫자 가운데다('1,000원,2,000원'의 둘째는 금액 · PR #961 대조 3차) */
export const WON_START = `(?<!\\d)(?<!\\d[,.])${NOT_CLAUSE}`;
export const WON_END = `원(?!${WON_WORD.join("|")})`;
const AMOUNT = new RegExp(`${WON_START}(?:-?(?:\\d[\\d,.]*\\s?[조억만천]{1,2}\\s?)*\\d[\\d,.]*\\s?[조억만천]{0,2}\\s?${WON_END}|-?\\d[\\d,.]*\\s?(?:%|퍼센트))`, "g");
/** 금액 꼴의 글 — 화면 규칙(scripts/ui-rules.d/key-values.mjs)이 말풍선에서 같은 꼴로 세도록 내보낸다(scripts/rule-key-values.test.ts 9) */
export const AMOUNT_SOURCE = AMOUNT.source;

/** 글 안의 금액 · 비율 자리 [시작, 끝) */
export function amountRanges(text: string): [number, number][] {
  return [...text.matchAll(AMOUNT)].map(match => [match.index, match.index + match[0].length]);
}

/** root 안의 금액 · 비율을 칠하고, 글이 바뀌면 다시 칠한다. 돌려준 함수를 부르면 지운다 */
export function highlightAmounts(root: HTMLElement | null, on: boolean): () => void {
  const registry = typeof CSS !== "undefined" ? CSS.highlights : undefined;
  if (!root || !on || !registry || typeof Highlight === "undefined") { registry?.delete(AMOUNT_HIGHLIGHT); return () => {}; }
  const paint = () => {
    const ranges: Range[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      // 표 · 그래프 안은 숫자뿐이라 칠하지 않는다. 계획서 뒤의 '이제 시작해요'(우리 상품 값이 있다)는 계획서 글이 아니다
      if (!node.data.trim() || node.parentElement?.closest("table, figure, svg, pre, code, button, nav, [data-start-path]")) continue;
      for (const [start, end] of amountRanges(node.data)) { const range = new Range(); range.setStart(node, start); range.setEnd(node, end); ranges.push(range); }
    }
    registry.set(AMOUNT_HIGHLIGHT, new Highlight(...ranges));
  };
  let frame = 0;
  const observer = new MutationObserver(() => { cancelAnimationFrame(frame); frame = requestAnimationFrame(paint); });
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  paint();
  return () => { observer.disconnect(); cancelAnimationFrame(frame); registry.delete(AMOUNT_HIGHLIGHT); };
}
