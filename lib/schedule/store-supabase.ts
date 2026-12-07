import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeAutonomy } from "../prefs/autonomy";
import { parseRule } from "./rule";
import { OPEN_RUN_STATUSES, WAITING_RUN_STATUSES, type Playbook, type PlaybookBody, type PlaybookRun, type Schedule, type ScheduleEntry, type ScheduleStore } from "./store";

/*
 * 예약 저장의 Supabase 구현 — 표 playbooks · schedules · playbook_runs(서비스 열쇠만, RLS 켬). 칸 이름은 설계 13 의 SQL 그대로.
 * 표가 없으면(적용 전 — PGRST205 · 42P01) withFallback 이 그 뒤로 메모리 저장을 쓴다(운영 상태 · 대화가 깨지지 않게). 그 밖의 오류는 던진다.
 */
const MISSING = new Set(["PGRST205", "42P01"]);
type DbError = { code?: string; message?: string } | null;
export class ScheduleTableMissing extends Error {}
function check(error: DbError, what: string) {
  if (!error) return;
  if (MISSING.has(error.code ?? "")) throw new ScheduleTableMissing(what);
  throw Object.assign(new Error(`schedule store ${what} ${error.code ?? "error"}`), { code: error.code });
}

type Row = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : null);
function toPlaybook(row: Row): Playbook {
  const body = (row.body && typeof row.body === "object" ? row.body : {}) as Partial<PlaybookBody>;
  return {
    id: String(row.id), ownerHash: String(row.owner_hash), name: String(row.name), status: row.status as Playbook["status"], version: Number(row.version) || 1,
    body: { trigger: { kind: "schedule" }, steps: Array.isArray(body.steps) ? body.steps : [], connections: Array.isArray(body.connections) ? body.connections : [], checks: Array.isArray(body.checks) ? body.checks : [], stops: Array.isArray(body.stops) ? body.stops : [], task: typeof body.task === "string" ? body.task : "", planId: typeof body.planId === "string" ? body.planId : null, route: typeof body.route === "string" ? body.route : null, ...(typeof body.replaces === "string" ? { replaces: body.replaces } : {}), ...(typeof body.emoji === "string" ? { emoji: body.emoji } : {}) },
    autonomy: normalizeAutonomy(row.autonomy), sources: Array.isArray(row.sources) ? row.sources as Playbook["sources"] : [],
    createdAt: String(row.created_at), updatedAt: String(row.updated_at), confirmedAt: text(row.confirmed_at),
  };
}
function toSchedule(row: Row): Schedule {
  const rule = parseRule(row.rule);
  return {
    id: String(row.id), ownerHash: String(row.owner_hash), playbookId: String(row.playbook_id), status: row.status as Schedule["status"],
    // 모양이 틀린 규칙(손으로 고친 줄)은 실행하지 않도록 하루 한 번 · 먼 미래로 읽지 않고, 다음 시각 계산이 null 을 내게 둔다
    rule: rule.ok ? rule.rule : { freq: "once", at: "00:00", tz: "Asia/Seoul", until: "2000-01-01" },
    nextRunAt: text(row.next_run_at), lastRunAt: text(row.last_run_at), claimedUntil: text(row.claimed_until), createdAt: String(row.created_at), confirmedAt: text(row.confirmed_at),
  };
}
function toRun(row: Row): PlaybookRun {
  return {
    id: String(row.id), ownerHash: String(row.owner_hash), playbookId: text(row.playbook_id), playbookVersion: Number(row.playbook_version) || 1, scheduleId: text(row.schedule_id),
    trigger: row.trigger as PlaybookRun["trigger"], status: row.status as PlaybookRun["status"], step: Number(row.step) || 0, log: Array.isArray(row.log) ? row.log as PlaybookRun["log"] : [],
    agentRunId: text(row.agent_run_id), waitingUntil: text(row.waiting_until), costWon: Number(row.cost_won) || 0, errorCode: text(row.error_code), acknowledgedAt: text(row.acknowledged_at),
    startedAt: String(row.started_at), endedAt: text(row.ended_at),
  };
}
const runColumns = (run: Partial<PlaybookRun>) => {
  const map: Record<string, unknown> = {};
  const pairs: Array<[keyof PlaybookRun, string]> = [["ownerHash", "owner_hash"], ["playbookId", "playbook_id"], ["playbookVersion", "playbook_version"], ["scheduleId", "schedule_id"], ["trigger", "trigger"], ["status", "status"], ["step", "step"], ["log", "log"], ["agentRunId", "agent_run_id"], ["waitingUntil", "waiting_until"], ["costWon", "cost_won"], ["errorCode", "error_code"], ["acknowledgedAt", "acknowledged_at"], ["startedAt", "started_at"], ["endedAt", "ended_at"]];
  for (const [key, column] of pairs) if (key in run) map[column] = run[key];
  return map;
};

