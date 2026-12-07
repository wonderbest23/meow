import { AGENT_RUNNER_KEY_ENV, runnerConfig } from "./remote/config";
import type { AgentDeps, AgentIdentity, AgentResult } from "./remote/service";
import { ownerAlias, runnerKeyMatches, usableRunnerKey } from "./remote/token";
import { VAULT_LOG_NOTE, cleanVaultLog, displayDays, displayGroups, logPage, mergeGets, summarizeWeek, vaultLogEnabled, type VaultLogGroup, type VaultLogSummary } from "./vault-log";
import type { VaultLogStore } from "./vault-log-store";
import { agentAccess } from "./remote/access";

/*
 * 금고 사용 기록의 두 길(시험: scripts/agent-vault-log.test.ts)
 *   vaultLogApi       서버끼리 — 작업 서버가 금고 값을 쓰기 '전에' 한 줄을 넣는다(PUT /api/agent/vault/log, 머리글 x-agent-key).
 *                     넣었으면 200, 못 넣었으면 503 · 502 — 작업 서버는 200 이 아니면 금고를 쓰지 않는다
 *   readVaultActivity 손님 — 로그인한 본인의 기록(가명으로 좁힘)을 7일 요약 + 날짜별 묶음으로(GET /api/agent/access-log?before=) — 한 쪽 50 사건
 * 스위치 AGENT_VAULT_LOG_ENABLED="1" 일 때만(기본 꺼짐). 손님 길은 운영자 문(agentAccess "operator" — 모두에게 열기 OPEN_ALL_TO_SIGNED_IN 이면 로그인한 모든 계정).
 * 화면(내 설정 줄 · /plan/my/activity)과 자료 길은 같은 문 하나(vaultActivityDoor)로 연다 — 화면만 열리고 길이 404 면 손님은 늘 '아직 기록이 없어요'를 본다(2026-12-07 점검 C-19).
 * 응답 · 오류 글에 줄 내용을 싣지 않는다.
 */
export const VAULT_LOG_BODY_MAX_BYTES = 4 * 1024;
export type VaultLogApiDeps = { env?: Record<string, string | undefined>; store: VaultLogStore | null; now?: () => Date };
export type VaultLogApiRequest = { method: string; key: string | null; body?: unknown };

const reply = (status: number, body: Record<string, unknown>) => ({ status, body });

export async function vaultLogApi(request: VaultLogApiRequest, deps: VaultLogApiDeps): Promise<{ status: number; body: Record<string, unknown> }> {
  const env = deps.env ?? process.env;
  const key = env[AGENT_RUNNER_KEY_ENV]?.trim();
  if (!vaultLogEnabled(env) || !usableRunnerKey(key)) return reply(503, { error: "not_ready" });
  if (!runnerKeyMatches(key, request.key)) return reply(401, { error: "unauthorized" });
  if (!deps.store) return reply(503, { error: "not_ready" });
  if (request.method !== "PUT") return reply(405, { error: "method_not_allowed" });
  const body = request.body && typeof request.body === "object" && !Array.isArray(request.body) ? request.body as Record<string, unknown> : {};
  const entry = cleanVaultLog(body.entry, deps.now?.() ?? new Date());
  if (typeof entry === "string") return reply(400, { error: entry });
  try { await deps.store.append(entry); return reply(200, { ok: true }); }
  catch { return reply(502, { error: "store_unavailable" }); }
}

export type VaultActivity = { summary: VaultLogSummary; days: Array<{ day: string; offset: 0 | 1 | 2; groups: VaultLogGroup[] }>; hasMore: boolean; next: number | null; note: string };
export type VaultActivityDeps = Pick<AgentDeps, "env" | "isOperator"> & { store: VaultLogStore | null; now?: () => Date };
const YEAR_MS = 365 * 86_400_000;
const READ_MAX = 5000;
const fail = (status: number, code: string, message: string): AgentResult<never> => ({ status, body: { error: { code, message } } });

/**
 * 금고 사용 기록 문 하나 — 볼 수 있는 계정(sees: 화면은 gate.sees, 길은 agentAccess "operator" — 같은 판단) + 스위치 + 작업 서버 설정 + 저장소.
 * 화면과 자료 길이 이 함수 하나로 열고 닫는다(규칙 시험 scripts/site-check-doors.test.ts — 화면이 열린 계정에는 자료 길도 열려 있다)
 */
export function vaultActivityDoor(sees: boolean, storeReady: boolean, env: Record<string, string | undefined> = process.env): boolean {
  return sees && vaultLogEnabled(env) && runnerConfig(env) !== null && storeReady;
}

export async function readVaultActivity(identity: AgentIdentity | null, before: unknown, deps: VaultActivityDeps): Promise<AgentResult<VaultActivity>> {
  const env = deps.env ?? process.env;
  const config = runnerConfig(env);
  const open = (sees: boolean) => vaultActivityDoor(sees, Boolean(deps.store), env);
  if (!open(true) || !config || !deps.store) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  if (!identity) return fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
  // 본인 것만 — 아래 owner 는 로그인한 이 계정의 가명이다(남의 기록은 읽지 않는다)
  if (!open(agentAccess(identity.email, deps, "operator"))) return fail(404, "NOT_FOUND", "찾을 수 없어요.");
  const now = deps.now?.() ?? new Date();
  try {
    const owner = await ownerAlias(config.key, identity.userId);
    const items = mergeGets(await deps.store.list(owner, new Date(now.getTime() - YEAR_MS).toISOString(), READ_MAX));
    // 다음 쪽 표시 — 앞 쪽 마지막 사건의 시각(ms). 모양이 틀리면 첫 쪽
    const cursor = typeof before === "string" && /^\d{1,15}$/.test(before) && Number(before) >= 1 ? Number(before) : null;
    const { page, hasMore, next } = logPage(items, cursor);
    return { status: 200, body: { summary: summarizeWeek(items, now), days: displayDays(displayGroups(page, now)), hasMore, next, note: VAULT_LOG_NOTE } };
  } catch { return fail(502, "AGENT_VAULT_LOG_UNAVAILABLE", "지금은 기록을 읽지 못했어요. 잠시 후 다시 해 주세요."); }
}

/**
 * 끊음 한 줄 — 손님이 연결(로그인 상태 · 본인확인 정보)을 지웠을 때 이 서버가 적는다(R24).
 * 지우기는 손님을 지키는 일이라 기록 실패로 막지 않는다 — 지운 뒤에 적고, 못 적어도 던지지 않는다(false)
 */
export async function noteDisconnect(store: VaultLogStore | null | undefined, env: Record<string, string | undefined> | undefined, owner: string, host: string, now: Date): Promise<boolean> {
  if (!store || !vaultLogEnabled(env ?? process.env)) return false;
  const entry = cleanVaultLog({ owner, event: "connection_removed", host, context: "disconnect" }, now);
  if (typeof entry === "string") return false;
  try { await store.append(entry); return true; } catch { return false; }
}

/** 탈퇴 — 이 계정의 금고 사용 기록을 지운다(열쇠가 없으면 기록도 없다). 지운 줄 수 */
export async function forgetVaultLogFor(userId: string, store: VaultLogStore, env: Record<string, string | undefined> = process.env): Promise<number> {
  const key = env[AGENT_RUNNER_KEY_ENV]?.trim();
  if (!usableRunnerKey(key)) return 0;
  return store.forget(await ownerAlias(key, userId));
}
