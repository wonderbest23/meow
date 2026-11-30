"use client";

import { businessHubState, planStage } from "../../lib/plan-builder/business-hub";
import { readOperatingState } from "../../lib/plan-builder/operating-records";
import { isSamplePlan, type Plan } from "../../lib/plan-builder/plan-store";
import { useHomepageStatus } from "./use-homepage";

/** 사업 카드의 단계 이름 — 내 사업 목록과 내 계정이 같이 쓴다(planStage 한 곳에서 정한다) */
export function usePlanStage(plan: Plan, hub: ReturnType<typeof businessHubState> = businessHubState(plan)) {
  const homepage = useHomepageStatus(isSamplePlan(plan.id) ? null : plan.id);
  let recorded = false;
  try { recorded = readOperatingState(plan.answers).periods.length > 0; } catch { /* 못 읽으면 기록 없음으로 */ }
  return planStage(hub, homepage, recorded);
}