export function supabaseScheduleStore(db: SupabaseClient): ScheduleStore {
  const entryFor = async (schedule: Row | null): Promise<ScheduleEntry | null> => {
    if (!schedule) return null;
    const found = await db.from("playbooks").select("*").eq("id", schedule.playbook_id as string).maybeSingle();
    check(found.error, "playbook");
    return found.data ? { playbook: toPlaybook(found.data as Row), schedule: toSchedule(schedule) } : null;
  };
  return {
    mode: () => "db",
    async createDraft(input) {
      const at = input.now.toISOString();
      const playbook = await db.from("playbooks").insert({ owner_hash: input.ownerHash, name: input.name, status: "draft", version: 1, body: input.body, autonomy: input.autonomy, sources: [{ kind: "chat", ref: input.body.planId ?? "new", at }], created_at: at, updated_at: at }).select("*").single();
      check(playbook.error, "playbook insert");
      const schedule = await db.from("schedules").insert({ owner_hash: input.ownerHash, playbook_id: (playbook.data as Row).id, status: "draft", rule: input.rule, created_at: at }).select("*").single();
      check(schedule.error, "schedule insert");
      return { playbook: toPlaybook(playbook.data as Row), schedule: toSchedule(schedule.data as Row) };
    },
    async entries(ownerHash) {
      const [plays, rows] = await Promise.all([
        db.from("playbooks").select("*").eq("owner_hash", ownerHash).limit(200),
        db.from("schedules").select("*").eq("owner_hash", ownerHash).order("created_at", { ascending: true }).limit(200),
      ]);
      check(plays.error, "playbooks"); check(rows.error, "schedules");
      const byId = new Map((plays.data as Row[] ?? []).map((row) => [String(row.id), toPlaybook(row)]));
      return (rows.data as Row[] ?? []).map((row) => ({ schedule: toSchedule(row), playbook: byId.get(String(row.playbook_id)) })).filter((row): row is ScheduleEntry => Boolean(row.playbook));
    },
    async entry(ownerHash, by) {
      if (by.scheduleId) {
        if (!/^[0-9a-f-]{36}$/i.test(by.scheduleId)) return null;
        const found = await db.from("schedules").select("*").eq("owner_hash", ownerHash).eq("id", by.scheduleId).maybeSingle();
        check(found.error, "schedule");
        return entryFor(found.data as Row | null);
      }
      if (!by.name) return null;
      const play = await db.from("playbooks").select("id").eq("owner_hash", ownerHash).eq("name", by.name).limit(1).maybeSingle();
      check(play.error, "playbook by name");
      if (!play.data) return null;
      const found = await db.from("schedules").select("*").eq("owner_hash", ownerHash).eq("playbook_id", (play.data as Row).id as string).limit(1).maybeSingle();
      check(found.error, "schedule by playbook");
      return entryFor(found.data as Row | null);
    },
    async setState(ownerHash, scheduleId, patch, now) {
      const current = await this.entry(ownerHash, { scheduleId });
      if (!current) return null;
      const updated = await db.from("schedules").update({ status: patch.status, next_run_at: patch.nextRunAt, ...(patch.confirmedAt ? { confirmed_at: patch.confirmedAt } : {}) }).eq("owner_hash", ownerHash).eq("id", scheduleId);
      check(updated.error, "schedule state");
      const body = patch.route !== undefined ? { ...current.playbook.body, route: patch.route } : undefined;
      const play = await db.from("playbooks").update({ status: patch.playbookStatus, updated_at: now.toISOString(), ...(patch.confirmedAt ? { confirmed_at: patch.confirmedAt } : {}), ...(patch.autonomy ? { autonomy: patch.autonomy } : {}), ...(body ? { body } : {}) }).eq("owner_hash", ownerHash).eq("id", current.playbook.id);
      check(play.error, "playbook state");
      return this.entry(ownerHash, { scheduleId });
    },
    async remove(ownerHash, playbookId) {
      const removed = await db.from("playbooks").delete({ count: "exact" }).eq("owner_hash", ownerHash).eq("id", playbookId);
      check(removed.error, "playbook delete");
      return (removed.count ?? 0) > 0;
    },
    async dueSchedules(now, limit) {
      const at = now.toISOString();
      const found = await db.from("schedules").select("*").eq("status", "active").lte("next_run_at", at).or(`claimed_until.is.null,claimed_until.lt.${at}`).order("next_run_at", { ascending: true }).limit(limit);
      check(found.error, "due");
      return (found.data as Row[] ?? []).map(toSchedule);
    },
    async claim(seen, patch) {
      if (!seen.nextRunAt) return null;
      // 조건 쓰기 한 번 — 다른 실행기가 먼저 바꿨으면 줄이 없다(같은 때를 두 번 집지 않는다)
      const won = await db.from("schedules").update({ next_run_at: patch.nextRunAt, last_run_at: patch.lastRunAt, claimed_until: patch.claimedUntil }).eq("id", seen.id).eq("status", "active").eq("next_run_at", seen.nextRunAt).select("*").maybeSingle();
      check(won.error, "claim");
      return won.data ? toSchedule(won.data as Row) : null;
    },
    async release(scheduleId, claimedUntil) {
      check((await db.from("schedules").update({ claimed_until: null }).eq("id", scheduleId).eq("claimed_until", claimedUntil)).error, "release");
    },
    async playbook(playbookId) {
      const found = await db.from("playbooks").select("*").eq("id", playbookId).maybeSingle();
      check(found.error, "playbook");
      return found.data ? toPlaybook(found.data as Row) : null;
    },
    async insertRun(run) {
      const saved = await db.from("playbook_runs").insert(runColumns(run)).select("*").single();
      check(saved.error, "run insert");
      return toRun(saved.data as Row);
    },
    async updateRun(runId, patch) { check((await db.from("playbook_runs").update(runColumns(patch)).eq("id", runId)).error, "run update"); },
    async openRun(playbookId) {
      const found = await db.from("playbook_runs").select("*").eq("playbook_id", playbookId).in("status", [...OPEN_RUN_STATUSES]).limit(1).maybeSingle();
      check(found.error, "open run");
      return found.data ? toRun(found.data as Row) : null;
    },
    async countRuns(ownerHash, since) {
      const found = await db.from("playbook_runs").select("id", { count: "exact", head: true }).eq("owner_hash", ownerHash).neq("status", "skipped").gte("started_at", since.toISOString());
      check(found.error, "count runs");
      return found.count ?? 0;
    },
    async waitingRuns(limit) {
      const found = await db.from("playbook_runs").select("*").in("status", [...WAITING_RUN_STATUSES]).not("waiting_until", "is", null).order("waiting_until", { ascending: true }).limit(limit);
      check(found.error, "waiting runs");
      return (found.data as Row[] ?? []).map(toRun);
    },
    async runs(ownerHash, scheduleId, limit) {
      const found = await db.from("playbook_runs").select("*").eq("owner_hash", ownerHash).eq("schedule_id", scheduleId).order("started_at", { ascending: false }).limit(limit);
      check(found.error, "runs");
      return (found.data as Row[] ?? []).map(toRun);
    },
  };
}

