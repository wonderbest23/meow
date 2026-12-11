import type { CSSProperties } from "react";
import ours from "./ours.json";

/*
 * 우리 것 생김새 표(lib/look/ours.json)를 CSS 변수로 — 참고 앱에 없는 우리 부품은 CSS 에 숫자 · 색을 적지 않고 var(--…)만 쓴다.
 * 생김새를 바꿀 때는 JSON 만 고친다. 규칙 시험: scripts/talk-thinking.test.ts 6(CSS 의 변수가 모두 표에 있고, 실측 표에서 빌린 값은 그 값 그대로)
 */
export type OursGroup = Exclude<keyof typeof ours, "_">;
export const OURS = ours;
/** 그룹들의 변수를 한 style 로(뒤 그룹이 앞을 덮는다) */
export function oursVars(...groups: OursGroup[]): CSSProperties {
  return Object.assign({}, ...groups.map((group) => ours[group].vars)) as CSSProperties;
}
