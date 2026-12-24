/**
 * 모양 파일을 밝은 화면 값으로 읽기 — `var(--tl-meta, #7a7a7a)` 는 밝은 화면에서 뒤의 실측 색이고, 어두운 화면에서만 lib/look/ours.json 의 varsDark 가 덮는다.
 * 실측 값 시험은 밝은 값을 보고, 어두운 화면의 읽힘은 scripts/ui-rules.d/dark-readable.mjs 가 본다.
 */
export const lightCss = (css: string) => css.replace(/var\(--tl-meta, (#[0-9a-f]{6})\)/g, "$1");
