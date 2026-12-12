/*
 * 토스식 2차 표(lib/look/ours.json toss) — 시험이 읽는 도구. 2026-12-12 사장님 승인('응 적용하고').
 * 대화 바탕 · AI 말풍선 · 입력칸 · 우리 카드 틀 · 상태 표는 참고 앱 실측과 일부러 다르다 — 그 값을 보던 시험은 실측 값 대신 tl("--tl-…") 로 읽는다(잰 값은 registry 에 그대로).
 * 표에 없는 이름을 읽으면 던진다(시험이 바로 빨간 불). 규칙 시험: scripts/rule-toss-look.test.ts
 */
import { readFileSync } from "node:fs";

export const TOSS = JSON.parse(readFileSync(new URL("./ours.json", import.meta.url), "utf8")).toss;

/** 밝은 화면 값(없으면 던진다) */
export function tl(name) {
  const value = TOSS?.vars?.[name];
  if (value === undefined) throw new Error(`토스식 표(lib/look/ours.json toss)에 없는 이름: ${name}`);
  return value;
}

/** #RRGGBB → 'rgb(r, g, b)'(getComputedStyle 꼴) */
export function tlRgb(name) {
  const hex = tl(name).replace("#", "");
  return `rgb(${[0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;
}
