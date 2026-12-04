import { krwPerUsd, rowCostUsd } from "../llm/cost";
import { withUsageContext } from "../llm/usage-context";

/*
 * 차례 하나의 실제 AI 원가 — 그 차례 안에서 부른 AI 호출(대화 걸음 · 도구 안의 AI)을 기록 순간(lib/llm/usage.ts recordLlmUsage → onUsage)에 모은다.
 * 값은 관리자 'API 사용량'과 같은 요금표(lib/llm/cost.ts rowCostUsd · 캐시 몫 포함)와 같은 환율(AI_COST_KRW_PER_USD, 없으면 1,400원).
 * 요금표에 없는 모델의 호출은 원가 0 으로 세고 unpriced 로 따로 센다(지어내지 않는다).
 */
export async function collectTurnCost<T>(run: () => Promise<T>, options: { KRW?: number } = {}): Promise<{ krw: number; calls: number; unpriced: number; value: T }> {
  const rate = options.KRW ?? krwPerUsd();
  let usd = 0, calls = 0, unpriced = 0;
  const value = await withUsageContext({ onUsage: (entry) => {
    calls += 1;
    const cost = rowCostUsd({ kind: entry.kind, model: entry.model, ok: entry.ok, input_tokens: entry.inputTokens, output_tokens: entry.outputTokens, cache_read_tokens: entry.cacheReadTokens, cache_write_tokens: entry.cacheWriteTokens, created_at: "" });
    if (cost === null) unpriced += 1; else usd += cost;
  } }, run);
  return { krw: Math.round(usd * rate * 100) / 100, calls, unpriced, value };
}
