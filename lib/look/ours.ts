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

/*
 * 앱 맨 위에 한 번 까는 변수(root: true 인 묶음 — 대화 배지 · 우리 카드 판). app/layout.tsx 가 <head> 의 <style> 로 넣는다.
 * 배지 종류(tones)는 --badge-<종류>-bg/-fg 로, 어두운 화면 값은 html[data-app-theme="dark"] 에서 같은 이름을 덮는다. 규칙 시험: scripts/rule-toss-badge.test.ts
 */
type Tone = { bg: string; fg: string; darkBg: string; darkFg: string };
type RootGroup = { root?: boolean; vars: Record<string, string>; darkVars?: Record<string, string>; tones?: Record<string, Tone> };
export const BADGE_TONES = Object.keys(ours.badge.tones) as (keyof typeof ours.badge.tones)[];
export type BadgeTone = keyof typeof ours.badge.tones;
function rootCss(): string {
  const groups = (Object.entries(ours) as [string, unknown][]).filter(([key, group]) => key !== "_" && (group as RootGroup).root).map(([, group]) => group as RootGroup);
  const light: string[] = [], dark: string[] = [];
  for (const group of groups) {
    for (const [name, value] of Object.entries(group.vars)) light.push(`${name}:${value}`);
    for (const [name, value] of Object.entries(group.darkVars ?? {})) dark.push(`${name}:${value}`);
    for (const [tone, colors] of Object.entries(group.tones ?? {})) {
      light.push(`--badge-${tone}-bg:${colors.bg}`, `--badge-${tone}-fg:${colors.fg}`);
      dark.push(`--badge-${tone}-bg:${colors.darkBg}`, `--badge-${tone}-fg:${colors.darkFg}`);
    }
  }
  return `:root{${light.join(";")}}html[data-app-theme="dark"]{${dark.join(";")}}`;
}
export const OURS_ROOT_CSS = rootCss();
