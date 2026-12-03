import { findRecipe } from "../../../lib/agent/recipes";
import { AGENT_KEY_HEADER, runnerKeyMatches, usableRunnerKey, verifyLiveToken } from "../../../lib/agent/remote/token";
import { CLAUDE_BRAIN_MODEL } from "../../../lib/agent/run/claude-brain";
import { BudgetError, CostMeter, type LedgerStore } from "../../../lib/agent/run/cost-meter";
import { AgentRun } from "../../../lib/agent/run/runner";
import type { Brain, BrowserDriver, HumanInput, RunState, SealedAccess } from "../../../lib/agent/run/types";
import type { AgentRecipe, AgentVault, VaultKey } from "../../../lib/agent/types";

/*
 * 작업 서버(server 모드)의 규칙 — 누가 무엇을 부를 수 있는지, 얼마나 돌 수 있는지. 네트워크 · 브라우저 · 파일을 직접 쓰지 않는다
 * (그것들은 main.ts 가 끼워 준다) — 그래서 scripts/agent-server.test.ts 가 이 파일 전체를 가짜 브라우저로 돌린다.
 *
 * 약속(오늘창업 서버 · 화면과 공유):
 *   서버끼리 — 머리글 x-agent-key 가 맞아야 한다. 없거나 틀리면 401
 *     POST /runs {owner, planId, recipeId, vault, viewport} → {runId} · 429 {reason:"busy"} · 429 {reason:"daily_limit"} · 409 {reason:"owner_active", runId}
 *     GET  /runs/:id → 상태(owner 포함 · 화면 그림과 입력 내용 없음)   POST /runs/:id/stop
 *     GET  /healthz → 열쇠 없이 {ok:true} 만
 *   손님 기기 — WebSocket /runs/:id/live?token=<입장권>. 입장권이 그 작업 것이고 owner 가 같을 때만. Origin 은 허용 목록에 있어야 한다
 *     서버 → 기기: {event:"state"|"frame"|"fields", data} — 붙자마자 지금 상태 · 마지막 화면 · 입력칸 자리
 *     기기 → 서버: {type:"input", input:{type:"tap"|"text"|"key"|"scroll", …}}(좌표는 0~1 비율) · {type:"resume", saveLogin}
 *     (웹 쪽 lib/agent/remote/live.ts 의 remoteLive 와 같은 모양)
 *     입장권이 만료되면 4401 로 끊는다 — 기기는 새 입장권으로 다시 붙는다
 *
 * 로그는 요청 한 줄(방법 · 경로 모양 · 상태 · 걸린 시간 · runId)과 작업 시작 · 끝 한 줄뿐이다.
 * 화면 프레임 · 키 입력 · 열쇠 · 입장권 · 사업 정보 값 · 손님 번호 · AI 응답은 로그에 쓰지 않는다.
 */

export type RemoteConfig = {
  runnerKey: string;
  allowedOrigins: readonly string[];
  /** 동시에 도는 작업 수 상한 */
  maxConcurrent: number;
  /** 손님을 기다리는 시간 상한 — 넘으면 작업을 닫고 브라우저 프로필을 지운다 */
  handoffTimeoutMs: number;
  /** 한 실행에서 에이전트가 움직이는 시간 · 걸음 상한 */
  runMaxMs: number; runMaxSteps: number;
  /** 비용 상한(달러) — 한 실행 · 하루 총액, 하루 시작 횟수 */
  runUsd: number; dailyUsd: number; dailyRuns: number;
  /** 끝난 작업 요약을 두는 시간 */
  summaryTtlMs: number;
  brain: "claude" | "scripted";
  /** 검증 전용 스위치 — 켜면 컨테이너 안 가짜 사이트로만 간다 */
  verify: boolean;
  port: number; host: string;
};

export type Env = Record<string, string | undefined>;
export const VERIFY_ENV = "AGENT_VERIFY_FAKE_SITE";
export const RUNNER_MODE_ENV = "AGENT_RUNNER_MODE";

