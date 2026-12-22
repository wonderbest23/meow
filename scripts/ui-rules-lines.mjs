/*
 * 줄 묶기 — 화면에서 잰 글 상자들(Range.getClientRects)을 줄로 묶는다. 화면 규칙이 '줄 수 · 줄마다 시작점'을 셀 때 쓴다(scripts/ui-rules.d/press-feel-spacing.mjs 의 띠).
 * 화면 규칙 폴더(scripts/ui-rules.d)는 규칙 파일만 두는 곳이라 도우미는 여기 둔다. 규칙 시험: scripts/rule-press-feel.test.ts 6b
 */

/** 상자들({ left, right, top, bottom }) → 줄들(위에서 아래로) — 줄마다 { left, right, top, bottom }(left · right 는 그 줄 상자들의 양 끝, top · bottom 은 그 줄 첫 상자의 것) */
export function lineRows(rects) {
  const rows = new Map();
  for (const rect of rects) {
    if (!(rect.right - rect.left >= 1)) continue;
    const key = Math.round(rect.top / 4);
    const row = rows.get(key) ?? { left: Infinity, right: -Infinity, top: rect.top, bottom: rect.bottom };
    row.left = Math.min(row.left, rect.left); row.right = Math.max(row.right, rect.right);
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => a.top - b.top);
}
