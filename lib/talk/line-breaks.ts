/*
 * 화면에 그리는 글의 줄바꿈 묶기 — 말풍선 · 비교 카드 줄이 같은 함수를 쓴다(저장된 글 · 복사되는 글은 그대로, 그릴 때만).
 * 2026-12-10 점검 8차 3 · 4 · 14 · 17: 저장된 글에는 줄바꿈이 없는데 화면에서 "1. 어떤 형태로 하실 생각인가요? (" / "혼자 운영하는 …" ·
 *   "울산신용보증재단(" / "052-289-2300)에서" · "226,400원(" / "관납료 · 부가세 포함)"처럼 여는 괄호가 줄 끝에 남고, "· 집이나 방문 출장)"처럼 '·'로 시작하는 줄이 생겼다.
 *   까닭: 대화 틀이 word-break: keep-all 이라 한글 낱말 안에서는 줄을 바꾸지 않지만, iOS WebKit 은 keep-all 에서도 여는 괄호 뒤를 줄바꿈 자리로 본다(크롬은 보지 않는다).
 *   ' · '는 앞뒤 빈칸이 모두 줄바꿈 자리라 어느 엔진이든 '·'가 줄 첫머리에 올 수 있다.
 *   그래서 여는 괄호는 뒤 글자에, 닫는 괄호 · 쉼표는 앞 글자에, 닫는 괄호 뒤 조사는 괄호에 WORD JOINER(U+2060)로 붙이고, ' ·' · ' ,'의 앞 빈칸은 줄이 안 바뀌는 빈칸(U+00A0)으로 바꾼다.
 * 규칙 시험: scripts/rule-line-break-binding.test.ts(함수 · 쓰는 곳) · scripts/ui-rules.d/line-break-binding.mjs(375 · 412px 화면에서 Range 로 줄 첫머리 · 끝을 잰다)
 */
export const WORD_JOINER = "⁠";
const NBSP = " ";
const OPEN_THEN = /([([（「『【])(?=[^\s⁠])/g;
const BEFORE_CLOSE = /([^\s⁠])(?=[)\]）」』】,，])/g;
const CLOSE_PARTICLE = /([)\]）」』】])(?=[가-힣])/g;
const SPACE_BEFORE_MARK = /[ \t]+([·,，])/g;

/** 그릴 글 — 여는 괄호가 줄 끝에, '·' · ',' · ')'가 줄 첫머리에 오지 않게 묶은 글. 같은 글을 다시 넣어도 같다 */
export function bindLineBreaks(text: string): string {
  if (!text) return text;
  return text.replace(OPEN_THEN, `$1${WORD_JOINER}`).replace(BEFORE_CLOSE, `$1${WORD_JOINER}`).replace(CLOSE_PARTICLE, `$1${WORD_JOINER}`).replace(SPACE_BEFORE_MARK, `${NBSP}$1`);
}
