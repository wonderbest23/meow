/*
 * 샘플 문서인지 알아보는 작은 함수들 — 샘플 본문(lib/plan-builder/samples, 약 0.9MB)을 불러오지 않는다.
 * 서버 코드(알림 · 시장 조사 등)가 "샘플인가"만 알려고 samples 나 plan-store 를 import 하면 본문 전체가 서버 묶음에 한 벌 더 들어간다(2026-11-30, 1.5MB).
 */

/** 샘플은 id 접두사로 판별 — 고치기·지우기·서버 저장 대상이 아니다 */
export function isSampleId(id: string | null | undefined): boolean {
  return typeof id === "string" && id.startsWith("sample_");
}

export function isSamplePlan(planId: string | null | undefined): boolean {
  return isSampleId(planId ?? null);
}

/** 내 사업 목록의 '완성 예시'에 보이는 샘플 */
export const LISTED_SAMPLE_IDS: ReadonlySet<string> = new Set(["sample_banchan_easy", "sample_banchan_expert", "sample_pilates"]);
