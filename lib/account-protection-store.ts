import type { SupabaseClient } from "@supabase/supabase-js";
import { memoryLoginSessionStore, type LoginSession, type LoginSessionStore } from "./account-protection";
import { getServerSupabase } from "./persistence";

/*
 * 로그인된 기기 저장소 — 운영 표 account_login_sessions(supabase/migrations/20261207170000_connection_prefs_login_sessions.sql), 없으면(개발 · 미리보기) 메모리.
 * 표가 아직 없거나 못 읽으면 던진다 — 부르는 쪽은 '끊기지 않음'(로그인은 그대로) · 목록은 '지금은 읽지 못했어요'로.
 */
type Row = { session_id: string; device_label: string; created_at: string; last_seen_at: string; revoked_at: string | null };
const toSession = (row: Row): LoginSession => ({ id: row.session_id, label: row.device_label, createdAt: row.created_at, lastSeenAt: row.last_seen_at, revokedAt: row.revoked_at });

export function supabaseLoginSessionStore(db: SupabaseClient): LoginSessionStore {
  const table = () => db.from("account_login_sessions");
  const must = <T>(result: { data: T; error: unknown }) => { if (result.error) throw new Error("login_sessions_failed"); return result.data; };
  return {
    async touch(userId, sessionId, label, now) {
      // 다른 계정의 세션 번호로 덮어쓰지 않는다 — 있으면 내 줄일 때만 마지막 사용을 고친다
      const found = must(await table().select("user_id").eq("session_id", sessionId).maybeSingle()) as { user_id: string } | null;
      if (found && found.user_id !== userId) return;
      if (found) must(await table().update({ last_seen_at: now.toISOString(), device_label: label }).eq("session_id", sessionId).eq("user_id", userId));
      else must(await table().insert({ session_id: sessionId, user_id: userId, device_label: label, created_at: now.toISOString(), last_seen_at: now.toISOString() }));
    },
    async list(userId) { return ((must(await table().select("session_id, device_label, created_at, last_seen_at, revoked_at").eq("user_id", userId).order("last_seen_at", { ascending: false }).limit(50)) ?? []) as Row[]).map(toSession); },
    async revoke(userId, sessionId, now) { const rows = must(await table().update({ revoked_at: now.toISOString() }).eq("session_id", sessionId).eq("user_id", userId).is("revoked_at", null).select("session_id")) as unknown[] | null; return Boolean(rows?.length); },
    async revokeOthers(userId, keep, now) { const rows = must(await table().update({ revoked_at: now.toISOString() }).eq("user_id", userId).neq("session_id", keep).is("revoked_at", null).select("session_id")) as unknown[] | null; return rows?.length ?? 0; },
    async revoked(sessionId) { const row = must(await table().select("revoked_at").eq("session_id", sessionId).maybeSingle()) as { revoked_at: string | null } | null; return Boolean(row?.revoked_at); },
  };
}

const MEMORY_KEY = "__oneulstartLoginSessions";
export function loginSessionStore(): LoginSessionStore {
  const supabase = getServerSupabase();
  if (supabase) return supabaseLoginSessionStore(supabase);
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: LoginSessionStore };
  return (holder[MEMORY_KEY] ??= memoryLoginSessionStore());
}