/** 환경값에서 설정을 읽는다. 시작하면 안 되는 까닭이 있으면 그 까닭(값은 넣지 않는다 — 이름만) */
export function readConfig(env: Env): { ok: true; config: RemoteConfig; warnings: string[] } | { ok: false; reasons: string[] } {
  const reasons: string[] = [], warnings: string[] = [];
  const key = env.AGENT_RUNNER_KEY ?? "";
  if (!key) reasons.push("AGENT_RUNNER_KEY 가 없어요");
  else if (!usableRunnerKey(key)) reasons.push("AGENT_RUNNER_KEY 가 32자보다 짧아요");
  const verify = env[VERIFY_ENV] === "1";
  const wantScripted = env.AGENT_BRAIN === "scripted";
  if (env.AGENT_BRAIN && !["scripted", "claude"].includes(env.AGENT_BRAIN)) reasons.push("AGENT_BRAIN 은 claude 또는 scripted 예요");
  if (wantScripted && !verify) reasons.push(`AGENT_BRAIN=scripted 는 검증 전용 스위치(${VERIFY_ENV}=1)와 함께만 쓸 수 있어요 — 대본 두뇌로 실제 사이트를 돌리지 않아요`);
  if (!wantScripted && !env.ANTHROPIC_API_KEY) reasons.push("ANTHROPIC_API_KEY 가 없어요");
  const num = (name: string, fallback: number, min: number, max: number) => {
    const raw = env[name];
    if (raw === undefined || raw === "") return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < min || value > max) { reasons.push(`${name} 값이 올바르지 않아요(${min}~${max})`); return fallback; }
    return value;
  };
  const config: RemoteConfig = {
    runnerKey: key,
    allowedOrigins: (env.AGENT_ALLOWED_ORIGINS ?? "").split(",").map((item) => item.trim().replace(/\/+$/, "")).filter(Boolean),
    maxConcurrent: Math.floor(num("AGENT_MAX_CONCURRENT", 2, 1, 4)),
    handoffTimeoutMs: num("AGENT_HANDOFF_TIMEOUT_MINUTES", 30, 0.01, 120) * 60_000,
    runMaxMs: num("AGENT_RUN_MAX_MINUTES", 25, 0.01, 60) * 60_000,
    runMaxSteps: Math.floor(num("AGENT_RUN_MAX_STEPS", 45, 1, 200)),
    runUsd: num("AGENT_RUN_USD_LIMIT", 1, 0.01, 20),
    dailyUsd: num("AGENT_DAILY_USD_LIMIT", 5, 0.01, 500),
    dailyRuns: Math.floor(num("AGENT_DAILY_RUN_LIMIT", 10, 1, 1000)),
    summaryTtlMs: 24 * 3_600_000,
    brain: wantScripted ? "scripted" : "claude",
    verify,
    port: Math.floor(num("AGENT_PORT", 18311, 1, 65535)),
    host: env.AGENT_LISTEN_HOST || "127.0.0.1",
  };
  for (const origin of config.allowedOrigins) if (!/^https?:\/\/[^/\s]+$/.test(origin)) reasons.push("AGENT_ALLOWED_ORIGINS 모양이 올바르지 않아요(예: https://oneulstart.com)");
  if (reasons.length) return { ok: false, reasons };
  if (!config.allowedOrigins.length) warnings.push("AGENT_ALLOWED_ORIGINS 가 비어 있어요 — 손님 기기는 화면에 붙을 수 없어요");
  if (!env.AGENT_VAULT_KEY) warnings.push("AGENT_VAULT_KEY 가 없어요 — 로그인 저장(금고)은 꺼 두고 작업만 돌아요");
  if (verify) warnings.push(`검증 전용 스위치(${VERIFY_ENV}=1)가 켜져 있어요 — 모든 작업이 컨테이너 안 가짜 사이트로 가요. 운영에서는 반드시 꺼야 해요`);
  return { ok: true, config, warnings };
}

/** 한국 시간 기준 날짜(YYYY-MM-DD) — 하루 상한은 한국 자정에 새로 센다 */
export const kstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

/** 오늘창업 서버 · 손님 화면에 주는 상태 — 화면 그림 · 입력 내용은 없다 */
export type PublicRun = RunState & { owner: string; planId: string };

