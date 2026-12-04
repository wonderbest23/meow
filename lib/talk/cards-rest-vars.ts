import type { CSSProperties } from "react";
import values from "./cards-rest-values.json";

/*
 * 대화 카드 나머지의 값(lib/talk/cards-rest-values.json)을 CSS 변수로 — 부품 CSS 는 var(--rc-*)만 쓴다(값을 CSS 에 따로 적지 않는다).
 * 실측이 오면 JSON 만 바꾼다. 규칙 시험(scripts/talk-cards-rest.test.ts)이 CSS 의 var 가 모두 JSON 에 있는지 본다.
 */
export type RestGroup = Exclude<keyof typeof values, "_">;
export const REST_VALUES = values;
/** 그룹들의 변수를 한 style 로(뒤 그룹이 앞을 덮는다) */
export function restVars(...groups: RestGroup[]): CSSProperties {
  return Object.assign({}, ...groups.map((group) => (values[group] as { vars: Record<string, string> }).vars)) as CSSProperties;
}
