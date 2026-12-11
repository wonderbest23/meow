import { mv } from "../lib/measured/index.mjs";

/*
 * 답한 승인 카드의 단추 — (단추 역할 × 고름) 네 칸과 그 값이 있는 실측 표(lib/measured/registry.json) 줄.
 * 값(색)은 여기 적지 않는다. 화면 규칙 ⑪ · ⑰(scripts/ui-rules.mjs · ui-rules-talk-card-parts.mjs)과
 * 규칙 시험(scripts/rule-answered-card-cells.test.ts)이 이 한 표로 네 칸을 모두 본다.
 */
export const ANSWERED_CELLS = [
  { role: "yes", chosen: true, name: "고른 실행", bgId: "doc10/12-25/chosenButton.background", colorId: "doc10/12-25/chosenButton.text" },
  { role: "yes", chosen: false, name: "안 고른 실행", bgId: "doc09/5-1/answeredOther.background", colorId: "doc09/5-1/answeredOther.color" },
  { role: "no", chosen: true, name: "고른 [취소]", bgId: "doc09/5-1/answeredChosen.background", colorId: "doc09/5-1/answeredChosen.color" },
  { role: "no", chosen: false, name: "안 고른 [취소]", bgId: "doc10/12-25/unchosenButton.background", colorId: "doc10/12-25/unchosenButton.text" },
];

/** 실측 표의 #RRGGBB → 화면에서 잰 rgb(r,g,b) 꼴(빈칸 없음) */
export function rgbOf(id) {
  const hex = String(mv(id));
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`실측 표 ${id} 가 #RRGGBB 색이 아니에요: ${hex}`);
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})`;
}

/** 그 칸이 보여야 하는 모양 — 실측 표에서 읽은 바탕 · 글자색 */
export const cellLook = (cell) => ({ bg: rgbOf(cell.bgId), color: rgbOf(cell.colorId) });
