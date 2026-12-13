/*
 * 화면 규칙이 화면 글(innerText · textContent)을 문구와 견줄 때 쓰는 '보이는 글'.
 * 제품은 그릴 때만 줄바꿈 묶음 글자를 넣는다(lib/talk/line-breaks.ts · components/bound-text.tsx): 낱말 잇기 WORD JOINER(U+2060)는 보이지 않고,
 * 줄이 안 바뀌는 빈칸(U+00A0)은 빈칸으로 보인다. 손님 눈에는 같은 글이므로 화면 규칙은 이 둘을 되돌린 뒤 견준다 —
 * 날 글로 견주면 맞는 화면을 틀렸다고 한다(2026-12-13: '예를 들면' → '예를⍽들면', '알아낸 것' → '알아낸⍽것').
 * 규칙 시험: scripts/rule-screen-text-seen.test.ts(제품이 넣는 묶음 글자를 이 함수가 모두 되돌린다)
 *   · scripts/rule-screen-rule-seen-text.test.ts(화면 안 글 SEEN_TEXT 도 같은 답 · 화면 규칙 폴더 scripts/ui-rules.d 는 innerText 를 그대로 찾지 않는다 —
 *     2026-12-13 프로필 3칸 '고치기 먼저 말이 없어요': '하도록 되어 있어요'가 '하도록⍽되어⍽있어요'로 그려졌다)
 */
export const WORD_JOINER = "⁠";
export const NO_BREAK_SPACE = " ";

/** 보이는 글 — 낱말 잇기는 빼고, 줄이 안 바뀌는 빈칸은 빈칸으로 */
export function seenText(text) {
  return String(text ?? "").split(WORD_JOINER).join("").split(NO_BREAK_SPACE).join(" ");
}

/**
 * 같은 보이는 글을 화면 안에서 — page.evaluate · waitForFunction 글에 `(${SEEN_TEXT})(el)` 로 넣는다(요소 → 그 innerText 의 보이는 글, 요소가 없으면 빈 글).
 * 함수는 seenText 하나 — 두 상수를 함께 싣고 그 본문을 그대로 옮긴다(따로 쓴 두 번째 판이 없다)
 */
export const SEEN_TEXT = `((el) => { const WORD_JOINER = ${JSON.stringify(WORD_JOINER)}, NO_BREAK_SPACE = ${JSON.stringify(NO_BREAK_SPACE)}; return (${seenText.toString()})(el ? el.innerText : ""); })`;
