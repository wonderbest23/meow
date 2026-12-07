import type { AgentIdentity, AgentResult } from "../agent/remote/service";
import { LEARN_LIMITS, staffLearnOn } from "./config";
import { draftFromRecording, playbookViolations, type LearnBody } from "./draft";
import { cleanLearnEvents, learnTextClean, maskLearnText } from "./record";
import { learnIdOk, type LearnPlaybook, type LearnStore } from "./store";

/*
 * 보여 주며 가르치기의 문지기 — /api/people/learn* 가 부르는 한 곳. next 전용 기능을 쓰지 않아 시험이 메모리 저장 · 가짜 작업 서버로 전부 돈다.
 *   문        스위치 STAFF_LEARN_ENABLED 가 꺼져 있으면 없는 길(404) · 로그인 안 함 401 · 볼 수 있는 계정(넘겨받은 판단 — 로그인한 모든 계정, lib/access/feature-gates.ts (가))이 아니면 404
 *   마치기    { runId, name } — 작업 서버에서 기록을 한 번 받아(takeLearnRecording) 다시 짓고(cleanLearnEvents) → 코드가 초안을 짓고(draftFromRecording)
 *             → 마지막 문(playbookViolations)을 넘은 것만 기존 표 playbooks 에 초안으로. AI 0번. 이름은 계정 안에서 하나(겹치면 ' 2' …)
 *   확정      초안 → 확정(사장님이 화면에서 고른 뒤에만 — 대화 도구 · AI 가 부르는 길이 없다, 설계 13 E18). 확정해도 아직 실행하지 않는다(3단계)
 *   남의 것   다른 계정의 번호는 없는 것(404)과 똑같이 답한다
 * 규칙 시험: scripts/staff-learn.test.ts
 */
export type LearnDeps = {
  env?: Record<string, string | undefined>;
  /** 볼 수 있는 계정인가 — 넘겨받은 판단(서버 연결이 seesOperatorFeaturesByEmail 을 넘긴다 — 로그인한 모든 계정, 모두에게 열기 (가)) */
  sees(email: string | null): boolean;
  store(): LearnStore;
  now?: () => Date;
  /** 작업 서버에서 그 실행의 기록을 한 번 받아 온다(lib/agent/remote/service.ts takeLearnRecording) */
  take(identity: AgentIdentity, runId: string): Promise<AgentResult<{ events: unknown; truncated: boolean; start: string }>>;
};
type Fail = { status: number; body: { error: { code: string; message: string } } };
const fail = (status: number, code: string, message: string): Fail => ({ status, body: { error: { code, message } } });
const NOT_FOUND = () => fail(404, "LEARN_NOT_FOUND", "찾지 못했어요.");
const isFail = (value: unknown): value is Fail => Boolean(value) && typeof value === "object" && "status" in (value as object) && "body" in (value as object) && !("identity" in (value as object));
const nowOf = (deps: LearnDeps) => deps.now?.() ?? new Date();

/** 화면에 주는 모양 — 표의 줄 그대로(계정 가명은 없다) */
export type LearnView = { id: string; name: string; status: LearnPlaybook["status"]; steps: LearnBody["steps"]; sites: string[]; checks: string[]; stops: string[]; learnedOn: string; confirmedAt: string | null };
const kstDay = (iso: string) => { const at = Date.parse(iso); return Number.isFinite(at) ? new Date(at + 9 * 3_600_000).toISOString().slice(0, 10) : ""; };
export const learnView = (row: LearnPlaybook): LearnView => ({ id: row.id, name: row.name, status: row.status, steps: row.body.steps, sites: row.body.sites, checks: row.body.checks, stops: row.body.stops, learnedOn: kstDay(row.source.at || row.createdAt), confirmedAt: row.confirmedAt });

export async function learnGate(identity: AgentIdentity | null, deps: LearnDeps): Promise<{ identity: AgentIdentity } | Fail> {
  if (!staffLearnOn({ sees: true, env: deps.env })) return NOT_FOUND();
  if (!identity) return fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
  if (!deps.sees(identity.email)) return NOT_FOUND();
  return { identity };
}

/** 업무 이름 — 가린 뒤 1~40자. 가릴 것이 있었으면(메일 · 번호 …) 다시 적게 한다 */
export function learnName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name || name.length > LEARN_LIMITS.name || !learnTextClean(maskLearnText(name)) || maskLearnText(name) !== name) return null;
  return name;
}
/** 계정 안에서 하나인 이름 — 겹치면 ' 2' · ' 3' …(상한 안에서) */
export function uniqueName(name: string, taken: readonly string[]): string {
  const used = new Set(taken);
  if (!used.has(name)) return name;
  for (let n = 2; n < 100; n++) { const tail = ` ${n}`; const next = `${name.slice(0, LEARN_LIMITS.name - tail.length)}${tail}`; if (!used.has(next)) return next; }
  return `${name.slice(0, LEARN_LIMITS.name - 4)} ${Math.floor(Math.random() * 900 + 100)}`;
}

