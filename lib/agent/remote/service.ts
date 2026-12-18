import { connectionStartable, findConnection } from "../connections";
import { cleanIdentity, IDENTITY_SITE, type IdentityPart } from "../identity";
import { findRecipe } from "../recipes";
import { ACTIVITY_LABELS } from "../run/activity";
import { deviceBrowserEnabled } from "../device/protocol";
import { STATUS_LINES, STATUS_WORDS } from "../status-words";
import { checkUrl } from "../run/net-guard";
import { cleanAnswer, cleanRequest, requestFromHandoff, type AgentRequest, type RequestAnswer } from "../run/requests";
import { requestCardEnabled } from "../run/request-card";
import type { RunActivity, RunState } from "../run/types";
import { cleanTyped, TYPED_MAX } from "../typed";
import type { AgentRecipe, AgentVault, VaultKey } from "../types";
import { autoVault, koreaToday, VAULT_INPUT, withTyped } from "../vault";
import { liveVaultRows } from "../vault-api";
import type { SealedStore } from "../vault-sealed/store";
import { noteDisconnect } from "../vault-log-api";
import type { VaultLogStore } from "../vault-log-store";
import { normalizeAutonomy, type AutonomyLevel } from "../../prefs/autonomy";
import type { ConnectionPermissionTable } from "../connection-settings";
import { cleanCompare } from "../../talk/compare";
import { staffLearnEnabled } from "../../staff-learn/config";
import { agentAccess, type AgentScope } from "./access";
import { runnerConfig, type RunnerConfig } from "./config";
import { accountLimit } from "../../account-limits";
import { AGENT_KEY_HEADER, ownerAlias, signLiveToken } from "./token";
import { agentQueueEnabled, cleanEstablishment, DEFAULT_POLL_AFTER_S, withStartingRetry, type Establishment } from "./session-ready";

/*
 * 서버 가상 브라우저 작업의 문지기 — /api/agent/* 가 부르는 한 곳. next 전용 기능을 쓰지 않아 시험이 가짜 작업 서버(fetch 대역)로 전부 돈다.
 * 규칙(scripts/agent-api.test.ts):
 *   문 걸기   설정(주소 · 열쇠) 없음 → 503 · 로그인 안 함 → 401 · 쓸 수 없는 계정 → 403 · 열리지 않은 일 → 400 · 남의 사업 → 404 · 하루 상한 → 429
 *            쓸 수 있는 계정은 ./access.ts 한 곳에서 판단한다 — 운영자, 또는 스위치 AGENT_OPEN_TO_ALL="1" 일 때 로그인 손님(서버 브라우저 대행만).
 *            연결하기 · 본인확인 정보 · 금고형 로그인 · 기기 브라우저 · 답할 때 로그인 저장은 스위치와 상관없이 운영자만(scope "operator")
 *   작업 서버의 거절   429 busy → '다른 작업이 돌고 있어요' · 429 daily_limit → '오늘은 더 시작할 수 없어요' · 409 owner_active → 그 작업에 다시 붙는다
 *   작업 서버로 가는 것   머리글 x-agent-key 와 { owner, planId, recipeId, vault, viewport, autonomy, allowSave } 뿐. allowSave = 운영자인가(손님 false → 작업 서버가 금고 없이 돌린다 · 답에 saveOff:true 가 없으면 멈추고 503). owner 는 가명, vault 는 '내 사업 정보' 칸만
 *   자유 과제           { goal, startUrl?, recipeId?(참고 메모), planId? } 로 시작한다 — 작업 설명서가 없어도 된다. 시작 주소는 https 공개 주소만(lib/agent/run/net-guard.ts — 여기서도, 작업 서버에서도 본다).
 *                        작업 서버로 가는 것은 { owner, planId?, goal, startUrl?, recipeId?, vault, viewport }. 문 걸기 · 하루 상한은 같다
 *   단계(autonomy)       손님이 고른 '어디까지 알아서 할까요'를 POST /runs 에 { autonomy } 로 싣는다(작업 · 자유 과제 모두, 연결하기는 빼고).
 *                        서버가 읽는다(deps.readAutonomy — 운영 표 account_prefs, 표가 없으면 계정에 묶인 쿠키). 시작 몸통(손님 기기 · 대화 도구)에 실린 autonomy 는 쓰지 않는다 — AI 가 도구 입력으로 단계를 올리지 못한다.
 *                        읽은 값도 세 값 가운데 하나일 때만, 아니면(없음 · 이상함 · 읽기 실패) 기본 ask_irreversible
 *   승인 요청의 답       answerAgentRun — 그 손님의 작업일 때만, 대기 중인 그 카드에만 먹는다(작업 서버가 확인). 대화에서 말로 답했을 때 대화 엔진이 부른다(lib/talk/tools.ts answer_request)
 *   보여 주며 가르치기    { kind: "learn", startUrl } 로 시작한다 — 스위치 STAFF_LEARN_ENABLED="1" 일 때만(lib/staff-learn/config.ts). 시작 주소 규칙 · 문 걸기 · 하루 상한은 자유 과제와 같다.
 *                        작업 서버로 가는 것은 { owner, kind, startUrl, viewport } 뿐(사업 정보 · 단계 · 금고는 가지 않는다). 기기 안 브라우저로는 열지 않는다.
 *                        끝난 뒤 기록은 takeLearnRecording 이 한 번만 받아 온다(작업 서버 POST /runs/:id/recording — 그 손님의 가명일 때만)
 *   연결하기             { kind: "connect", connectionId } 로 시작한다 — 열려 있고 로그인 상태를 받는 서비스만(lib/agent/connections.ts). 문 걸기 · 하루 상한은 같다.
 *                        작업 서버로 가는 것은 { owner, kind, connectionId, viewport } 뿐(사업 정보는 가지 않는다)
 *   알림 표             noticeHandle 이 있으면 { notify } 한 칸이 더 간다 — 계정 번호를 이 서버만 여는 열쇠로 봉인한 글(작업 서버는 열지 못한다). 상태가 바뀌면 작업 서버가 그대로 돌려준다(lib/agent/remote/events.ts)
 *   손님에게 가는 것     작업 번호 · 화면 주소 · 5분 입장권(그 작업 · 그 손님) · 작업 상태. 열쇠와 작업 서버 주소(https)는 가지 않는다
 *   남의 작업           작업 서버가 돌려준 owner 가 이 손님의 가명과 다르면 없는 작업(404)과 똑같이 답한다
 *   본인확인 정보       손님이 전용 입력 카드에 넣은 이름 · 생년월일 · 휴대폰 번호(lib/agent/identity.ts). 이 서버는 모양만 확인하고 작업 서버의 POST /identity 로 넘긴다
 *                        (금고를 잠그는 열쇠는 작업 서버에만 있다). 이 서버의 DB · 로그 · 응답 · 대화 AI 어디에도 값을 두지 않는다 — 손님에게 돌려주는 것은 '받았다(saved)'뿐.
 *                        받았는지는 금고의 겉모습(암호문 줄이 있는가)으로만 안다. 지우기는 그 줄을 실제로 지운다. 문 걸기는 작업 시작과 같다
 */
