/*
 * 이름 속 숨은 방향 글자 지우기 — 참고 앱 코드 사실(저장소 밖 명세 05 §4): 이름의 양방향 제어 문자를 걸러 낸 뒤 보여 준다.
 * 목록은 참고 앱 그대로: U+200E · U+202A~U+202E · U+2066~U+2069 · U+061C. 이름으로 파일 확장자를 속이는 수법('보고서‮fdp.exe')을 막는다.
 * 파일 이름을 만드는 함수(safeFileName 전부) · 사람 이름 · 보관함 줄 이름이 이것을 거친다. 규칙 시험: scripts/bidi-names.test.ts
 */
export const BIDI_CONTROLS = ["‎", "‪", "‫", "‬", "‭", "‮", "⁦", "⁧", "⁨", "⁩", "؜"] as const;
const PATTERN = /[‎‪-‮⁦-⁩؜]/g;

export function stripBidiControls(value: string): string {
  return value.replace(PATTERN, "");
}
