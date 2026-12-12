import type { AccessVerdict } from "../agent/vault-access";
import { normalizeAutonomy, type AutonomyLevel } from "../prefs/autonomy";
import type { TalkCard } from "../talk/protocol";
import { playbookDailyRunLimit, scheduleEnabled, SCHEDULE_LIMITS } from "./config";
import { ACTIVITY_REASON_TEXT, ACTIVITY_TEXT, buildActivityMail, type ActivityKind, type ActivityReason, type ActivityRow, type ActivityStore, type NoticeSettingsStore } from "./notices";
import { koreaDayStart, nextRunAt } from "./rule";
import type { Playbook, PlaybookRun, RunLogLine, RunStatus, Schedule, ScheduleStore } from "./store";

/*
 * 5분 예약 실행(Cloudflare cron "*\/5 * * * *" → sweepLeadNotifications 의 한 걸음) — 때가 된 예약을 같은 대화 엔진으로 한 차례 돌린다(저장소 밖 설계 13 의 4-5 · PR-E).
 * 순수 모듈: DB · AI · 메일은 밖에서 받는다(server.ts). 규칙 시험: scripts/talk-schedules.test.ts
 *   스위치         TALK_SCHEDULE_ENABLED 가 "1" 이 아니면 아무것도 하지 않는다(저장소를 부르지도 않는다)
 *   한 번만        store.claim — 같은 때(next_run_at)는 두 실행기가 동시에 집어도 하나만 이긴다(E · 시험 ③)
 *   초안 · 멈춤    draft · paused 예약은 집지 않는다(E2). 절차가 확정(active)이 아니면 건너뛴다(E1)
 *   겹침          같은 절차의 앞 실행이 안 끝났으면 'skipped' + 기록 한 줄(E8)
 *   하루 상한     계정의 오늘(한국 날짜) 실행 수가 상한이면 'skipped' + 하루 한 번 알림(E16)
 *   운영자만      실행할 때 그 계정이 아직 운영자인지 다시 본다(메일 주소 → 운영자 목록). 아니면 'skipped'
 *   동의          계정에 지금 판의 AI 국외 이전 동의가 없으면(철회했거나 문구 판이 바뀜) AI 를 부르지 않고 'skipped'(lib/consent)
 *   금고 허락      맡긴 로그인을 쓰는 예약은 서버 금고 허락이 끝났으면(기간 지남 · 끔) AI 를 부르지 않고 'skipped' + 예약 멈춤 + 알림(메일, 끌 수 없음 — E17 · lib/schedule/vault-gate.ts)
 *   자율 단계     min(계정, 절차)(E4). 서버 브라우저 일은 그 단계로 시작하고, 되돌리기 어려운 걸음은 작업 서버가 승인 카드로 멈춘다(기존 길 그대로)
 *   결과          AI 의 말 · 카드를 그 대화에 오늘창업 말(서버 기록)로 남기고 + 알림(앱 안 목록 · 메일). 실행 한 번 = 실행 줄 한 줄(E3)
 *   기다림        서버 브라우저 일을 시작했으면 '진행 중' + 기다림 상한(24시간 또는 다음 예약 전, E7). 지나면 'expired' + 알림 · 작업 멈춤
 */
