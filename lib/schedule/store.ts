import type { ActionKind, AutonomyLevel } from "../prefs/autonomy";
import type { ScheduleRule } from "./rule";

/*
 * 예약 저장 — 표 playbooks · schedules · playbook_runs(저장소 밖 설계 13 의 6장, 마이그레이션 20261206130000_schedules_offers.sql)의 칸 그대로.
 * 순수 모듈: 모양 · 메모리 구현만. Supabase 구현은 store-supabase.ts, 고르는 곳은 server.ts.
 *   대화에서 만든 예약 = 업무 절차(playbook, sources [{kind:'chat'}]) 한 줄 + 예약(schedule) 한 줄. 참고 앱처럼 이름 하나로 확정 · 멈춤 · 지우기를 한다(같은 계정 안에서 이름은 하나)
 *   한 번만 집기    claim 은 'next_run_at 이 읽은 그 값일 때만' 다음 시각 · 마지막 실행 · 집은 표시를 한꺼번에 바꾼다(조건 쓰기 한 번).
 *                   두 실행기가 같은 줄을 동시에 읽어도 하나만 이긴다 — 같은 때(같은 next_run_at)는 두 번 실행되지 않는다. 실행 중에 꺼져도 그 때를 다시 집지 않는다
 */
export type PlaybookStatus = "draft" | "active" | "paused" | "archived";
export type ScheduleStatus = "draft" | "active" | "paused";
export type RunStatus = "queued" | "running" | "waiting_approval" | "waiting_human" | "done" | "failed" | "expired" | "stopped" | "skipped";
export type RunTrigger = "schedule" | "request" | "retry";
export const OPEN_RUN_STATUSES: readonly RunStatus[] = ["queued", "running", "waiting_approval", "waiting_human"];
export const WAITING_RUN_STATUSES: readonly RunStatus[] = ["running", "waiting_approval", "waiting_human"];

/** 실행 기록의 걸음 한 줄 — 값 · 화면 글 없이 결과 한 줄만(설계 13 의 4-5) */
export type RunLogLine = { step: number; at: string; result: "ok" | "fail" | "asked" | "handed"; line: string };
/** 업무 절차 몸통 — 설계 13 의 4-2 칸(trigger · steps · connections · checks · stops) + 대화에서 만든 예약의 할 일 · 대화(사업) · 메일 받을 계정의 봉인 */
export type PlaybookBody = {
  trigger: { kind: "schedule" };
  steps: { line: string; kind: ActionKind }[];
  connections: string[];
  checks: string[];
  stops: string[];
  /** 그때 할 일 — 손님 말로 한 줄(예: '이번 주 할 일 정리해 줘'). 실행 차례에 손님 말 자리로 간다 */
  task: string;
  /** 결과를 남길 대화(사업 번호 · 없으면 새 대화) */
  planId: string | null;
  /** 메일 받을 계정을 다시 찾는 봉인(lib/notify-work/handle.ts — 확정할 때 그 자리에 있던 계정) */
  route: string | null;
  /** 고치기 초안이면 바꿀 예약 번호 — 손님이 [예약하기]로 확정할 때 그 예약을 지운다(프로필 ⋮ → 고치기 → 대화, lib/schedule/service.ts) */
  replaces?: string | null;
  /** 카드 앞 이모지 하나(참고 앱 예약 카드 '이모지 + 이름' 실측 12-2-b) — AI 가 초안에 고른다 · 없으면 화면이 기본 이모지 */
  emoji?: string | null;
};
export type PlaybookSource = { kind: "demo" | "document" | "apps" | "chat"; ref: string; at: string };
export type Playbook = { id: string; ownerHash: string; name: string; status: PlaybookStatus; version: number; body: PlaybookBody; autonomy: AutonomyLevel; sources: PlaybookSource[]; createdAt: string; updatedAt: string; confirmedAt: string | null };
export type Schedule = { id: string; ownerHash: string; playbookId: string; status: ScheduleStatus; rule: ScheduleRule; nextRunAt: string | null; lastRunAt: string | null; claimedUntil: string | null; createdAt: string; confirmedAt: string | null };
export type PlaybookRun = {
  id: string; ownerHash: string; playbookId: string | null; playbookVersion: number; scheduleId: string | null; trigger: RunTrigger; status: RunStatus; step: number;
  log: RunLogLine[]; agentRunId: string | null; waitingUntil: string | null; costWon: number; errorCode: string | null; acknowledgedAt: string | null; startedAt: string; endedAt: string | null;
};
export type ScheduleEntry = { playbook: Playbook; schedule: Schedule };
export type ScheduleStatePatch = { status: ScheduleStatus; nextRunAt: string | null; playbookStatus: PlaybookStatus; confirmedAt?: string; autonomy?: AutonomyLevel; route?: string | null };
export type DraftInput = { ownerHash: string; name: string; body: PlaybookBody; autonomy: AutonomyLevel; rule: ScheduleRule; now: Date };

