import { maskPii } from "../talk/pii";

/*
 * 이름 붙은 큰 일(handoff) — 참고 앱 앱 코드(저장소 밖 명세 02 §8) 그대로. 브라우저 넘겨받기와 다른 개념이다.
 *   큰 일 하나 = 작업 공간의 파일 세 장 handoffs/{이름}/plan.md(계획) · log.md(진행 기록) · result.md(결과)  (B/eb3.java:2277-2281, 3401-3403)
 *   동작은 셋뿐 — 모두 동작 한 길 POST /api/talk/actions {action_id, kind, payload:{name}, in_call}  (B/kwb.java · B/q7.java:722-725)
 *     request_handoff             시작(계획이 있으면 함께) — 같은 이름이 돌고 있으면 그 일 그대로
 *     cancel_handoff              멈춤 — 돌던 서버 작업도 멈춘다
 *     acknowledge_handoff_result  결과 확인함 — 확인하기 전까지 결과 배지가 남는다
 *   같은 action_id 를 두 번 보내면 한 번만 한다(두 번째는 첫 결과를 그대로) · 없는 이름 = not_found · 일이 제때 안 끝나면 timeout(B/p9.java:200-215)
 *   보조 일꾼(subagent) 말은 path 와 title 이 둘 다 있어야 보인다(J/e12.java:104) — subagentVisible
 *
 *   스위치 TALK_HANDOFF_ENABLED=1(기본 꺼짐) + 운영자. 저장은 새 표 talk_handoffs(마이그레이션 파일만 · 운영 적용은 사장님 OK 뒤), 없으면 메모리.
 *   글은 저장 전에 개인정보 가리기(maskPii) · 길이 상한. 결과는 큰 일에 이어 둔 서버 작업이 끝날 때 작업 알림 길(lib/agent/remote/events.ts)에서 채운다.
 *   대입: 큰 일 화면 = 승인 카드 · 일 카드 실측 부품(새 일 카드로 시작해 진행 · 결과가 일 카드에 보인다) · 기록 줄 상한 200 · 동작 시간 상한 10초
 * 규칙 시험: scripts/talk-handoff.test.ts
 */

export const HANDOFF_SWITCH = "TALK_HANDOFF_ENABLED";
export function handoffEnabled(env?: Record<string, string | undefined>): boolean {
  const source = env ?? (typeof process !== "undefined" ? process.env : {});
  return source[HANDOFF_SWITCH] === "1";
}

export const HANDOFF_ACTIONS = ["request_handoff", "cancel_handoff", "acknowledge_handoff_result"] as const;
export type HandoffActionKind = (typeof HANDOFF_ACTIONS)[number];
export type HandoffStatus = "running" | "done" | "failed" | "cancelled";
export type Handoff = {
  ownerHash: string; name: string; status: HandoffStatus;
  plan: string; log: string[]; result: string | null;
  acknowledged: boolean; runId: string | null;
  /** 이미 한 동작 번호(최근 20개) — 같은 번호가 다시 오면 한 번만 */
  actionIds: string[];
  createdAt: string; updatedAt: string;
};
/** 대입: 큰 일을 서버 작업으로 시작할 때 첫 화면 — 목표만 있는 자유 과제는 시작 주소가 필요하다(lib/agent/remote/service.ts). 검색으로 시작 */
export const HANDOFF_START = "https://search.naver.com/";
export const HANDOFF_LIMITS = { name: 60, plan: 8_000, logLine: 300, logLines: 200, result: 8_000, actionIds: 20, timeoutMs: 10_000 } as const;
const NAME = /^[a-z0-9가-힣][a-z0-9가-힣_-]{0,59}$/;

/** 이름 — 소문자 · 숫자 · 한글 · _ - 만(파일 경로가 되므로 / . 공백 없음) */
export function cleanHandoffName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim().toLowerCase().replace(/\s+/g, "-");
  return NAME.test(name) ? name : null;
}
export const cleanText = (raw: unknown, max: number): string => typeof raw === "string" ? maskPii(raw.replace(/\r/g, "")).trim().slice(0, max) : "";

