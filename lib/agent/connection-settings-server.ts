import { getServerSupabase } from "../persistence";
import { connectionSettingsEnabled } from "./connection-settings";
import { memoryConnectionPrefsStore, supabaseConnectionPrefsStore, type ConnectionPrefsStore } from "./connection-settings-store";

/*
 * 연결별 권한 · 공유 저장소를 고르는 한 곳 — 스위치(AGENT_CONNECTION_SETTINGS_ENABLED)가 꺼져 있으면 null.
 * 운영 DB 가 있으면 표 agent_connection_prefs, 없으면(개발 · 미리보기) 프로세스 메모리 하나.
 */
const MEMORY_KEY = "__oneulstartConnectionPrefs";
export function connectionPrefsStore(env: Record<string, string | undefined> = process.env): ConnectionPrefsStore | null {
  if (!connectionSettingsEnabled(env)) return null;
  const supabase = getServerSupabase();
  if (supabase) return supabaseConnectionPrefsStore(supabase);
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: ConnectionPrefsStore };
  return (holder[MEMORY_KEY] ??= memoryConnectionPrefsStore());
}
