"use client";

import { findRecipe } from "../../../lib/agent/recipes";
import { taskFields, taskRows, type TaskRow } from "../../../lib/agent/task-fields";
import { useAgentPlan } from "./use-agent-plan";

/**
 * 일 카드의 핵심 줄 — [넣을 내용 보기] 준비 화면과 같은 사업 · 같은 값(계획서 · 대화에서 채운 값 + 이 기기에서 고친 값) · 같은 함수(lib/agent/task-fields.ts).
 * 사업을 아직 못 읽었거나 찾지 못하면 fallback(서버가 카드를 낼 때 같은 함수로 계산해 둔 줄). 읽기만 한다(이 기기 저장본을 올리지 않는다).
 */
export function useTaskRows(planId: string, recipeId: string, fallback: TaskRow[] = []): TaskRow[] {
  const { plan, meta } = useAgentPlan(planId, { readOnly: true });
  const recipe = findRecipe(recipeId);
  return plan && recipe ? taskRows(taskFields(recipe, plan, meta)) : fallback;
}