/** 끝난(또는 돌던) 작업 요약을 두는 곳 — 파일(main.ts) · 메모리(시험) */
export interface SummaryStore { all(): PublicRun[]; put(run: PublicRun): void; remove(id: string): void }
export function memorySummaries(): SummaryStore {
  const map = new Map<string, string>();
  return { all: () => [...map.values()].map((text) => JSON.parse(text) as PublicRun), put: (run) => { map.set(run.id, JSON.stringify(run)); }, remove: (id) => { map.delete(id); } };
}

export type Frame = { data: string; width: number; height: number };
export type FieldRect = { x: number; y: number; w: number; h: number; secret: boolean };
export type RemoteDriver = BrowserDriver & { size?: { width: number; height: number }; lastFrame?: Frame | null; editableRects?: () => Promise<FieldRect[]> };
export type Viewport = { width: number; height: number };
export type Cancel = () => void;

export type CoreDeps = {
  config: RemoteConfig;
  log: (line: string) => void;
  /** 그날(한국 시간)의 비용 장부 */
  ledgerFor: (day: string) => LedgerStore;
  summaries: SummaryStore;
  /** 브라우저 하나 — dispose 는 프로필 · 작업 폴더를 지운다 */
  createDriver: (input: { runId: string; owner: string; viewport: Viewport; onFrame: (frame: Frame) => void }) => Promise<{ driver: RemoteDriver; dispose: () => Promise<void> }>;
  createBrain: (input: { runId: string; recipe: AgentRecipe; allow: readonly string[]; start?: string; screen: Viewport; meter: CostMeter }) => Brain;
  /** 금고 창구(손님 한 명) — 없으면 금고 없이 돈다 */
  sealedFor?: (owner: string) => SealedAccess;
  /** 검증 전용 스위치가 켜졌을 때 갈 곳(컨테이너 안 가짜 사이트) */
  verifyTarget?: { allow: readonly string[]; start: string };
  recipes?: (id: string) => AgentRecipe | undefined;
  now?: () => number;
  /** 나중에 한 번 부르기 — 시험이 시간을 직접 넘긴다 */
  schedule?: (fn: () => void, ms: number) => Cancel;
  stepDelayMs?: number;
};

export type HttpRequest = { method: string; path: string; headers: Record<string, string | string[] | undefined>; body: () => Promise<unknown> };
export type HttpReply = { status: number; body: unknown };
/** 손님 기기로 가는 통로 하나(WebSocket) */
export type LiveSink = { send(message: { event: "state" | "frame" | "fields"; data: unknown }): void; close(code: number, reason: string): void };

export const CLOSE_TOKEN_EXPIRED = 4401;
export const CLOSE_RUN_ENDED = 4410;
export const RESTART_REASON = "서버가 다시 시작돼 멈췄어요";
export const HANDOFF_TIMEOUT_REASON = "기다리는 시간이 지나서 닫았어요. 다시 시작해 주세요";
const RUN_ID = /^run-[0-9a-f]{20}$/;
/** 손님 가명 — 오늘창업 서버가 열쇠로 섞어 만든 32글자(계정 번호 · 이메일이 아니다) */
const OWNER = /^[A-Za-z0-9_-]{32}$/;
/** 사업 번호 — 웹 쪽(service.ts)이 받는 모양과 같다. 로그에는 쓰지 않는다 */
const PLAN_ID = /^[^\s\u0000-\u001f]{1,120}$/;
const VAULT_KEYS: readonly VaultKey[] = ["bizName", "industry", "items", "address", "premises", "openDate", "taxType", "employees", "mallName", "mallUrl", "brandName"];
const MAX_SINKS_PER_RUN = 4;

type Live = {
  id: string; owner: string; planId: string; run: AgentRun; driver: RemoteDriver; meter: CostMeter;
  sinks: Set<LiveSink>; handoffTimer: Cancel | null; wallTimer: Cancel | null; fieldsTimer: ReturnType<typeof setInterval> | null; lastFields: string;
};

const header = (headers: HttpRequest["headers"], name: string) => { const value = headers[name]; return Array.isArray(value) ? value[0] : value; };
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** 작업 설명서에서 갈 수 있는 사이트 — 열렸고(ready) 화면을 띄우는 방식(screen)이며 사이트가 있는 것만. 허용 목록은 그 사이트 하나 */
export function targetOf(recipe: AgentRecipe | undefined): { allow: string[] } | null {
  if (!recipe || recipe.status !== "ready" || recipe.mode !== "screen" || !recipe.site) return null;
  try { const url = new URL(recipe.site.url); return url.protocol === "https:" ? { allow: [url.hostname.replace(/^www\./, "")] } : null; } catch { return null; }
}