type Env = Record<string, string | undefined>;
export type RunnerIdentity = { userId: string; email: string | null; operator: boolean; /** 지금 판의 AI 국외 이전 동의가 계정에 있나 — 없으면(철회 · 판이 바뀜) AI 를 부르지 않는다 */ consented: boolean };
export type ScheduledTurnResult = { reason: "done" | "failed" | "cost"; text: string; cards: TalkCard[]; costWon: number; agentRunId: string | null; /** 결과 답 아래 다음 말(lib/talk/next-say.ts — 엔진이 거른 값) */ next?: string[] };
export type AgentRunPhase = "running" | "needs_human" | "done" | "failed";
export type SweepDeps = {
  env: Env;
  now: () => Date;
  store: ScheduleStore;
  activity: ActivityStore;
  settings: NoticeSettingsStore;
  /** 메일 받을 계정 · 운영자인지 — 절차에 봉인된 계정을 연다. 못 열면 null */
  identityFor(playbook: Playbook): Promise<RunnerIdentity | null>;
  /** 계정의 자율 단계(운영 표 account_prefs) — 못 읽으면 기본 단계 */
  accountAutonomy(ownerHash: string): Promise<AutonomyLevel>;
  /** 화면 없는 대화 차례 한 번(같은 runTalkTurn — lib/schedule/turn.ts) */
  turn(input: { playbook: Playbook; schedule: Schedule; run: PlaybookRun; autonomy: AutonomyLevel; identity: RunnerIdentity }): Promise<ScheduledTurnResult>;
  /** 그 대화에 오늘창업 말 한 줄(서버 대화 기록). 기록이 꺼져 있으면 false */
  record(ownerHash: string, planId: string | null, message: { id: string; text: string; cards: TalkCard[]; at: number; next?: string[] }): Promise<boolean>;
  /** 서버 브라우저 일의 지금 상태 · 멈추기(없으면 기다림 상한만 본다) */
  agentPhase?(run: PlaybookRun, identity: RunnerIdentity): Promise<AgentRunPhase | null>;
  stopAgent?(run: PlaybookRun, identity: RunnerIdentity): Promise<void>;
  /** 금고 허락 문(lib/schedule/vault-gate.ts) — 맡긴 로그인을 쓰는 예약이면 허락 판정, 쓰지 않으면 "open", 못 읽으면 null. 없으면(스위치 꺼짐) 묻지 않는다 */
  vaultGate?(playbook: Playbook, identity: RunnerIdentity): Promise<AccessVerdict | null>;
  /** 기기 알림(웹 푸시) 한 통 — 없으면 앱 안 목록 · 메일만 */
  push?(row: ActivityRow, playbook: Playbook): Promise<unknown>;
  log?(line: string): void;
};
export type SweepResult = { off: true } | { off: false; claimed: number; ran: number; skipped: number; failed: number; waiting: number; expired: number; settled: number };

const RANK: Record<AutonomyLevel, number> = { ask_all: 0, ask_irreversible: 1, max_auto: 2 };
/** 실행의 자율 단계 = 더 조심스러운 쪽. 이상한 값은 '다 물어보기'(E4) */
export function runAutonomy(account: unknown, playbook: unknown): AutonomyLevel {
  const ok = (value: unknown): value is AutonomyLevel => typeof value === "string" && Object.hasOwn(RANK, value);
  if (!ok(account) || !ok(playbook)) return "ask_all";
  return RANK[account] <= RANK[playbook] ? account : playbook;
}

export const SCHEDULE_RESULT_ID = (runId: string) => `sch-${runId}`;
const line = (step: number, at: Date, result: RunLogLine["result"], text: string): RunLogLine => ({ step, at: at.toISOString(), result, line: text.slice(0, 120) });

/** 알림 한 줄 — 끌 수 있는 종류는 설정을 본다. 앱 안 목록에는 늘 남고, 메일만 끈다 */
async function notify(deps: SweepDeps, input: { playbook: Playbook; runId: string | null; kind: ActivityKind; mail?: boolean; reason?: ActivityReason }) {
  if (input.reason && ACTIVITY_REASON_TEXT[input.reason].kind !== input.kind) throw new Error("activity reason kind mismatch");
  const owned = ACTIVITY_TEXT[input.kind].owned;
  const allowed = owned ? (await deps.settings.read(input.playbook.ownerHash).catch(() => ({ systemOwnedActions: true }))).systemOwnedActions : true;
  const row = await deps.activity.add({ ownerHash: input.playbook.ownerHash, kind: input.kind, runId: input.runId, route: input.playbook.body.route, name: input.playbook.name, mail: (input.mail ?? true) && allowed && Boolean(input.playbook.body.route), now: deps.now().getTime(), ...(input.reason ? { reason: input.reason } : {}) });
  // 기기 알림(웹 푸시)은 메일과 같은 때만 — 같은 종류 · 같은 끄기 · 작업 알림이 이미 보낸 소식은 보내지 않는다(E3). 실패해도 실행은 이어 간다
  if (row && row.mailState !== "none" && deps.push) await deps.push(row, input.playbook).catch(() => undefined);
  return row;
}

