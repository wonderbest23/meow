import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTONOMY_DEFAULT, isAutonomyLevel, type AutonomyLevel, type AutonomyStore } from "./autonomy";

/*
 * '어디까지 알아서 할까요'를 운영 표 account_prefs(owner_hash 기본 키 · autonomy 세 값 검사, supabase/migrations/20261204120000_agent_work_tables.sql)에 둔다.
 * 순수 모듈 — 쿠키 저장은 밖에서 받는다(autonomy-server.ts). 스키마는 그대로.
 *   읽기  표의 줄 → 그 단계. 줄이 없으면 쿠키(예전에 이 기기에서 고른 값). DB 가 없거나 표가 없으면(PGRST205 · 42P01) 쿠키.
 *         그 밖의 DB 오류도 쿠키로 — 러너가 단계를 못 읽어 일이 멈추지 않게(쿠키도 없으면 기본 단계 · 결제 · 송금 · 제출 · 삭제는 어느 단계에서도 묻는다)
 *   쓰기  표에 먼저(upsert). 표가 없거나 DB 모드가 아니면 쿠키. 그 밖의 DB 오류는 던진다 — saveAutonomy 가 '저장하지 못했어요'로 답한다.
 *         표에 쓴 뒤 쿠키에도 같은 값을 남긴다(표가 잠시 안 보일 때 같은 값으로 떨어지게). 쿠키를 못 쓰는 자리(요청 밖)면 넘어간다
 * 읽는 쪽 둘이 같은 저장을 쓴다: 화면 · /api/prefs/autonomy 와 작업 러너(lib/agent/remote/server.ts readAutonomy).
 * 규칙 시험: scripts/settings-store.test.ts
 */
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

export function layeredAutonomyStore(db: SupabaseClient | null, cookie: AutonomyStore): AutonomyStore & { mode(): "db" | "cookie" } {
  let useDb = Boolean(db);
  // 요청 밖(러너가 부르는 자리 등)이면 쿠키를 못 읽는다 → 기본 단계
  const cookieRead = (owner: string): Promise<AutonomyLevel> => cookie.read(owner).catch(() => AUTONOMY_DEFAULT);
  /** 표의 줄 — 없거나 못 읽으면 null(아래 쿠키로) */
  const fromDb = async (owner: string): Promise<AutonomyLevel | null> => {
    if (!useDb || !db) return null;
    try {
      const found = await db.from("account_prefs").select("autonomy").eq("owner_hash", owner).maybeSingle();
      if (!found.error) {
        const value = (found.data as { autonomy?: unknown } | null)?.autonomy;
        if (isAutonomyLevel(value)) return value;
      } else if (MISSING_TABLE.has(found.error.code ?? "")) useDb = false;
    } catch { /* 아래 쿠키로 */ }
    return null;
  };
  return {
    mode: () => (useDb ? "db" : "cookie"),
    async read(owner) {
      return (await fromDb(owner)) ?? cookieRead(owner);
    },
    // 손님이 실제로 고른 값 — 표에도 쿠키에도 없으면 null(한 번도 고르지 않았다)
    async choice(owner) {
      return (await fromDb(owner)) ?? (cookie.choice ? await cookie.choice(owner).catch(() => null) : null);
    },
    async write(owner, level: AutonomyLevel) {
      if (useDb && db) {
        const saved = await db.from("account_prefs").upsert({ owner_hash: owner, autonomy: level, updated_at: new Date().toISOString() }, { onConflict: "owner_hash" });
        if (!saved.error) { await cookie.write(owner, level).catch(() => {}); return; }
        if (!MISSING_TABLE.has(saved.error.code ?? "")) throw new Error(`account_prefs ${saved.error.code ?? "error"}`);
        useDb = false;
      }
      await cookie.write(owner, level);
    },
  };
}
