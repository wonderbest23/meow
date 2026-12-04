import { connectionStartable, findConnection } from "../connections";
import { findRecipe } from "../recipes";
import type { RunState } from "../run/types";
import { cleanTyped, TYPED_MAX } from "../typed";
import type { AgentRecipe, AgentVault, VaultKey } from "../types";
import { autoVault, koreaToday, VAULT_INPUT, withTyped } from "../vault";
import { dailyRunLimit, runnerConfig, type RunnerConfig } from "./config";
import { AGENT_KEY_HEADER, ownerAlias, signLiveToken } from "./token";

/*
 * 서버 가상 브라우저 작업의 문지기 — /api/agent/* 가 부르는 한 곳. next 전용 기능을 쓰지 않아 시험이 가짜 작업 서버(fetch 대역)로 전부 돈다.
 * 규칙(scripts/agent-api.test.ts):
 *   문 걸기   설정(주소 · 열쇠) 없음 → 503 · 로그인 안 함 → 401 · 운영자 계정 아님 → 403 · 열리지 않은 일 → 400 · 남의 사업 → 404 · 하루 상한 → 429
 *   작업 서버의 거절   429 busy → '다른 작업이 돌고 있어요' · 429 daily_limit → '오늘은 더 시작할 수 없어요' · 409 owner_active → 그 작업에 다시 붙는다
 *   작업 서버로 가는 것   머리글 x-agent-key 와 { owner, planId, recipeId, vault, viewport } 뿐. owner 는 가명, vault 는 '내 사업 정보' 칸만
 *   연결하기             { kind: "connect", connectionId } 로 시작한다 — 열려 있고 로그인 상태를 받는 서비스만(lib/agent/connections.ts). 문 걸기 · 하루 상한은 같다.
 *                        작업 서버로 가는 것은 { owner, kind, connectionId, viewport } 뿐(사업 정보는 가지 않는다)
 *   손님에게 가는 것     작업 번호 · 화면 주소 · 5분 입장권(그 작업 · 그 손님) · 작업 상태. 열쇠와 작업 서버 주소(https)는 가지 않는다
 *   남의 작업           작업 서버가 돌려준 owner 가 이 손님의 가명과 다르면 없는 작업(404)과 똑같이 답한다
 */
export type AgentIdentity = { userId: string; email: string | null; ownerHash: string };
export type AgentPlan = { id: string; title: string; answers: Record<string, Record<string, unknown>> };
export type AgentDeps = {
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  isOperator(email: string | null): boolean;
  loadPlan(ownerHash: string, planId: string): Promise<AgentPlan | null>;
  /** 오늘 시작 횟수를 하나 올리고, 상한 안이면 true */
  countDailyStart(userId: string, limit: number): Promise<boolean>;
  /** 지금 시각 — 개업일 짐작(신청하는 날, 한국 시간)에 쓴다. 없으면 서버 시계 */
  now?: () => Date;
};
export type AgentError = { error: { code: string; message: string } };
export type AgentResult<T> = { status: number; body: T | AgentError };
export type LiveTicket = { url: string; token: string };
/** 손님에게 보여 주는 작업 상태 — RunState 에서 아는 칸만 고른다(작업 서버가 다른 것을 실어 보내도 넘기지 않는다) */
export type PublicRunState = RunState;

const RUN_ID = /^[A-Za-z0-9_-]{1,80}$/;
const PLAN_ID = /^[^\s\u0000-\u001f]{1,120}$/;
const TIMEOUT_MS = 10_000;
const fail = (status: number, code: string, message: string): AgentResult<never> => ({ status, body: { error: { code, message } } });
const NOT_READY = () => fail(503, "AGENT_NOT_READY", "아직 준비 중이에요.");
const LOGIN = () => fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
const NOT_OPEN = () => fail(403, "AGENT_NOT_OPEN", "아직 준비 중이에요.");
const NOT_FOUND = () => fail(404, "AGENT_RUN_NOT_FOUND", "작업을 찾지 못했어요.");
const RUNNER_DOWN = () => fail(502, "AGENT_RUNNER_UNAVAILABLE", "지금은 시작하지 못했어요. 잠시 후 다시 눌러 주세요.");

/** 서버에서 대신 진행할 수 있는 일인가 — 열린(ready) 일이면서 화면을 띄우는 방식(screen)일 때만 */
export const remoteRecipe = (recipeId: unknown): AgentRecipe | null => {
  const recipe = typeof recipeId === "string" ? findRecipe(recipeId) : undefined;
  return recipe && recipe.status === "ready" && recipe.mode === "screen" ? recipe : null;
};

/** 문 앞 세 가지 — 설정 · 로그인 · 운영자. 통과하면 설정과 가명 */
async function gate(identity: AgentIdentity | null, deps: AgentDeps): Promise<{ config: RunnerConfig; owner: string } | AgentResult<never>> {
  const config = runnerConfig(deps.env);
  if (!config) return NOT_READY();
  if (!identity) return LOGIN();
  if (!deps.isOperator(identity.email)) return NOT_OPEN();
  return { config, owner: await ownerAlias(config.key, identity.userId) };
}
const blocked = (value: unknown): value is AgentResult<never> => typeof value === "object" && value !== null && "status" in value;

