import { getServerSupabase } from "../persistence";
import { currentUsageContext } from "./usage-context-reader";
import { WEB_SEARCH_USAGE_KIND_SUFFIX, WEB_SEARCH_USAGE_MODEL } from "./cost";

type UsageEntry = { kind: string; provider: string; ok: boolean; model: string | null; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };
let usageListener: ((entry: UsageEntry) => void) | null = null;
/** 시험 도구(scripts/plan-eval)가 DB 없이 호출별 원가를 모으는 자리 — 운영에서는 비어 있다 */
export function setLlmUsageListener(listener: ((entry: UsageEntry) => void) | null) { usageListener = listener; }

/** 서버가 받지 않고 돌려보낸 답 — 값이 나가지 않는다. 여기 없는 까닭(끊음 · 시간 초과 · 모름)은 나갔을 수 있다고 본다 */
const NOT_CHARGED = new Set(["quota_exhausted", "rate_limited", "unavailable", "invalid_request", "authentication"]);

/**
 * LLM 호출 1건을 기록한다 — 어드민 대시보드의 'API 사용량' 원천.
 * 로깅 실패가 본 기능을 깨면 안 되므로 어떤 오류도 삼킨다.
 * (llm_usage 테이블이 아직 없으면 그냥 조용히 넘어간다)
 */
export async function recordLlmUsage(kind: string, provider: string, ok: boolean, usage?: { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number; /** Anthropic 서버 웹 검색 번 수 — 0 보다 크면 값 줄을 하나 더 남긴다(lib/llm/cost.ts WEB_SEARCH_USAGE_MODEL) */ webSearchRequests?: number }, metadata?: { model: string; elapsedMs: number; failureCode?: string }): Promise<void> {
  const spend = currentUsageContext()?.spend;
  if (spend && (ok || !!usage && usage.inputTokens + usage.outputTokens > 0 || !NOT_CHARGED.has(metadata?.failureCode ?? ""))) spend.charged = true;
  const searches = Math.max(0, Math.floor(Number(usage?.webSearchRequests) || 0));
  try {
    usageListener?.({ kind, provider, ok, model: metadata?.model ?? null, inputTokens: usage?.inputTokens ?? 0, outputTokens: usage?.outputTokens ?? 0, cacheReadTokens: usage?.cacheReadTokens ?? 0, cacheWriteTokens: usage?.cacheWriteTokens ?? 0 });
    if (searches) usageListener?.({ kind: `${kind}${WEB_SEARCH_USAGE_KIND_SUFFIX}`, provider, ok: true, model: WEB_SEARCH_USAGE_MODEL, inputTokens: 0, outputTokens: searches, cacheReadTokens: 0, cacheWriteTokens: 0 });
  } catch {
    // 집계용 — 무시
  }
  try {
    const supabase = getServerSupabase();
    if (!supabase) return;
    const row = { kind, provider, ok, ...(usage ? { input_tokens: usage.inputTokens, output_tokens: usage.outputTokens } : {}) };
    const meta = metadata ? { model: metadata.model, elapsed_ms: Math.max(0, Math.min(2147483647, Math.round(metadata.elapsedMs))), failure_code: metadata.failureCode ?? null } : {};
    // 캐시 몫(0037) — 원가를 실제 청구 기준으로 계산하려고 따로 남긴다(inputTokens 에는 이미 포함)
    const cache = usage && (usage.cacheReadTokens !== undefined || usage.cacheWriteTokens !== undefined)
      ? { cache_read_tokens: Math.max(0, Math.round(usage.cacheReadTokens ?? 0)), cache_write_tokens: Math.max(0, Math.round(usage.cacheWriteTokens ?? 0)) } : null;
    const missingColumn = (error: { code?: string } | null) => !!error && ["42703", "PGRST204"].includes(error.code ?? "");
    /*
     * 어느 사업의 호출인지(입구에서 정한 usage-context) — 사업별 비용 집계용.
     * 홈페이지 AI 수정은 토큰 차감용 줄이 plan_id 로 따로 남으므로(ai-tokens.ts), 이 줄에는 붙이지 않는다
     * — 붙이면 차감이 두 번 된다.
     */
    const context = currentUsageContext();
    const owner = context?.planId && kind !== "landing-ai-edit" ? { plan_id: context.planId.slice(0, 80), owner_hash: context.ownerHash?.slice(0, 128) ?? null } : null;
    // 마이그레이션이 덜 된 DB에서는 새 칸부터 하나씩 빼며 다시 넣는다 — 집계 로그가 통째로 사라지지 않게
    let result = await supabase.from("llm_usage").insert({ ...row, ...meta, ...(cache ?? {}), ...(owner ?? {}) });
    if (owner && missingColumn(result.error)) result = await supabase.from("llm_usage").insert({ ...row, ...meta, ...(cache ?? {}) });
    if (cache && missingColumn(result.error)) result = await supabase.from("llm_usage").insert({ ...row, ...meta });
    if (metadata && missingColumn(result.error)) result = await supabase.from("llm_usage").insert(row);
    if (usage && missingColumn(result.error)) await supabase.from("llm_usage").insert({ kind, provider, ok });
    /*
     * 웹 검색 값 줄 — 같은 사업(plan_id)에 붙여 한 줄 더. output_tokens 칸 = 검색 번 수(새 칸 없이). 검색은 응답이 끊겨도 이미 청구되므로 ok 와 상관없이 남긴다.
     * 사업 칸이 없는 옛 DB 면 사업 없이 남긴다(관리자 합계에는 잡힌다). 모델 칸이 없으면 값을 매길 수 없어 남기지 않는다(번 수가 토큰으로 잘못 읽히지 않게)
     */
    if (searches) {
      const search = { kind: `${kind}${WEB_SEARCH_USAGE_KIND_SUFFIX}`, provider, ok: true, model: WEB_SEARCH_USAGE_MODEL, input_tokens: 0, output_tokens: searches };
      let saved = await supabase.from("llm_usage").insert({ ...search, ...(owner ?? {}) });
      if (owner && missingColumn(saved.error)) await supabase.from("llm_usage").insert(search);
    }
  } catch {
    // 집계용 로그일 뿐 — 실패해도 무시
  }
}
