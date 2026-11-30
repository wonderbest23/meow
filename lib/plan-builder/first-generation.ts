import { getServerSupabase } from "../persistence";

/*
 * 첫 생성 표시(예전 '다시 생성' 집계 표 plan_regenerations 를 그대로 쓴다 — 표는 지우지 않는다).
 *
 * 결제한 계획서는 AI로 다시 쓰지 않는다(대표 결정 2026-11-30: "수정 자체를 없애자 … 직접 고치기는 남기자").
 * 이미 본문이 있는 항목을 AI로 또 쓰는 요청은 막는데, 예전 방식 생성(app/api/plan/generate 의 일반 경로)은 결과를 서버에 저장하지 않고
 * 화면에 돌려주기만 해서, 화면이 저장하지 않으면 같은 항목을 몇 번이든 '첫 생성'으로 부를 수 있었다.
 * 그래서 첫 생성이 실제로 AI로 나갔으면 그 사실을 남기고, 다음에 같은 항목을 또 만들면 저장된 본문이 없어도 '다시 쓰기'로 보고 막는다.
 * 표시 행은 ok=false, section_key='first:<항목>' 이다.
 */
export const FIRST_GENERATION_PREFIX = "first:";

/** 이 항목의 첫 생성이 이미 AI 로 나갔는지. 확인하지 못하면 null — 호출한 쪽이 막는다. 로컬 데모(DB 없음)는 false */
export async function firstGenerationRecorded(planId: string, sectionKey: string): Promise<boolean | null> {
  try {
    const supabase = getServerSupabase();
    if (!supabase) return false;
    const { data, error } = await supabase
      .from("plan_regenerations")
      .select("id")
      .eq("plan_id", planId)
      .eq("section_key", `${FIRST_GENERATION_PREFIX}${sectionKey}`)
      .limit(1);
    if (error || !Array.isArray(data)) return null;
    return data.length > 0;
  } catch {
    return null;
  }
}

/** 첫 생성이 AI 로 나갔음을 남긴다 */
export async function recordFirstGeneration(planId: string, ownerHash: string, sectionKey: string): Promise<void> {
  try {
    const supabase = getServerSupabase();
    if (!supabase) return;
    const { error } = await supabase.from("plan_regenerations").insert({ plan_id: planId, owner_hash: ownerHash, section_key: `${FIRST_GENERATION_PREFIX}${sectionKey}`, ok: false });
    if (error) console.error("[first-generation]", JSON.stringify({ event: "first_record_failed", planId, sectionKey, code: error.code ?? null }));
  } catch (error) {
    console.error("[first-generation]", JSON.stringify({ event: "first_record_failed", planId, sectionKey, message: error instanceof Error ? error.message.slice(0, 120) : "UNKNOWN" }));
  }
}

/** 결제한 계획서를 AI로 다시 쓰려 할 때 손님에게 보일 말 — 화면 · 서버가 같은 말을 쓴다 */
export const REWRITE_CLOSED_CODE = "rewrite_closed";
export const REWRITE_CLOSED_MESSAGE = "결제한 사업계획서는 AI로 다시 쓰지 않아요. 글은 계획서에서 직접 고칠 수 있어요.";
