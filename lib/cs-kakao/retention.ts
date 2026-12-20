import type { SupabaseClient } from "@supabase/supabase-js";
import { LEAD_RETENTION_AFTER_HANDLED_DAYS, LEAD_RETENTION_UNHANDLED_DAYS } from "../landing/lead-retention";
import { getServerSupabase } from "../persistence";
import { KAKAO_LIMITS } from "./config";

/*
 * 카카오 채널 문의 보관 기간 — 홈페이지 문의(lib/landing/lead-retention.ts) · 톡톡과 같은 약속.
 *   답한 대화는 답한 때부터 3개월 · 답하지 않은 대화는 마지막 움직임(손님 말 · 보낸 답)에서 1년 · 손님 말이 없는 대화는 30일.
 *   말 단위 기한도 같다(데이터베이스 함수 kakao_purge_old_messages — 92일 전보다 먼저 나간 답과 그 앞의 말 · 1년 지난 말).
 * 스위치(CS_KAKAO_ENABLED)와 상관없이 돈다 — 스위치를 꺼도 이미 모은 것은 기한대로 지워진다. 표가 아직 없으면(마이그레이션 전) 조용히 넘어간다.
 * 말(kakao_messages)은 외래키 cascade 로 함께 지워진다. 5분 예약 실행에서 부르며 한 번에 조금씩만 지운다.
 */
const BATCH = 200;
export const KAKAO_MESSAGE_PURGE = "kakao_purge_old_messages";
const MESSAGE_BATCH = 1000;
const TABLE = "kakao_threads";
const NO_TABLE = new Set(["42P01", "PGRST205"]);

export async function purgeExpiredKakaoThreads(db: SupabaseClient | null, now = Date.now()): Promise<{ deleted: number; messages?: number; reason?: string }> {
  if (!db) return { deleted: 0, reason: "no_database" };
  const before = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const year = before(LEAD_RETENTION_UNHANDLED_DAYS);
  const found = [
    await db.from(TABLE).select("id").lt("answered_at", before(LEAD_RETENTION_AFTER_HANDLED_DAYS)).limit(BATCH),
    await db.from(TABLE).select("id").lt("last_in_at", year).or(`last_out_at.is.null,last_out_at.lt."${year}"`).limit(BATCH),
    await db.from(TABLE).select("id").is("last_in_at", null).lt("created_at", before(KAKAO_LIMITS.silentThreadDays)).limit(BATCH),
  ];
  const ok = found.filter((result) => !result.error);
  if (!ok.length) {
    const code = String(found[0].error?.code ?? "unknown");
    return { deleted: 0, reason: NO_TABLE.has(code) ? "no_table" : `query_failed:${code}` };
  }
  const old = await db.rpc(KAKAO_MESSAGE_PURGE, { answered_before: before(LEAD_RETENTION_AFTER_HANDLED_DAYS), created_before: year, batch: MESSAGE_BATCH });
  const messages = !old.error && typeof old.data === "number" ? old.data : 0;
  const ids = [...new Set(ok.flatMap((result) => result.data ?? []).map((row) => String((row as { id: string }).id)))];
  if (!ids.length) return { deleted: 0, ...(messages ? { messages } : {}) };
  const removed = await db.from(TABLE).delete().in("id", ids).select("id");
  if (removed.error) return { deleted: 0, reason: `delete_failed:${removed.error.code ?? "unknown"}` };
  return { deleted: removed.data?.length ?? 0, ...(messages ? { messages } : {}) };
}

export async function purgeExpiredKakaoThreadsNow() {
  return purgeExpiredKakaoThreads(getServerSupabase());
}