export interface ScheduleStore {
  mode(): "db" | "memory";
  createDraft(input: DraftInput): Promise<ScheduleEntry>;
  entries(ownerHash: string): Promise<ScheduleEntry[]>;
  entry(ownerHash: string, by: { name?: string; scheduleId?: string }): Promise<ScheduleEntry | null>;
  setState(ownerHash: string, scheduleId: string, patch: ScheduleStatePatch, now: Date): Promise<ScheduleEntry | null>;
  /** 절차를 지운다 — 예약은 함께(cascade), 실행 기록은 절차 번호만 끊긴다(set null) */
  remove(ownerHash: string, playbookId: string): Promise<boolean>;
  dueSchedules(now: Date, limit: number): Promise<Schedule[]>;
  /** 한 번만 집기 — next_run_at 이 schedule.nextRunAt 그대로일 때만 바꾼다. 졌으면 null */
  claim(schedule: Schedule, patch: { nextRunAt: string | null; lastRunAt: string; claimedUntil: string }): Promise<Schedule | null>;
  release(scheduleId: string, claimedUntil: string): Promise<void>;
  playbook(id: string): Promise<Playbook | null>;
  insertRun(run: Omit<PlaybookRun, "id">): Promise<PlaybookRun>;
  updateRun(id: string, patch: Partial<Omit<PlaybookRun, "id" | "ownerHash">>): Promise<void>;
  openRun(playbookId: string): Promise<PlaybookRun | null>;
  /** 그 시각 뒤에 시작한 실행 수(건너뛴 것은 세지 않는다) */
  countRuns(ownerHash: string, since: Date): Promise<number>;
  waitingRuns(limit: number): Promise<PlaybookRun[]>;
  runs(ownerHash: string, scheduleId: string, limit: number): Promise<PlaybookRun[]>;
}

