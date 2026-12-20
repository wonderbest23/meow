import type { SupabaseClient } from "@supabase/supabase-js";
import { LEAD_RETENTION_AFTER_HANDLED_DAYS, LEAD_RETENTION_UNHANDLED_DAYS } from "../landing/lead-retention";
import { getServerSupabase } from "../persistence";
import { TALKTALK_LIMITS } from "./config";

/*
 * 네이버 톡톡 문의 보관 기간 — 홈페이지 문의(lib/landing/lead-retention.ts)와 같은 약속.
 *   답한 대화는 답한 때부터 3개월(손님이 새 말을 보내면 답한 때가 비워져 다시 '답할 문의'가 된다).
 *   답하지 않은 대화는 마지막 움직임(손님 말 · 보낸 답)에서 1년 — updated_at 으로 재지 않는다(손님이 대화창을 다시 열기만 해도 기한이 밀리면 안 된다).
 *   손님 말이 하나도 없는 대화(대화창만 열었다 닫음)는 만든 때부터 30일(TALKTALK_LIMITS.silentThreadDays).
 * 스위치(CS_TALKTALK_ENABLED)와 상관없이 돈다 — 스위치를 꺼도 이미 모은 것은 기한대로 지워진다. 표가 아직 없으면(마이그레이션 전) 조용히 넘어간다.
 * 말(talktalk_messages)은 외래키 cascade 로 함께 지워진다. 5분 예약 실행에서 부르며 한 번에 조금씩만 지운다.
 * 말 단위 기한도 같은 약속(대조 8 — 단골이 다시 말해 대화 줄이 살아 있어도 옛 말은 지운다): 데이터베이스 함수 talktalk_purge_old_messages 가
 *   · 92일(LEAD_RETENTION_AFTER_HANDLED_DAYS) 전보다 먼저 나간 답(우리 답 · 상담사 답)과 그 앞의 말 모두 — 그 말들은 답이 나간 지 92일이 지났다
 *   · 만든 때가 365일(LEAD_RETENTION_UNHANDLED_DAYS) 전보다 먼저인 말 모두 — 답이 없었어도 1년
 *   를 지운다. 한계: 답 없이 '처리 완료'만 누른 말은 그 대화 줄이 다시 열리면(손님 새 말) 말 단위로는 1년 기한을 따른다.
 */
const BATCH = 200;
/** 말 단위 보관 정리 함수(supabase/migrations/20261220060000_cs_talktalk.sql) · 한 번에 지우는 말 수 */
export const MESSAGE_PURGE = "talktalk_purge_old_messages";
const MESSAGE_BATCH = 1000;
const TABLE = "talktalk_threads";
/** 표가 없다는 답(Postgres 42P01 · PostgREST 스키마 캐시에 없음) */
const NO_TABLE = new Set(["42P01", "PGRST205"]);

export async function purgeExpiredTalkThreads(db: SupabaseClient | null, now = Date.now()): Promise<{ deleted: number; messages?: number; reason?: string }> {
  if (!db) return { deleted: 0, reason: "no_database" };
  const before = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const year = before(LEAD_RETENTION_UNHANDLED_DAYS);
  const found = [
    await db.from(TABLE).select("id").lt("answered_at", before(LEAD_RETENTION_AFTER_HANDLED_DAYS)).limit(BATCH),
    await db.from(TABLE).select("id").lt("last_in_at", year).or(`last_out_at.is.null,last_out_at.lt."${year}"`).limit(BATCH),
    await db.from(TABLE).select("id").is("last_in_at", null).lt("created_at", before(TALKTALK_LIMITS.silentThreadDays)).limit(BATCH),
  ];
  const ok = found.filter((result) => !result.error);
  if (!ok.length) {
    const code = String(found[0].error?.code ?? "unknown");
    return { deleted: 0, reason: NO_TABLE.has(code) ? "no_table" : `query_failed:${code}` };
  }
  // 말 단위 기한 — 대화 줄이 남아 있어도 기한이 지난 옛 말(함수가 아직 없으면 넘어간다)
  const old = await db.rpc(MESSAGE_PURGE, { answered_before: before(LEAD_RETENTION_AFTER_HANDLED_DAYS), created_before: year, batch: MESSAGE_BATCH });
  const messages = !old.error && typeof old.data === "number" ? old.data : 0;
  const ids = [...new Set(ok.flatMap((result) => result.data ?? []).map((row) => String((row as { id: string }).id)))];
  if (!ids.length) return { deleted: 0, ...(messages ? { messages } : {}) };
  const removed = await db.from(TABLE).delete().in("id", ids).select("id");
  if (removed.error) return { deleted: 0, reason: `delete_failed:${removed.error.code ?? "unknown"}` };
  return { deleted: removed.data?.length ?? 0, ...(messages ? { messages } : {}) };
}

export async function purgeExpiredTalkThreadsNow() {
  return purgeExpiredTalkThreads(getServerSupabase());
}
