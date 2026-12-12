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

/**
 * 한 무리의 변수를 한 범위(scope)의 CSS 글로 — 밝은 화면은 vars, 어두운 화면(html[data-app-theme="dark"])은 varsDark 가 덮는다.
 * 인라인 style 은 어두운 화면 규칙이 덮지 못해서, 변수가 테마마다 다른 무리(toss)는 이 글을 <style> 로 깐다(app/plan/talk/TalkFrame.tsx).
 */
export function oursScopeCss(group: OursGroup, scope: string): string {
  const entry = ours[group] as { vars: Record<string, string>; varsDark?: Record<string, string> };
  const decl = (vars: Record<string, string>) => Object.entries(vars).map(([name, value]) => `${name}:${value}`).join(";");
  return `${scope}{${decl(entry.vars)}}${entry.varsDark ? `html[data-app-theme="dark"] ${scope}{${decl(entry.varsDark)}}` : ""}`;
}
