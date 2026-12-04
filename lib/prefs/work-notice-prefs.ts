import type { SupabaseClient } from "@supabase/supabase-js";
import { CHANNEL_IDS, DEFAULT_WORK_PREFS, type ChannelId, type WorkNoticePrefs } from "../notify-work/channels";

/*
 * 대신 하는 일 알림 설정 — 손님이 내 설정(/plan/my)에서 켜고 끄는 값. 순수 모듈(DB 는 밖에서 받는다 — 서버 쪽은 work-notice-prefs-server.ts).
 *   켜고 끄는 단위  enabled(작업 알림 전체) · progress(진행 중 걸음) · hidden(알림에 내용 숨김). done · off(수단별)는 화면에 없고 그대로 둔다
 *   저장          운영 표 work_notice_prefs(owner = 작업 서버 가명 · supabase/migrations/20261204120000_agent_work_tables.sql) — 스키마는 그대로
 *                 DB 가 없거나 표가 없으면(PGRST205 · 42P01) 그 뒤로는 메모리. 그 밖의 DB 오류는 던진다(됐다고 보이지 않게)
 *   읽는 쪽       작업 알림 보내기(lib/agent/remote/notices.ts 의 prefsFor)가 같은 저장을 읽는다 — 끈 종류는 서버가 아예 보내지 않는다
 * 규칙 시험: scripts/settings-store.test.ts(가짜 DB · 스위치 → 저장 → dispatch 가 따른다 · 표가 없어도 깨지지 않는다)
 */
export type WorkPrefsPatch = Partial<Pick<WorkNoticePrefs, "enabled" | "progress" | "hidden">>;
export const WORK_PREF_SWITCHES = ["enabled", "progress", "hidden"] as const;
export interface WorkPrefsStore {
  read(owner: string): Promise<WorkNoticePrefs>;
  write(owner: string, patch: WorkPrefsPatch): Promise<WorkNoticePrefs>;
  mode(): "db" | "memory";
}

const MISSING_TABLE = new Set(["PGRST205", "42P01"]);
type DbError = { code?: string } | null;
class TableMissing extends Error {}
function check(error: DbError) {
  if (!error) return;
  if (MISSING_TABLE.has(error.code ?? "")) throw new TableMissing();
  throw new Error(`work_notice_prefs ${error.code ?? "error"}`);
}

/** 표의 줄 → 설정. 줄이 없으면 기본값, 모르는 수단 이름은 버린다 */
export function prefsFromRow(row: Record<string, unknown> | null): WorkNoticePrefs {
  if (!row) return { ...DEFAULT_WORK_PREFS };
  const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
  const off = Array.isArray(row.off_channels) ? row.off_channels.filter((id): id is ChannelId => (CHANNEL_IDS as readonly unknown[]).includes(id)) : [];
  return { enabled: flag(row.enabled, true), progress: flag(row.progress, true), done: flag(row.done, true), hidden: flag(row.hidden, false), off };
}

/** 화면이 보낸 몸통 → 바꿀 값. 세 스위치 말고 다른 칸이 있거나 참/거짓이 아니면 null(저장하지 않는다) */
export function parseWorkPrefsPatch(body: unknown): WorkPrefsPatch | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const entries = Object.entries(body as Record<string, unknown>);
  if (!entries.length) return null;
  const patch: WorkPrefsPatch = {};
  for (const [key, value] of entries) {
    if (!(WORK_PREF_SWITCHES as readonly string[]).includes(key) || typeof value !== "boolean") return null;
    patch[key as (typeof WORK_PREF_SWITCHES)[number]] = value;
  }
  return patch;
}

export function workNoticePrefsStore(db: SupabaseClient | null, memory: Map<string, WorkNoticePrefs> = new Map()): WorkPrefsStore {
  let useDb = Boolean(db);
  const fromMemory = (owner: string) => ({ ...(memory.get(owner) ?? DEFAULT_WORK_PREFS) });
  const tryDb = async <T>(work: (client: SupabaseClient) => Promise<T>, fallback: () => T): Promise<T> => {
    if (!useDb || !db) return fallback();
    try { return await work(db); }
    catch (error) { if (!(error instanceof TableMissing)) throw error; useDb = false; return fallback(); }
  };
  const store: WorkPrefsStore = {
    mode: () => (useDb ? "db" : "memory"),
    read: (owner) => tryDb(async (client) => {
      const found = await client.from("work_notice_prefs").select("enabled, progress, done, hidden, off_channels").eq("owner", owner).maybeSingle();
      check(found.error);
      return prefsFromRow(found.data as Record<string, unknown> | null);
    }, () => fromMemory(owner)),
    async write(owner, patch) {
      const next: WorkNoticePrefs = { ...(await store.read(owner)), ...patch };
      return tryDb(async (client) => {
        check((await client.from("work_notice_prefs").upsert({ owner, enabled: next.enabled, progress: next.progress, done: next.done, hidden: next.hidden, off_channels: [...next.off] }, { onConflict: "owner" })).error);
        return next;
      }, () => { memory.set(owner, next); return { ...next }; });
    },
  };
  return store;
}
