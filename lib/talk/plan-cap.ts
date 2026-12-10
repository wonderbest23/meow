import { planDailyFreeAiCapReached, type PlanUsageLoader } from "../llm/plan-cost-cap";
import { talkDayWindow } from "./daily-limit";

/*
 * 자율 채팅의 대화별 AI 비용 상한 — 오늘 창(대화 하루 한도와 같은 창, lib/talk/daily-limit.ts talkDayWindow)의 무료 AI 비용만 센다.
 * 거절 줄(TALK_MESSAGES.planCap)이 '내일 다시'라고 말하므로 다음 창에서 정말 다시 차야 한다. 금액은 lib/llm/plan-cost-cap.ts 한 곳.
 * 사업 평생 상한(모든 날의 합)은 여기서 쓰지 않는다. 조회가 실패하면 막지 않는다(하루 말 수는 그대로 남아 있다).
 * 규칙 시험: scripts/rule-tomorrow-resets.test.ts
 */
export type TalkPlanCapDeps = { now?: () => Date; env?: Record<string, string | undefined>; load?: PlanUsageLoader };

export function talkPlanCapReached(planId: string | undefined, deps: TalkPlanCapDeps = {}): Promise<boolean> {
  const { start } = talkDayWindow(deps.now?.() ?? new Date(), deps.env ?? process.env);
  return planDailyFreeAiCapReached(planId, start, deps.load);
}
