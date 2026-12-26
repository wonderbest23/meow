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

/** 쪼개지면 다른 수로 읽히는 덩어리 — '329,760,000원' · '1,234만 원' · '12개월' */
const NUMBERS = /[-−]?\d(?:[\d,.]*\d)?(?:[만억천백] ?원|개월|[만억천백원%가-힣])?/gu;
/** 글자 크기의 몇 배인지 어림한 폭 — 한글 1 · 숫자와 영문 0.56 · 쉼표와 점 0.3 */
const ems = (text: string) => [...text].reduce((sum, char) => sum + (/[,.]/.test(char) ? 0.3 : /[\u0000-\u024f]/.test(char) ? 0.56 : 1), 0);
/** 좁은 칸도 두 글자와 여백이 들어가는 폭 */
const LEAST = 700;
/** 폭이 모자랄 때 차례로 줄이는 [글자 크기(pt), 좌우 여백(1/20pt)] — 여백을 먼저, 글자는 그다음 */
const FITS: ReadonlyArray<readonly [number, number]> = [[10, 110], [10, 70], [9.5, 60], [9, 50], [8.5, 40], [8, 40], [7.5, 30], [7, 30]];

/**
 * 글 길이에 맞춰 — 가장 긴 칸이 넓되(어느 만큼까지만) 짧은 칸도 읽히고, 수는 한 줄에 들어간다. rows 는 머리줄을 포함한 글자들.
 * 칸이 많아 수가 다 들어가지 않으면 여백과 글자 크기를 줄여 돌려준다(2026-12-27: 여덟 칸 표의 누적이 두 줄로 갈라졌다).
 */
export function docxTableLayout(rows: ReadonlyArray<readonly string[]>, total = DOCX_TEXT_WIDTH): { widths: number[]; size: number; pad: number } {
  const count = Math.max(1, ...rows.map(row => row.length)), columns = Array.from({ length: count }, (_, at) => rows.map(row => row[at] ?? ""));
  const longest = columns.map(cells => Math.max(0, ...cells.flatMap((cell, row) => (!row && cell.length <= 4 ? [ems(cell)] : [...cell.matchAll(NUMBERS)].map(match => ems(match[0]))))));
  const weights = columns.map(cells => Math.min(44, Math.max(6, ...cells.map(shownLength))) + 3), sum = weights.reduce((all, weight) => all + weight, 0);
  const least = Math.min(MIN_WIDTH, Math.floor(total / count));
  const needs = ([size, pad]: readonly [number, number], floor: number) => longest.map(one => Math.max(floor, Math.ceil(one * size * 20) + pad * 2 + 20));
  const added = (widths: number[]) => widths.reduce((all, width) => all + width, 0);
  const fit = FITS.find(one => added(needs(one, Math.min(LEAST, least))) <= total) ?? FITS[FITS.length - 1];
  const roomy = needs(fit, least), base = added(roomy) <= total ? roomy : needs(fit, Math.min(LEAST, least)), spare = total - added(base);
  return { widths: docxShares(spare >= 0 ? base.map((width, at) => width + spare * weights[at] / sum) : base, total), size: fit[0], pad: fit[1] };
}
export const docxColumnWidths = (rows: ReadonlyArray<readonly string[]>, total = DOCX_TEXT_WIDTH): number[] => docxTableLayout(rows, total).widths;
