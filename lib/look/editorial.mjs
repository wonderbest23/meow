/*
 * 새 모양 표(lib/look/editorial.json) — 화면을 재는 시험(scripts/ui-rules*.mjs)이 읽는 도구. 숫자를 시험에 적지 않는다.
 * 참고 앱 실측 값(lib/measured)과 일부러 다르게 한 모서리 · 색은 여기서만 온다(사장님 2026-12-25 "그걸로 다바꿔").
 */
import { readFileSync } from "node:fs";

export const EDITORIAL = JSON.parse(readFileSync(new URL("./editorial.json", import.meta.url), "utf8"));
/** 카드 · 단추 · 칩 · 입력칸 · 그림의 모서리 — 화면이 계산한 글자("6px")와 숫자(6) */
export const CORNER = EDITORIAL.tokens["--ui-r"];
export const CORNER_PX = parseFloat(CORNER);
export const TAG_CORNER = EDITORIAL.tokens["--ui-r-tag"];
/** 아래 시트 위 모서리 */
export const SHEET_CORNER = EDITORIAL.sheet.radius.split(" ")[0];
export const SHEET_CORNER_PX = parseFloat(SHEET_CORNER);
const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`; };
/** 토큰 → 화면이 계산한 색 글자 "rgb(17, 17, 17)" */
export const editorialRgb = (token) => rgb(EDITORIAL.tokens[token]);
