/*
 * 사업 1건당 '무료로 쓰는' AI 비용 상한(가격 개편 2026-10-09).
 *
 * 계획서 항목 작성·검토·고쳐 쓰기는 계획서 가격과 다시 생성 횟수로 값을 받는다. 그 밖의 대화(질문 정리·사업 방향 정리·
 * 수정 요청 해석 등)는 따로 받지 않아서, 하루 한도만으로는 한 사업이 몇 주에 걸쳐 끝없이 AI 를 쓸 수 있다.
 * 사업마다 이 비용이 상한을 넘으면 AI 대화를 멈춘다(직접 고치기·저장은 계속된다).
 * 두 가지 상한(금액은 PLAN_FREE_AI_CAP_KRW 한 곳):
 *   평생(planLifetimeFreeAiCapReached) — 모든 날의 합. 계획서 대화만 쓴다(다음 날에도 풀리지 않는다).
 *   하루(planDailyFreeAiCapReached)    — 오늘 창의 합. 자율 채팅이 쓴다(2026-12-07 사장님: 대화는 무료, 하루 한도로 지킨다 —
 *     예전엔 대화도 평생 상한을 써서 '내일 다시'라고 거절한 대화가 다음 날에도 영원히 막혔다, 2026-12-10).
 *
 * 조회가 실패하면 막지 않는다 — 기록을 못 읽었다고 손님 대화를 끊으면 안 되고, 하루 한도는 그대로 남아 있다.
 */
import { getServerSupabase } from "../persistence";
import { isBillingDuplicate, krwPerUsd, rowCostUsd, type UsageRow } from "./cost";

export const PLAN_FREE_AI_CAP_KRW = 20_000;
export const PLAN_FREE_AI_CAP_MESSAGE = "이 사업에서 쓸 수 있는 AI 대화 한도에 도달했어요. 계획서 글을 직접 고치는 것은 계속할 수 있어요. 더 필요하면 고객센터로 문의해 주세요";

/* 결제로 값을 받는 작업 — 상한 계산에서 뺀다 */
const PAID_KINDS = new Set([
  "generate", "plan-outline", "business-plan-review", "business-plan-patch", "business-plan-repair", "business-plan-quality-patch",
  "plan-local-facts", "plan-local-facts-web-search", "plan-whole-write", "plan-whole-review",
  "landing-ai-fill", "landing-ai-edit", "landing-ai-photos",
]);

/** 결제로 값을 받지 않는 AI 호출 비용의 합(원) */
export function freeAiCostKrw(rows: UsageRow[], rate = krwPerUsd()): number {
  let usd = 0;
  for (const row of rows) {
    if (isBillingDuplicate(row) || PAID_KINDS.has(row.kind ?? "")) continue;
    usd += rowCostUsd(row) ?? 0;
  }
  return Math.round(usd * rate);
}

/** 사용 기록을 읽는 길 — since 가 있으면 그 시각부터의 줄만. 읽지 못하면 null(시험은 가짜를 넘긴다) */
export type PlanUsageLoader = (planId: string, since?: Date) => Promise<UsageRow[] | null>;

const loadPlanUsage: PlanUsageLoader = async (planId, since) => {
  const supabase = getServerSupabase();
  if (!supabase) return null;
  let query = supabase
    .from("llm_usage")
    .select("kind, model, ok, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at")
    .eq("plan_id", planId);
  if (since) query = query.gte("created_at", since.toISOString());
  const { data, error } = await query.limit(5000);
  if (error || !Array.isArray(data)) {
    console.error("[plan-cost-cap]", JSON.stringify({ event: "lookup_failed", planId, code: error?.code ?? null }));
    return null;
  }
  return data as UsageRow[];
};

/** 무료 AI 비용(원) — since 가 있으면 그 시각부터의 줄만 센다(저장소가 거르지 않아도 여기서 한 번 더 거른다). 사업이 없거나 조회하지 못하면 null */
async function planFreeAiCostKrw(planId: string | undefined, since: Date | undefined, load: PlanUsageLoader): Promise<number | null> {
  if (!planId) return null;
  try {
    const rows = await load(planId, since);
    if (!rows) return null;
    const from = since?.getTime();
    return freeAiCostKrw(from === undefined ? rows : rows.filter((row) => Date.parse(row.created_at) >= from));
  } catch {
    return null;
  }
}

/**
 * 평생 상한 — 이 사업의 모든 날 무료 AI 비용 합. 다음 날에도 풀리지 않으니 '내일 다시'라고 말하는 거절에는 쓰지 않는다.
 * 쓰는 곳: 계획서 대화(lib/plan-builder/intake-http.ts — 문구 PLAN_FREE_AI_CAP_MESSAGE 는 고객센터로 안내)
 */
export async function planLifetimeFreeAiCapReached(planId: string | undefined, load: PlanUsageLoader = loadPlanUsage): Promise<boolean> {
  const krw = await planFreeAiCostKrw(planId, undefined, load);
  return krw !== null && krw >= PLAN_FREE_AI_CAP_KRW;
}

/**
 * 하루 상한 — since(오늘 창 시작)부터의 무료 AI 비용 합. 다음 창이 시작되면 다시 0 에서 센다.
 * 쓰는 곳: 자율 채팅(lib/talk/plan-cap.ts — 창은 대화 하루 한도와 같은 것). 규칙 시험: scripts/rule-tomorrow-resets.test.ts
 */
export async function planDailyFreeAiCapReached(planId: string | undefined, since: Date, load: PlanUsageLoader = loadPlanUsage): Promise<boolean> {
  const krw = await planFreeAiCostKrw(planId, since, load);
  return krw !== null && krw >= PLAN_FREE_AI_CAP_KRW;
}