/** 손님 사업 정보 — 아는 칸의 짧은 글만 받는다 */
export function cleanVault(raw: unknown): AgentVault | null {
  if (!isObject(raw)) return null;
  const out: Record<string, string> = {};
  for (const key of VAULT_KEYS) { const value = raw[key]; if (typeof value === "string" && value.length > 0 && value.length <= 300) out[key] = value; }
  return out as AgentVault;
}

export function cleanViewport(raw: unknown): Viewport {
  const side = (value: unknown, min: number, max: number, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? Math.round(Math.min(Math.max(value, min), max)) : fallback);
  const input = isObject(raw) ? raw : {};
  return { width: side(input.width, 320, 1280, 412), height: side(input.height, 480, 1600, 640) };
}

/** 비율 좌표(0~1)를 화면 픽셀로 — 모양이 틀린 입력은 버린다(개발용 server.ts 와 같은 모양) */
export function toHumanInput(body: Record<string, unknown>, size: Viewport): HumanInput | null {
  const unit = (value: unknown) => (typeof value === "number" && value >= 0 && value <= 1 ? value : null);
  if (body.type === "tap") { const x = unit(body.x), y = unit(body.y); return x === null || y === null ? null : { type: "tap", x: Math.round(x * size.width), y: Math.round(y * size.height) }; }
  if (body.type === "text") return typeof body.text === "string" && body.text.length > 0 && body.text.length <= 200 ? { type: "text", text: body.text } : null;
  if (body.type === "key") return typeof body.key === "string" && body.key.length <= 20 ? { type: "key", key: body.key } : null;
  if (body.type === "scroll") { const x = unit(body.x) ?? 0.5, y = unit(body.y) ?? 0.5; const dx = typeof body.dx === "number" && Math.abs(body.dx) <= 5000 ? body.dx : 0; return typeof body.dy === "number" && Math.abs(body.dy) <= 5000 ? { type: "scroll", dy: body.dy, dx, x: Math.round(x * size.width), y: Math.round(y * size.height) } : null; }
  return null;
}

export class RunnerCore {
  private readonly live = new Map<string, Live>();
  /** 자리 잡기 — 브라우저를 여는 동안에도 동시 실행 수에 들어간다(runId → owner) */
  private readonly slots = new Map<string, string>();
  private readonly now: () => number;
  private readonly schedule: (fn: () => void, ms: number) => Cancel;
  private closing = false;

  constructor(private readonly deps: CoreDeps) {
    this.now = deps.now ?? Date.now;
    this.schedule = deps.schedule ?? ((fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return () => clearTimeout(timer); });
  }

  get activeCount() { return this.slots.size; }

  /** 다시 떴을 때 — 돌던 작업은 '서버가 다시 시작돼 멈췄어요'로 닫고, 오래된 요약은 지운다 */
  recover(): { interrupted: number; removed: number } {
    let interrupted = 0;
    for (const item of this.deps.summaries.all()) {
      if (item.endedAt !== null || this.live.has(item.id)) continue;
      const at = this.now();
      this.deps.summaries.put({ ...item, status: "stopped", handoff: null, ended: RESTART_REASON, endedAt: at, steps: [...item.steps, { n: item.steps.length + 1, at, by: "system", text: RESTART_REASON }] });
      interrupted++;
    }
    return { interrupted, removed: this.sweep() };
  }

  /** 끝난 지 오래된 요약 지우기(24시간) */
  sweep(): number {
    let removed = 0;
    for (const item of this.deps.summaries.all()) if (item.endedAt !== null && item.endedAt + this.deps.config.summaryTtlMs <= this.now()) { this.deps.summaries.remove(item.id); removed++; }
    return removed;
  }

  private publicState(live: Live, state: RunState = live.run.state): PublicRun { return { ...state, owner: live.owner, planId: live.planId }; }
  private stored(id: string): PublicRun | null { return this.deps.summaries.all().find((item) => item.id === id) ?? null; }
  private lookup(id: string): PublicRun | null { const live = this.live.get(id); return live ? this.publicState(live) : this.stored(id); }

