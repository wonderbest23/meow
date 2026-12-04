import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * 회원 탈퇴 때 앱 기기 표를 지운다 — 진행 표시 · 휴대폰 금고 공개키 · 허락 상태 · 새 기기 옮기기. 기기 표 push_devices 는 웹 푸시와 같은 표라
 * 웹 푸시 쪽(lib/push/devices.ts removePushDeviceRows)이 지운다(앱 줄 포함 — 계정의 모든 줄).
 * 표는 모두 auth.users 에 on delete cascade 지만, 탈퇴 순서(계정 지우기 전에 줄 지우기)를 다른 표와 같게 맞춘다.
 * 표가 아직 없으면(운영 적용 전) 0 으로 지나간다. 시험: scripts/app-push.test.ts
 */
export const APP_DEVICE_TABLES = [
  { table: "push_progress_displays", migration: "20261206140100_app_push_columns.sql" },
  { table: "agent_vault_account_keys", migration: "20261206140200_vault_device_keys.sql" },
  { table: "agent_vault_delegation", migration: "20261206140200_vault_device_keys.sql" },
  { table: "agent_vault_transfers", migration: "20261207150000_vault_transfers.sql" },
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