/** DB 저장 → 표가 없으면 그 뒤로는 메모리(이 인스턴스 동안). 그 밖의 오류는 그대로 던진다 */
export function withFallback(primary: ScheduleStore | null, fallback: ScheduleStore): ScheduleStore {
  let useDb = Boolean(primary);
  const wrap = <K extends keyof ScheduleStore>(key: K) => (async (...args: unknown[]) => {
    if (useDb && primary) {
      try { return await (primary[key] as (...a: unknown[]) => Promise<unknown>).apply(primary, args); }
      catch (error) { if (!(error instanceof ScheduleTableMissing)) throw error; useDb = false; }
    }
    return (fallback[key] as (...a: unknown[]) => Promise<unknown>).apply(fallback, args);
  }) as ScheduleStore[K];
  return {
    mode: () => (useDb ? "db" : "memory"),
    createDraft: wrap("createDraft"), entries: wrap("entries"), entry: wrap("entry"), setState: wrap("setState"), remove: wrap("remove"),
    dueSchedules: wrap("dueSchedules"), claim: wrap("claim"), release: wrap("release"), playbook: wrap("playbook"),
    insertRun: wrap("insertRun"), updateRun: wrap("updateRun"), openRun: wrap("openRun"), countRuns: wrap("countRuns"), waitingRuns: wrap("waitingRuns"), runs: wrap("runs"),
  };
}