export type AgentIdentity = { userId: string; email: string | null; ownerHash: string };
export type AgentPlan = { id: string; title: string; answers: Record<string, Record<string, unknown>> };
export type AgentDeps = {
  env?: Record<string, string | undefined>;
  /** 준비 중 자동 재시도의 기다림(시험에서 바꾼다) — 없으면 진짜 시간 */
  sleep?: (ms: number) => Promise<void>;
  fetch?: typeof fetch;
  isOperator(email: string | null): boolean;
  loadPlan(ownerHash: string, planId: string): Promise<AgentPlan | null>;
  /** 오늘 시작 횟수를 하나 올리고, 상한 안이면 true */
  countDailyStart(userId: string, limit: number): Promise<boolean>;
  /** 센 시작 하나를 돌려준다 — 작업 서버가 시작하지 않은 일(예전 작업 서버 · 거절 · 연결 안 됨 · 줄 섬)은 하루 횟수에 세지 않는다. 없으면 돌려주지 않는다 */
  refundDailyStart?(userId: string): Promise<void>;
  /** 지금 시각 — 개업일 짐작(신청하는 날, 한국 시간)에 쓴다. 없으면 서버 시계 */
  now?: () => Date;
  /** 손님이 고른 단계(계정에 묶인 쿠키) — 없거나 이상한 값 · 오류면 기본 단계로 간다 */
  readAutonomy?(ownerHash: string): Promise<AutonomyLevel | string | null>;
  /** 연결별 권한 표 — 스위치(AGENT_CONNECTION_SETTINGS_ENABLED) + 운영자일 때만 표, 아니면 null(POST /runs 에 싣지 않는다 — 작업 서버는 예전 그대로) */
  readConnectionModes?(identity: AgentIdentity): Promise<ConnectionPermissionTable | null>;
  /** 금고 저장소(암호문만) — 본인확인 정보를 받았는지 보고 · 지우는 데 쓴다. 없으면 '받지 않음' */
  vaultStore?: () => SealedStore | null;
  /** 금고 사용 기록(끊음 한 줄 — lib/agent/vault-log-api.ts noteDisconnect). 없으면 적지 않는다 */
  vaultLog?: () => VaultLogStore | null;
  /** 알림 받을 손님을 다시 찾는 봉인된 표(lib/notify-work/handle.ts) — 작업 서버는 열지 못하고 상태가 바뀔 때 그대로 돌려준다. 없으면 알림 없이 돈다 */
  noticeHandle?: (userId: string, owner: string) => Promise<string | null>;
  /** 사업(대화)별 알림 끄기 — 끈 사업이면 true(봉인 표를 싣지 않아 작업 서버가 알릴 길이 없다). 없으면 언제나 켜짐 */
  roomMuted?: (ownerHash: string, planId: string | null) => Promise<boolean>;
  /** 이 손님의 금고 보관처 — "phone"(휴대폰 금고 열쇠를 등록한 손님)이면 작업 서버에 알려 서버 열쇠로 새 항목을 만들지 않게 한다(lib/agent/vault-phone) */
  vaultCustody?: (userId: string) => Promise<"phone" | "server">;
  /** 작업을 시작(또는 이미 돌던 작업에 다시 붙음)했을 때 — AI 동의 기록에 작업 번호를 남겨 철회하면 멈춘다(lib/consent/ai-consent-service.ts) */
  onRunStarted?: (identity: AgentIdentity, runId: string) => Promise<void>;
};
export type AgentError = { error: { code: string; message: string } };
export type AgentResult<T> = { status: number; body: T | AgentError };
export type LiveTicket = { url: string; token: string };
/** 손님에게 보여 주는 작업 상태 — RunState 에서 아는 칸만 고른다(작업 서버가 다른 것을 실어 보내도 넘기지 않는다) */
export type PublicRunState = RunState;

const RUN_ID = /^[A-Za-z0-9_-]{1,80}$/;
const PLAN_ID = /^[^\s\u0000-\u001f]{1,120}$/;
const TIMEOUT_MS = 10_000;
/** 조건을 바꿔 다시 시작할 때 거둔 일의 자리가 비기를 기다리는 횟수 · 간격 — 브라우저를 닫는 데 걸리는 시간(보통 1초 안) 넉넉히, 대화 한 차례 안에서(최대 약 4초) */
const REPLACE_WAITS = 8, REPLACE_WAIT_MS = 500;
const fail = (status: number, code: string, message: string): AgentResult<never> => ({ status, body: { error: { code, message } } });
const NOT_READY = () => fail(503, "AGENT_NOT_READY", "아직 준비 중이에요.");
const LOGIN = () => fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
const NOT_OPEN = () => fail(403, "AGENT_NOT_OPEN", "아직 준비 중이에요.");
const NOT_FOUND = () => fail(404, "AGENT_RUN_NOT_FOUND", "작업을 찾지 못했어요.");
const RUNNER_DOWN = () => fail(502, "AGENT_RUNNER_UNAVAILABLE", "지금은 시작하지 못했어요. 잠시 후 다시 눌러 주세요.");
/**
 * 작업 서버가 새 판으로 바뀌는 중 — 몇 분(내려가기 한도 안) 뒤면 다시 받는다. 다시 해 볼 수 있는 거절이라 502(503 은 화면이 '문이 닫힘'으로 보고 단추를 감춘다 — components/agent-remote.tsx)
 */
export const RUNNER_RESTARTING_MESSAGE = "작업 서버를 새로 올리는 중이에요. 몇 분 뒤 다시 말씀해 주세요.";
const RUNNER_RESTARTING = () => fail(502, "AGENT_RUNNER_RESTARTING", RUNNER_RESTARTING_MESSAGE);

