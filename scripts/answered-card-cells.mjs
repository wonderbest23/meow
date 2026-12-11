import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";

/*
 * [취소] 글자색 한 가지만 사장님 2026-12-12 결정 D2 — 일부러 다르게(빨강은 실패 · 급함에만): 잰 빨강(doc09 · doc10 의 [취소] 글자색 줄은 표에 그대로 둔다)
 * 대신 lib/look/ours.json approvalCancel 의 값. 바탕 · 굵기 · 높이 · 실행 단추는 잰 값 그대로 본다.
 */
const CANCEL = JSON.parse(readFileSync(new URL("../lib/look/ours.json", import.meta.url), "utf8")).approvalCancel.vars;
const rgbHex = (hex) => { const n = parseInt(String(hex).slice(1, 7), 16); return `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})`; };
/** 승인 카드 [취소] 글자색(빈칸 없는 rgb) — state: "base"(답 전) · "idle"(답한 뒤 안 고름) · "chosen"(고름) */
export const cancelColor = (state) => rgbHex(CANCEL[state === "base" ? "--approval-cancel" : `--approval-cancel-${state}`]);
/** 승인 카드 CSS 의 [취소] 변수 이름 → #RRGGBB(밝은 화면) */
export const CANCEL_VARS = CANCEL;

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

/** 그 칸이 보여야 하는 모양 — 실측 표에서 읽은 바탕 · 글자색([취소] 글자색만 위 D2 표) */
export const cellLook = (cell) => ({ bg: rgbOf(cell.bgId), color: cell.role === "no" ? cancelColor(cell.chosen ? "chosen" : "idle") : rgbOf(cell.colorId) });
