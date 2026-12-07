import type { SupabaseClient } from "@supabase/supabase-js";
import { OPEN_WAIT_STATUSES } from "../rules/wait-wake";
import type { BlockReason, Wait } from "./machine";
import { newNoticeRow, newWaitRow, type WaitNoticeRow, type WaitStore } from "./store";

/*
 * 기다림 저장의 Supabase 구현 — 표 talk_waits · talk_wait_notices(서비스 열쇠만, RLS 켬 — supabase/migrations/*_talk_waits.sql).
 * 메모리 저장(store.ts)과 같은 규칙: 조건 쓰기 한 번(판 version) · 손님당 동시 수 · 열린 같은 이름 하나(유일 색인) · 알림 한 줄(유일 색인).
 * 표가 없으면(적용 전 — PGRST205 · 42P01) withWaitFallback 이 그 뒤로 메모리 저장을 쓴다. 그 밖의 오류는 던진다.
 */
const MISSING = new Set(["PGRST205", "42P01"]);
const UNIQUE = "23505";
type DbError = { code?: string; message?: string } | null;
export class WaitTableMissing extends Error {}
function check(error: DbError, what: string) {
  if (!error) return;
  if (MISSING.has(error.code ?? "")) throw new WaitTableMissing(what);
  throw Object.assign(new Error(`wait store ${what} ${error.code ?? "error"}`), { code: error.code });
}

type Row = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : null);
const iso = (value: unknown) => (typeof value === "string" ? new Date(value).toISOString() : null);
const OPEN = [...OPEN_WAIT_STATUSES];

function toWait(row: Row): Wait {
  return {
    id: String(row.id), ownerHash: String(row.owner_hash), planId: text(row.plan_id), name: String(row.name), kind: row.kind as Wait["kind"],
    check: row.check_body as Wait["check"], resume: row.resume as Wait["resume"], status: row.status as Wait["status"],
    deadline: iso(row.deadline)!, nextCheckAt: iso(row.next_check_at), checks: Number(row.checks) || 0, maxChecks: Number(row.max_checks) || 0,
    blockedReason: text(row.blocked_reason) as BlockReason | null, got: Array.isArray(row.got) ? row.got as Wait["got"] : [], route: text(row.route), agentRunId: text(row.agent_run_id),
    version: Number(row.version) || 1, claimedUntil: iso(row.claimed_until), createdAt: iso(row.created_at)!, updatedAt: iso(row.updated_at)!, endedAt: iso(row.ended_at),
  };
}
/** 바뀌는 칸 — 주인 · 이름 · 종류 · 확인 · 만든 때는 저장 뒤 바꾸지 않는다 */
const mutable = (wait: Wait) => ({
  status: wait.status, next_check_at: wait.nextCheckAt, checks: wait.checks, blocked_reason: wait.blockedReason, got: wait.got,
  agent_run_id: wait.agentRunId, updated_at: wait.updatedAt, ended_at: wait.endedAt,
});
function toNotice(row: Row): WaitNoticeRow {
  return {
    id: String(row.id), waitId: String(row.wait_id), ownerHash: String(row.owner_hash), outcome: row.outcome as WaitNoticeRow["outcome"], atCheck: Number(row.at_check) || 0,
    title: String(row.title), line: String(row.line), href: String(row.href), route: text(row.route), mailState: row.mail_state as WaitNoticeRow["mailState"],
    mailAfter: iso(row.mail_after), seenAt: iso(row.seen_at), createdAt: iso(row.created_at)!,
  };
}