/** 서버에서 대신 진행할 수 있는 일인가 — 열린(ready) 일이면서 화면을 띄우는 방식(screen)일 때만 */
export const remoteRecipe = (recipeId: unknown): AgentRecipe | null => {
  const recipe = typeof recipeId === "string" ? findRecipe(recipeId) : undefined;
  return recipe && recipe.status === "ready" && recipe.mode === "screen" ? recipe : null;
};

/** 문 앞 세 가지 — 설정 · 로그인 · 쓸 수 있는 계정(./access.ts — scope 기본 remote: 운영자 또는 스위치가 켜졌을 때 손님). 통과하면 설정과 가명 */
async function gate(identity: AgentIdentity | null, deps: AgentDeps, scope: AgentScope = "remote"): Promise<{ config: RunnerConfig; owner: string } | AgentResult<never>> {
  const config = runnerConfig(deps.env);
  if (!config) return NOT_READY();
  if (!identity) return LOGIN();
  if (!agentAccess(identity.email, deps, scope)) return NOT_OPEN();
  return { config, owner: await ownerAlias(config.key, identity.userId) };
}
const blocked = (value: unknown): value is AgentResult<never> => typeof value === "object" && value !== null && "status" in value;
const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** 줄 섰다 — 거절이 아니라 기다림. 화면은 establishment.pollAfterS 뒤에 GET /api/agent/session/establishment 로 다시 묻는다 */
const queued = (raw: unknown): AgentResult<never> => ({ status: 429, body: { error: { code: "AGENT_QUEUED", message: "앞 작업이 끝나면 바로 시작해요." }, establishment: cleanEstablishment(raw) ?? { state: "core_queued", pollAfterS: DEFAULT_POLL_AFTER_S } } as unknown as never });

/**
 * 세션 세우기 상태 — 화면이 줄 서 있는 동안 묻는다(스위치 AGENT_QUEUE_ENABLED · 운영자만). 작업 서버가 이 길을 모르면(예전 작업 서버 404) 준비됨으로 본다
 */
export async function agentEstablishment(identity: AgentIdentity | null, deps: AgentDeps): Promise<AgentResult<{ establishment: Establishment }>> {
  if (!agentQueueEnabled(deps.env)) return NOT_OPEN();
  const pass = await gate(identity, deps);
  if (blocked(pass)) return pass;
  const res = await withStartingRetry(() => callRunner(pass.config, deps, "/establishment", { method: "POST", body: { owner: pass.owner } }), { sleep: deps.sleep ?? realSleep });
  if (res?.status === 404) return { status: 200, body: { establishment: { state: "core_ready" } } };
  const establishment = res?.status === 200 ? cleanEstablishment(res.json) : null;
  return { status: 200, body: { establishment: establishment ?? { state: "failed", retryAfterS: DEFAULT_POLL_AFTER_S } } };
}

/**
 * 화면이 단추를 보일지 묻는다 — 켜져 있고 쓸 수 있는 계정(./access.ts — 운영자, 또는 스위치 AGENT_OPEN_TO_ALL="1" 일 때 로그인 손님)일 때만 remote 가 true.
 * scope "operator" 는 이번에 손님에게 열지 않는 일(연결하기)의 단추 — 스위치와 상관없이 운영자만.
 * why 는 단추가 왜 안 보이는지 알아보는 진단용이다(off: 주소 · 열쇠 없음 · login: 로그인 안 함 · not_operator: 쓸 수 없는 계정). 이메일 같은 개인정보는 싣지 않는다.
 */
