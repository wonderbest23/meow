import type { BuiltinRef } from "../talk/builtin/catalog";

/*
 * 내장 도구 타일 10종 — 05-L123(앱 그림 `connection-builtin-*.png` 256px 를 직접 봄: 파스텔 바탕 + 검은 기호).
 * 그림 원본은 가져오지 않는다 — 같은 모양 규칙(파스텔 바탕 · 검은 기호 하나)으로 우리가 그린다.
 * 대입: 화면 크기 56px · 모서리 16 · 기호 26px — 연결 목록 화면은 실측하지 못해서, 둘러보기 줄 아이콘 칸(explore.module.css 실측 56 · 둥근 16)과 같게.
 * 이름 10개는 앱 코드 그대로(lib/talk/builtin/catalog.ts REFERENCE_BUILTINS 와 빠짐 0 — 규칙 시험).
 */
export const BUILTIN_TILE = { size: 56, radius: 16, glyph: 26, ink: "#111111" } as const;
export const BUILTIN_TILES: ReadonlyArray<{ ref: BuiltinRef; label: string; glyph: string; bg: string }> = [
  { ref: "browser", label: "대신 하기", glyph: "◎", bg: "#DCEBFF" },
  { ref: "phone-call", label: "전화", glyph: "☏", bg: "#DDF5E3" },
  { ref: "scheduled-actions", label: "예약", glyph: "◷", bg: "#FFF1CC" },
  { ref: "documents", label: "문서", glyph: "▤", bg: "#ECE4FF" },
  { ref: "images", label: "그림", glyph: "▨", bg: "#FFE0EA" },
  { ref: "directions", label: "길찾기", glyph: "➚", bg: "#D9F3F1" },
  { ref: "weather", label: "날씨", glyph: "☀", bg: "#FFE9D6" },
  { ref: "x-search", label: "X 검색", glyph: "✕", bg: "#E6E8EC" },
  { ref: "karrot-search", label: "중고 검색", glyph: "⌕", bg: "#FFE5D0" },
  { ref: "moduparking", label: "주차", glyph: "P", bg: "#E0ECFF" },
];
/** 파스텔인지 — 밝기(0~255) 215 이상이고 채도가 낮은 바탕만 */
export function isPastel(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  return (0.299 * r + 0.587 * g + 0.114 * b) >= 215 && Math.max(r, g, b) - Math.min(r, g, b) <= 60;
}
