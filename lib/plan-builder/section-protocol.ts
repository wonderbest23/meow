export const PLAN_SECTION_INTERNAL_PATH = "/__internal/plan-section";
export const PLAN_SECTION_API_PATH = "/api/internal/plan-section";
export interface PlanSectionJob { ownerHash: string; planId: string; chapterId: string; sectionId: string; outline?: string; /** 동네 조사 결과 — 이 장에 붙는 계산이 한 번에 쓴 장과 같은 결론을 보게 */ facts?: string }
/** 섹션을 동시에 쓰기 전에 문서 설계도를 만든다(lib/plan-builder/section-outline.ts) */
export interface PlanOutlineJob { ownerHash: string; planId: string; sections: Array<{ chapterId: string; sectionId: string }> }
/** 동네 조사 — 계획서를 쓰기 전에 한 번(lib/plan-builder/local-facts-search.ts) */
export interface PlanFactsJob { ownerHash: string; planId: string }
/** 계획서 전체를 한 번에 쓰기(lib/plan-builder/whole-plan-service.ts). facts: 동네 조사 결과(JSON 글) */
export interface WholePlanJob { ownerHash: string; planId: string; sections: Array<{ chapterId: string; sectionId: string }>; facts?: string }