const RUN_ID = /^[A-Za-z0-9_-]{1,80}$/;
export async function finishLearn(identity: AgentIdentity | null, body: unknown, deps: LearnDeps): Promise<{ status: number; body: { playbook: LearnView; cut: boolean } | Fail["body"] }> {
  const gate = await learnGate(identity, deps);
  if (isFail(gate)) return gate;
  const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const name = learnName(input.name);
  if (!name) return fail(400, "LEARN_NAME", "업무 이름을 다시 적어 주세요(40자 안 · 메일 주소 · 번호 없이).");
  if (typeof input.runId !== "string" || !RUN_ID.test(input.runId)) return NOT_FOUND();
  const store = deps.store(), owner = gate.identity.ownerHash;
  if ((await store.list(owner)).length >= LEARN_LIMITS.perAccount) return fail(429, "LEARN_TOO_MANY", `가르친 업무는 ${LEARN_LIMITS.perAccount}개까지예요. 안 쓰는 것을 지운 뒤 다시 해 주세요.`);
  const taken = await deps.take(gate.identity, input.runId);
  if (taken.status !== 200 || "error" in taken.body) return taken.status === 404 ? fail(404, "LEARN_RECORDING_GONE", "보여 준 기록을 찾지 못했어요. 다시 보여 주세요.") : fail(taken.status, "LEARN_RUNNER", "지금은 받아 오지 못했어요. 잠시 후 다시 눌러 주세요.");
  const { events } = cleanLearnEvents(taken.body.events);
  const draft = draftFromRecording(events, { name, start: taken.body.start });
  if (!draft) return fail(422, "LEARN_EMPTY", "보여 준 걸음이 없어요. 화면에서 일을 한 뒤 [다 했어요]를 눌러 주세요.");
  const problems = playbookViolations(draft.name, draft.body);
  if (problems.length) return fail(422, "LEARN_DRAFT_REJECTED", "초안을 저장하지 못했어요. 다시 보여 주세요.");
  const saved = await store.insert({ ownerHash: owner, name: uniqueName(draft.name, await store.names(owner)), body: draft.body, ref: input.runId, now: nowOf(deps) });
  return { status: 200, body: { playbook: learnView(saved), cut: draft.cut || taken.body.truncated } };
}

export async function listLearn(identity: AgentIdentity | null, deps: LearnDeps): Promise<{ status: number; body: { items: LearnView[] } | Fail["body"] }> {
  const gate = await learnGate(identity, deps);
  if (isFail(gate)) return gate;
  return { status: 200, body: { items: (await deps.store().list(gate.identity.ownerHash)).map(learnView) } };
}

export async function readLearn(identity: AgentIdentity | null, id: unknown, deps: LearnDeps): Promise<{ status: number; body: { playbook: LearnView } | Fail["body"] }> {
  const gate = await learnGate(identity, deps);
  if (isFail(gate)) return gate;
  if (!learnIdOk(id)) return NOT_FOUND();
  const row = await deps.store().get(gate.identity.ownerHash, id);
  return row ? { status: 200, body: { playbook: learnView(row) } } : NOT_FOUND();
}

/** 확정 — 사람이 [이대로 쓰기]를 누른 길에서만. 마지막 문을 다시 넘어야 한다(저장된 줄이 바뀌었어도) */
export async function confirmLearn(identity: AgentIdentity | null, id: unknown, deps: LearnDeps): Promise<{ status: number; body: { playbook: LearnView } | Fail["body"] }> {
  const gate = await learnGate(identity, deps);
  if (isFail(gate)) return gate;
  if (!learnIdOk(id)) return NOT_FOUND();
  const store = deps.store(), owner = gate.identity.ownerHash;
  const row = await store.get(owner, id);
  if (!row) return NOT_FOUND();
  if (playbookViolations(row.name, row.body).length) return fail(422, "LEARN_DRAFT_REJECTED", "이 초안은 쓸 수 없어요. 지우고 다시 보여 주세요.");
  const done = await store.confirm(owner, id, nowOf(deps));
  return done ? { status: 200, body: { playbook: learnView(done) } } : NOT_FOUND();
}

export async function removeLearn(identity: AgentIdentity | null, id: unknown, deps: LearnDeps): Promise<{ status: number; body: { removed: true } | Fail["body"] }> {
  const gate = await learnGate(identity, deps);
  if (isFail(gate)) return gate;
  if (!learnIdOk(id)) return NOT_FOUND();
  return (await deps.store().remove(gate.identity.ownerHash, id)) ? { status: 200, body: { removed: true } } : NOT_FOUND();
}
