/*
 * 장별 분량 예산 — 한 곳(이 파일)의 표. 프롬프트(section-generator.ts '분량' 줄), 넘칠 때 줄이기(shrinkToBudget), 규칙 시험이 모두 여기서 읽는다.
 *
 * 기준: 사업계획서 품질기준 12번 '짧고 읽기 쉬움'(docs/사업계획서-품질기준-최종본-2026-10-09.md)의 채점 숫자
 *   scripts/plan-eval/grade-code.ts THRESHOLDS — 장 하나 3,000자 · 문서 전체 20,000자, 표를 포함해 ``` 블록을 뺀 글을 공백 하나로 센다.
 *   이 파일의 PLAN_LENGTH_LIMITS는 그 값과 같아야 한다(규칙 시험 rule-plan-length-budget이 확인 — 한도를 올리지 않는다).
 * 왜(2026-12-13 망원동 카페 전체 점검): 프롬프트의 분량이 '표를 빼고 900~1,500자'라 표와 시스템이 붙이는 계산 블록(돈 장 4,319자)이 예산 밖이었다.
 *   계획서 24,774자 · 돈 장 6,148자로 12번만 떨어졌다. 이제 예산은 표와 붙는 블록을 모두 넣은 장 전체 글자 수다.
 */
import { chaptersForType, financialTableOwner, hasRoadmap } from "./blueprint";

/** 채점 한도와 같은 값(scripts/plan-eval/grade-code.ts THRESHOLDS.sectionCharsMax · totalCharsMax) */
export const PLAN_LENGTH_LIMITS = { sectionChars: 3000, documentChars: 20000 } as const;
/** 같은 숫자가 문서 전체의 문장(표 밖)에 나와도 되는 횟수 — 채점 THRESHOLDS.repeatedNumberMax와 같은 값 */
export const PLAN_REPEAT_MAX = 5;
/** AI 글은 지시보다 조금 길게 나온다 — 한도에 붙지 않게 남기는 여유 */
const SECTION_MARGIN = 100;
const DOCUMENT_MARGIN = 1000;
/** 돈 장 · 12주 장 · 지켜야 할 선을 받는 장은 표가 많아 장 한도까지 쓴다 */
export const FULL_SECTION_BUDGET = PLAN_LENGTH_LIMITS.sectionChars - SECTION_MARGIN;
/** 본문(표 포함)이 이보다 짧으면 장이 비어 보인다 — 붙는 블록이 커도 본문에는 이만큼 남긴다 */
export const PROSE_MIN = 400;
/** 시스템이 돈 장에 붙이는 계산 블록이 넘지 말아야 할 길이 — 본문 최소분을 남긴다(규칙 시험이 사업 여러 가지로 잰다) */
export const APPENDED_BLOCK_MAX = FULL_SECTION_BUDGET - PROSE_MIN;

/** 다른 장의 기본 예산(표 포함). 장이 많은 계획서는 문서 한도 안에 들도록 같은 비율로 줄인다 */
const BASE_BUDGET: Record<string, number> = {
  "overview/summary": 1400,
  "overview/problem": 1300,
  "market/products": 1400,
  "market/personas": 1300,
  "strategy/price": 1400,
  "strategy/distribution": 1500,
  "strategy/promotion": 1400,
  "strategy/product": 1300,
  "strategy/people": 1300,
};
const DEFAULT_BASE = 1200;

/** 채점과 같은 글자 수 — ``` 블록(그래프)을 빼고 공백을 하나로 센다 */
export function sectionCharCount(markdown: string | undefined): number {
  return (markdown ?? "").replace(/```[\s\S]*?```/g, "").replace(/\s+/g, " ").length;
}

/**
 * 지켜야 할 선 묶음(중단선 · 초기 지출 한도 · 자리 · 버티는 기간)을 받는 장 — 돈 장이 표까지 장 한도 안에 들게 실행 요약 끝에 붙인다.
 * 실행 요약이 없거나 돈 장이 없는 계획서는 null(돈 장에 모두 붙는다).
 */
export function decisionBlockOwner(planType: string): string | null {
  const keys = sectionKeys(planType), owner = financialTableOwner(planType);
  return owner && owner !== "summary/executive" && keys.includes("summary/executive") ? "summary/executive" : null;
}

const sectionKeys = (planType: string) => chaptersForType(planType).flatMap(chapter => chapter.sections.map(section => `${chapter.id}/${section.id}`));

/** 계획서 종류마다 장별 예산(표 · 붙는 블록 포함) — 합이 문서 한도 − 여유 안 */
export function sectionBudgets(planType: string): Record<string, number> {
  const keys = sectionKeys(planType);
  const full = new Set([financialTableOwner(planType), hasRoadmap(planType) ? "summary/roadmap" : null, decisionBlockOwner(planType)].filter((key): key is string => !!key && keys.includes(key)));
  const rest = keys.filter(key => !full.has(key));
  const room = PLAN_LENGTH_LIMITS.documentChars - DOCUMENT_MARGIN - full.size * FULL_SECTION_BUDGET;
  const wanted = rest.reduce((sum, key) => sum + (BASE_BUDGET[key] ?? DEFAULT_BASE), 0);
  const scale = wanted > 0 ? Math.min(1, room / wanted) : 1;
  return Object.fromEntries(keys.map(key => [key, full.has(key) ? FULL_SECTION_BUDGET : Math.floor(((BASE_BUDGET[key] ?? DEFAULT_BASE) * scale) / 50) * 50]));
}

export function sectionBudget(planType: string, key: string): number {
  return sectionBudgets(planType)[key] ?? Math.min(DEFAULT_BASE, FULL_SECTION_BUDGET);
}

/** 본문(표 포함)에 쓸 수 있는 글자 수 — 장 예산에서 시스템이 붙이는 블록을 뺀다 */
export function proseBudget(planType: string, key: string, appended: Array<string | undefined>): { total: number; appended: number; prose: number } {
  const total = sectionBudget(planType, key);
  const used = appended.reduce((sum, block) => sum + (block?.trim() ? sectionCharCount(block) + 1 : 0), 0);
  return { total, appended: used, prose: Math.max(PROSE_MIN, total - used) };
}