/** 큰 일의 파일 세 장 — 화면 · 대화가 가리키는 경로와 제목 */
export function handoffFiles(entry: Pick<Handoff, "name" | "plan" | "log" | "result">): Array<{ path: string; title: string; body: string }> {
  const base = `handoffs/${entry.name}`;
  return [
    { path: `${base}/plan.md`, title: "계획", body: entry.plan },
    { path: `${base}/log.md`, title: "진행 기록", body: entry.log.join("\n") },
    ...(entry.result !== null ? [{ path: `${base}/result.md`, title: "결과", body: entry.result }] : []),
  ];
}
/** 결과 배지 — 결과가 있고 아직 확인하지 않은 큰 일의 수 */
export const handoffBadge = (entries: readonly Handoff[]): number => entries.filter((entry) => entry.result !== null && !entry.acknowledged).length;
/** 보조 일꾼 말 — path 와 title 이 둘 다 있어야 보인다 */
export const subagentVisible = (message: { path?: unknown; title?: unknown }): boolean => typeof message.path === "string" && message.path.trim().length > 0 && typeof message.title === "string" && message.title.trim().length > 0;

/** 손님 화면에 보내는 모양 — 계정 해시 · 동작 번호는 빼고 */
export const publicHandoff = (entry: Handoff) => ({ name: entry.name, status: entry.status, acknowledged: entry.acknowledged, hasResult: entry.result !== null, runId: entry.runId, files: handoffFiles(entry), updatedAt: entry.updatedAt });

/* ── 저장 ── */
export interface HandoffStore {
  get(ownerHash: string, name: string): Promise<Handoff | null>;
  list(ownerHash: string): Promise<Handoff[]>;
  /** 새로 넣거나 통째로 바꾼다 */
  save(entry: Handoff): Promise<Handoff>;
  /** 서버 작업 번호로 찾기(작업이 끝날 때 결과를 채우려고) */
  byRun(runId: string): Promise<Handoff | null>;
  removeOwner(ownerHash: string): Promise<number>;
}
export class MemoryHandoffStore implements HandoffStore {
  private rows = new Map<string, Handoff>();
  private key = (ownerHash: string, name: string) => `${ownerHash}:${name}`;
  async get(ownerHash: string, name: string) { const row = this.rows.get(this.key(ownerHash, name)); return row ? structuredClone(row) : null; }
  async list(ownerHash: string) { return [...this.rows.values()].filter((row) => row.ownerHash === ownerHash).map((row) => structuredClone(row)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)); }
  async save(entry: Handoff) { this.rows.set(this.key(entry.ownerHash, entry.name), structuredClone(entry)); return structuredClone(entry); }
  async byRun(runId: string) { const row = [...this.rows.values()].find((item) => item.runId === runId); return row ? structuredClone(row) : null; }
  async removeOwner(ownerHash: string) { let n = 0; for (const [key, row] of this.rows) if (row.ownerHash === ownerHash) { this.rows.delete(key); n++; } return n; }
}

/* ── 동작 ── */
export type HandoffDeps = {
  store: HandoffStore;
  ownerHash: string;
  now: Date;
  /** 큰 일을 서버 작업으로 시작(목표 한 문장) — 서버 브라우저를 쓸 수 없으면 없음(기록만 남는다) */
  startRun?: (goal: string) => Promise<{ ok: true; runId: string } | { ok: false; message: string }>;
  stopRun?: (runId: string) => Promise<void>;
  timeoutMs?: number;
};
export type HandoffResult = { status: number; body: Record<string, unknown> };
const fail = (status: number, code: string, message: string): HandoffResult => ({ status, body: { error: { code, message } } });
export const NOT_FOUND = () => fail(404, "HANDOFF_NOT_FOUND", "그 일을 찾지 못했어요.");
export const TIMEOUT = () => fail(504, "HANDOFF_TIMEOUT", "시간 안에 끝나지 않았어요. 잠시 뒤 다시 해 주세요.");

const withTimeout = <T,>(work: Promise<T>, ms: number): Promise<T | "timeout"> => Promise.race([work, new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), ms))]);
const remember = (ids: string[], actionId: string | null) => actionId ? [...ids.filter((id) => id !== actionId), actionId].slice(-HANDOFF_LIMITS.actionIds) : ids;