export function supabaseWaitStore(db: SupabaseClient): WaitStore {
  const countOpen = async (ownerHash: string) => {
    const found = await db.from("talk_waits").select("id", { count: "exact", head: true }).eq("owner_hash", ownerHash).in("status", OPEN);
    check(found.error, "count open");
    return found.count ?? 0;
  };
  return {
    mode: () => "db",
    async create(input, maxActive) {
      if (await countOpen(input.ownerHash) >= maxActive) return { ok: false, why: "too_many" };
      const row = newWaitRow(input, "pending");
      const saved = await db.from("talk_waits").insert({
        owner_hash: row.ownerHash, plan_id: row.planId, name: row.name, kind: row.kind, check_body: row.check, resume: row.resume, status: row.status,
        deadline: row.deadline, next_check_at: row.nextCheckAt, checks: 0, max_checks: row.maxChecks, got: [], route: row.route, version: 1,
        created_at: row.createdAt, updated_at: row.updatedAt,
      }).select("*").single();
      // 열린 같은 이름은 유일 색인이 막는다(동시에 두 번 만들어도 하나)
      if (saved.error?.code === UNIQUE) return { ok: false, why: "same_name" };
      check(saved.error, "insert");
      const wait = toWait(saved.data as Row);
      // 동시 수 — 넣은 뒤 다시 세어 넘쳤으면 방금 넣은 줄을 거둔다(동시에 여럿을 만든 경주)
      if (await countOpen(input.ownerHash) > maxActive) {
        check((await db.from("talk_waits").delete().eq("id", wait.id).eq("owner_hash", input.ownerHash)).error, "undo insert");
        return { ok: false, why: "too_many" };
      }
      return { ok: true, wait };
    },
    async open(ownerHash) {
      const found = await db.from("talk_waits").select("*").eq("owner_hash", ownerHash).in("status", OPEN).order("created_at", { ascending: true }).limit(50);
      check(found.error, "open");
      return (found.data as Row[] ?? []).map(toWait);
    },
    async recent(ownerHash, limit) {
      const first = await db.from("talk_waits").select("*").eq("owner_hash", ownerHash).in("status", OPEN).order("created_at", { ascending: true }).limit(limit);
      check(first.error, "recent open");
      const open = (first.data as Row[] ?? []).map(toWait);
      if (open.length >= limit) return open;
      const found = await db.from("talk_waits").select("*").eq("owner_hash", ownerHash).not("status", "in", `(${OPEN.join(",")})`).order("ended_at", { ascending: false }).limit(limit - open.length);
      check(found.error, "recent");
      return [...open, ...(found.data as Row[] ?? []).map(toWait)];
    },
    async byName(ownerHash, name) {
      const found = await db.from("talk_waits").select("*").eq("owner_hash", ownerHash).eq("name", name).in("status", OPEN).limit(1).maybeSingle();
      check(found.error, "by name");
      return found.data ? toWait(found.data as Row) : null;
    },
    async get(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
      const found = await db.from("talk_waits").select("*").eq("id", id).maybeSingle();
      check(found.error, "get");
      return found.data ? toWait(found.data as Row) : null;
    },
    async due(now, limit) {
      const at = now.toISOString();
      const found = await db.from("talk_waits").select("*").in("status", OPEN).lte("next_check_at", at).or(`claimed_until.is.null,claimed_until.lt.${at}`).order("next_check_at", { ascending: true }).limit(limit);
      check(found.error, "due");
      return (found.data as Row[] ?? []).map(toWait);
    },
    async claim(seen, now, leaseMs) {
      const at = now.toISOString();
      // 조건 쓰기 한 번 — 읽은 판 그대로 · 열림 · 때가 됨 · 집은 표시 없음(또는 지남)일 때만
      const won = await db.from("talk_waits").update({ claimed_until: new Date(now.getTime() + leaseMs).toISOString(), version: seen.version + 1 })
        .eq("id", seen.id).eq("version", seen.version).in("status", OPEN).lte("next_check_at", at).or(`claimed_until.is.null,claimed_until.lt.${at}`).select("*").maybeSingle();
      check(won.error, "claim");
      return won.data ? toWait(won.data as Row) : null;
    },
    async save(prev, next) {
      const won = await db.from("talk_waits").update({ ...mutable(next), version: prev.version + 1, claimed_until: null })
        .eq("id", prev.id).eq("owner_hash", prev.ownerHash).eq("version", prev.version).select("*").maybeSingle();
      check(won.error, "save");
      return won.data ? toWait(won.data as Row) : null;
    },
    async addNotice(input) {
      const row = newNoticeRow(input, "pending");
      const saved = await db.from("talk_wait_notices").insert({
        wait_id: row.waitId, owner_hash: row.ownerHash, outcome: row.outcome, at_check: row.atCheck, title: row.title, line: row.line, href: row.href, route: row.route,
        mail_state: row.mailState, mail_after: row.mailAfter, created_at: row.createdAt,
      }).select("*").single();
      // 같은 기다림 · 같은 갈래 · 같은 확인 수는 한 줄(유일 색인) — 두 번째는 아무것도 하지 않는다
      if (saved.error?.code === UNIQUE) return null;
      check(saved.error, "notice insert");
      return toNotice(saved.data as Row);
    },
    async notices(ownerHash, limit) {
      const found = await db.from("talk_wait_notices").select("*").eq("owner_hash", ownerHash).order("created_at", { ascending: false }).limit(limit);
      check(found.error, "notices");
      return (found.data as Row[] ?? []).map(toNotice);
    },
    async pendingMail(now, limit) {
      const found = await db.from("talk_wait_notices").select("*").eq("mail_state", "pending").lte("mail_after", now.toISOString()).order("created_at", { ascending: true }).limit(limit);
      check(found.error, "pending mail");
      return (found.data as Row[] ?? []).map(toNotice);
    },
    async markMail(id, state) {
      check((await db.from("talk_wait_notices").update({ mail_state: state }).eq("id", id).eq("mail_state", "pending")).error, "mark mail");
    },
  };
}

/** DB 저장 → 표가 없으면 그 뒤로는 메모리(이 인스턴스 동안). 그 밖의 오류는 그대로 던진다 */
export function withWaitFallback(primary: WaitStore | null, fallback: WaitStore): WaitStore {
  let useDb = Boolean(primary);
  const wrap = <K extends Exclude<keyof WaitStore, "mode">>(key: K) => (async (...args: unknown[]) => {
    if (useDb && primary) {
      try { return await (primary[key] as (...a: unknown[]) => Promise<unknown>).apply(primary, args); }
      catch (error) { if (!(error instanceof WaitTableMissing)) throw error; useDb = false; }
    }
    return (fallback[key] as (...a: unknown[]) => Promise<unknown>).apply(fallback, args);
  }) as WaitStore[K];
  return {
    mode: () => (useDb ? "db" : "memory"),
    create: wrap("create"), open: wrap("open"), recent: wrap("recent"), byName: wrap("byName"), get: wrap("get"), due: wrap("due"), claim: wrap("claim"), save: wrap("save"),
    addNotice: wrap("addNotice"), notices: wrap("notices"), pendingMail: wrap("pendingMail"), markMail: wrap("markMail"),
  };
}
