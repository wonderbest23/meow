import { getServerSupabase } from "../persistence";

/*
 * AI 채우기 기록 — 하루 상한(HOMEPAGE_AI_FILL_DAILY_LIMIT)은 lib/daily-usage.ts 가 AI 를 부르기 전에 자리를 잡아 센다(2026-12-05).
 * 여기는 성공한 채우기를 llm_usage 에 한 줄 남기는 것(통계)만. 토큰 양은 llm_usage(kind='landing-ai-fill')에 따로 남는다.
 */
export const AI_FILL_USE_KIND = "landing-ai-fill-use";

const KST_MS = 9 * 60 * 60_000;
/** 지금이 속한 한국 날짜의 0시(UTC ISO) — 하루 상한을 이 시각부터 센다 */
export function kstDayStartIso(now: number = Date.now()): string {
  const shifted = now + KST_MS;
  return new Date(shifted - (shifted % 86_400_000) - KST_MS).toISOString();
}

export async function recordAiFill(planId: string, ownerHash: string): Promise<void> {
  const supabase = getServerSupabase();
  if (!supabase) return;
  const { error } = await supabase.from("llm_usage").insert({ kind: AI_FILL_USE_KIND, provider: "anthropic", ok: true, plan_id: planId, owner_hash: ownerHash, input_tokens: 0, output_tokens: 0 });
  if (error) console.error("[ai-fill] usage insert failed:", error.message);
}