export async function handoffAction(kind: HandoffActionKind, payload: Record<string, unknown>, actionId: string | null, deps: HandoffDeps): Promise<HandoffResult> {
  const name = cleanHandoffName(payload.name);
  if (!name) return fail(400, "HANDOFF_BAD_NAME", "일 이름을 알려 주세요.");
  const at = deps.now.toISOString();
  const work = async (): Promise<HandoffResult> => {
    const found = await deps.store.get(deps.ownerHash, name);
    // 같은 동작 번호 — 한 번만(두 번째는 지금 모양 그대로)
    if (found && actionId && found.actionIds.includes(actionId)) return { status: 200, body: { ok: true, repeated: true, handoff: publicHandoff(found) } };
    if (kind === "request_handoff") {
      if (found && found.status === "running") return { status: 200, body: { ok: true, handoff: publicHandoff(await deps.store.save({ ...found, actionIds: remember(found.actionIds, actionId), updatedAt: at })) } };
      const plan = cleanText(payload.plan ?? payload.goal, HANDOFF_LIMITS.plan);
      const goal = cleanText(payload.goal ?? payload.plan, 300);
      const started = goal && deps.startRun ? await deps.startRun(goal) : null;
      const entry: Handoff = {
        ownerHash: deps.ownerHash, name, status: started && !started.ok ? "failed" : "running", plan, log: [`${at} 시작`, ...(started && !started.ok ? [`${at} ${cleanText(started.message, HANDOFF_LIMITS.logLine)}`] : [])],
        result: null, acknowledged: false, runId: started?.ok ? started.runId : null, actionIds: remember(found?.actionIds ?? [], actionId), createdAt: found?.createdAt ?? at, updatedAt: at,
      };
      return { status: 200, body: { ok: true, handoff: publicHandoff(await deps.store.save(entry)) } };
    }
    if (!found) return NOT_FOUND();
    if (kind === "cancel_handoff") {
      if (found.status !== "running") return { status: 200, body: { ok: true, handoff: publicHandoff(await deps.store.save({ ...found, actionIds: remember(found.actionIds, actionId), updatedAt: at })) } };
      if (found.runId && deps.stopRun) await deps.stopRun(found.runId).catch(() => undefined);
      return { status: 200, body: { ok: true, handoff: publicHandoff(await deps.store.save({ ...found, status: "cancelled", log: [...found.log, `${at} 멈춤`].slice(-HANDOFF_LIMITS.logLines), actionIds: remember(found.actionIds, actionId), updatedAt: at })) } };
    }
    // 결과 확인함 — 결과가 있을 때만
    if (found.result === null) return fail(409, "HANDOFF_NO_RESULT", "아직 결과가 없어요.");
    return { status: 200, body: { ok: true, handoff: publicHandoff(await deps.store.save({ ...found, acknowledged: true, actionIds: remember(found.actionIds, actionId), updatedAt: at })) } };
  };
  const result = await withTimeout(work(), deps.timeoutMs ?? HANDOFF_LIMITS.timeoutMs);
  return result === "timeout" ? TIMEOUT() : result;
}

/** 큰 일에 이어 둔 서버 작업이 끝났다(작업 알림 길) — 기록 한 줄 + 결과. 이어 둔 큰 일이 없으면 아무것도 하지 않는다 */
export async function finishHandoffRun(store: HandoffStore, runId: string, end: { status: "done" | "failed" | "stopped"; summary: string }, now: Date): Promise<Handoff | null> {
  const found = await store.byRun(runId);
  if (!found || found.status !== "running") return null;
  const at = now.toISOString(), line = cleanText(end.summary, HANDOFF_LIMITS.result);
  const status: HandoffStatus = end.status === "done" ? "done" : end.status === "stopped" ? "cancelled" : "failed";
  return store.save({ ...found, status, log: [...found.log, `${at} ${status === "done" ? "끝남" : status === "cancelled" ? "멈춤" : "못 끝냄"}`].slice(-HANDOFF_LIMITS.logLines), result: line || (status === "done" ? "끝났어요" : "끝내지 못했어요"), acknowledged: false, updatedAt: at });
}
