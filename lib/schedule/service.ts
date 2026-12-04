import type { AutonomyLevel } from "../prefs/autonomy";
import { detectPii } from "../talk/pii";
import { nextRunAt, parseRule, ruleLine, type ScheduleRule } from "./rule";
import type { PlaybookBody, PlaybookRun, ScheduleEntry, ScheduleStore } from "./store";
import { SCHEDULE_LIMITS } from "./config";

/*
 * 예약 다루기 — 참고 앱의 동작 · 화면 자료 이름 그대로(명세 04 의 4절 · 05 의 내장 도구 표):
 *   동작      create_scheduled_action(name)          AI 가 쓴 초안을 사람이 확정 — draft → active(다음 시각 계산)
 *             toggle_scheduled_action(name, paused)  멈춤 · 다시 켜기(다시 켜면 지금부터 다음 시각 — 놓친 때를 몰아서 실행하지 않는다)
 *             delete_scheduled_action(name)          지우기(실행 기록은 남고 절차 번호만 끊긴다)
 *   화면 자료  scheduled-actions → {active:[…], paused:[…]} · scheduled-action(name) · scheduled-action-run(name, ts)
 * 시간 · 반복 · 내용은 확정 동작이 받지 않는다(참고 앱도 이름 하나만 보낸다) — 내용은 대화의 초안(draftSchedule)이 이미 정했다.
 * AI 도구는 draftSchedule 만 부른다. 확정 · 멈춤 · 지우기는 손님 화면의 API(/api/talk/actions)에서만(설계 13 E18).
 */
export const NAME_LIMIT = { min: 2, max: 30 } as const;
export const TASK_MAX = 300;
export type DraftCheck = { ok: true; name: string; task: string; rule: ScheduleRule } | { ok: false; why: string };

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");

/** 저장 전 코드 검사(AI 가 아님) — 이름 · 할 일 · 하는 때 모양, 비밀번호 · 주민번호 · 카드 모양이 없어야 한다(설계 13 의 4-2) */
export function checkDraft(input: { name: unknown; task: unknown; rule: unknown }): DraftCheck {
  const name = clean(input.name, NAME_LIMIT.max + 1);
  const task = clean(input.task, TASK_MAX + 1);
  if ([...name].length < NAME_LIMIT.min || [...name].length > NAME_LIMIT.max) return { ok: false, why: `name must be ${NAME_LIMIT.min}-${NAME_LIMIT.max} characters` };
  if (!task) return { ok: false, why: "task is empty - pass what the founder wants done, in their words" };
  if ([...task].length > TASK_MAX) return { ok: false, why: `task must be at most ${TASK_MAX} characters` };
  if (detectPii(name) || detectPii(task)) return { ok: false, why: "do not put passwords, resident numbers or card numbers in a schedule" };
  const rule = parseRule(input.rule);
  if (!rule.ok) return { ok: false, why: rule.why };
  return { ok: true, name, task, rule: rule.rule };
}

/** 같은 계정 안에서 이름은 하나 — 겹치면 ' 2' · ' 3' … */
function uniqueName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  for (let n = 2; n < 100; n++) { const next = `${[...name].slice(0, NAME_LIMIT.max - 3).join("")} ${n}`; if (!taken.has(next)) return next; }
  return `${[...name].slice(0, NAME_LIMIT.max - 9).join("")} ${Date.now() % 100000}`;
}

export type DraftResult = { ok: true; entry: ScheduleEntry; line: string; next: Date | null } | { ok: false; why: string };
/**
 * 대화에서 쓰는 초안 — draft 로만 저장한다(실행 0번, E1). 계정당 예약 상한(초안 포함).
 * replaces = 고치는 예약의 이름(프로필 ⋮ → 고치기 → 대화). 확정된 예약 중 그 이름이 있어야 하고, 같은 이름을 다시 쓸 수 있다 — 확정할 때 옛 예약을 지운다(confirmScheduledAction)
 */