  /** 서버끼리 부르는 길 — 한 줄 로그를 남긴다 */
  async handle(req: HttpRequest): Promise<HttpReply> {
    const started = this.now();
    let route = "other", runId = "";
    let reply: HttpReply;
    try {
      const parts = req.path.split("/").filter(Boolean);
      const id = parts[0] === "runs" && RUN_ID.test(parts[1] ?? "") ? parts[1] : "";
      if (req.method === "GET" && req.path === "/healthz") { route = "/healthz"; reply = { status: 200, body: { ok: true } }; }
      else if (!runnerKeyMatches(this.deps.config.runnerKey, header(req.headers, AGENT_KEY_HEADER))) reply = { status: 401, body: { error: "unauthorized" } };
      else if (req.method === "POST" && req.path === "/runs") { route = "/runs"; reply = await this.startRun(await req.body()); runId = isObject(reply.body) && typeof reply.body.runId === "string" && reply.status === 200 ? reply.body.runId : ""; }
      else if (req.method === "GET" && id && parts.length === 2) { route = "/runs/:id"; runId = id; const found = this.lookup(id); reply = found ? { status: 200, body: found } : { status: 404, body: { error: "not_found" } }; }
      else if (req.method === "POST" && id && parts.length === 3 && parts[2] === "stop") {
        route = "/runs/:id/stop"; runId = id;
        const live = this.live.get(id);
        if (live) { void live.run.stop(); reply = { status: 200, body: { ok: true } }; }
        else reply = this.stored(id) ? { status: 200, body: { ok: true } } : { status: 404, body: { error: "not_found" } };
      }
      else reply = { status: 404, body: { error: "not_found" } };
    } catch {
      // 오류 내용은 내보내지도 적지도 않는다(요청 본문이 섞였을 수 있다)
      reply = { status: 500, body: { error: "server_error" } };
    }
    this.deps.log(`${/^[A-Z]{3,7}$/.test(req.method) ? req.method : "?"} ${route} ${reply.status} ${this.now() - started}ms${runId ? ` run=${runId}` : ""}`);
    return reply;
  }

