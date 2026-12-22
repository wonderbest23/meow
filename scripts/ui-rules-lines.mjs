/*
 * 줄 묶기 — 화면에서 잰 글 상자들(Range.getClientRects)을 줄로 묶는다. 화면 규칙이 '줄 수 · 줄마다 시작점'을 셀 때 쓴다(scripts/ui-rules.d/press-feel-spacing.mjs 의 띠).
 * 화면 규칙 폴더(scripts/ui-rules.d)는 규칙 파일만 두는 곳이라 도우미는 여기 둔다. 규칙 시험: scripts/rule-press-feel.test.ts 6b
 */

/**
 * 상자들({ left, right, top, bottom }) → 줄들(위에서 아래로) — 줄마다 { left, right, top, bottom }(left · right 는 그 줄 상자들의 양 끝, top · bottom 은 그 줄 첫 상자의 것).
 * 같은 줄 = 세로로 겹친 높이가 낮은 쪽 상자 높이의 절반을 넘는다. 위끝 자리로 묶지 않는다 — 글꼴마다 글 상자 높이가 달라
 *   같은 줄의 글 상자와 링크 상자(줄 높이 그대로)는 위끝이 몇 px 다르고(검사 기계 글꼴에서 한 줄 띠를 두 줄로 셌다 — 2026-12-22 PR 검사),
 *   글 상자가 줄 간격보다 큰 글꼴에서는 이웃 줄의 상자끼리도 조금 겹친다.
 * 폭 · 높이가 1 이 안 되는 상자(접힌 빈칸)는 줄을 만들지 않는다.
 */
export function lineRows(rects) {
  const rows = [];
  for (const rect of rects) {
    const high = rect.bottom - rect.top;
    if (!(rect.right - rect.left >= 1) || !(high >= 1)) continue;
    const row = rows.find((item) => Math.min(item.bottom, rect.bottom) - Math.max(item.top, rect.top) > Math.min(item.bottom - item.top, high) / 2);
    if (row) { row.left = Math.min(row.left, rect.left); row.right = Math.max(row.right, rect.right); }
    else rows.push({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom });
  }
  return rows.sort((a, b) => a.top - b.top);
}