export type AgentRemoteWhy = "ok" | "off" | "login" | "not_operator";
export function agentRemoteStatus(identity: AgentIdentity | null, deps: Pick<AgentDeps, "env" | "isOperator">, scope: AgentScope = "remote"): { remote: boolean; why: AgentRemoteWhy } {
  const why: AgentRemoteWhy = !runnerConfig(deps.env) ? "off" : !identity ? "login" : !agentAccess(identity.email, deps, scope) ? "not_operator" : "ok";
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

/**
 * 상태 한 줄 — 글은 실측 다섯 가지 표(lib/talk/status-words.ts)에 있는 것만 그대로 넘긴다. 모르는 state 는 지운다.
 * 표에 없는 글(옛 작업 서버의 '생각하는 중' · '페이지 읽는 중' …)은 state 로 고른다 — 도구 걸음 → '웹 둘러보는 중', 그 밖 → '생각 중…'.
 * 웹과 작업 서버의 배포 시점이 달라도 상태 줄이 사라지거나 옛 글이 보이지 않는다(scripts/status-words.test.ts)
 */
function cleanActivity(raw: unknown): RunActivity | null {
  const input = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
  const state = input ? (["thinking", "tool", "retrying"] as const).find((item) => item === input.state) : undefined;
  if (!state) return null;
  const label = typeof input!.label === "string" && STATUS_LINES.includes(input!.label) ? input!.label : state === "tool" ? STATUS_WORDS.browse : STATUS_WORDS.thinking;
  return { state, label };
}

/**
 * 금고(로그인 상태 저장 · 꺼내 쓰기)를 쓸 수 있는 계정 — 로그인 저장은 연결하기와 같은 일이라 운영자만(./access.ts scope "operator").
 * 맡긴 일의 canSave 와 기다림의 로그인 화면 확인(lib/wait/borrowed-gates.ts)이 이 한 함수를 쓴다.
 */
export const agentVaultAllowed = (email: string | null, deps: Pick<AgentDeps, "env" | "isOperator">): boolean => agentAccess(email, deps, "operator");

/** canSave: 끝난 뒤 '로그인 상태 저장' 제안을 보일 수 있나 — 로그인 저장은 연결하기와 같은 일이라 운영자만(./access.ts scope "operator") */
function publicState(json: Record<string, unknown>, runId: string, env?: Record<string, string | undefined>, canSave = true): PublicRunState {
  const state = json as Partial<RunState>;
  // 넓힌 카드 칸(추천 · 여러 개 · 제목 · 답한 뒤 말 · 표에 없는 kind) — 스위치 AGENT_REQUEST_CARD_ENABLED 일 때만(lib/agent/run/request-card.ts)
  const rich = requestCardEnabled(env);
  return {
    id: runId, recipeId: String(state.recipeId ?? ""), status: state.status ?? "failed",
    ...(typeof state.title === "string" ? { title: state.title.slice(0, 60) } : {}), ...(typeof state.goal === "string" ? { goal: state.goal.slice(0, 300) } : {}),
    ...(state.where === "device" ? { where: "device" as const } : {}),
    activity: cleanActivity(state.activity), request: cleanRequest(state.request, rich), requests: Array.isArray(state.requests) ? state.requests.map((item) => cleanRequest(item, rich)).filter((item): item is AgentRequest => item !== null).slice(-20) : [],
    steps: Array.isArray(state.steps) ? state.steps.map((step) => ({ n: Number(step.n), at: Number(step.at), by: step.by, text: String(step.text ?? "") })) : [],
    handoff: state.handoff ? { reason: state.handoff.reason, message: String(state.handoff.message ?? ""), since: Number(state.handoff.since), offerSave: canSave && state.handoff.offerSave === true, ...(state.handoff.retry === true ? { retry: true } : {}), ...(state.handoff.approve && typeof state.handoff.approve.app === "string" ? { approve: { app: state.handoff.approve.app.slice(0, 20) } } : {}) } : null,
    result: state.result ? { summary: String(state.result.summary ?? ""), ...(state.result.label ? { label: String(state.result.label) } : {}), ...(state.result.value ? { value: String(state.result.value) } : {}), ...(cleanCompare(state.result.compare) ? { compare: cleanCompare(state.result.compare) } : {}) } : null,
    ended: state.ended ? String(state.ended) : null, startedAt: Number(state.startedAt ?? 0), endedAt: state.endedAt == null ? null : Number(state.endedAt),
    ...cleanBlocked(state.blocked), ...cleanDetours(state.detours),
    // 준비된 게시물이 어디까지 갔는가 — 참 · 거짓 넷만(lib/agent/run/prepared-post.ts)
    ...(state.post && typeof state.post === "object" ? { post: { attached: state.post.attached === true, texted: state.post.texted === true, shared: state.post.shared === true, confirmed: state.post.confirmed === true, maybe: state.post.maybe === true } } : {}),
  };
}

/** 일부 페이지만 막혀 다른 페이지로 대신 본 사이트 — 사이트 이름(주소 끝)만, 셋까지 */
function cleanDetours(raw: unknown): { detours?: Array<{ site: string }> } {
  const list = Array.isArray(raw) ? raw.flatMap((item) => (item && typeof item === "object" && typeof (item as { site?: unknown }).site === "string" && /^[a-z0-9.-]{1,100}$/.test((item as { site: string }).site) ? [{ site: (item as { site: string }).site }] : [])).slice(0, 3) : [];
  return list.length ? { detours: list } : {};
}

/** 사이트가 서버 브라우저를 막아서 끝났다는 표시 — 사이트 이름(주소 끝) · 종류 둘만, 모양이 맞을 때만(대화가 다음 길을 고르는 데 쓴다 · lib/agent/site-routes.ts) */
function cleanBlocked(raw: unknown): { blocked?: NonNullable<RunState["blocked"]> } {
  const input = raw && typeof raw === "object" ? raw as Record<string, unknown> : null;
  if (!input || (input.kind !== "blocked" && input.kind !== "install" && input.kind !== "app_login") || typeof input.site !== "string" || !/^[a-z0-9.-]{1,100}$/.test(input.site)) return {};
  return { blocked: { site: input.site, kind: input.kind, signal: typeof input.signal === "string" ? input.signal.replace(/\s+/g, " ").slice(0, 40) : "" } };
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

/** 이 손님의 단계 — 서버가 읽은 값만, 세 값 가운데 하나일 때만. 아니면 기본(ask_irreversible) */
/** 작업 서버에 실을 연결별 권한 표 — 없으면 칸을 싣지 않는다. 시작 몸통에 실린 표는 쓰지 않는다(AI 가 도구 입력으로 권한을 바꾸지 못한다) */
export async function runnerPermissions(identity: AgentIdentity, deps: Pick<AgentDeps, "readConnectionModes">): Promise<{ permissions?: ConnectionPermissionTable }> {
  try { const table = await deps.readConnectionModes?.(identity); return table ? { permissions: table } : {}; } catch { return {}; }
}

export async function runnerAutonomy(identity: AgentIdentity, deps: Pick<AgentDeps, "readAutonomy">): Promise<AutonomyLevel> {
  try { return normalizeAutonomy(await deps.readAutonomy?.(identity.ownerHash)); } catch { return normalizeAutonomy(null); }
}

/**
 * 이 계정의 하루 시작 상한 — 손님은 AGENT_DAILY_RUN_LIMIT(기본 10) 그대로, 운영자는 AGENT_OPERATOR_DAILY_RUN_LIMIT(기본 60).
 * 장부(계정마다 한 줄)는 같고 숫자만 다르다. 운영자인지는 서버가 읽은 계정과 운영자 문(./access.ts scope "operator")으로만 정한다 — 요청에 실린 값은 보지 않는다.
 * 손님 상한이 0(모두 막기)이면 운영자도 막히고, 운영자가 손님보다 덜 받지는 않는다(규칙 시험 scripts/agent-operator-daily-limit.test.ts)
 * 숫자는 계정 한도 표(lib/account-limits.ts) 한 곳에서 — 내 설정 사용량 카드도 같은 표를 읽는다(scripts/account-limits.test.ts)
 */
function startLimit(identity: AgentIdentity, deps: Pick<AgentDeps, "env" | "isOperator">): number {
  return accountLimit("work-starts", agentAccess(identity.email, deps, "limit"), deps.env);
}

/**
 * 맡긴 일 하루 시작 장부에 한 번 센다(같은 장부 · 같은 상한) — 서버 브라우저를 바로 열지 않는 맡긴 일(기다렸다 깨어나 잇기 · lib/wait/server.ts)이
 * 만들 때 쓴다. 상한 안이면 true. 깨어나 실제로 시작하는 일은 startAgentRun 이 따로 센다
 */
export async function countAgentDailyStart(identity: AgentIdentity, deps: Pick<AgentDeps, "env" | "isOperator" | "countDailyStart">): Promise<boolean> {
  return deps.countDailyStart(identity!.userId, startLimit(identity!, deps));
}

/**
 * post: 준비된 게시물(lib/agent/run/prepared-post.ts) — 손님이 우리 화면에서 사진 · 글을 보고 올리기를 누른 일. 손님이 보낸 몸통(body)에서는 읽지 않는다:
 * 서버 코드(lib/instagram/browser.ts)만 이 칸을 넘긴다. 사진 주소는 우리 보관소 것이고, 작업 서버가 다시 본다(scripts/agent-runner/remote/core.ts cleanPost)
 */
export async function startAgentRun(identity: AgentIdentity | null, body: unknown, deps: AgentDeps, extra: { post?: { photos: readonly string[]; caption: string } } = {}): Promise<AgentResult<{ runId: string; live: LiveTicket }>> {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  // 연결하기(로그인 상태 저장) · 기기 안 브라우저는 운영자 문(./access.ts scope "operator") — AGENT_OPEN_TO_ALL 로는 열리지 않고 모두에게 열기(OPEN_ALL_TO_SIGNED_IN)로 열린다
  const pass = await gate(identity, deps, input.kind === "connect" || input.where !== undefined ? "operator" : "remote");
  if (blocked(pass)) return pass;
  const DAILY = () => fail(429, "AGENT_DAILY_LIMIT", "오늘은 더 시작할 수 없어요. 내일 다시 눌러 주세요.");
  // 어디서 열까 — device: 손님 휴대폰 안 브라우저(lib/agent/device). 스위치(DEVICE_BROWSER_ENABLED=1)가 켜져 있을 때만 · 연결하기에는 쓰지 않는다. 하루 횟수를 세기 전에 거른다
  const device = input.where === "device";
  if (input.where !== undefined && (!device || input.kind === "connect" || input.kind === "learn")) return fail(400, "AGENT_BAD_WHERE", "그 방법으로는 열 수 없어요.");
  if (device && !deviceBrowserEnabled(deps.env)) return NOT_OPEN();
  let send: Record<string, unknown>;
  if (input.kind === "learn" || input.kind === "connect") {
    // 보여 주며 가르치기(learn) · 앱 연결(connect) — 사업을 고르지 않는다(계정에 붙는다). 사업 정보는 보내지 않는다. 하루 상한은 한 곳에서 센다
    let base: Record<string, unknown>;
    if (input.kind === "learn") {
      // 보여 주며 가르치기 — 스위치가 꺼져 있으면 없는 일. 시작 주소는 https 공개 주소만(작업 서버에서도 다시 본다)
      if (!staffLearnEnabled(deps.env)) return NOT_OPEN();
      const startUrl = typeof input.startUrl === "string" ? input.startUrl.trim() : "";
      if (!startUrl || startUrl.length > 500 || startUrl === "about:blank" || !checkUrl(startUrl).ok) return fail(400, "AGENT_BAD_START", "그 주소는 열 수 없어요. https 로 시작하는 공개 사이트만 열어요.");
      base = { kind: "learn", startUrl };
    } else {
      const connection = findConnection(input.connectionId);
      if (!connection || !connectionStartable(connection)) return fail(400, "AGENT_CONNECTION_CLOSED", "이 서비스는 아직 연결할 수 없어요.");
      base = { kind: "connect", connectionId: connection.id };
    }
    if (!(await deps.countDailyStart(identity!.userId, startLimit(identity!, deps)))) return DAILY();
    send = { owner: pass.owner, ...base, viewport: runnerViewport(input.viewport) };
  } else if (input.goal !== undefined) {
    // 자유 과제 — 목표 문장으로 시작한다. 작업 설명서는 있으면 참고 메모, 사업은 있으면 그 정보를 함께 보낸다
    const goal = typeof input.goal === "string" ? input.goal.replace(/\s+/g, " ").trim().slice(0, 300) : "";
    if (!goal) return fail(400, "AGENT_GOAL_EMPTY", "무엇을 할지 한 문장으로 알려 주세요.");
    const recipe = input.recipeId === undefined ? null : remoteRecipe(input.recipeId);
    if (input.recipeId !== undefined && !recipe) return fail(400, "AGENT_RECIPE_CLOSED", "이 일은 아직 서버에서 진행할 수 없어요.");
    const startUrl = typeof input.startUrl === "string" ? input.startUrl.trim() : "";
    if (startUrl && (startUrl.length > 500 || startUrl === "about:blank" || !checkUrl(startUrl).ok)) return fail(400, "AGENT_BAD_START", "그 주소는 열 수 없어요. https 로 시작하는 공개 사이트만 열어요.");
    // 시작 주소 · 설명서가 없어도 목표만으로 시작한다 — 처음 열 곳은 작업 서버의 두뇌가 목표에서 정한다(주소 규칙 · 승인 관문은 그대로)
    let plan: AgentPlan | null = null;
    if (input.planId !== undefined) {
      if (typeof input.planId !== "string" || !PLAN_ID.test(input.planId)) return fail(404, "AGENT_PLAN_NOT_FOUND", "사업을 찾지 못했어요.");
      plan = await deps.loadPlan(identity!.ownerHash, input.planId);
      if (!plan) return fail(404, "AGENT_PLAN_NOT_FOUND", "사업을 찾지 못했어요.");
    }
    if (!(await deps.countDailyStart(identity!.userId, startLimit(identity!, deps)))) return DAILY();
    send = { owner: pass.owner, ...(plan ? { planId: plan.id } : {}), goal, ...(startUrl ? { startUrl } : {}), ...(recipe ? { recipeId: recipe.id } : {}), vault: plan ? runnerVault(plan, input.typed, deps.now?.()) : {}, viewport: runnerViewport(input.viewport), autonomy: await runnerAutonomy(identity!, deps), ...(await runnerPermissions(identity!, deps)) };
  } else {
    const recipe = remoteRecipe(input.recipeId);
    if (!recipe) return fail(400, "AGENT_RECIPE_CLOSED", "이 일은 아직 서버에서 진행할 수 없어요.");
    if (typeof input.planId !== "string" || !PLAN_ID.test(input.planId)) return fail(404, "AGENT_PLAN_NOT_FOUND", "사업을 찾지 못했어요.");
    const plan = await deps.loadPlan(identity!.ownerHash, input.planId);
    if (!plan) return fail(404, "AGENT_PLAN_NOT_FOUND", "사업을 찾지 못했어요.");
    if (!(await deps.countDailyStart(identity!.userId, startLimit(identity!, deps)))) return DAILY();
    send = { owner: pass.owner, planId: plan.id, recipeId: recipe.id, vault: runnerVault(plan, input.typed, deps.now?.()), viewport: runnerViewport(input.viewport), autonomy: await runnerAutonomy(identity!, deps), ...(await runnerPermissions(identity!, deps)) };
  }
  // 준비된 게시물 — 자유 과제(목표 + 시작 주소)에만, 서버 브라우저에서만
  if (extra.post) {
    if (input.goal === undefined || input.kind !== undefined || device) return fail(400, "AGENT_BAD_POST", "이 일에는 게시물을 실을 수 없어요.");
    send = { ...send, post: { photos: [...extra.post.photos], caption: extra.post.caption } };
  }
  if (device) send = { ...send, where: "device" };
  /*
   * 휴대폰이 이어받을 수 있는 서버 브라우저 일(대화가 lib/agent/where.ts phoneCanTakeOver 로 정해 싣는다) — 기기 문(스위치 + 운영자 문)이 열려 있을 때만 작업 서버로.
   * 작업 서버는 QR 찍기 로그인을 만나면 넘기지 않고 끝내며(app_login), 결과 차례가 휴대폰 안 브라우저로 이어 간다(lib/talk/continue.ts)
   */
  else if (input.phoneNext === true && input.kind !== "connect" && input.kind !== "learn" && deviceBrowserEnabled(deps.env) && agentAccess(identity!.email, deps, "operator")) send = { ...send, phoneNext: true };
  // 로그인 저장 · 금고는 운영자만(./access.ts scope "operator") — 작업 서버가 그 실행 내내 지키도록 늘 싣는다(손님 = allowSave:false → 금고 없이 · saveLogin 무시)
  const canSave = agentVaultAllowed(identity!.email, deps);
  send = { ...send, allowSave: canSave };
  // 알림 받을 손님의 봉인된 표 — 작업 서버가 상태가 바뀔 때 POST /api/agent/runs/:id/event 로 돌려준다(계정 번호는 봉인 안에만)
  const muted = deps.roomMuted ? await deps.roomMuted(identity!.ownerHash, typeof send.planId === "string" ? send.planId : null).catch(() => false) : false;
  const notify = deps.noticeHandle && !muted ? await deps.noticeHandle(identity!.userId, pass.owner).catch(() => null) : null;
  if (notify) send = { ...send, notify };
  // 휴대폰 금고 손님 — 작업 서버가 재시작한 뒤에도 서버 열쇠로 새 항목을 만들지 않게(허락이 오기 전에는 만들지 않는다)
  if (deps.vaultCustody && (await deps.vaultCustody(identity!.userId).catch(() => "server" as const)) === "phone") send = { ...send, custody: "phone" };
  // 대기열 스위치(AGENT_QUEUE_ENABLED — lib/agent/remote/session-ready.ts): 작업 서버가 다시 켜지는 중이면 1·2·4·8초(×0.8~1.2)로 다시 부르고, 바쁘면 거절 대신 줄을 세운다
  const queue = agentQueueEnabled(deps.env);
  const call = () => callRunner(pass.config, deps, "/runs", { method: "POST", body: send });
  // 준비된 게시물은 다시 부르지 않는다 — 답이 늦은 첫 요청이 이미 시작했을 수 있다(다시 부른 답 409 를 '시작 안 함'으로 읽으면 같은 글이 두 번 올라간다). 한 번 부르고, 답이 없으면 모르는 것(502)이다
  let answer = queue && !extra.post ? await withStartingRetry(call, { sleep: deps.sleep ?? realSleep }) : await call();
  // 여기부터 손님에게 작업 번호를 주지 못하고 끝나는 길은 모두 센 시작을 돌려준다(시작하지 않은 일은 하루 횟수에 세지 않는다 — scripts/agent-open-switch.test.ts)
  const unstarted = async <T,>(result: AgentResult<T>): Promise<AgentResult<T>> => { try { await deps.refundDailyStart?.(identity!.userId); } catch { /* 돌려주지 못해도 답은 그대로 */ } return result; };
  /*
   * 조건을 바꿔 다시 시작(lib/talk/change-work.ts — replacing = 방금 거둔 일 번호, 작업 서버로는 보내지 않는다): 작업 서버가 그 일의 자리를 아직 비우는 중이면(409 owner_active 가 그 일)
   * 거둔 일에 다시 붙지 않고 잠깐 기다렸다 다시 부른다. 하루 횟수는 위에서 한 번만 셌다 · 끝내 비지 않으면 시작하지 않고 돌려준다(scripts/talk-mid-change.test.ts)
   */
  const replacing = typeof input.replacing === "string" && RUN_ID.test(input.replacing) ? input.replacing : null;
  const closing = () => replacing !== null && answer?.status === 409 && answer.json.reason === "owner_active" && answer.json.runId === replacing;
  for (let wait = 0; closing() && wait < REPLACE_WAITS; wait += 1) { await (deps.sleep ?? realSleep)(REPLACE_WAIT_MS); answer = await call(); }
  if (closing()) return unstarted(fail(409, "AGENT_PREVIOUS_CLOSING", "앞의 일을 닫는 중이라 아직 시작하지 못했어요. 잠시 뒤 다시 말씀해 주세요."));
  const res = answer;
  if (queue && res?.status === 429 && res.json.reason === "busy") return unstarted(queued({ state: "core_queued", pollAfterS: typeof res.json.pollAfterS === "number" ? res.json.pollAfterS : DEFAULT_POLL_AFTER_S }));
  // 작업 서버가 스스로 거절했을 때 — 까닭(reason)에 맞는 말로. 모르는 429 는 하루 상한으로 본다
  if (res?.status === 429) return unstarted(res.json.reason === "busy" ? fail(429, "AGENT_BUSY", "지금 다른 작업이 돌고 있어요. 잠시 뒤 다시 눌러 주세요.") : DAILY());
  // 작업 서버의 금고가 꺼져 있다 — 로그인 상태를 맡아 둘 곳이 없어 연결을 시작하지 않는다
  if (res?.status === 503 && res.json.error === "vault_off") return unstarted(NOT_READY());
  // 작업 서버가 새 판으로 바뀌는 중(내려가며 돌던 일을 마무리 — 새 일은 받지 않는다, scripts/agent-runner/remote/core.ts drain). 대기열 스위치가 켜져 있으면 위에서 이미 몇 번 다시 불렀다
  if (res?.status === 503 && res.json.error === "shutting_down") return unstarted(RUNNER_RESTARTING());
  // 작업 서버가 받지 않은 시작(열 수 없는 주소 · 자유 과제를 아직 모르는 예전 작업 서버)
  if (res?.status === 400) return unstarted(res.json.error === "bad_start" ? fail(400, "AGENT_BAD_START", "그 주소는 열 수 없어요. https 로 시작하는 공개 사이트만 열어요.") : fail(400, "AGENT_RECIPE_CLOSED", "이 일은 아직 서버에서 진행할 수 없어요."));
  // 이 손님의 작업이 이미 돌고 있다 — 새로 만들지 않고 그 작업에 다시 붙는다(입장권은 이 손님 · 그 작업 것)
  // 준비된 게시물의 사진을 작업 서버가 받지 못했다 — 시작하지 않은 것이 분명하다(답을 못 받은 502 와 가른다)
  if (res?.status === 502 && res.json.error === "post_files") return unstarted(fail(503, "AGENT_POST_FILES", "사진을 준비하지 못했어요. 잠시 뒤 다시 해 주세요."));
  const active = res?.status === 409 && res.json.reason === "owner_active";
  // 준비된 게시물은 손님의 다른 일에 붙지 않는다 — 그 일은 이 사진 · 이 글을 모른다. 시작하지 않았다고 답하고 다음 차례에 다시(lib/instagram/browser.ts)
  if (active && extra.post) return unstarted(fail(409, "AGENT_OTHER_RUNNING", "지금 다른 작업이 돌고 있어요. 잠시 뒤 다시 눌러 주세요."));
  const runId = res?.status === 200 || res?.status === 201 || active ? res.json.runId : null;
  if (typeof runId !== "string" || !RUN_ID.test(runId)) return unstarted(RUNNER_DOWN());
  // 손님 실행인데 작업 서버가 저장 금지를 알아들었다고 답하지 않았다(allowSave 를 모르는 예전 작업 서버) — 저장이 열린 채 넘기지 않고 멈춘다
  // 준비된 게시물을 보냈는데 작업 서버가 알아들었다는 표시(post:true)가 없다 — 예전 판이 글 · 사진 없이 자유 과제로 돌리는 것이다. 멈추고 시작 안 함으로 답한다
  if (extra.post && res?.json.post !== true) {
    const stopped = await callRunner(pass.config, deps, `/runs/${encodeURIComponent(runId)}/stop`, { method: "POST" }).catch(() => null);
    // 멈추지 못했으면 그 일이 돌고 있을 수 있다 — '시작 안 함'이 아니라 모르는 것(502)으로 답한다
    return unstarted(stopped?.status === 200 ? NOT_READY() : RUNNER_DOWN());
  }
  if (!canSave && res?.json.saveOff !== true) { await callRunner(pass.config, deps, `/runs/${encodeURIComponent(runId)}/stop`, { method: "POST" }).catch(() => null); return unstarted(NOT_READY()); }
  await deps.onRunStarted?.(identity!, runId).catch(() => undefined);
  return { status: 200, body: { runId, live: await liveTicket(pass.config, runId, pass.owner) } };
}

/* ── 본인확인 정보(이름 · 생년월일 · 휴대폰 번호) — 금고에 맡기는 일이라 스위치와 상관없이 운영자 문(scope "operator") ── */
const IDENTITY_FIELD_MESSAGE: Record<IdentityPart, string> = { name: "이름을 다시 확인해 주세요.", birth: "생년월일을 8자리 숫자로 넣어 주세요.", phone: "휴대폰 번호를 다시 확인해 주세요." };
const IDENTITY_OFF = () => fail(503, "AGENT_IDENTITY_OFF", "지금은 맡아 둘 수 없어요. 화면에서 직접 인증해 주세요.");

async function identityRows(store: SealedStore | null | undefined, owner: string, now: Date) {
  if (!store) return [];
  return (await liveVaultRows(store, owner, now)).filter((row) => row.kind === "identity");
}

/** 받았는지만 — 값은 이 서버에 없다(암호문 줄이 있는가만 본다). 문이 닫혀 있거나 저장소가 안 되면 false */
export async function agentIdentitySaved(identity: AgentIdentity | null, deps: AgentDeps): Promise<boolean> {
  const pass = await gate(identity, deps, "operator");
  if (blocked(pass)) return false;
  try { return (await identityRows(deps.vaultStore?.(), pass.owner, deps.now?.() ?? new Date())).length > 0; } catch { return false; }
}

/**
 * saved: 이미 맡겼다 · available: 지금 맡을 수 있다(작업 서버의 금고가 켜져 있다).
 * 맡을 수 없으면(예전 작업 서버 · 금고 꺼짐) 화면은 입력 카드를 보이지 않고 지금 방식(화면에서 직접 인증)으로 시작한다 — 넣게 해 놓고 버리지 않는다.
 */
export async function readAgentIdentity(identity: AgentIdentity | null, deps: AgentDeps): Promise<AgentResult<{ saved: boolean; available: boolean }>> {
  const pass = await gate(identity, deps, "operator");
  if (blocked(pass)) return pass;
  if (await agentIdentitySaved(identity, deps)) return { status: 200, body: { saved: true, available: true } };
  const res = await callRunner(pass.config, deps, "/identity", { method: "GET" });
  return { status: 200, body: { saved: false, available: res?.status === 200 && res.json.vault === true } };
}

/** 입력 카드에서 온 값을 작업 서버의 금고로 넘긴다 — 돌려주는 것은 saved 뿐. 오류 글에도 값을 싣지 않는다(어느 칸인지만) */
export async function saveAgentIdentity(identity: AgentIdentity | null, body: unknown, deps: AgentDeps): Promise<AgentResult<{ saved: true }>> {
  const pass = await gate(identity, deps, "operator");
  if (blocked(pass)) return pass;
  const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const clean = cleanIdentity(input.identity);
  if (!clean.ok) return { status: 400, body: { error: { code: "AGENT_IDENTITY_INVALID", message: IDENTITY_FIELD_MESSAGE[clean.field], field: clean.field } } as AgentError };
  const res = await callRunner(pass.config, deps, "/identity", { method: "POST", body: { owner: pass.owner, identity: clean.facts } });
  if (res?.status === 200 && res.json.ok === true) return { status: 200, body: { saved: true } };
  // 작업 서버의 금고가 꺼져 있거나(503) 이 길을 아직 모르는 예전 작업 서버(404)면 — 맡지 않고, 손님이 화면에서 직접 인증하는 지금 방식으로 간다
  if (res && (res.status === 503 || res.status === 404 || res.status === 400)) return IDENTITY_OFF();
  return fail(502, "AGENT_RUNNER_UNAVAILABLE", "지금은 맡기지 못했어요. 잠시 후 다시 눌러 주세요.");
}

/** 손님이 지운다 — 암호문 줄을 실제로 지운다 */
export async function removeAgentIdentity(identity: AgentIdentity | null, deps: AgentDeps): Promise<AgentResult<{ removed: boolean }>> {
  const pass = await gate(identity, deps, "operator");
  if (blocked(pass)) return pass;
  const store = deps.vaultStore?.();
  if (!store) return { status: 200, body: { removed: false } };
  try {
    let removed = 0;
    for (const row of await identityRows(store, pass.owner, deps.now?.() ?? new Date())) removed += await store.remove(pass.owner, row.id);
    if (removed > 0) await noteDisconnect(deps.vaultLog?.(), deps.env, pass.owner, IDENTITY_SITE, deps.now?.() ?? new Date());
    return { status: 200, body: { removed: removed > 0 } };
  } catch { return fail(502, "AGENT_VAULT_UNAVAILABLE", "지금은 지우지 못했어요. 잠시 후 다시 해 주세요."); }
}

export async function readAgentRun(identity: AgentIdentity | null, runId: unknown, deps: AgentDeps): Promise<AgentResult<{ run: PublicRunState }>> {
  const own = await ownRun(runId, identity, deps);
  if (blocked(own)) return own;
  return { status: 200, body: { run: publicState(own.json, own.runId, deps.env, agentAccess(identity!.email, deps, "operator")) } };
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

/** 대기 중인 승인 요청 카드 — 그 손님의 작업일 때만. 요청 장부를 모르는 예전 작업 서버면 handoff 를 같은 틀로 읽는다(그때는 id 가 비어 말로 답할 수 없다) */
/**
 * 보여 주며 가르치기의 기록을 한 번 받아 온다 — 문 걸기는 실행 시작과 같다(remote). 작업 서버가 그 가명의 기록일 때만 내주고, 내주면 지운다.
 * 받은 모양은 여기서 보지 않는다 — 부르는 쪽(lib/staff-learn/service.ts)이 같은 규칙으로 다시 짓는다(cleanLearnEvents)
 */
export async function takeLearnRecording(identity: AgentIdentity | null, runId: unknown, deps: AgentDeps): Promise<AgentResult<{ events: unknown; truncated: boolean; start: string }>> {
  const pass = await gate(identity, deps);
  if (blocked(pass)) return pass;
  if (typeof runId !== "string" || !RUN_ID.test(runId)) return NOT_FOUND();
  const res = await callRunner(pass.config, deps, `/runs/${encodeURIComponent(runId)}/recording`, { method: "POST", body: { owner: pass.owner } });
  if (!res) return RUNNER_DOWN();
  if (res.status !== 200) return NOT_FOUND();
  return { status: 200, body: { events: res.json.events, truncated: res.json.truncated === true, start: typeof res.json.start === "string" ? res.json.start : "" } };
}

export async function pendingAgentRequest(identity: AgentIdentity | null, runId: unknown, deps: AgentDeps): Promise<{ runId: string; status: RunState["status"]; request: AgentRequest | null; /** 손님 휴대폰 안 브라우저에서 도는 일이면 device(없으면 서버 브라우저) */ where?: "device" } | null> {
  const own = await ownRun(runId, identity, deps);
  if (blocked(own)) return null;
  const run = publicState(own.json, own.runId, deps.env, agentAccess(identity!.email, deps, "operator"));
  const request = run.status !== "needs_human" ? null : run.request?.status === "pending" ? run.request : requestFromHandoff(run.handoff);
  return { runId: own.runId, status: run.status, request, ...(run.where ? { where: run.where } : {}) };
}

/** 승인 요청 카드의 답 — 그 손님의 작업일 때만 작업 서버에 넘긴다. ok 는 '대기 중인 그 카드에 먹었는가' */
export async function answerAgentRun(identity: AgentIdentity | null, runId: unknown, body: unknown, deps: AgentDeps): Promise<AgentResult<{ ok: true }>> {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const answer: RequestAnswer | null = cleanAnswer(input.answer);
  // 모양이 틀린 답 · 비밀번호 · 카드 · 주민등록번호처럼 생긴 값은 작업 서버로 보내지도 남기지도 않는다
  if (typeof input.requestId !== "string" || !/^req-\d{1,6}$/.test(input.requestId) || !answer) return fail(400, "AGENT_BAD_ANSWER", "이 답은 받을 수 없어요. 비밀번호나 카드 번호는 화면에서 직접 넣어 주세요.");
  const own = await ownRun(runId, identity, deps);
  if (blocked(own)) return own;
  const res = await callRunner(own.config, deps, `/runs/${encodeURIComponent(own.runId)}/answer`, { method: "POST", body: { requestId: input.requestId, answer, saveLogin: input.saveLogin === true && agentAccess(identity!.email, deps, "operator") } });
  if (!res || res.status >= 500) return fail(502, "AGENT_RUNNER_UNAVAILABLE", "지금은 답을 전하지 못했어요. 잠시 후 다시 눌러 주세요.");
  if (res.status === 200 && res.json.ok === true) return { status: 200, body: { ok: true } };
  // 대기 중인 그 카드가 아니다(이미 답함 · 새 요청에 밀림 · 시간이 지남) — 같은 답이 두 번 실행되지 않는다
  return fail(409, "AGENT_REQUEST_NOT_PENDING", "이 요청은 이미 끝났어요.");
}

/** 다른 기능(금고형 로그인 — lib/agent/vault-login/service.ts)이 같은 문 걸기 · 작업 서버 부르기를 쓰도록. 금고 일이라 바깥에 내주는 문은 운영자 문(scope "operator")뿐 */
const operatorGate = (identity: AgentIdentity | null, deps: AgentDeps) => gate(identity, deps, "operator");
export { operatorGate as agentGate, blocked as agentBlocked, callRunner as agentCallRunner, fail as agentFail };