const iso = (at: Date) => at.toISOString();
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** 메모리 저장(시험 · 미리보기 · 표가 없을 때) — DB 와 같은 규칙(이름 하나 · 조건 쓰기 · cascade) */
export function memoryScheduleStore(seed: { random?: () => string } = {}): ScheduleStore {
  const playbooks = new Map<string, Playbook>();
  const schedules = new Map<string, Schedule>();
  const runs = new Map<string, PlaybookRun>();
  let counter = 0;
  const id = seed.random ?? (() => `00000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`);
  const entryOf = (schedule: Schedule | undefined): ScheduleEntry | null => {
    const playbook = schedule && playbooks.get(schedule.playbookId);
    return schedule && playbook ? clone({ playbook, schedule }) : null;
  };
  return {
    mode: () => "memory",
    async createDraft(input) {
      const at = iso(input.now);
      const playbook: Playbook = { id: id(), ownerHash: input.ownerHash, name: input.name, status: "draft", version: 1, body: clone(input.body), autonomy: input.autonomy, sources: [{ kind: "chat", ref: input.body.planId ?? "new", at }], createdAt: at, updatedAt: at, confirmedAt: null };
      const schedule: Schedule = { id: id(), ownerHash: input.ownerHash, playbookId: playbook.id, status: "draft", rule: clone(input.rule), nextRunAt: null, lastRunAt: null, claimedUntil: null, createdAt: at, confirmedAt: null };
      playbooks.set(playbook.id, playbook); schedules.set(schedule.id, schedule);
      return clone({ playbook, schedule });
    },
    async entries(ownerHash) {
      return [...schedules.values()].filter((row) => row.ownerHash === ownerHash).map(entryOf).filter((row): row is ScheduleEntry => Boolean(row)).sort((a, b) => a.schedule.createdAt.localeCompare(b.schedule.createdAt));
    },
    async entry(ownerHash, by) {
      for (const schedule of schedules.values()) {
        if (schedule.ownerHash !== ownerHash) continue;
        if (by.scheduleId && schedule.id === by.scheduleId) return entryOf(schedule);
        if (by.name && playbooks.get(schedule.playbookId)?.name === by.name) return entryOf(schedule);
      }
      return null;
    },
    async setState(ownerHash, scheduleId, patch, now) {
      const schedule = schedules.get(scheduleId);
      const playbook = schedule && playbooks.get(schedule.playbookId);
      if (!schedule || !playbook || schedule.ownerHash !== ownerHash) return null;
      Object.assign(schedule, { status: patch.status, nextRunAt: patch.nextRunAt, ...(patch.confirmedAt ? { confirmedAt: patch.confirmedAt } : {}) });
      Object.assign(playbook, { status: patch.playbookStatus, updatedAt: iso(now), ...(patch.confirmedAt ? { confirmedAt: patch.confirmedAt } : {}), ...(patch.autonomy ? { autonomy: patch.autonomy } : {}) });
      if (patch.route !== undefined) playbook.body = { ...playbook.body, route: patch.route };
      return entryOf(schedule);
    },
    async remove(ownerHash, playbookId) {
      const playbook = playbooks.get(playbookId);
      if (!playbook || playbook.ownerHash !== ownerHash) return false;
      playbooks.delete(playbookId);
      for (const [key, schedule] of schedules) if (schedule.playbookId === playbookId) { schedules.delete(key); for (const run of runs.values()) if (run.scheduleId === key) run.scheduleId = null; }
      for (const run of runs.values()) if (run.playbookId === playbookId) run.playbookId = null;
      return true;
    },
    async dueSchedules(now, limit) {
      const at = now.getTime();
      return [...schedules.values()]
        .filter((row) => row.status === "active" && row.nextRunAt && Date.parse(row.nextRunAt) <= at && (!row.claimedUntil || Date.parse(row.claimedUntil) < at))
        .sort((a, b) => (a.nextRunAt ?? "").localeCompare(b.nextRunAt ?? "")).slice(0, limit).map(clone);
    },
    async claim(seen, patch) {
      const row = schedules.get(seen.id);
      // 조건 쓰기 — 읽은 그 때(next_run_at)가 아직 그대로이고 켜져 있을 때만
      if (!row || row.status !== "active" || row.nextRunAt !== seen.nextRunAt) return null;
      Object.assign(row, { nextRunAt: patch.nextRunAt, lastRunAt: patch.lastRunAt, claimedUntil: patch.claimedUntil });
      return clone(row);
    },
    async release(scheduleId, claimedUntil) {
      const row = schedules.get(scheduleId);
      if (row && row.claimedUntil === claimedUntil) row.claimedUntil = null;
    },
    async playbook(playbookId) { const row = playbooks.get(playbookId); return row ? clone(row) : null; },
    async insertRun(run) { const row: PlaybookRun = { ...clone(run), id: id() }; runs.set(row.id, row); return clone(row); },
    async updateRun(runId, patch) { const row = runs.get(runId); if (row) Object.assign(row, clone(patch)); },
    async openRun(playbookId) {
      const row = [...runs.values()].find((run) => run.playbookId === playbookId && OPEN_RUN_STATUSES.includes(run.status));
      return row ? clone(row) : null;
    },
    async countRuns(ownerHash, since) {
      return [...runs.values()].filter((run) => run.ownerHash === ownerHash && run.status !== "skipped" && Date.parse(run.startedAt) >= since.getTime()).length;
    },
    async waitingRuns(limit) {
      return [...runs.values()].filter((run) => WAITING_RUN_STATUSES.includes(run.status) && run.waitingUntil).slice(0, limit).map(clone);
    },
    async runs(ownerHash, scheduleId, limit) {
      return [...runs.values()].filter((run) => run.ownerHash === ownerHash && run.scheduleId === scheduleId).sort((a, b) => b.startedAt.localeCompare(a.startedAt)).slice(0, limit).map(clone);
    },
  };
}
