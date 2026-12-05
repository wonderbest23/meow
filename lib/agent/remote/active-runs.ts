import { agentAccess } from "./access";
import { runnerConfig } from "./config";
import type { AgentDeps, AgentIdentity, AgentResult } from "./service";
import { AGENT_KEY_HEADER, ownerAlias } from "./token";

/*
 * 진행 중 작업 목록 — 화면을 열면 이 목록과 맞춰, 목록에 없는 작업 알림(놓친 끝 소식으로 남은 유령)은 닫는다(참고 앱 GET api/task-progress/displays · q10.java:110–170, 명세 04 규칙 12).
 * 작업 서버 GET /runs(머리글 x-agent-owner = 가명). 서버 작업과 같은 문(./access.ts — 운영자, 또는 스위치 AGENT_OPEN_TO_ALL="1" 일 때 로그인 손님). 시험: scripts/notice-sync.test.ts
 */
export type ActiveRun = { id: string; status: "running" | "needs_human" };
const RUN_ID = /^[A-Za-z0-9_-]{1,80}$/;
const fail = (status: number, code: string, message: string): AgentResult<never> => ({ status, body: { error: { code, message } } });

export function cleanActiveRuns(raw: unknown): ActiveRun[] {
  const runs = raw && typeof raw === "object" && Array.isArray((raw as { runs?: unknown }).runs) ? (raw as { runs: unknown[] }).runs : [];
  return runs.slice(0, 50).flatMap((item) => {
    const run = item as { id?: unknown; status?: unknown };
    return typeof run.id === "string" && RUN_ID.test(run.id) && (run.status === "running" || run.status === "needs_human") ? [{ id: run.id, status: run.status }] : [];
  });
}

export async function activeRuns(identity: AgentIdentity | null, deps: Pick<AgentDeps, "env" | "isOperator">, fetcher: typeof fetch = fetch): Promise<AgentResult<{ runs: ActiveRun[] }>> {
  const config = runnerConfig(deps.env ?? process.env);
  if (!identity) return fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
  if (!config || !agentAccess(identity.email, deps)) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  try {
    const owner = await ownerAlias(config.key, identity.userId);
    const res = await fetcher(`${config.url}/runs`, { headers: { [AGENT_KEY_HEADER]: config.key, "x-agent-owner": owner, accept: "application/json" }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5000) });
    if (res.status !== 200) return fail(502, "AGENT_UNAVAILABLE", "지금은 확인하지 못했어요.");
    return { status: 200, body: { runs: cleanActiveRuns(await res.json().catch(() => null)) } };
  } catch { return fail(502, "AGENT_UNAVAILABLE", "지금은 확인하지 못했어요."); }
}

/** 그 작업이 이 계정 것인가 — 작업 서버의 목록(진행 중)이나 작업 한 개 조회의 가명으로 */
export async function runOwnedBy(runId: string, identity: AgentIdentity, env: Record<string, string | undefined> = process.env, fetcher: typeof fetch = fetch): Promise<boolean> {
  const config = runnerConfig(env);
  if (!config || !RUN_ID.test(runId)) return false;
  try {
    const owner = await ownerAlias(config.key, identity.userId);
    const res = await fetcher(`${config.url}/runs/${encodeURIComponent(runId)}`, { headers: { [AGENT_KEY_HEADER]: config.key, accept: "application/json" }, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(5000) });
    if (res.status !== 200) return false;
    const json = await res.json().catch(() => null) as { owner?: unknown } | null;
    return json?.owner === owner;
  } catch { return false; }
}
