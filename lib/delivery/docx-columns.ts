/*
 * 워드 표의 칸 폭 — 우리가 만드는 워드 파일(계획서 · 업무 서류 · 대화에서 만든 문서)이 모두 여기서 받는다.
 * 폭을 안 주면 docx 라이브러리가 칸마다 100(약 1.8mm)으로 적는다. 컴퓨터 워드는 스스로 넓히지만 아이폰 · 맥 미리보기는
 * 적힌 폭 그대로 그려 표가 한 글자 폭으로 찌그러진다(2026-12-26). 지키는 시험: scripts/rule-docx-columns.test.ts
 */

/** A4(11,906)에서 왼쪽 · 오른쪽 여백 1,134씩을 뺀 글 폭(1/20pt) */
export const DOCX_TEXT_WIDTH = 9638;
/** 짧은 칸도 두세 글자와 여백이 들어가는 폭 */
const MIN_WIDTH = 900;

/** 눈에 보이는 길이 — 한글은 두 칸, 숫자와 영문은 한 칸 */
const shownLength = (text: string) => [...text].reduce((sum, char) => sum + (/[\u0000-\u024f]/.test(char) ? 1 : 2), 0);

/** 정한 비율대로(표지 표처럼 모양이 정해진 표). 더하면 total 과 꼭 같다 */
export function docxShares(shares: readonly number[], total = DOCX_TEXT_WIDTH): number[] {
  const sum = shares.reduce((all, share) => all + share, 0), widths = shares.map(share => Math.floor(total * share / sum));
  widths[widths.length - 1] += total - widths.reduce((all, width) => all + width, 0);
  return widths;
}

/** 글 길이에 맞춰 — 가장 긴 칸이 넓되(어느 만큼까지만) 짧은 칸도 읽힌다. rows 는 머리줄을 포함한 글자들 */
export function docxColumnWidths(rows: ReadonlyArray<readonly string[]>, total = DOCX_TEXT_WIDTH): number[] {
  const count = Math.max(1, ...rows.map(row => row.length));
  const weights = Array.from({ length: count }, (_, at) => Math.min(44, Math.max(6, ...rows.map(row => shownLength(row[at] ?? "")))) + 3);
  const least = Math.min(MIN_WIDTH, Math.floor(total / count)), sum = weights.reduce((all, weight) => all + weight, 0);
  return docxShares(weights.map(weight => least + (total - least * count) * weight / sum), total);
}
