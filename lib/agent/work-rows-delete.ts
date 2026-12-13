import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * 회원 탈퇴 때 실행형 에이전트의 계정별 표 6개에서 그 계정 줄을 지운다(lib/account-delete.ts 가 부른다). 스키마는 그대로.
 *   계정 해시(owner_hash)로   account_prefs(자율 단계) · work_boards(서류 카드 판 — lib/work/board-store.ts. 올린 파일 내용은 서버 메모리뿐이라 지울 운영 저장소가 없다)
 *   작업 서버 가명(owner)으로  work_notice_prefs · work_notice_deferred · work_notice_sends · work_notice_slots(작업 알림)
 *     가명은 작업 서버 열쇠로 만든다(lib/agent/remote/token.ts ownerAlias). 열쇠가 없으면 가명도 없다 = 작업 알림을 보낸 적이 없으니 지울 줄도 없다
 * 표가 없으면(PGRST205 · 42P01) 그 표는 0줄. 그 밖의 DB 오류는 던진다 — 탈퇴가 '완료'라고 답하지 않게(account-delete.ts 와 같은 규칙).
 * 규칙 시험: scripts/settings-store.test.ts(가짜 DB · 6개 표에서 그 계정 줄이 모두 지워지고 남의 줄은 남는다)
 */
export const AGENT_WORK_TABLES = [
  { table: "account_prefs", column: "owner_hash", by: "ownerHash" },
  { table: "work_boards", column: "owner_hash", by: "ownerHash" },
  { table: "work_notice_prefs", column: "owner", by: "alias" },
  { table: "work_notice_deferred", column: "owner", by: "alias" },
  { table: "work_notice_sends", column: "owner", by: "alias" },
  { table: "work_notice_slots", column: "owner", by: "alias" },
] as const;

const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

export async function removeAgentWorkRows(db: SupabaseClient, owner: { ownerHash: string; alias: string | null }): Promise<Record<string, number>> {
  const removed: Record<string, number> = {};
  for (const { table, column, by } of AGENT_WORK_TABLES) {
    const value = owner[by];
    if (!value) { removed[table] = 0; continue; }
    const result = await db.from(table).delete({ count: "exact" }).eq(column, value);
    if (result.error && !MISSING_TABLE.has(result.error.code ?? "")) throw Object.assign(new Error(`ACCOUNT_DELETE_FAILED:${table}`), { cause: result.error });
    removed[table] = result.error ? 0 : result.count ?? 0;
  }
  return removed;
}
