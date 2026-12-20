import type { SupabaseClient } from "@supabase/supabase-js";
import { LEAD_RETENTION_AFTER_HANDLED_DAYS, LEAD_RETENTION_UNHANDLED_DAYS } from "../landing/lead-retention";
import { getServerSupabase } from "../persistence";
import { csTalktalkEnabled } from "./config";

/*
 * 네이버 톡톡 문의 보관 기간 — 홈페이지 문의(lib/landing/lead-retention.ts)와 같은 약속.
 * 답한 대화는 답한 때부터 3개월(손님이 새 말을 보내면 답한 때가 비워져 다시 '답할 문의'가 된다), 답하지 않은 대화는 마지막 움직임에서 1년 뒤 지운다.
 * 말(talktalk_messages)은 외래키 cascade 로 함께 지워진다. 5분 예약 실행에서 부르며 한 번에 조금씩만 지운다. 스위치가 꺼져 있으면 표를 읽지 않는다.
 */
const BATCH = 200;
type Env = Record<string, string | undefined>;

export async function purgeExpiredTalkThreads(db: SupabaseClient | null, now = Date.now(), env: Env = process.env): Promise<{ off: true } | { deleted: number; reason?: string }> {
  if (!csTalktalkEnabled(env)) return { off: true };
  if (!db) return { deleted: 0, reason: "no_database" };
  const iso = (days: number) => new Date(now - days * 86_400_000).toISOString();
  const answered = await db.from("talktalk_threads").select("id").lt("answered_at", iso(LEAD_RETENTION_AFTER_HANDLED_DAYS)).limit(BATCH);
  const stale = await db.from("talktalk_threads").select("id").lt("updated_at", iso(LEAD_RETENTION_UNHANDLED_DAYS)).limit(BATCH);
  if (answered.error && stale.error) return { deleted: 0, reason: `query_failed:${stale.error.code ?? "unknown"}` };
  const ids = [...new Set([...(answered.error ? [] : answered.data ?? []), ...(stale.error ? [] : stale.data ?? [])].map((row) => String((row as { id: string }).id)))];
  if (!ids.length) return { deleted: 0 };
  const removed = await db.from("talktalk_threads").delete().in("id", ids).select("id");
  if (removed.error) return { deleted: 0, reason: `delete_failed:${removed.error.code ?? "unknown"}` };
  return { deleted: removed.data?.length ?? 0 };
}

export async function purgeExpiredTalkThreadsNow() {
  return purgeExpiredTalkThreads(getServerSupabase());
}