export async function sweepSchedules(deps: SweepDeps): Promise<SweepResult> {
  if (!scheduleEnabled(deps.env)) return { off: true };
  const result = { off: false as const, claimed: 0, ran: 0, skipped: 0, failed: 0, waiting: 0, expired: 0, settled: 0 };
  const log = deps.log ?? (() => undefined);

  // 1) 기다리는 실행 — 상한이 지났으면 멈춤(E7), 서버 브라우저 일이 끝났으면 결과로
  for (const run of await deps.store.waitingRuns(20)) {
    const now = deps.now();
    const playbook = run.playbookId ? await deps.store.playbook(run.playbookId) : null;
    const identity = playbook ? await deps.identityFor(playbook).catch(() => null) : null;
    if (run.waitingUntil && Date.parse(run.waitingUntil) <= now.getTime()) {
      if (identity && run.agentRunId) await deps.stopAgent?.(run, identity).catch(() => undefined);
      await deps.store.updateRun(run.id, { status: "expired", endedAt: now.toISOString(), errorCode: "wait_expired", log: [...run.log, line(run.step + 1, now, "fail", "기다림 상한이 지나 멈춤")] });
      if (playbook) await notify(deps, { playbook, runId: run.id, kind: "schedule_expired" });
      result.expired += 1;
      continue;
    }
    if (!identity || !run.agentRunId || !deps.agentPhase) continue;
    const phase = await deps.agentPhase(run, identity).catch(() => null);
    if (phase === "done" || phase === "failed") {
      // 서버 브라우저 일의 끝 · 실패 알림은 작업 알림(lib/notify-work)이 이미 보낸다 — 같은 상태는 한 통(E3): 메일 없이 앱 안 목록에만
      await deps.store.updateRun(run.id, { status: phase, endedAt: now.toISOString(), log: [...run.log, line(run.step + 1, now, phase === "done" ? "ok" : "fail", phase === "done" ? "서버 작업 끝" : "서버 작업 실패")] });
      if (playbook) await notify(deps, { playbook, runId: run.id, kind: phase === "done" ? "schedule_done" : "schedule_failed", mail: false });
      result.settled += 1;
    } else if (phase === "needs_human" && run.status !== "waiting_human") {
      await deps.store.updateRun(run.id, { status: "waiting_human", log: [...run.log, line(run.step + 1, now, "asked", "사람 확인을 기다림")] });
      if (playbook) await notify(deps, { playbook, runId: run.id, kind: "schedule_waiting", mail: false });
    }
  }

  // 2) 때가 된 예약 — 하나씩 조건 쓰기로 집는다
  const due = await deps.store.dueSchedules(deps.now(), SCHEDULE_LIMITS.perSweep);
  for (const seen of due) {
    const now = deps.now();
    const lease = new Date(now.getTime() + SCHEDULE_LIMITS.leaseMs).toISOString();
    const next = seen.rule.freq === "once" ? null : nextRunAt(seen.rule, now);
    const claimed = await deps.store.claim(seen, { nextRunAt: next?.toISOString() ?? null, lastRunAt: now.toISOString(), claimedUntil: lease });
    if (!claimed) { log(`[schedule] lost claim ${seen.id}`); continue; }
    result.claimed += 1;
    try {
      const outcome = await runOne(deps, claimed, now);
      result[outcome] += 1;
    } catch (error) {
      result.failed += 1;
      log(`[schedule] run failed ${error instanceof Error ? error.message.slice(0, 80) : "unknown"}`);
    } finally {
      await deps.store.release(claimed.id, lease).catch(() => undefined);
    }
  }
  return result;
}