/**
 * 화면이 단추를 보일지 묻는다 — 켜져 있고 운영자 계정일 때만 remote 가 true.
 * why 는 단추가 왜 안 보이는지 알아보는 진단용이다(off: 주소 · 열쇠 없음 · login: 로그인 안 함 · not_operator: 운영자 계정 아님). 이메일 같은 개인정보는 싣지 않는다.
 */
export type AgentRemoteWhy = "ok" | "off" | "login" | "not_operator";
export function agentRemoteStatus(identity: AgentIdentity | null, deps: Pick<AgentDeps, "env" | "isOperator">): { remote: boolean; why: AgentRemoteWhy } {
  const why: AgentRemoteWhy = !runnerConfig(deps.env) ? "off" : !identity ? "login" : !deps.isOperator(identity.email) ? "not_operator" : "ok";
  return { remote: why === "ok", why };
}
export const agentRemoteAvailable = (identity: AgentIdentity | null, deps: Pick<AgentDeps, "env" | "isOperator">): boolean => agentRemoteStatus(identity, deps).remote;

/**
 * 작업 서버로 보낼 사업 정보 — '내 사업 정보' 칸만, 글만, 길이 제한.
 * 준비 화면과 같은 값이 간다: 계획 · 대화에서 알아서 채운 값(autoVault — 짐작 포함) 위에 손님이 고친 값(정해진 칸 · 모양만 통과).
 */
export function runnerVault(plan: AgentPlan, typed: unknown, now: Date = new Date()): AgentVault {
  const merged = withTyped(autoVault(plan, koreaToday(now)), cleanTyped(typed)).vault as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const key of Object.keys(VAULT_INPUT) as VaultKey[]) {
    const value = merged[key];
    if (typeof value === "string" && value.trim()) out[key] = value.trim().slice(0, TYPED_MAX);
  }
  return out as AgentVault;
}

/** 손님 화면 크기 — 휴대폰 범위 안으로만 */
export function runnerViewport(raw: unknown): { width: number; height: number } {
  const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const clamp = (input: unknown, min: number, max: number, fallback: number) => (typeof input === "number" && Number.isFinite(input) ? Math.round(Math.min(Math.max(input, min), max)) : fallback);
  return { width: clamp(value.width, 320, 480, 412), height: clamp(value.height, 480, 900, 640) };
}

