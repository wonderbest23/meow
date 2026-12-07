/*
 * 세션 세우기 단계 · 대기열 · 준비 중 자동 재시도 — 참고 앱 앱 코드(저장소 밖 명세 02 §3-4) 그대로.
 *
 *   상태값과 앱의 해석(a.java:394-445)
 *     none · core_ready · room_attached        준비됨 — 바로 시작(room_attached = 이 손님 작업이 이미 돌고 있어 거기 붙음)
 *     core_queued · core_spawning · room_attaching   기다림 — pollAfterS 초 뒤 다시 묻는다
 *     failed                                   실패 — retryAfterS 초 뒤 다시
 *   준비 중 오류(core_starting)만 골라 1 · 2 · 4 · 8초 × (0.8~1.2 무작위)로 자동 재시도(e6.java:6, 309-316). 같은 묶음 core_unavailable(o71.java:7).
 *     우리 쪽 대응: 작업 서버가 다시 켜지는 중(연결 거부 · 503 shutting_down · core_starting · core_unavailable)
 *
 *   스위치 AGENT_QUEUE_ENABLED=1(기본 꺼짐 · 작업 기능 자체가 운영자에게만). 꺼져 있으면 지금 그대로 — 바쁨은 '잠시 뒤 다시 눌러 주세요' 거절, 재시도 없음.
 *   켜면 ① 작업 서버 바쁨(429 busy)을 거절 대신 AGENT_QUEUED + establishment{state:"core_queued", pollAfterS} 로 돌려주고
 *        ② 화면이 GET /api/agent/session/establishment 를 pollAfterS 마다 물어 준비되면 같은 일을 다시 시작한다
 *        ③ 오늘창업 서버 → 작업 서버의 시작 호출이 '준비 중'이면 위 간격으로 다시 부른다
 *   대입: 기다리는 동안 한 줄은 '준비하는 중'(상태 줄 모양 — 생각 중 줄과 같은 자리) · 작업 서버가 pollAfterS 를 주지 않으면 2초(다시 붙기 간격 1·2·4…의 둘째 값)
 * 규칙 시험: scripts/agent-session-ready.test.ts
 */

export const QUEUE_SWITCH = "AGENT_QUEUE_ENABLED";
export function agentQueueEnabled(env?: Record<string, string | undefined>): boolean {
  const source = env ?? (typeof process !== "undefined" ? process.env : {});
  return source[QUEUE_SWITCH] === "1";
}

export const ESTABLISHMENT_STATES = ["none", "core_queued", "core_spawning", "room_attaching", "room_attached", "core_ready", "failed"] as const;
export type EstablishmentState = typeof ESTABLISHMENT_STATES[number];
export type Establishment = { state: EstablishmentState; pollAfterS?: number; retryAfterS?: number };
export type EstablishmentStep = "ready" | "poll" | "retry";

/** 앱의 해석 표(a.java:394-445) */
export function establishmentStep(state: EstablishmentState): EstablishmentStep {
  if (state === "none" || state === "core_ready" || state === "room_attached") return "ready";
  if (state === "failed") return "retry";
  return "poll";
}

/** 대입: 작업 서버가 간격을 주지 않을 때 */
export const DEFAULT_POLL_AFTER_S = 2;
const seconds = (raw: unknown): number | undefined => typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.min(60, Math.round(raw)) : undefined;

/** 작업 서버 · 화면이 받은 상태 — 아는 값만. 모르면 null */
export function cleanEstablishment(raw: unknown): Establishment | null {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  const state = input ? ESTABLISHMENT_STATES.find((item) => item === input.state) : undefined;
  if (!state) return null;
  const step = establishmentStep(state);
  return { state, ...(step === "poll" ? { pollAfterS: seconds(input!.pollAfterS) ?? DEFAULT_POLL_AFTER_S } : {}), ...(step === "retry" ? { retryAfterS: seconds(input!.retryAfterS) ?? DEFAULT_POLL_AFTER_S } : {}) };
}
/** 다음에 물을 때까지(밀리초) — 준비됐으면 0 */
export const establishmentWaitMs = (value: Establishment): number => (value.pollAfterS ?? value.retryAfterS ?? 0) * 1000;

/* ── 준비 중 자동 재시도 ── */

export const STARTING_RETRY_MS = [1000, 2000, 4000, 8000] as const;
export const STARTING_ERRORS = ["core_starting", "core_unavailable", "shutting_down"] as const;
/** n 번째 재시도 간격 — 1 · 2 · 4 · 8초 × (0.8~1.2) */
export const startingDelay = (attempt: number, random: () => number = Math.random): number => Math.round(STARTING_RETRY_MS[Math.min(attempt, STARTING_RETRY_MS.length - 1)] * (0.8 + 0.4 * random()));

type Reply = { status: number; json: Record<string, unknown> } | null;
/** 준비 중이라 못 받은 답인가 — 연결 자체가 안 됨(다시 켜지는 중) · 503 의 준비 중 오류 */
export const isStarting = (reply: Reply): boolean => reply === null || (reply.status === 503 && STARTING_ERRORS.some((code) => code === reply.json.error));

/** 준비 중 오류만 골라 넷까지 다시 부른다. 다른 답(성공 · 바쁨 · 거절)은 곧바로 돌려준다 */
export async function withStartingRetry(call: () => Promise<Reply>, deps: { sleep(ms: number): Promise<void>; random?: () => number }): Promise<Reply> {
  let reply = await call();
  for (let attempt = 0; attempt < STARTING_RETRY_MS.length && isStarting(reply); attempt++) {
    await deps.sleep(startingDelay(attempt, deps.random));
    reply = await call();
  }
  return reply;
}

/* ── 화면: 줄 서 있다가 준비되면 다시 시작 ── */

/** 대입: 기다리는 동안 상태 줄 */
export const QUEUE_LINE = "준비하는 중";
/** 대입: 대기열에서 기다리는 상한 — 작업 하나의 기다림 상한(서버 기다림 10분)의 절반 */
export const QUEUE_GIVE_UP_MS = 5 * 60 * 1000;

/**
 * 준비될 때까지 묻는다 — 준비됐으면 true, 상한이 지나면 false. ask 는 GET /api/agent/session/establishment.
 * 첫 기다림은 시작 거절이 준 pollAfterS.
 */
export async function waitUntilReady(first: Establishment, deps: { ask(): Promise<Establishment | null>; sleep(ms: number): Promise<void>; now(): number }): Promise<boolean> {
  const until = deps.now() + QUEUE_GIVE_UP_MS;
  let current: Establishment | null = first;
  while (deps.now() < until) {
    if (current && establishmentStep(current.state) === "ready") return true;
    await deps.sleep(current ? establishmentWaitMs(current) || DEFAULT_POLL_AFTER_S * 1000 : DEFAULT_POLL_AFTER_S * 1000);
    current = await deps.ask().catch(() => null);
  }
  return false;
}

/** 작업 서버(scripts/agent-runner/remote/core.ts)의 상태 — 손님당 동시 하나 · 동시 상한 · 닫는 중 */
export function runnerEstablishment(input: { closing: boolean; ownerActive: boolean; busy: boolean; pollAfterS: number }): Establishment {
  if (input.closing) return { state: "failed", retryAfterS: input.pollAfterS };
  if (input.ownerActive) return { state: "room_attached" };
  if (input.busy) return { state: "core_queued", pollAfterS: input.pollAfterS };
  return { state: "core_ready" };
}