async function runOne(deps: SweepDeps, schedule: Schedule, now: Date): Promise<"ran" | "skipped" | "failed" | "waiting"> {
  const playbook = await deps.store.playbook(schedule.playbookId);
  if (!playbook || playbook.status !== "active") return "skipped";
  const base = { ownerHash: playbook.ownerHash, playbookId: playbook.id, playbookVersion: playbook.version, scheduleId: schedule.id, trigger: "schedule" as const, step: 0, agentRunId: null, waitingUntil: null, costWon: 0, acknowledgedAt: null, startedAt: now.toISOString() };
  const skip = async (code: string, text: string) => {
    const run = await deps.store.insertRun({ ...base, status: "skipped", log: [line(0, now, "fail", text)], errorCode: code, endedAt: now.toISOString() });
    return { run, outcome: "skipped" as const };
  };

  // 겹침 — 앞 실행이 안 끝났다(E8)
  if (await deps.store.openRun(playbook.id)) return (await skip("overlap", "앞 실행이 아직 안 끝나 건너뜀")).outcome;
  // 하루 상한(E16) — 알림은 하루 한 번
  if (await deps.store.countRuns(playbook.ownerHash, koreaDayStart(now)) >= playbookDailyRunLimit(deps.env)) {
    const { run } = await skip("daily_limit", "오늘 실행 수를 다 써서 건너뜀");
    if (!(await deps.activity.hasSince(playbook.ownerHash, "schedule_limit", koreaDayStart(now)))) await notify(deps, { playbook, runId: run.id, kind: "schedule_limit" });
    return "skipped";
  }
  // 운영자만 — 계정을 다시 찾지 못하거나 운영자가 아니면 실행하지 않는다
  const identity = await deps.identityFor(playbook).catch(() => null);
  if (!identity) return (await skip("no_account", "계정을 찾지 못해 건너뜀")).outcome;
  if (!identity.operator) return (await skip("not_operator", "운영자 계정이 아니라 건너뜀")).outcome;
  if (!identity.consented) return (await skip("no_consent", "AI 사용 동의가 없어 건너뜀")).outcome;
  // 금고 허락(E17) — 맡긴 로그인을 쓰는 예약인데 허락이 끝났으면(기간 지남 · 끔) AI 를 부르지 않고 예약을 멈춘 뒤 알린다.
  // 그대로 두면 때마다 작업 서버가 금고 줄을 열지 못해 실패만 쌓인다. 다시 켜기는 손님이(허락을 이은 뒤 예약 다시 켜기). 못 읽으면(null) 그대로 — 작업 서버 금고 API 가 막는다
  const vault = deps.vaultGate ? await deps.vaultGate(playbook, identity).catch(() => null) : null;
  if (vault === "grant_required" || vault === "delegation_off") {
    const reason: ActivityReason = vault === "delegation_off" ? "vault_grant_off" : "vault_grant_expired";
    const { run } = await skip("vault_grant", vault === "delegation_off" ? "금고 허락이 꺼져 있어 예약을 멈춤" : "금고 허락 기간이 끝나 예약을 멈춤");
    await deps.store.setState(playbook.ownerHash, schedule.id, { status: "paused", nextRunAt: null, playbookStatus: "paused" }, now);
    await notify(deps, { playbook, runId: run.id, kind: ACTIVITY_REASON_TEXT[reason].kind, reason });
    return "skipped";
  }

  const autonomy = runAutonomy(normalizeAutonomy(await deps.accountAutonomy(playbook.ownerHash).catch(() => "ask_all")), playbook.autonomy);
  const run = await deps.store.insertRun({ ...base, status: "running", log: [line(0, now, "ok", "예약 시각이 되어 시작")], errorCode: null, endedAt: null });
  let turn: ScheduledTurnResult;
  try { turn = await deps.turn({ playbook, schedule, run, autonomy, identity }); }
  catch { turn = { reason: "failed", text: "", cards: [], costWon: 0, agentRunId: null }; }
  const at = deps.now();

  // 그 대화에 오늘창업 말로 — 글 · 카드가 없으면 남기지 않는다
  if (turn.text.trim() || turn.cards.length) await deps.record(playbook.ownerHash, playbook.body.planId, { id: SCHEDULE_RESULT_ID(run.id), text: turn.text, cards: turn.cards, at: at.getTime(), ...(turn.next?.length ? { next: turn.next } : {}) }).catch(() => false);

  const status: RunStatus = turn.reason === "failed" ? "failed" : turn.reason === "cost" ? "stopped" : turn.agentRunId ? "running" : "done";
  const waitCap = at.getTime() + SCHEDULE_LIMITS.waitMs;
  const nextAt = schedule.nextRunAt ? Date.parse(schedule.nextRunAt) : Number.POSITIVE_INFINITY;
  const waitingUntil = status === "running" ? new Date(Math.min(waitCap, nextAt)).toISOString() : null;
  const step = 1;
  const resultLine = status === "done" ? line(step, at, "ok", "대화에 결과를 남김") : status === "failed" ? line(step, at, "fail", "대화 차례가 실패함") : status === "stopped" ? line(step, at, "fail", "비용 상한에 닿아 멈춤") : line(step, at, "handed", "서버 작업을 시작함");
  await deps.store.updateRun(run.id, { status, step, log: [...run.log, resultLine], costWon: Math.max(0, Math.round(turn.costWon)), agentRunId: turn.agentRunId, waitingUntil, errorCode: status === "failed" ? "turn_failed" : status === "stopped" ? "cost_cap" : null, endedAt: status === "running" ? null : at.toISOString() });

  if (status === "done") { await notify(deps, { playbook, runId: run.id, kind: "schedule_done" }); return "ran"; }
  if (status === "failed") { await notify(deps, { playbook, runId: run.id, kind: "schedule_failed" }); return "failed"; }
  if (status === "stopped") { await notify(deps, { playbook, runId: run.id, kind: "schedule_cost" }); return "failed"; }
  return "waiting";
}