async function callRunner(config: RunnerConfig, deps: AgentDeps, path: string, init: { method: "GET" | "POST"; body?: unknown }): Promise<{ status: number; json: Record<string, unknown> } | null> {
  try {
    const res = await (deps.fetch ?? fetch)(`${config.url}${path}`, {
      method: init.method,
      headers: { [AGENT_KEY_HEADER]: config.key, accept: "application/json", ...(init.body === undefined ? {} : { "content-type": "application/json" }) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      // 넘겨 보내기(redirect)를 오류로 받는 옵션은 Cloudflare Workers 가 받지 않는다(호출 전에 오류) — "manual" 로 받고 3xx 를 실패로 본다
      cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400) return null;
    const parsed: unknown = await res.json().catch(() => ({}));
    return { status: res.status, json: parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {} };
  } catch { return null; }
}

function publicState(json: Record<string, unknown>, runId: string): PublicRunState {
  const state = json as Partial<RunState>;
  return {
    id: runId, recipeId: String(state.recipeId ?? ""), status: state.status ?? "failed",
    steps: Array.isArray(state.steps) ? state.steps.map((step) => ({ n: Number(step.n), at: Number(step.at), by: step.by, text: String(step.text ?? "") })) : [],
    handoff: state.handoff ? { reason: state.handoff.reason, message: String(state.handoff.message ?? ""), since: Number(state.handoff.since), offerSave: state.handoff.offerSave === true, ...(state.handoff.retry === true ? { retry: true } : {}) } : null,
    result: state.result ? { summary: String(state.result.summary ?? ""), ...(state.result.label ? { label: String(state.result.label) } : {}), ...(state.result.value ? { value: String(state.result.value) } : {}) } : null,
    ended: state.ended ? String(state.ended) : null, startedAt: Number(state.startedAt ?? 0), endedAt: state.endedAt == null ? null : Number(state.endedAt),
  };
}

const liveTicket = async (config: RunnerConfig, runId: string, owner: string): Promise<LiveTicket> =>
  ({ url: `${config.liveBase}/runs/${encodeURIComponent(runId)}/live`, token: await signLiveToken(config.key, { runId, owner }) });

/** 이 손님의 작업인지 작업 서버에 물어 확인한다 — 아니면(없음 · 남의 것 · 작업 서버 오류) 그 까닭에 맞는 답 */
async function ownRun(runId: unknown, identity: AgentIdentity | null, deps: AgentDeps): Promise<{ config: RunnerConfig; owner: string; runId: string; json: Record<string, unknown> } | AgentResult<never>> {
  const pass = await gate(identity, deps);
  if (blocked(pass)) return pass;
  if (typeof runId !== "string" || !RUN_ID.test(runId)) return NOT_FOUND();
  const res = await callRunner(pass.config, deps, `/runs/${encodeURIComponent(runId)}`, { method: "GET" });
  if (!res || res.status >= 500) return RUNNER_DOWN();
  if (res.status !== 200 || typeof res.json.owner !== "string" || res.json.owner !== pass.owner) return NOT_FOUND();
  return { ...pass, runId, json: res.json };
}

export async function startAgentRun(identity: AgentIdentity | null, body: unknown, deps: AgentDeps): Promise<AgentResult<{ runId: string; live: LiveTicket }>> {
  const pass = await gate(identity, deps);
  if (blocked(pass)) return pass;
  const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const DAILY = () => fail(429, "AGENT_DAILY_LIMIT", "오늘은 더 시작할 수 없어요. 내일 다시 눌러 주세요.");
  let send: Record<string, unknown>;
  if (input.kind === "connect") {
    // 앱 · 서비스 연결 — 사업을 고르지 않는다(계정에 붙는다). 사업 정보는 보내지 않는다
    const connection = findConnection(input.connectionId);
    if (!connection || !connectionStartable(connection)) return fail(400, "AGENT_CONNECTION_CLOSED", "이 서비스는 아직 연결할 수 없어요.");
    if (!(await deps.countDailyStart(identity!.userId, dailyRunLimit(deps.env)))) return DAILY();
    send = { owner: pass.owner, kind: "connect", connectionId: connection.id, viewport: runnerViewport(input.viewport) };
  } else {
    const recipe = remoteRecipe(input.recipeId);
    if (!recipe) return fail(400, "AGENT_RECIPE_CLOSED", "이 일은 아직 서버에서 진행할 수 없어요.");
    if (typeof input.planId !== "string" || !PLAN_ID.test(input.planId)) return fail(404, "AGENT_PLAN_NOT_FOUND", "사업을 찾지 못했어요.");
    const plan = await deps.loadPlan(identity!.ownerHash, input.planId);
    if (!plan) return fail(404, "AGENT_PLAN_NOT_FOUND", "사업을 찾지 못했어요.");
    if (!(await deps.countDailyStart(identity!.userId, dailyRunLimit(deps.env)))) return DAILY();
    send = { owner: pass.owner, planId: plan.id, recipeId: recipe.id, vault: runnerVault(plan, input.typed, deps.now?.()), viewport: runnerViewport(input.viewport) };
  }
  const res = await callRunner(pass.config, deps, "/runs", { method: "POST", body: send });
  // 작업 서버가 스스로 거절했을 때 — 까닭(reason)에 맞는 말로. 모르는 429 는 하루 상한으로 본다
  if (res?.status === 429) return res.json.reason === "busy" ? fail(429, "AGENT_BUSY", "지금 다른 작업이 돌고 있어요. 잠시 뒤 다시 눌러 주세요.") : DAILY();
  // 작업 서버의 금고가 꺼져 있다 — 로그인 상태를 맡아 둘 곳이 없어 연결을 시작하지 않는다
  if (res?.status === 503 && res.json.error === "vault_off") return NOT_READY();
  // 이 손님의 작업이 이미 돌고 있다 — 새로 만들지 않고 그 작업에 다시 붙는다(입장권은 이 손님 · 그 작업 것)
  const active = res?.status === 409 && res.json.reason === "owner_active";
  const runId = res?.status === 200 || res?.status === 201 || active ? res.json.runId : null;
  if (typeof runId !== "string" || !RUN_ID.test(runId)) return RUNNER_DOWN();
  return { status: 200, body: { runId, live: await liveTicket(pass.config, runId, pass.owner) } };
}

export async function readAgentRun(identity: AgentIdentity | null, runId: unknown, deps: AgentDeps): Promise<AgentResult<{ run: PublicRunState }>> {
  const own = await ownRun(runId, identity, deps);
  if (blocked(own)) return own;
  return { status: 200, body: { run: publicState(own.json, own.runId) } };
}

/** 새 입장권 — 끊기거나 만료됐을 때. 그 작업이 이 손님 것일 때만 */
export async function renewAgentTicket(identity: AgentIdentity | null, runId: unknown, deps: AgentDeps): Promise<AgentResult<{ live: LiveTicket }>> {
  const own = await ownRun(runId, identity, deps);
  if (blocked(own)) return own;
  return { status: 200, body: { live: await liveTicket(own.config, own.runId, own.owner) } };
}

export async function stopAgentRun(identity: AgentIdentity | null, runId: unknown, deps: AgentDeps): Promise<AgentResult<{ ok: true }>> {
  const own = await ownRun(runId, identity, deps);
  if (blocked(own)) return own;
  const res = await callRunner(own.config, deps, `/runs/${encodeURIComponent(own.runId)}/stop`, { method: "POST", body: {} });
  if (!res || res.status >= 400) return RUNNER_DOWN();
  return { status: 200, body: { ok: true } };
}
