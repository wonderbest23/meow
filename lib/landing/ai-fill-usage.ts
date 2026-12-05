import { getServerSupabase } from "../persistence";

/*
 * AI 채우기 횟수 — 손님(계정) 한 사람당 하루(한국 시간)로 센다(2026-12-05 홈페이지 무료 · 하루 상한 HOMEPAGE_AI_FILL_DAILY_LIMIT).
 * 예전엔 계획서(플랜)마다 평생 3번(결제) · 1번(미리보기)이었다. 호출마다 실비가 나가는 기능이라,
 * 세는 표를 못 읽으면 null 을 돌려 호출을 막는다(열어 두면 손실이 쌓인다).
 * 토큰 양은 llm_usage(kind='landing-ai-fill')에 따로 남으므로 여기서는 횟수만 적는다.
 */
export const AI_FILL_USE_KIND = "landing-ai-fill-use";

const KST_MS = 9 * 60 * 60_000;
/** 지금이 속한 한국 날짜의 0시(UTC ISO) — 하루 상한을 이 시각부터 센다 */
export function kstDayStartIso(now: number = Date.now()): string {
  const shifted = now + KST_MS;
  return new Date(shifted - (shifted % 86_400_000) - KST_MS).toISOString();
}

/** 오늘(한국 시간) 이 손님이 쓴 AI 채우기 횟수 — 모든 사업 합쳐서 */
export async function countAiFillsToday(ownerHash: string, now: number = Date.now()): Promise<number | null> {
  const supabase = getServerSupabase();
  if (!supabase) return 0; // 로컬 데모
  const { count, error } = await supabase
    .from("llm_usage")
    .select("kind", { count: "exact", head: true })
    .eq("kind", AI_FILL_USE_KIND)
    .eq("owner_hash", ownerHash)
    .eq("ok", true)
    .gte("created_at", kstDayStartIso(now));
  // 개수만 묻는 요청은 표·칸이 없어도 오류 없이 개수만 비어 올 수 있다 — 그때도 0번이 아니라 '모름'(막음)
  return error || count === null ? null : count;
}

export async function recordAiFill(planId: string, ownerHash: string): Promise<void> {
  const supabase = getServerSupabase();
  if (!supabase) return;
  const { error } = await supabase.from("llm_usage").insert({ kind: AI_FILL_USE_KIND, provider: "anthropic", ok: true, plan_id: planId, owner_hash: ownerHash, input_tokens: 0, output_tokens: 0 });
  if (error) console.error("[ai-fill] usage insert failed:", error.message);
}
