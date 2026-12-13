/*
 * 화면 규칙이 화면 글(innerText · textContent)을 문구와 견줄 때 쓰는 '보이는 글'.
 * 제품은 그릴 때만 줄바꿈 묶음 글자를 넣는다(lib/talk/line-breaks.ts · components/bound-text.tsx): 낱말 잇기 WORD JOINER(U+2060)는 보이지 않고,
 * 줄이 안 바뀌는 빈칸(U+00A0)은 빈칸으로 보인다. 손님 눈에는 같은 글이므로 화면 규칙은 이 둘을 되돌린 뒤 견준다 —
 * 날 글로 견주면 맞는 화면을 틀렸다고 한다(2026-12-13: '예를 들면' → '예를⍽들면', '알아낸 것' → '알아낸⍽것').
 * 규칙 시험: scripts/rule-screen-text-seen.test.ts(제품이 넣는 묶음 글자를 이 함수가 모두 되돌린다)
 */
export const WORD_JOINER = "⁠";
export const NO_BREAK_SPACE = " ";

/** 보이는 글 — 낱말 잇기는 빼고, 줄이 안 바뀌는 빈칸은 빈칸으로 */
export function seenText(text) {
  return String(text ?? "").split(WORD_JOINER).join("").split(NO_BREAK_SPACE).join(" ");
}