  private async startRun(raw: unknown): Promise<HttpReply> {
    const bad: HttpReply = { status: 400, body: { error: "bad_request" } };
    if (this.closing) return { status: 503, body: { error: "shutting_down" } };
    if (!isObject(raw)) return bad;
    const { owner, planId, recipeId } = raw;
    if (typeof owner !== "string" || !OWNER.test(owner) || typeof planId !== "string" || !PLAN_ID.test(planId) || typeof recipeId !== "string") return bad;
    const vault = cleanVault(raw.vault);
    if (!vault) return bad;
    const recipe = (this.deps.recipes ?? findRecipe)(recipeId);
    // 검증 전용 스위치가 켜져 있어도 돌릴 수 있는 일(ready · screen)인지는 똑같이 본다 — 갈 곳만 가짜 사이트로 바뀐다
    const real = targetOf(recipe);
    const target = real && this.deps.config.verify && this.deps.verifyTarget ? { allow: [...this.deps.verifyTarget.allow], start: this.deps.verifyTarget.start } : real;
    if (!recipe || !target) return { status: 400, body: { error: "recipe_unavailable" } };
    const viewport = cleanViewport(raw.viewport);

    // 손님당 동시 1개 → 동시 실행 상한 → 하루 횟수 · 금액 상한. 여기부터 자리를 잡을 때까지 기다림(await)이 없다
    for (const [id, who] of this.slots) if (who === owner) return { status: 409, body: { reason: "owner_active", runId: id } };
    if (this.slots.size >= this.deps.config.maxConcurrent) return { status: 429, body: { reason: "busy" } };
    const id = `run-${[...crypto.getRandomValues(new Uint8Array(10))].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    const { config } = this.deps;
    const meter = new CostMeter({ store: this.deps.ledgerFor(kstDay(this.now())), model: CLAUDE_BRAIN_MODEL, now: this.now, limits: { runUsd: config.runUsd, totalUsd: config.dailyUsd, maxRuns: config.dailyRuns, maxCalls: config.runMaxSteps } });
    try { meter.begin(id, recipe.id); }
    catch (error) { if (error instanceof BudgetError) return { status: 429, body: { reason: "daily_limit" } }; throw error; }
    this.slots.set(id, owner);

    try {
      const live = { id, owner, planId, meter, sinks: new Set<LiveSink>(), handoffTimer: null, wallTimer: null, fieldsTimer: null, lastFields: "" } as unknown as Live;
      const made = await this.deps.createDriver({ runId: id, owner, viewport, onFrame: (frame) => this.broadcast(live, { event: "frame", data: frame }) });
      live.driver = made.driver;
      live.run = new AgentRun({
        id, recipe, vault, driver: made.driver, allow: target.allow, now: this.now,
        brain: this.deps.createBrain({ runId: id, recipe, allow: target.allow, start: "start" in target ? target.start : undefined, screen: made.driver.size ?? viewport, meter }),
        limits: { maxSteps: config.runMaxSteps, maxActiveMs: config.runMaxMs },
        sealed: this.deps.sealedFor?.(owner), stepDelayMs: this.deps.stepDelayMs ?? 700,
        onChange: (state) => this.onChange(live, state),
        onEnd: async (state) => {
          this.clearTimers(live);
          meter.end();
          this.live.delete(id); this.slots.delete(id);
          this.deps.summaries.put(this.publicState(live, state));
          for (const sink of live.sinks) sink.close(CLOSE_RUN_ENDED, "ended");
          live.sinks.clear();
          await made.dispose().catch(() => {});
          const usd = meter.current?.usd ?? 0;
          this.deps.log(`run end run=${id} status=${state.status} steps=${state.steps.length} usd=${usd.toFixed(4)}`);
        },
      });
      this.live.set(id, live);
      this.deps.summaries.put(this.publicState(live));
      // 손님을 기다린 시간까지 합친 절대 상한 — 넘겨받기가 여러 번이어도 브라우저를 끝없이 잡고 있지 않는다
      live.wallTimer = this.schedule(() => { void live.run.stop("시간이 너무 오래 걸려서 멈췄어요"); }, config.runMaxMs + 2 * config.handoffTimeoutMs);
      this.deps.log(`run start run=${id} recipe=${recipe.id}`);
      void live.run.start();
      return { status: 200, body: { runId: id } };
    } catch {
      this.slots.delete(id); this.live.delete(id); meter.end();
      return { status: 500, body: { error: "server_error" } };
    }
  }

  private clearTimers(live: Live) {
    live.handoffTimer?.(); live.handoffTimer = null;
    live.wallTimer?.(); live.wallTimer = null;
    if (live.fieldsTimer) { clearInterval(live.fieldsTimer); live.fieldsTimer = null; }
  }

  private broadcast(live: Live, message: Parameters<LiveSink["send"]>[0]) { for (const sink of live.sinks) { try { sink.send(message); } catch { /* 끊긴 통로 */ } } }

  private onChange(live: Live, state: RunState) {
    const publicState = this.publicState(live, state);
    this.deps.summaries.put(publicState);
    this.broadcast(live, { event: "state", data: publicState });
    const waiting = state.status === "needs_human";
    // 넘겨받기 대기 상한 — 넘으면 작업을 닫는다(닫히면 브라우저와 프로필이 지워진다)
    if (waiting && !live.handoffTimer) live.handoffTimer = this.schedule(() => { void live.run.stop(HANDOFF_TIMEOUT_REASON); }, this.deps.config.handoffTimeoutMs);
    else if (!waiting && live.handoffTimer) { live.handoffTimer(); live.handoffTimer = null; }
    // 사람이 필요한 동안만 입력칸 자리를 알려 준다 — 카드가 그 자리를 누르면 휴대폰 키보드를 띄운다(값은 없다)
    const rects = live.driver.editableRects?.bind(live.driver);
    if (waiting && !live.fieldsTimer && rects) {
      const tick = async () => { const text = JSON.stringify(await rects().catch(() => [])); if (text !== live.lastFields && live.fieldsTimer) { live.lastFields = text; this.broadcast(live, { event: "fields", data: JSON.parse(text) as unknown }); } };
      live.fieldsTimer = setInterval(() => void tick(), 500);
      live.fieldsTimer.unref?.();
      void tick();
    } else if (!waiting && live.fieldsTimer) {
      clearInterval(live.fieldsTimer); live.fieldsTimer = null; live.lastFields = "";
      this.broadcast(live, { event: "fields", data: [] });
    }
  }

  /**
   * 손님 기기가 화면에 붙어도 되는가 — Origin 허용 목록 → 입장권(그 작업 것 · 만료 전 · 서명) → 입장권의 owner 가 작업의 owner.
   * 왜 안 되는지는 상태 번호로만 알린다.
   */
  async authorizeLive(input: { path: string; token: string | null; origin: string | undefined }): Promise<{ ok: true; runId: string; exp: number } | { ok: false; status: 401 | 403 | 404 | 429 }> {
    const started = this.now();
    const parts = input.path.split("/").filter(Boolean);
    const id = parts.length === 3 && parts[0] === "runs" && parts[2] === "live" && RUN_ID.test(parts[1]) ? parts[1] : "";
    const line = (status: number) => this.deps.log(`WS /runs/:id/live ${status} ${this.now() - started}ms${id && status === 101 ? ` run=${id}` : ""}`);
    const no = (status: 401 | 403 | 404 | 429) => { line(status); return { ok: false as const, status }; };
    const origin = (input.origin ?? "").replace(/\/+$/, "");
    if (!origin || !this.deps.config.allowedOrigins.includes(origin)) return no(403);
    if (!id || !input.token) return no(401);
    const claims = await verifyLiveToken(this.deps.config.runnerKey, input.token, { runId: id }, Math.floor(this.now() / 1000));
    if (!claims) return no(401);
    const run = this.lookup(id);
    if (!run) return no(404);
    if (run.owner !== claims.owner) return no(401);
    if ((this.live.get(id)?.sinks.size ?? 0) >= MAX_SINKS_PER_RUN) return no(429);
    line(101);
    return { ok: true, runId: id, exp: claims.exp };
  }

  /** 붙은 뒤 — 지금 상태 · 마지막 화면부터 보내고, 입장권이 만료되면 끊는다. 받은 입력은 넘겨받기 통로로만 간다 */
  attach(runId: string, exp: number, sink: LiveSink): { onMessage(raw: unknown): void; detach(): void } {
    const live = this.live.get(runId);
    if (!live) {
      const ended = this.stored(runId);
      if (ended) sink.send({ event: "state", data: ended });
      sink.close(CLOSE_RUN_ENDED, "ended");
      return { onMessage() {}, detach() {} };
    }
    live.sinks.add(sink);
    sink.send({ event: "state", data: this.publicState(live) });
    if (live.driver.lastFrame) sink.send({ event: "frame", data: live.driver.lastFrame });
    if (live.lastFields) sink.send({ event: "fields", data: JSON.parse(live.lastFields) as unknown });
    const cancel = this.schedule(() => { live.sinks.delete(sink); sink.close(CLOSE_TOKEN_EXPIRED, "token_expired"); }, Math.max(exp * 1000 - this.now(), 0));
    return {
      onMessage: (raw) => {
        if (!live.sinks.has(sink) || !isObject(raw)) return;
        if (raw.type === "resume") { void live.run.resume({ saveLogin: raw.saveLogin === true }); return; }
        if (raw.type !== "input" || !isObject(raw.input)) return;
        const input = toHumanInput(raw.input, live.driver.size ?? { width: 412, height: 640 });
        // 사람이 필요한 순간에만 받는다(엔진이 확인) — 내용은 어디에도 남기지 않는다
        if (input) void live.run.humanInput(input).catch(() => {});
      },
      detach: () => { cancel(); live.sinks.delete(sink); },
    };
  }

  /** 내려갈 때 — 새 작업을 받지 않고, 도는 작업을 모두 닫는다(브라우저 · 프로필 정리 포함) */
  async shutdown(): Promise<void> {
    this.closing = true;
    // 닫히면서 마지막 상태가 손님 화면에 가고(onChange), 통로는 onEnd 가 끊는다
    await Promise.all([...this.live.values()].map((live) => live.run.stop(RESTART_REASON).catch(() => {})));
  }
}
