import { findRecipe } from "./recipes";
import type { AgentRecipe } from "./types";
import { APPS_HREF } from "./apps-href";

/** 실행판(일 목록) 주소 — 다른 /plan 화면처럼 planId 로 사업을 따른다 */
export function agentBoardHref(planId?: string | null) { return planId ? `/plan/agent?planId=${encodeURIComponent(planId)}` : "/plan/agent"; }
/** 앱 · 서비스 연결 화면 주소(나 탭 › 앱 · 서비스 연결 한 화면) — 연결은 계정에 붙는다. 사업 번호가 있으면 뒤로 가기가 그 사업의 실행판으로 간다(lib/connect/apps-entry.ts) */
export function agentConnectionsHref(planId?: string | null) { return planId ? `${APPS_HREF}?planId=${encodeURIComponent(planId)}` : APPS_HREF; }
/** 준비 화면(일 한 장) 주소 — 화면이 따로 있는 일(page)은 그 화면으로 */
export function agentTaskHref(recipeId: string, planId: string) { return `/plan/agent/${encodeURIComponent(findRecipe(recipeId)?.page?.path ?? recipeId)}?planId=${encodeURIComponent(planId)}`; }

/** 시작 준비 할 일(business-launch 의 단계 id) → 그 일을 대신 준비하는 작업 설명서 id */
export const LAUNCH_STEP_RECIPE: Record<string, string> = { registration: "biz-registration", "mail-order": "mail-order" };

/** 할 일 단계에 '넣을 내용 준비하기'를 달 수 있는가 — 설명서가 열려 있을 때(ready)만. 설명서가 열리면 단추가 저절로 생긴다 */
export function launchStepRecipe(stepId: string): AgentRecipe | null {
  const recipe = findRecipe(LAUNCH_STEP_RECIPE[stepId] ?? "");
  return recipe?.status === "ready" ? recipe : null;
}
