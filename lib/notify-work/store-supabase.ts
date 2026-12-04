import type { SupabaseClient } from "@supabase/supabase-js";
import { CHANNEL_IDS, DEFAULT_WORK_PREFS, type ChannelId, type WorkNoticePrefs } from "./channels";
import { memoryNoticeStore, type DeferredNotice, type NoticeRecord, type NoticeStore } from "./dispatch";
import type { WorkNotice } from "./content";

/*
 * 작업 알림 저장의 DB 구현 — 운영 DB 표 work_notice_slots · work_notice_sends · work_notice_deferred · work_notice_prefs
 * (supabase/migrations/20261204120000_agent_work_tables.sql, 서비스 열쇠로만). 시험: scripts/notify-work-wired.test.ts(가짜 DB)
 *
 *   advance  번호가 더 클 때만 올린다 — "더 작은 줄만 고치기"가 안 되면 새 줄 넣기, 이미 있으면(겹침) false. 두 쪽이 동시에 와도 한 쪽만 true
 *   claim    (자리 · 번호 · 길) 기본 키에 넣기 — 이미 있으면 false. 같은 메일이 두 번 가지 않는 자리는 여기다
 *   takeDue  때가 된 줄을 읽고, 그 줄을 지운 쪽만 가져간다(두 예약 실행이 겹쳐도 한 번만)
 * 표에 담는 것: 가명 · 자리 · 번호 · 길 · 결과 · 미뤄 둔 알림(표의 문구 · 우리 주소뿐 — trimFor 를 거친 것)과 봉인된 표. 메일 주소 · 사이트 글은 담지 않는다.
 *
 * 표가 없으면(PGRST205 · 42P01) 그 뒤로는 메모리로 떨어진다(fallbackNoticeStore). 그 밖의 DB 오류는 던진다 — dispatch 가 받아 '알림 없음'으로 끝낸다(작업은 멈추지 않는다).
 */
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);
type DbError = { code?: string; message?: string } | null;
export class NoticeTableMissing extends Error { constructor() { super("work_notice tables missing"); } }
function check(error: DbError) {
  if (!error) return;
  if (MISSING_TABLE.has(error.code ?? "")) throw new NoticeTableMissing();
  throw new Error(`work_notice db ${error.code ?? "error"}`);
}
const DUPLICATE = "23505";
const iso = (ms: number) => new Date(ms).toISOString();

export function supabaseNoticeStore(db: SupabaseClient): NoticeStore {
  return {
    async advance(slot, stamp, owner = "") {
      if (!Number.isFinite(stamp)) return false;
      const raised = await db.from("work_notice_slots").update({ stamp, updated_at: new Date().toISOString() }).eq("slot", slot).lt("stamp", stamp).select("slot");
      check(raised.error);
      if ((raised.data ?? []).length > 0) return true;
      const inserted = await db.from("work_notice_slots").insert({ slot, owner, stamp });
      if (inserted.error?.code === DUPLICATE) return false;
      check(inserted.error);
      return true;
    },
    async latest(slot) {
      const found = await db.from("work_notice_slots").select("stamp").eq("slot", slot).maybeSingle();
      check(found.error);
      const value = (found.data as { stamp?: unknown } | null)?.stamp;
      return value === undefined || value === null ? null : Number(value);
    },
    async claim(slot, stamp, channel, meta) {
      const inserted = await db.from("work_notice_sends").insert({ slot, stamp, channel, owner: meta?.owner ?? "", notice_key: meta?.key ?? "", result: "claimed" });
      if (inserted.error?.code === DUPLICATE) return false;
      check(inserted.error);
      return true;
    },
    async release(slot, stamp, channel) {
      check((await db.from("work_notice_sends").delete().eq("slot", slot).eq("stamp", stamp).eq("channel", channel)).error);
    },
    async record(row: NoticeRecord) {
      check((await db.from("work_notice_sends").upsert({ slot: row.slot, stamp: row.stamp, channel: row.channel, owner: row.owner, notice_key: row.key, result: row.result, at: iso(row.at) }, { onConflict: "slot,stamp,channel" })).error);
    },
    async defer(item: DeferredNotice) {
      check((await db.from("work_notice_deferred").upsert({
        slot: item.slot, channel: item.channel, stamp: item.stamp, until: iso(item.until), owner: item.owner, run_id: item.runId,
        notice: { notice: item.notice, route: item.route ?? null }, attempt: item.attempt,
      }, { onConflict: "slot,channel" })).error);
    },
    async takeDue(now) {
      const due = await db.from("work_notice_deferred").select("slot, channel, stamp, until, owner, run_id, notice, attempt").lte("until", iso(now)).order("until", { ascending: true }).limit(50);
      check(due.error);
      const taken: DeferredNotice[] = [];
      for (const row of (due.data ?? []) as Array<Record<string, unknown>>) {
        const removed = await db.from("work_notice_deferred").delete().eq("slot", row.slot as string).eq("channel", row.channel as string).eq("stamp", row.stamp as number).select("slot");
        check(removed.error);
        if (!(removed.data ?? []).length) continue; // 다른 실행이 먼저 가져갔다
        const item = fromRow(row);
        if (item) taken.push(item);
      }
      return taken;
    },
    async dropDeferred(slot, belowStamp) {
      check((await db.from("work_notice_deferred").delete().eq("slot", slot).lt("stamp", belowStamp)).error);
    },
  };
}

