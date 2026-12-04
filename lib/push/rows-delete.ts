import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * 회원 탈퇴 때 앱 기기 표를 지운다(2026-12-06) — 푸시 기기 · 진행 표시 · 휴대폰 금고 공개키 · 허락 상태.
 * 표는 모두 auth.users 에 on delete cascade 지만, 탈퇴 순서(계정 지우기 전에 줄 지우기)를 다른 표와 같게 맞춘다.
 * 표가 아직 없으면(운영 적용 전) 0 으로 지나간다. 시험: scripts/app-push.test.ts
 */
export const APP_DEVICE_TABLES = [
  { table: "push_progress_displays", migration: "20261206120000_app_push_devices.sql" },
  { table: "push_devices", migration: "20261206120000_app_push_devices.sql" },
  { table: "agent_vault_account_keys", migration: "20261206130000_vault_device_keys.sql" },
  { table: "agent_vault_delegation", migration: "20261206130000_vault_device_keys.sql" },
] as const;

const MISSING = new Set(["PGRST205", "42P01"]);

export async function removeAppDeviceRows(supabase: SupabaseClient, userId: string): Promise<Record<string, number>> {
  const removed: Record<string, number> = {};
  for (const { table } of APP_DEVICE_TABLES) {
    const { error, count } = await supabase.from(table).delete({ count: "exact" }).eq("user_id", userId);
    if (error && !MISSING.has(error.code ?? "")) throw new Error(`${table} 삭제 실패`);
    removed[table] = error ? 0 : count ?? 0;
  }
  return removed;
}