/** 이모지 하나만(글자 · 여러 개 · 긴 값은 버린다 — 카드 앞 한 칸) */
export function scheduleEmoji(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  return text.length > 0 && text.length <= 8 && /^\p{Extended_Pictographic}/u.test(text) && [...new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(text)].length === 1 ? text : null;
}
export async function draftSchedule(store: ScheduleStore, input: { ownerHash: string; planId: string | null; name: unknown; task: unknown; rule: unknown; replaces?: unknown; emoji?: unknown; autonomy: AutonomyLevel; now: Date }): Promise<DraftResult> {
  const checked = checkDraft(input);
  if (!checked.ok) return checked;
  const existing = await store.entries(input.ownerHash);
  const wanted = input.replaces === undefined || input.replaces === null || input.replaces === "" ? null : nameOf(input.replaces);
  const old = wanted ? existing.find((item) => item.playbook.name === wanted && item.schedule.status !== "draft") ?? null : null;
  if (wanted && !old) return { ok: false, why: `there is no confirmed schedule named ${JSON.stringify(wanted)} - pass replaces only with the exact name of the schedule the founder is changing` };
  if (existing.length >= SCHEDULE_LIMITS.perOwner) return { ok: false, why: `this account already has ${SCHEDULE_LIMITS.perOwner} schedules - ask the founder to delete one first` };
  const next = nextRunAt(checked.rule, input.now);
  if (!next) return { ok: false, why: "that time never comes (until is already past) - ask the founder for the time again" };
  const body: PlaybookBody = { trigger: { kind: "schedule" }, steps: [{ line: checked.task, kind: "draft" }], connections: [], checks: [], stops: ["처음 보는 화면 · 값이면 멈춤"], task: checked.task, planId: input.planId, route: null, ...(old ? { replaces: old.schedule.id } : {}), ...(scheduleEmoji(input.emoji) ? { emoji: scheduleEmoji(input.emoji) } : {}) };
  const taken = new Set(existing.filter((item) => item !== old).map((item) => item.playbook.name));
  const entry = await store.createDraft({ ownerHash: input.ownerHash, name: uniqueName(checked.name, taken), body, autonomy: input.autonomy, rule: checked.rule, now: input.now });
  return { ok: true, entry, line: ruleLine(checked.rule, next), next };
}

export type ActionFail = { ok: false; status: 400 | 404 | 409; code: string; message: string };
const NOT_FOUND: ActionFail = { ok: false, status: 404, code: "SCHEDULE_NOT_FOUND", message: "그 예약을 찾지 못했어요." };
export type ActionOk = { ok: true; entry: ScheduleEntry | null };

const nameOf = (value: unknown) => (typeof value === "string" ? value.trim().slice(0, 80) : "");

/** create_scheduled_action(name) — 초안 확정. 이미 켜져 있으면 그대로(두 번 눌러도 한 번). route = 메일 받을 계정의 봉인(확정하는 그 계정) */
export async function confirmScheduledAction(store: ScheduleStore, ownerHash: string, payload: { name?: unknown; id?: unknown }, input: { now: Date; autonomy: AutonomyLevel; route: string | null }): Promise<ActionOk | ActionFail> {
  const found = await findEntry(store, ownerHash, payload);
  if (!found) return NOT_FOUND;
  if (found.schedule.status === "active") return { ok: true, entry: found };
  if (found.schedule.status === "paused") return { ok: false, status: 409, code: "SCHEDULE_PAUSED", message: "멈춘 예약이에요. 다시 켜기로 켜 주세요." };
  const next = nextRunAt(found.schedule.rule, input.now);
  if (!next) return { ok: false, status: 409, code: "SCHEDULE_PAST", message: "정한 때가 이미 지났어요. 대화에서 다시 정해 주세요." };
  const at = input.now.toISOString();
  const entry = await store.setState(ownerHash, found.schedule.id, { status: "active", nextRunAt: next.toISOString(), playbookStatus: "active", confirmedAt: at, autonomy: input.autonomy, route: input.route }, input.now);
  // 고치기 초안이면 옛 예약을 지운다(같은 계정 · 다른 예약일 때만 — 실행 기록은 남는다)
  const replaces = found.playbook.body.replaces;
  if (entry && replaces && replaces !== found.schedule.id) {
    const old = await store.entry(ownerHash, { scheduleId: replaces });
    if (old && old.playbook.id !== found.playbook.id) await store.remove(ownerHash, old.playbook.id);
  }
  return { ok: true, entry };
}

