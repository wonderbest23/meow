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

/*
 * 줄이 안 바뀌는 묶음(nowrap) — 2026-12-10 점검 9차 2 · 6 · 14 · 17 · 20: WORD JOINER 를 넣었는데도 iOS 앱(WebKit · word-break: keep-all · text-wrap: pretty)에서
 *   "팔고 싶으세요? (" / "명품 좋아하는 …" · "226,400원(" / "관납료 · …" · "3천만 원(" / "5년)이고" · "공급대가(" / "매출) 합계가"처럼 여는 괄호가 줄 끝에 남았다.
 *   유니코드 줄바꿈 종류에 기대지 않는다: 여는 괄호 + 뒤 낱말(다음 빈칸이나 닫는 괄호까지), 닫는 괄호 앞 낱말 + 닫는 괄호 + 붙은 조사를 white-space: nowrap 묶음으로 그린다.
 *   묶음은 NOWRAP_MAX 자까지 — 그보다 길면(320px 화면에서 옆으로 넘칠 수 있다) 괄호와 바로 옆 한 글자만 묶는다(여는 괄호는 늘 뒤 글자 하나 이상과 같은 묶음).
 * 화면 쪽: components/bound-text.tsx boundText · 규칙 시험: scripts/rule-line-break-binding.test.ts · scripts/ui-rules.d/line-break-binding.mjs
 */
export const NOWRAP_MAX = 12;
const OPENERS = "([（「『【", CLOSERS = ")]）」』】";
const SPACE = /\s/;
export type LineBreakRun = { text: string; keep: boolean };

/** 글자 i 와 i+1 사이를 붙일지(true = 그 사이에서 줄을 바꾸지 않는다) — 넉넉한 묶음 */
function glueOf(chars: readonly string[], minimal: boolean): boolean[] {
  const glue = new Array<boolean>(Math.max(0, chars.length - 1)).fill(false);
  const word = (c: string | undefined) => c !== undefined && !SPACE.test(c);
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    if (OPENERS.includes(c)) {
      // 여는 괄호 → 뒤 낱말(빈칸 · 닫는 괄호 전까지, 닫는 괄호는 함께)
      for (let j = i; j + 1 < chars.length && word(chars[j + 1]) && (minimal ? j === i : true); j++) {
        glue[j] = true;
        if (CLOSERS.includes(chars[j + 1]!) || OPENERS.includes(chars[j + 1]!)) break;
      }
    }
    if (CLOSERS.includes(c)) {
      // 앞 낱말 → 닫는 괄호(빈칸 · 여는 괄호 뒤까지)
      for (let j = i - 1; j >= 0 && word(chars[j]) && (minimal ? j === i - 1 : true); j--) {
        glue[j] = true;
        if (OPENERS.includes(chars[j]!)) break;
      }
      // 닫는 괄호 → 붙은 조사(한글 · 빈칸 전까지)
      for (let j = i; j + 1 < chars.length && /[가-힣]/.test(chars[j + 1]!) && (minimal ? j < i + 2 : true); j++) glue[j] = true;
    }
  }
  return glue;
}

/**
 * 그릴 조각 — 괄호 둘레는 keep(줄이 안 바뀌는 묶음), 나머지는 그대로. 조각마다 bindLineBreaks 를 거친 글이라 이어 붙여 묶음 글자를 빼면 원래 글이다.
 * 묶음은 NOWRAP_MAX 자를 넘지 않는다. 괄호가 없으면 조각 하나
 */
export function lineBreakRuns(text: string): LineBreakRun[] {
  if (!text) return [{ text, keep: false }];
  const chars = [...text];
  if (!chars.some((c) => OPENERS.includes(c) || CLOSERS.includes(c))) return [{ text: bindLineBreaks(text), keep: false }];
  const wide = glueOf(chars, false), tight = glueOf(chars, true);
  // 넉넉한 묶음 중 NOWRAP_MAX 를 넘는 것은 좁은 묶음(괄호와 바로 옆 글자)으로
  const glue = [...wide];
  for (let start = 0; start < chars.length;) {
    let end = start;
    while (end < glue.length && glue[end]) end++;
    if (end - start + 1 > NOWRAP_MAX) for (let k = start; k < end; k++) glue[k] = tight[k]!;
    start = end + 1;
  }
  const out: LineBreakRun[] = [];
  let piece = "", keep = false;
  const flush = () => { if (piece) out.push({ text: piece, keep }); piece = ""; };
  for (let i = 0; i < chars.length; i++) {
    const inRun = (i > 0 && glue[i - 1]) || (i < glue.length && glue[i]);
    if (Boolean(inRun) !== keep || (keep && i > 0 && !glue[i - 1])) { flush(); keep = Boolean(inRun); }
    piece += chars[i];
  }
  flush();
  return out.map((run) => ({ text: bindLineBreaks(run.text), keep: run.keep }));
}
