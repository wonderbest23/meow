import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * 회원 탈퇴 때 예약 작업 · 앱 안 알림 · 먼저 하는 제안 표에서 그 계정 줄을 지운다(lib/account-delete.ts 가 부른다).
 * 순서(설계 13 의 6장 탈퇴 순서 중 이 PR 의 표): talk_activity → talk_offers → talk_notice_settings → playbook_runs → schedules → playbooks → people.
 *   playbook_runs 를 먼저 지운다(절차를 먼저 지우면 실행 줄의 절차 번호만 끊겨 남는다). people 은 playbooks 가 가리키는 표라 이 마이그레이션이 함께 만든다.
 * 표가 없으면(PGRST205 · 42P01) 그 표는 0줄. 그 밖의 DB 오류는 던진다 — 탈퇴가 '완료'라고 답하지 않게(account-delete.ts 와 같은 규칙).
 * 규칙 시험: scripts/talk-schedules.test.ts
 */
export const SCHEDULE_TABLES = ["talk_activity", "talk_offers", "talk_notice_settings", "playbook_runs", "schedules", "playbooks", "people"] as const;
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

export async function removeScheduleRows(db: Pick<SupabaseClient, "from">, ownerHash: string): Promise<Record<string, number>> {
  const removed: Record<string, number> = {};
  for (const table of SCHEDULE_TABLES) {
    const result = await db.from(table).delete({ count: "exact" }).eq("owner_hash", ownerHash);
    if (result.error && !MISSING_TABLE.has(result.error.code ?? "")) throw Object.assign(new Error(`ACCOUNT_DELETE_FAILED:${table}`), { cause: result.error });
    removed[table] = result.error ? 0 : result.count ?? 0;
  }
  return removed;
}
