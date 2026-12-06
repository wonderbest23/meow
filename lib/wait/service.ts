import type { WaitOutcome } from "../rules/wait-wake";
import type { WaitLimits } from "./config";
import { stepWait, type Wait, type WaitEvent, type WaitResume, type WaitStep } from "./machine";
import { parseWaitDraft, waitPlanLine, type WaitDraft } from "./spec";
import { isOpen, type WaitStore } from "./store";
import type { DeliverDeps } from "./deliver";

/*
 * 기다림 만들기 · 그만두기 · 답 알리기 — 대화 도구(lib/wait/tool.ts)와 기다림 화면(lib/wait/screen.ts)이 부르는 한 곳.
 * 저장 · 시계 · 하루 장부는 밖에서 받는다(시험은 메모리 저장 · 가짜 장부). 운영 연결은 lib/wait/server.ts.
 *   만들기   초안 검사(spec.ts) → 메일 길이면 읽을 수 있는 연결인지(mailReady — 아니면 손님 말 길로 내려간다, 연결 번호도 남기지 않음)
 *            → 손님당 동시 수 · 같은 이름(먼저 읽어 장부를 헛되이 세지 않는다) → 맡긴 일 하루 장부 한 번(countStart — 거절이면 만들지 않음)
 *            → 저장(동시 수를 다시 본다 — 경주로 지면 센 것을 돌려준다 refundStart)
 *   그만두기 손님 말(이름) · 화면의 [그만두기](번호) → cancelled(알림 없음). 실행기가 집은 사이여도 그만둔 것이 이긴다(판이 올라 실행기 결과는 버려진다)
 *   답       손님이 대화에서 "답 왔어"라고 하면 signal(손님 말 길 · 메일 길 모두) — 다 오면 깨어나고, 손님이 지금 보고 있으니 알림 없이 그 차례의 AI 가 잇는다
 *            메일 길의 새 답 · 막힘 · 다시 열림은 5분 실행의 확인(lib/wait/mail-probe.ts)으로 들어온다
 */
export type WaitDeps = DeliverDeps & {
  store: WaitStore;
  now: () => Date;
  limits: WaitLimits;
  /** 맡긴 일 하루 시작 장부에 한 번 센다 — false 면 오늘은 더 못 만든다 */
  countStart?(): Promise<boolean>;
  /** 센 것을 돌려준다(세고 나서 만들지 못했을 때) */
  refundStart?(): Promise<void>;
  /** 메일 길로 만들어도 되나 — 그 연결을 지금 읽을 수 있나(lib/wait/mail-probe.ts mailReady). 없으면 늘 손님 말 길 */
  mailReady?(ownerHash: string, connection: string): Promise<boolean>;
};
export type WaitOwner = { ownerHash: string; planId: string | null; route: string | null };
export type CreateWaitResult = { ok: true; wait: Wait; line: string } | { ok: false; code: "bad" | "too_many" | "same_name" | "daily_limit"; why: string };
export type ActResult = { ok: true; wait: Wait; outcome: WaitOutcome | null; resume: WaitResume | null } | { ok: false; why: "not_found" | "busy" };

export async function createWait(deps: WaitDeps, owner: WaitOwner, raw: unknown): Promise<CreateWaitResult> {
  const now = deps.now();
  const parsed = parseWaitDraft(raw, now, deps.limits);
  if (!parsed.ok) return { ok: false, code: "bad", why: parsed.why };
  let draft: WaitDraft = parsed.draft;
  if (draft.check.how === "mail" && !(deps.mailReady && await deps.mailReady(owner.ownerHash, draft.check.connection).catch(() => false))) {
    // 읽을 수 있는 메일 연결이 아니면 지금 길(손님이 대화로 알려 줌) 그대로 — 연결 · 스레드 번호도 남기지 않는다
    const { need, of, from } = draft.check;
    draft = { ...draft, check: { how: "inbox", need, of, from }, nextCheckAt: draft.deadline, maxChecks: 0 };
  }
  const open = await deps.store.open(owner.ownerHash);
  // 같은 이름이 먼저(이미 열린 그 기다림을 가리키는 말이다) — 그다음 동시 수
  if (open.some((wait) => wait.name === draft.name)) return { ok: false, code: "same_name", why: "a wait with this name is already open — use another name or stop it first" };
  if (open.length >= deps.limits.maxActive) return { ok: false, code: "too_many", why: `at most ${deps.limits.maxActive} waits can be open at once — stop one first` };
  if (deps.countStart && !(await deps.countStart())) return { ok: false, code: "daily_limit", why: "today's limit for new jobs is used up — try again tomorrow" };
  const saved = await deps.store.create({ ...draft, ...owner, now }, deps.limits.maxActive).catch(() => null);
  if (!saved || !saved.ok) {
    if (deps.countStart) await deps.refundStart?.().catch(() => undefined);
    return saved && !saved.ok && saved.why === "same_name"
      ? { ok: false, code: "same_name", why: "a wait with this name is already open" }
      : { ok: false, code: "too_many", why: `at most ${deps.limits.maxActive} waits can be open at once` };
  }
  return { ok: true, wait: saved.wait, line: waitPlanLine(draft, deps.limits) };
}

/** 찾은 열린 기다림에 사건 하나 — 판이 어긋나면(실행기가 막 집음) 다시 읽어 한 번 더 */
async function act(deps: WaitDeps, find: () => Promise<Wait | null>, event: WaitEvent): Promise<ActResult & { step?: WaitStep }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const wait = await find();
    if (!wait) return { ok: false, why: "not_found" };
    const step = stepWait(wait, event, deps.now(), deps.limits);
    if (step.refused) return { ok: false, why: "not_found" };
    if (step.wait === wait) return { ok: true, wait, outcome: null, resume: null, step };
    const saved = await deps.store.save(wait, step.wait);
    if (saved) return { ok: true, wait: saved, outcome: step.outcome, resume: step.resume, step: { ...step, wait: saved } };
  }
  return { ok: false, why: "busy" };
}

const byName = (deps: WaitDeps, ownerHash: string, name: unknown) => async () => (typeof name === "string" && name.trim() ? deps.store.byName(ownerHash, name.trim()) : null);
/** 번호로 — 그 손님의 열린 기다림만(남의 것 · 끝난 것은 없는 것과 같다) */
const byId = (deps: WaitDeps, ownerHash: string, id: unknown) => async () => {
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const wait = await deps.store.get(id);
  return wait && wait.ownerHash === ownerHash && isOpen(wait) ? wait : null;
};

export async function cancelWait(deps: WaitDeps, ownerHash: string, name: unknown): Promise<ActResult> {
  const { step: _step, ...result } = await act(deps, byName(deps, ownerHash, name), { type: "cancel" });
  return result;
}

/** 기다림 화면의 [그만두기] — 번호로, 그 손님의 열린 것만 */
export async function cancelWaitById(deps: WaitDeps, ownerHash: string, id: unknown): Promise<ActResult> {
  const { step: _step, ...result } = await act(deps, byId(deps, ownerHash, id), { type: "cancel" });
  return result;
}

/** 손님이 대화에서 알려 준 답 — 손님이 보고 있으니 알림 없이(조건 맞음이면 그 차례의 AI 가 잇는다) */
export async function replyWait(deps: WaitDeps, ownerHash: string, name: unknown, from: unknown): Promise<ActResult> {
  const { step: _step, ...result } = await act(deps, byName(deps, ownerHash, name), { type: "signal", from: typeof from === "string" ? from : null });
  return result;
}