/** toggle_scheduled_action(name, paused) — 초안은 켜고 끄지 않는다(먼저 확정) */
export async function toggleScheduledAction(store: ScheduleStore, ownerHash: string, payload: { name?: unknown; paused?: unknown }, now: Date): Promise<ActionOk | ActionFail> {
  if (typeof payload.paused !== "boolean") return { ok: false, status: 400, code: "SCHEDULE_BAD_REQUEST", message: "멈출지 켤지 알려 주세요." };
  const found = await findEntry(store, ownerHash, payload);
  if (!found) return NOT_FOUND;
  if (found.schedule.status === "draft") return { ok: false, status: 409, code: "SCHEDULE_DRAFT", message: "아직 확정하지 않은 예약이에요." };
  if (payload.paused) return { ok: true, entry: await store.setState(ownerHash, found.schedule.id, { status: "paused", nextRunAt: null, playbookStatus: "paused" }, now) };
  const next = nextRunAt(found.schedule.rule, now);
  if (!next) return { ok: false, status: 409, code: "SCHEDULE_PAST", message: "정한 때가 이미 지났어요. 대화에서 다시 정해 주세요." };
  return { ok: true, entry: await store.setState(ownerHash, found.schedule.id, { status: "active", nextRunAt: next.toISOString(), playbookStatus: "active" }, now) };
}

/** delete_scheduled_action(name) — 초안 '그만두기'도 같은 동작 */
export async function deleteScheduledAction(store: ScheduleStore, ownerHash: string, payload: { name?: unknown; id?: unknown }): Promise<ActionOk | ActionFail> {
  const found = await findEntry(store, ownerHash, payload);
  if (!found) return NOT_FOUND;
  await store.remove(ownerHash, found.playbook.id);
  return { ok: true, entry: null };
}

async function findEntry(store: ScheduleStore, ownerHash: string, payload: { name?: unknown; id?: unknown }) {
  const id = typeof payload.id === "string" && /^[A-Za-z0-9-]{1,64}$/.test(payload.id) ? payload.id : "";
  if (id) return store.entry(ownerHash, { scheduleId: id });
  const name = nameOf(payload.name);
  return name ? store.entry(ownerHash, { name }) : null;
}

/* ── 화면 자료 — 화면에 가는 칸만(봉인 · 계정 가명 · 자율 단계 원값은 가지 않는다) ── */
export type PublicScheduledAction = { id: string; name: string; task: string; line: string; status: "draft" | "active" | "paused"; nextRunAt: string | null; lastRunAt: string | null };
export type PublicScheduledRun = { ts: string; status: PlaybookRun["status"]; log: { at: string; result: string; line: string }[]; endedAt: string | null };
export function publicAction(entry: ScheduleEntry): PublicScheduledAction {
  const next = entry.schedule.nextRunAt ? new Date(entry.schedule.nextRunAt) : null;
  return { id: entry.schedule.id, name: entry.playbook.name, task: entry.playbook.body.task, line: ruleLine(entry.schedule.rule, next), status: entry.schedule.status, nextRunAt: entry.schedule.nextRunAt, lastRunAt: entry.schedule.lastRunAt };
}
const publicRun = (run: PlaybookRun): PublicScheduledRun => ({ ts: run.startedAt, status: run.status, log: run.log.map((item) => ({ at: item.at, result: item.result, line: item.line })), endedAt: run.endedAt });

/** scheduled-actions → {active, paused}(초안은 목록에 없다 — 대화의 확인 카드에만) */
export async function scheduledActions(store: ScheduleStore, ownerHash: string) {
  const entries = await store.entries(ownerHash);
  return {
    active: entries.filter((entry) => entry.schedule.status === "active").map(publicAction),
    paused: entries.filter((entry) => entry.schedule.status === "paused").map(publicAction),
  };
}
/** scheduled-action(name) — 하나 + 최근 실행 10개 */
export async function scheduledAction(store: ScheduleStore, ownerHash: string, payload: { name?: unknown; id?: unknown }) {
  const found = await findEntry(store, ownerHash, payload);
  if (!found) return null;
  return { action: publicAction(found), runs: (await store.runs(ownerHash, found.schedule.id, 10)).map(publicRun) };
}
/** scheduled-action-run(name, ts) — 실행 한 번의 기록 */
export async function scheduledActionRun(store: ScheduleStore, ownerHash: string, payload: { name?: unknown; ts?: unknown }) {
  const found = await findEntry(store, ownerHash, payload);
  const ts = typeof payload.ts === "string" ? payload.ts : "";
  if (!found || !ts) return null;
  const run = (await store.runs(ownerHash, found.schedule.id, 200)).find((item) => item.startedAt === ts || Date.parse(item.startedAt) === Date.parse(ts));
  return run ? { action: publicAction(found), run: publicRun(run) } : null;
}