/* ── 메일 보내기(같은 5분 실행) — 때가 된 메일 줄만. 받을 곳이 없거나 설정이 없으면 보내지 않는다 ── */
export type MailDeps = {
  activity: ActivityStore;
  now: () => Date;
  config: { key: string; from: string; replyTo?: string } | null;
  /** 봉인 → 계정의 확인된 메일 주소. 없으면 null */
  emailFor(row: ActivityRow): Promise<string | null>;
  send(payload: ReturnType<typeof buildActivityMail>, key: string, idempotencyKey: string): Promise<{ ok: true } | { ok: false; retryable: boolean }>;
};
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
export async function flushActivityMail(deps: MailDeps): Promise<{ sent: number; skipped: number; waiting: number }> {
  const out = { sent: 0, skipped: 0, waiting: 0 };
  if (!deps.config) return out;
  for (const row of await deps.activity.pendingMail(deps.now(), 20)) {
    const to = (await deps.emailFor(row).catch(() => null))?.trim() ?? "";
    if (!EMAIL.test(to)) { await deps.activity.markMail(row.id, "skipped"); out.skipped += 1; continue; }
    const payload = buildActivityMail(row, deps.config.from, to);
    // 같은 줄은 메일 회사 쪽에서도 한 번만 받는다
    const sent = await deps.send(deps.config.replyTo ? { ...payload, replyTo: deps.config.replyTo } : payload, deps.config.key, `talk-activity/${row.id}`).catch(() => ({ ok: false as const, retryable: true }));
    if (sent.ok) { await deps.activity.markMail(row.id, "sent"); out.sent += 1; }
    else if (!sent.retryable) { await deps.activity.markMail(row.id, "skipped"); out.skipped += 1; }
    else out.waiting += 1;
  }
  return out;
}