function fromRow(row: Record<string, unknown>): DeferredNotice | null {
  const wrap = row.notice && typeof row.notice === "object" ? row.notice as { notice?: unknown; route?: unknown } : null;
  const channel = CHANNEL_IDS.find((id) => id === row.channel);
  if (!wrap?.notice || typeof wrap.notice !== "object" || !channel) return null;
  return {
    slot: String(row.slot), channel, stamp: Number(row.stamp), until: Date.parse(String(row.until)), owner: String(row.owner), runId: String(row.run_id),
    notice: wrap.notice as WorkNotice, attempt: Number(row.attempt) || 0, route: typeof wrap.route === "string" ? wrap.route : null,
  };
}

/** DB 저장을 먼저 쓰고, 표가 없다고 나오면 그 뒤로는 메모리로 — 그 밖의 오류는 그대로 던진다 */
export function fallbackNoticeStore(primary: NoticeStore | null, memory: NoticeStore = memoryNoticeStore()): NoticeStore & { mode(): "db" | "memory" } {
  let current: NoticeStore = primary ?? memory;
  let mode: "db" | "memory" = primary ? "db" : "memory";
  const call = <K extends keyof NoticeStore>(name: K) => (async (...args: unknown[]) => {
    try { return await (current[name] as (...a: unknown[]) => Promise<unknown>)(...args); }
    catch (error) {
      if (!(error instanceof NoticeTableMissing) || current === memory) throw error;
      current = memory; mode = "memory";
      return (memory[name] as (...a: unknown[]) => Promise<unknown>)(...args);
    }
  }) as NoticeStore[K];
  return {
    advance: call("advance"), latest: call("latest"), claim: call("claim"), release: call("release"), record: call("record"),
    defer: call("defer"), takeDue: call("takeDue"), dropDeferred: call("dropDeferred"), mode: () => mode,
  };
}

/** 손님 알림 설정 — 줄이 없거나 표가 없으면 기본값. 모르는 수단 이름은 버린다 */
export async function readWorkNoticePrefs(db: SupabaseClient | null, owner: string): Promise<WorkNoticePrefs> {
  if (!db) return DEFAULT_WORK_PREFS;
  const found = await db.from("work_notice_prefs").select("enabled, progress, done, hidden, off_channels").eq("owner", owner).maybeSingle();
  if (found.error) { if (MISSING_TABLE.has(found.error.code ?? "")) return DEFAULT_WORK_PREFS; throw new Error(`work_notice_prefs ${found.error.code ?? "error"}`); }
  const row = found.data as { enabled?: unknown; progress?: unknown; done?: unknown; hidden?: unknown; off_channels?: unknown } | null;
  if (!row) return DEFAULT_WORK_PREFS;
  const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
  const off = Array.isArray(row.off_channels) ? row.off_channels.filter((id): id is ChannelId => (CHANNEL_IDS as readonly unknown[]).includes(id)) : [];
  return { enabled: flag(row.enabled, true), progress: flag(row.progress, true), done: flag(row.done, true), hidden: flag(row.hidden, false), off };
}
