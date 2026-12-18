import { connectionGuide, connectionStartable, findConnection, type AgentConnection } from "../../../lib/agent/connections";
import { cleanIdentity, type IdentityFacts } from "../../../lib/agent/identity";
import type { RunnerSaveResult } from "../../../lib/agent/vault-login/runner-save";
import { failLine } from "../../../lib/agent/run/fail-kinds";
import { scopeHost } from "../../../lib/agent/vault-login/scope";
import { WAITING_RUN_SITE } from "../../../lib/agent/vault-login/items";
import { LOGIN_MAX_FAILS } from "../../../lib/agent/vault-login/login-watch";
import { TrialLogins } from "../../../lib/agent/vault-login/trial";
import type { SealedVault } from "../../../lib/agent/vault-sealed/vault";
import { findRecipe } from "../../../lib/agent/recipes";
import type { PhoneKeyManager } from "../../../lib/agent/vault-phone/runner-keys";
import { BROWSER_GONE, CLOSE_RUN_ENDED, CLOSE_TOKEN_EXPIRED, HANDOVER_TIMING } from "../../../lib/agent/remote/handover";
import { LIVE_INPUT_LIMITS, LIVE_INPUTS, parseHumanInput } from "../../../lib/agent/remote/input";
import { AGENT_KEY_HEADER, runnerKeyMatches, usableRunnerKey, verifyLiveToken } from "../../../lib/agent/remote/token";
import { CLAUDE_BRAIN_MODEL, type ClaudeTrace } from "../../../lib/agent/run/claude-brain";
import { CallLog, callTally, type CallLine } from "../../../lib/agent/run/call-log";
import { siteHostOf } from "../../../lib/agent/run/end-lines";
import { createConnectBrain } from "../../../lib/agent/run/connect-brain";
import { createLearnBrain } from "../../../lib/agent/run/learn-brain";
import { LEARN_LIMITS } from "../../../lib/staff-learn/config";
import { LearnRecorder, learnPage, type LearnEvent, type LearnSnapshot } from "../../../lib/staff-learn/record";
import { BudgetError, CostMeter, type LedgerStore } from "../../../lib/agent/run/cost-meter";
import { checkUrl, type UrlGate } from "../../../lib/agent/run/net-guard";
import { answerFits, cleanAnswer } from "../../../lib/agent/run/requests";
import { DEFAULT_POLL_AFTER_S, runnerEstablishment } from "../../../lib/agent/remote/session-ready";
import { AgentRun } from "../../../lib/agent/run/runner";
import { DeviceBrowserDriver } from "../../../lib/agent/device/driver";
import { cleanWatch, watchOnce } from "./watch";
import { createFrameGate, type FrameGate } from "./frame-gate";
import { RTC_LIMITS, type RtcFactory, type RtcSession } from "./rtc";
import type { AgentTask, Brain, BrowserDriver, HumanInput, RunState, SealedAccess } from "../../../lib/agent/run/types";
import type { AgentRecipe, AgentVault, VaultKey } from "../../../lib/agent/types";
import { normalizeAutonomy } from "../../../lib/prefs/autonomy";
import { cleanPermissionTable } from "../../../lib/agent/connection-settings";
import { POST_LIMITS, POST_VIEWPORT, publishSite } from "../../../lib/agent/run/prepared-post";

/*
 * 작업 서버(server 모드)의 규칙 — 누가 무엇을 부를 수 있는지, 얼마나 돌 수 있는지. 네트워크 · 브라우저 · 파일을 직접 쓰지 않는다
 * (그것들은 main.ts 가 끼워 준다) — 그래서 scripts/agent-server.test.ts 가 이 파일 전체를 가짜 브라우저로 돌린다.
 *
 * 약속(오늘창업 서버 · 화면과 공유):
 *   서버끼리 — 머리글 x-agent-key 가 맞아야 한다. 없거나 틀리면 401
 *     POST /establishment {owner} → {state, pollAfterS?, retryAfterS?} — 세션 세우기 상태(lib/agent/remote/session-ready.ts)
 *     POST /runs {owner, planId, recipeId, vault, viewport} → {runId} · 429 {reason:"busy", pollAfterS} · 429 {reason:"daily_limit"}(그 손님의 하루 상한) · 429 {reason:"server_limit"}(서버 전체 하루 상한) · 409 {reason:"owner_active", runId}
 *     POST /runs {owner, planId?, goal, startUrl?, recipeId?, vault?, viewport} → {runId} — 자유 과제: 작업 설명서 없이 목표 문장으로 시작한다(recipeId 는 참고 메모).
 *       두 모양 모두 autonomy?(손님이 고른 '어디까지 알아서 할까요' — ask_all | ask_irreversible | max_auto)를 받는다. 없거나 이상하면 기본(ask_irreversible)으로 돌고 거절하지 않는다(예전 사이트와 섞여도 같은 동작).
 *       연결하기에는 쓰지 않는다(로그인 화면을 열고 손님에게 넘길 뿐)
 *       시작 주소는 주소 규칙(lib/agent/run/net-guard.ts)을 지나야 한다 — 내부 주소 · https 가 아닌 주소는 400. 시작할 곳도 메모도 없으면 400
 *     POST /runs 공통 allowSave? — false 면 저장 금지 실행(운영자가 아닌 손님 — lib/agent/remote/access.ts): 금고를 붙이지 않아 로그인 저장 제안(offerSave) · 금고형 로그인 카드가 없고,
 *       어느 길로 온 saveLogin 도 무시한다. 답 {runId, saveOff:true}(409 owner_active 에도). 연결하기는 400. 표시가 없거나 false 가 아니면 예전과 같다(예전 웹 서버는 운영자만 시작했다)
 *     POST /runs/:id/answer {requestId, answer, saveLogin?} → {ok:true} | {ok:false, error:"not_pending"} — 승인 요청 카드의 답. answer 는 {action, optionId?, optionIds?, value?} 한 모양(대화에서 말로 답했을 때 오늘창업 서버가 부른다). 대기 중인 그 카드가 아니면 ok:false
 *     POST /runs {owner, kind:"connect", connectionId, viewport} → {runId} — 앱 · 서비스 연결(lib/agent/connections.ts). 로그인 화면을 열고 손님에게 넘긴 뒤,
 *          로그인이 확인되면 로그인 상태를 금고에 넣고 끝난다. AI 를 부르지 않는다(장부에 0원으로 남는다). 금고가 꺼져 있으면 503 {error:"vault_off"}
 *     POST /runs {owner, kind:"learn", startUrl, viewport} → {runId} — 보여 주며 가르치기(lib/staff-learn). 시작 화면을 열고 곧바로 사람에게 넘긴다(AI 0번 · 금고 없음 · 기기 브라우저 아님).
 *          넘겨받기 입력마다 브라우저에 넣기 직전에 '무엇을 눌렀나 · 어느 칸에 넣었나'를 이름으로만 적는다(lib/staff-learn/record.ts — 좌표 · 그림 · 비밀 칸 값 · 붙여 넣은 글 없음).
 *          [다 했어요]로 끝나면(done) 기록을 메모리에 30분 둔다. 멈춤 · 시간 초과면 버린다
 *     POST /runs/:id/recording {owner} → {events, truncated, start} — 그 기록을 한 번만 내준다(내주면 지운다). 주인이 아니거나 없으면 404
 *     GET  /runs/:id → 상태(owner 포함 · 화면 그림과 입력 내용 없음)   POST /runs/:id/stop
 *     POST /identity {owner, identity:{name, birth, phone}} → {ok:true} — 본인확인 정보를 금고에 잠가 둔다(lib/agent/identity.ts). 이 서버만 금고 열쇠를 갖는다.
 *          받은 값은 금고에 넣는 것 말고 어디에도(로그 · 요약 · 상태) 쓰지 않는다. 금고가 꺼져 있으면 503 {error:"vault_off"} · 모양이 틀리면 400(어느 칸인지만)
 *     GET  /vault/item → {ok:true, vault} — 금고형 로그인을 맡을 수 있는가(값은 오가지 않는다)
 *     POST /vault/item {owner, item} → {ok:true, saved:[겉모습]} — 금고형 로그인(사이트 아이디 · 비밀번호 · 2단계 키 · 앱 비밀번호 · API 키 · 주소 · 전화 — lib/agent/vault-login).
 *          비밀 칸은 손님 브라우저가 이 서버 공개키로 잠근 상자다 — 이 서버가 열어 곧바로 금고에 봉인한다. 스위치 · 열쇠가 없으면 503 {error:"vault_off"} · 모양이 틀리면 400(어느 칸인지만)
 *     POST /watch {owner, watchId, url, test} → {state} | {state:"blocked", reason} — 기다림의 지켜보기 한 번(watch.ts · lib/wait/session-probe.ts). 맡겨 둔 그 사이트 로그인 상태로
 *          그 화면을 읽어 판정만 돌려준다. 두뇌 · 하루 실행 장부를 쓰지 않는다 · 글자를 치지 않는다 · 화면을 중계하지 않는다. 모양이 틀리면 400 · 자리가 없으면 429 {reason:"busy"}
 *          (실행 중인 일과 같은 자리 상한) · 금고가 꺼진 서버면 브라우저를 열지 않고 {state:"blocked", reason:"login"}
 *     GET  /healthz → 열쇠 없이 {ok:true, draining, active} — 내려가는 중인가 · 남은 일 수(숫자만). 내려가는 중(drain)에는 POST /runs 가 503 {error:"shutting_down"}(웹이 다시 부른다)
 *     where:"device"(작업 · 자유 과제) — 손님 휴대폰 안 브라우저로 연다(lib/agent/device). 서버 크롬을 띄우지 않고, 엔진의 걸음은 device=1 로 붙은 손님 기기가 실행한다.
 *          금고(로그인 상태 · 본인확인)를 쓰지 않는다 — 로그인 · 인증은 손님이 자기 휴대폰에서 직접. 연결하기에는 쓰지 않는다(400)
 *   작업 서버 → 오늘창업 서버(알림) — POST /runs 에 notify(봉인된 표, lib/notify-work/handle.ts — 이 서버는 열지 못한다)가 왔으면,
 *     상태가 바뀔 때마다(진행 → 사람 필요 → 끝 · 새 넘김) deps.notify 로 { owner, notify, seenAt, state } 를 보낸다(main.ts 가 POST <AGENT_EVENT_API_URL>/:id/event 로 잇는다).
 *     state 에는 글이 없다(걸음 글 · 넘김 안내 · 결과 요약을 싣지 않는다 — 시각 · 상태 · 까닭 이름뿐). seenAt 은 손님 화면이 마지막으로 붙어 있던 시각(지금 붙어 있으면 지금).
 *     GET /runs/:id 답에도 seenAt 이 있다(미뤄 둔 알림을 보내기 직전에 오늘창업 서버가 다시 묻는다).
 *   손님 기기 — WebSocket /runs/:id/live?token=<입장권>. 입장권이 그 작업 것이고 owner 가 같을 때만. Origin 은 허용 목록에 있어야 한다
 *     서버 → 기기: {event:"hello", data:{v, tick, inputs, frames}} 를 맨 먼저(예전 화면은 모르는 사건이라 버린다) → {event:"state"|"frame"|"fields", data} — 지금 상태 · 마지막 화면 · 입력칸 자리
 *                  주소에 frames=bin 을 붙인 기기는 그림을 이진으로 받는다(lib/agent/remote/frame-wire.ts — 받은 그림마다 {type:"ack", seq}, 확인 안 된 64KB 넘으면 최신 한 장만,
 *                  {type:"view", on} 으로 화면이 안 보이면 0장 · view=0 이면 처음부터 끔). 화면을 보는 기기가 하나도 없으면 서버 브라우저 화면 중계를 멈춘다
 *     실시간 영상(AGENT_LIVE_WEBRTC=1 · rtc.ts): hello 에 rtc:true. 이진 기기가 {type:"rtc", op:"start"} → {event:"rtc", data:{op:"offer", sdp}} → {type:"rtc", op:"answer", sdp}
 *                  → 영상이 서면 {op:"playing"}(그 기기에 JPEG 0장) · {op:"stop"} 이나 세션이 죽으면 {event:"rtc", data:{op:"closed"}} 와 함께 JPEG 로
 *                  · 영상은 사람 차례(needs_human)일 때만 — 차례가 끝나면 서버가 닫고 {op:"closed", turn:true}
 *                  {event:"tick"} 20초마다(살아 있음 — 정지 화면이라 프레임이 없어도 기기가 통로를 검사할 수 있다)
 *     기기 → 서버: {type:"input", input:{type:"tap"|"down"|"move"|"up"|"text"|"key"|"scroll"|"paste", …}}(좌표는 0~1 비율 · 표는 lib/agent/remote/input.ts) · {type:"answer", requestId, answer:{action, …}, saveLogin} · {type:"resume", saveLogin}(예전 화면)
 *       입력은 한 줄로 차례대로 브라우저에 넣는다 — 밀린 move 는 최신 하나만. 붙여넣기는 비밀 칸(비밀번호)이면 128자까지. 누른 채 끊긴 기기는 뗀 것으로 마무리한다(up)
 *     (웹 쪽 lib/agent/remote/live.ts 의 remoteLive 와 같은 모양)
 *     입장권이 만료되면 4401 로 끊는다 — 기기는 새 입장권으로 다시 붙는다. 작업이 끝나면 4410 "ended", 서버 브라우저가 죽으면 작업을 멈추고 4410 "browser_gone"(기기는 다시 붙지 않는다)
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
  /** 비용 상한(달러) — 한 실행 · 서버 전체 하루 총액, 서버 전체 하루 시작 횟수(환경값 AGENT_GLOBAL_DAILY_*) */
  runUsd: number; dailyUsd: number; dailyRuns: number;
  /** 손님 한 명의 하루 상한 — 달러 · 시작 횟수(환경값 AGENT_OWNER_DAILY_*). 없으면 서버 전체 값과 같게 본다(예전 설정 · 시험) */
  ownerDailyUsd?: number; ownerDailyRuns?: number;
  /** 끝난 작업 요약을 두는 시간 */
  summaryTtlMs: number;
  /** 내려갈 때(SIGTERM · 새 판 올리기) 돌던 일이 끝나기를 기다리는 한도 — DRAIN. 없거나 0 이면 곧바로 멈춘다(예전 동작 · 시험) */
  drainMaxMs?: number;
  brain: "claude" | "scripted";
  /** 검증 전용 스위치 — 켜면 컨테이너 안 가짜 사이트로만 간다 */
  verify: boolean;
  /** 우리 자신의 주소(이 서버의 이름 등) — 에이전트가 열지 않는다. 오늘창업 사이트(allowedOrigins)는 저절로 들어간다 */
  selfHosts?: readonly string[];
  /** 준비된 게시물의 사진을 받아 올 수 있는 우리 보관소 주소(환경값 AGENT_POST_FILE_HOSTS) — 비어 있으면 그런 일은 받지 않는다 */
  postHosts?: readonly string[];
  port: number; host: string;
};

export type Env = Record<string, string | undefined>;
export const VERIFY_ENV = "AGENT_VERIFY_FAKE_SITE";
export const RUNNER_MODE_ENV = "AGENT_RUNNER_MODE";

/**
 * 하루 상한 환경값 — 서버 전체(GLOBAL)와 손님 한 명(OWNER)을 따로 둔다.
 * 예전 이름(AGENT_DAILY_USD_LIMIT · AGENT_DAILY_RUN_LIMIT)은 이 서버에서 '서버 전체'였다 — 사이트 쪽 AGENT_DAILY_RUN_LIMIT(손님별)과 헷갈려
 * 새 이름으로 바꿨고, 새 이름이 없을 때만 예전 이름을 서버 전체 값으로 읽는다(경고 한 줄).
 * 기본값은 예전과 같거나 더 낮다 — 값을 올리는 것은 운영자가 정한다.
 */
export const DAILY_LIMIT_ENV = {
  globalUsd: "AGENT_GLOBAL_DAILY_USD_LIMIT", globalRuns: "AGENT_GLOBAL_DAILY_RUN_LIMIT",
  ownerUsd: "AGENT_OWNER_DAILY_USD_LIMIT", ownerRuns: "AGENT_OWNER_DAILY_RUN_LIMIT",
  legacyUsd: "AGENT_DAILY_USD_LIMIT", legacyRuns: "AGENT_DAILY_RUN_LIMIT",
} as const;
export const DAILY_LIMIT_DEFAULTS = { globalUsd: 5, globalRuns: 10, ownerUsd: 2, ownerRuns: 5 } as const;

/**
 * 내려가기 한도 — 설정값 하나(AGENT_DRAIN_MAX_MINUTES). 새 판을 올리면(docker compose up --force-recreate) 도커가 SIGTERM 을 보내고,
 * 작업 서버는 새 일을 받지 않은 채(POST /runs 503 shutting_down) 돌던 일이 스스로 끝나기를 이 시간까지 기다린 뒤 내려간다.
 *   기본 25분 = 한 실행이 움직이는 시간 상한(AGENT_RUN_MAX_MINUTES 기본 25) — 배포 순간에 움직이던 일은 제 상한까지 다 돌 수 있다.
 *   손님 차례(승인 · 로그인 대기)인 일도 같은 한도까지만 기다리고, 닿으면 RESTART_REASON 한 줄로 멈춘다(끝없이 기다리지 않는다).
 *   위쪽 끝도 25분 — compose.yml stop_grace_period(26m)가 '한도 + exitMarginMs(브라우저 정리 · 종료)'보다 길어야 도커가 기다리다 죽이지(SIGKILL) 않는다.
 *   규칙 시험: scripts/agent-runner-drain.test.ts(compose 값과 이 표가 맞는지도 본다)
 */
export const DRAIN = { env: "AGENT_DRAIN_MAX_MINUTES", defaultMinutes: 25, maxMinutes: 25, exitMarginMs: 30_000, composeGrace: "26m" } as const;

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
  /** 새 이름이 있으면 새 이름, 없고 예전 이름만 있으면 예전 이름(경고) */
  const pick = (name: string, legacy: string) => {
    const set = (value: string | undefined) => value !== undefined && value !== "";
    if (set(env[name])) { if (set(env[legacy])) warnings.push(`${legacy} 는 예전 이름이에요 — ${name} 값을 써요. 예전 이름 줄은 지워 주세요`); return name; }
    if (set(env[legacy])) { warnings.push(`${legacy} 는 예전 이름이에요(서버 전체 하루 상한) — ${name} 로 바꿔 주세요`); return legacy; }
    return name;
  };
  const config: RemoteConfig = {
    runnerKey: key,
    allowedOrigins: (env.AGENT_ALLOWED_ORIGINS ?? "").split(",").map((item) => item.trim().replace(/\/+$/, "")).filter(Boolean),
    selfHosts: (env.AGENT_SELF_HOSTS ?? "").split(",").map((item) => item.trim().toLowerCase()).filter((item) => /^[a-z0-9.-]+$/.test(item)),
    postHosts: (env.AGENT_POST_FILE_HOSTS ?? "").split(",").map((item) => item.trim().toLowerCase()).filter((item) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(item)),
    maxConcurrent: Math.floor(num("AGENT_MAX_CONCURRENT", 2, 1, 4)),
    handoffTimeoutMs: num("AGENT_HANDOFF_TIMEOUT_MINUTES", 30, 0.01, 120) * 60_000,
    runMaxMs: num("AGENT_RUN_MAX_MINUTES", 25, 0.01, 60) * 60_000,
    runMaxSteps: Math.floor(num("AGENT_RUN_MAX_STEPS", 45, 1, 200)),
    runUsd: num("AGENT_RUN_USD_LIMIT", 1, 0.01, 20),
    dailyUsd: num(pick(DAILY_LIMIT_ENV.globalUsd, DAILY_LIMIT_ENV.legacyUsd), DAILY_LIMIT_DEFAULTS.globalUsd, 0.01, 500),
    dailyRuns: Math.floor(num(pick(DAILY_LIMIT_ENV.globalRuns, DAILY_LIMIT_ENV.legacyRuns), DAILY_LIMIT_DEFAULTS.globalRuns, 1, 1000)),
    ownerDailyUsd: num(DAILY_LIMIT_ENV.ownerUsd, DAILY_LIMIT_DEFAULTS.ownerUsd, 0.01, 500),
    ownerDailyRuns: Math.floor(num(DAILY_LIMIT_ENV.ownerRuns, DAILY_LIMIT_DEFAULTS.ownerRuns, 1, 1000)),
    summaryTtlMs: 24 * 3_600_000,
    drainMaxMs: num(DRAIN.env, DRAIN.defaultMinutes, 0, DRAIN.maxMinutes) * 60_000,
    brain: wantScripted ? "scripted" : "claude",
    verify,
    port: Math.floor(num("AGENT_PORT", 18311, 1, 65535)),
    host: env.AGENT_LISTEN_HOST || "127.0.0.1",
  };
  for (const origin of config.allowedOrigins) if (!/^https?:\/\/[^/\s]+$/.test(origin)) reasons.push("AGENT_ALLOWED_ORIGINS 모양이 올바르지 않아요(예: https://oneulstart.com)");
  if (reasons.length) return { ok: false, reasons };
  if (!config.allowedOrigins.length) warnings.push("AGENT_ALLOWED_ORIGINS 가 비어 있어요 — 손님 기기는 화면에 붙을 수 없어요");
  if ((config.ownerDailyUsd ?? 0) > config.dailyUsd || (config.ownerDailyRuns ?? 0) > config.dailyRuns) warnings.push("손님 한 명의 하루 상한이 서버 전체 상한보다 커요 — 서버 전체 상한이 먼저 닿아요");
  if ((config.drainMaxMs ?? 0) < config.runMaxMs) warnings.push(`${DRAIN.env} 가 한 실행 시간 상한(AGENT_RUN_MAX_MINUTES)보다 짧아요 — 새 판을 올릴 때 움직이던 일이 한도에 닿아 멈출 수 있어요`);
  if (!env.AGENT_VAULT_KEY) warnings.push("AGENT_VAULT_KEY 가 없어요 — 로그인 저장(금고)은 꺼 두고 작업만 돌아요");
  if (verify) warnings.push(`검증 전용 스위치(${VERIFY_ENV}=1)가 켜져 있어요 — 모든 작업이 컨테이너 안 가짜 사이트로 가요. 운영에서는 반드시 꺼야 해요`);
  return { ok: true, config, warnings };
}

/** 한국 시간 기준 날짜(YYYY-MM-DD) — 하루 상한은 한국 자정에 새로 센다 */
export const kstDay = (ms: number) => new Date(ms + 9 * 3_600_000).toISOString().slice(0, 10);

/** 오늘창업 서버 · 손님 화면에 주는 상태 — 화면 그림 · 입력 내용은 없다 */
export type PublicRun = RunState & { owner: string; planId: string };

/**
 * 끝난(또는 돌던) 작업 요약을 두는 곳 — 파일(main.ts) · 메모리(시험).
 * putCalls: AI 호출 한 번마다 한 줄(lib/agent/run/call-log.ts — 도구 이름과 숫자뿐). 요약 옆에 두고 remove 가 함께 지운다(보관 기간이 같다)
 */
export interface SummaryStore { all(): PublicRun[]; put(run: PublicRun): void; remove(id: string): void; putCalls?(id: string, lines: readonly CallLine[]): void; calls?(id: string): CallLine[] | null }
export function memorySummaries(): SummaryStore {
  const map = new Map<string, string>(), calls = new Map<string, string>();
  return {
    all: () => [...map.values()].map((text) => JSON.parse(text) as PublicRun), put: (run) => { map.set(run.id, JSON.stringify(run)); }, remove: (id) => { map.delete(id); calls.delete(id); },
    putCalls: (id, lines) => { calls.set(id, JSON.stringify(lines)); }, calls: (id) => { const text = calls.get(id); return text ? (JSON.parse(text) as CallLine[]) : null; },
  };
}

export type Frame = { data: string; width: number; height: number };
export type FieldRect = { x: number; y: number; w: number; h: number; secret: boolean };
export type RemoteDriver = BrowserDriver & { size?: { width: number; height: number }; lastFrame?: Frame | null; /** 화면 중계 켬/끔 — 보는 기기가 하나도 없으면 끈다(서버 크롬이 JPEG 를 만들지 않게) */ setViewing?: (on: boolean) => void | Promise<void>; editableRects?: () => Promise<FieldRect[]>; /** 지금 입력 자리가 비밀 칸(비밀번호)인가 — 붙여넣기 128자 상한에 쓴다. 모르면 비밀 칸으로 본다 */ focusedSecret?: () => Promise<boolean> };
export type Viewport = { width: number; height: number };
export type Cancel = () => void;

export type CoreDeps = {
  config: RemoteConfig;
  log: (line: string) => void;
  /** 그날(한국 시간)의 비용 장부 */
  ledgerFor: (day: string) => LedgerStore;
  summaries: SummaryStore;
  /** 브라우저 하나 — dispose 는 프로필 · 작업 폴더를 지운다 */
  /** 실시간 영상(WebRTC) 세션 — AGENT_LIVE_WEBRTC=1 일 때만(rtc.ts). 없으면 hello 에 rtc 를 싣지 않고 기기는 JPEG 만 쓴다 */
  createRtc?: RtcFactory;
  /** 결제 지킴이(lib/agent/run/payment-guard.ts) — AGENT_PAYMENT_GUARD=1 일 때만 true. 꺼져 있으면 결제 버튼은 예전처럼 승인 카드 → 화면 넘김만 */
  paymentGuard?: boolean;
  createDriver: (input: { runId: string; owner: string; viewport: Viewport; onFrame: (frame: Frame) => void; /** 브라우저가 스스로 죽었다(닫지 않았는데 끊김) — 작업을 멈추고 기기에 4410 browser_gone */ onGone: () => void; /** 서버 크롬이 문서 이동 하나를 막았다 — 까닭 한 줄(일의 상태 글로) */ onBlocked?: (why: string) => void }) => Promise<{ driver: RemoteDriver; dispose: () => Promise<void>; /** 그 일의 임시 폴더(끝나면 지워진다) — 준비된 게시물의 사진을 여기에 받는다 */ filesDir?: string }>;
  /** 준비된 게시물의 사진 한 장을 그 일의 임시 폴더로 받아 온다 — 받았으면 true. 없으면 그런 일은 받지 않는다(main.ts: 우리 보관소 · JPEG · 크기 상한) */
  fetchPostFile?: (url: string, into: string) => Promise<boolean>;
  /** recipe 는 참고 메모 — 자유 과제에는 없다. allow 는 과제의 사이트 */
  /** onTrace: AI 호출마다의 기록 — core 가 받아 도구 이름과 숫자만 호출 줄(CallLog)로 남긴다 */
  createBrain: (input: { runId: string; recipe?: AgentRecipe; task: AgentTask; allow: readonly string[]; start?: string; screen: Viewport; meter: CostMeter; onTrace?: (item: ClaudeTrace) => void }) => Brain;
  /** 이름이 어느 주소로 풀리는지(DNS) — 내부 주소로 풀리는 이름을 막는 데 쓴다. 없으면 글자 규칙만 본다(시험) */
  resolveHost?: (host: string) => Promise<string[]>;
  /** 금고 창구(손님 한 명) — 없으면 금고 없이 돈다. runId 는 사용 기록의 '어느 작업'(lib/agent/vault-log-access.ts) */
  sealedFor?: (owner: string, runId?: string) => SealedAccess;
  /** 휴대폰 금고 열쇠 관리자(빌린 열쇠는 메모리에만) — 없으면 휴대폰 금고 길(/vault/*)이 없다. lib/agent/vault-phone/runner-keys.ts */
  phoneKeys?: PhoneKeyManager;
  /** 본인확인 정보를 금고에 넣는 길 — 없으면(금고 꺼짐) 받지 않는다 */
  saveIdentity?: (owner: string, facts: IdentityFacts) => Promise<void>;
  /** 금고형 로그인 항목을 여는 · 넣는 길(lib/agent/vault-login/runner-save.ts) — 없으면(스위치 꺼짐 · 열쇠 없음) 받지 않는다 */
  saveVaultItem?: (owner: string, item: unknown) => Promise<RunnerSaveResult>;
  /** 금고형 로그인 상자를 주어진 금고(이 실행의 메모리 금고)에 여는 길 — 있으면 카드 값은 사이트가 로그인을 받아 준 뒤에만 진짜 금고에 들어간다(lib/agent/vault-login/trial.ts) */
  openVaultItem?: (into: SealedVault, owner: string, item: unknown) => Promise<RunnerSaveResult>;
  /** 검증 전용 스위치가 켜졌을 때 갈 곳(컨테이너 안 가짜 사이트) — 연결하기도 그 사이트의 로그인 화면(start + "login")으로 간다 */
  verifyTarget?: { allow: readonly string[]; start: string };
  recipes?: (id: string) => AgentRecipe | undefined;
  connections?: (id: string) => AgentConnection | undefined;
  now?: () => number;
  /** 나중에 한 번 부르기 — 시험이 시간을 직접 넘긴다 */
  schedule?: (fn: () => void, ms: number) => Cancel;
  stepDelayMs?: number;
  /** [인증 완료]를 누른 뒤 화면이 바뀌기를 기다리는 시간 — 시험이 0 으로 둔다 */
  identityWaitMs?: number;
  /** 기기 안 브라우저 걸음 · 다시 붙기를 기다리는 시간 — 시험이 줄인다(없으면 lib/agent/device/protocol.ts DEVICE_LIMITS) */
  deviceLimits?: { stepMs?: number; gotoMs?: number; connectMs?: number };
  /** 상태가 바뀌었다고 오늘창업 서버에 알리는 길 — 없으면 알리지 않는다. 기다리지 않고 던지지 않는다(main.ts 가 끼운다) */
  notify?: (event: RunEventOut) => void;
};

/** 오늘창업 서버에 알리는 것 — 글 없는 상태(시각 · 상태 · 까닭 이름)와 가명 · 봉인된 표 · 손님 화면이 마지막으로 붙어 있던 시각 */
export type RunEventOut = {
  runId: string;
  body: {
    owner: string; notify: string; seenAt: number | null;
    state: { id: string; status: RunState["status"]; steps: Array<{ at: number; by: string }>; handoff: { reason: string; since: number } | null; startedAt: number; endedAt: number | null; /** 실패 · 멈춤의 끝 문장(쉬운 말) — 알림 세부(명세 04 ②) */ ended?: string | null; /** 지금 사이트 호스트만(lib/agent/run/end-lines.ts siteHostOf) — 끝난 알림 본문 */ site?: string | null };
  };
};
/** 봉인된 표의 모양 — 이 서버는 열지 않고 모양만 본다(lib/notify-work/handle.ts NOTICE_HANDLE_PATTERN 과 같다) */
const NOTICE_HANDLE = /^n1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{20,360}$/;

export type HttpRequest = { method: string; path: string; headers: Record<string, string | string[] | undefined>; body: () => Promise<unknown> };
export type HttpReply = { status: number; body: unknown };
/** 손님 기기로 가는 통로 하나(WebSocket) */
/** binary: 이진 그림(lib/agent/remote/frame-wire.ts)을 받는 기기만 — 붙을 때 frames=bin 을 알린 기기 */
export type LiveSink = { send(message: { event: "state" | "frame" | "fields" | "hello" | "tick" | "rtc" | "device"; data: unknown }): void; close(code: number, reason: string): void; binary?(bytes: Uint8Array): void };
/** 붙을 때 기기가 알리는 것 — bin: 이진 그림을 받는다(흐름 조절 · 켬/끔을 따른다) · view: 지금 화면이 보이는가. 없으면 예전 기기(JSON 그림 · 늘 보는 것으로) */
export type LiveAttach = { bin: boolean; view: boolean; /** 기기 안 브라우저를 돌릴 수 있는 앱(device=1) — 기기 작업이면 엔진의 걸음을 이 기기가 실행한다 */ device?: boolean };

export { CLOSE_RUN_ENDED, CLOSE_TOKEN_EXPIRED };
/** 붙자마자 기기에 알리는 것 — 받는 입력 · 살아 있음 신호 간격. 예전 작업 서버는 보내지 않는다(기기는 그때 예전 입력만 쓴다) */
export const LIVE_HELLO = { v: 3, tick: HANDOVER_TIMING.heartbeatMs, inputs: [...LIVE_INPUTS], frames: ["bin"] };
export const BROWSER_GONE_REASON = failLine("browser_gone");
export const RESTART_REASON = "서버가 다시 시작돼 멈췄어요";
export const HANDOFF_TIMEOUT_REASON = failLine("handoff_timeout");
const RUN_ID = /^run-[0-9a-f]{20}$/;
/** 손님 가명 — 오늘창업 서버가 열쇠로 섞어 만든 32글자(계정 번호 · 이메일이 아니다) */
const OWNER = /^[A-Za-z0-9_-]{32}$/;
/** 사업 번호 — 웹 쪽(service.ts)이 받는 모양과 같다. 로그에는 쓰지 않는다 */
const PLAN_ID = /^[^\s\u0000-\u001f]{1,120}$/;
const VAULT_KEYS: readonly VaultKey[] = ["bizName", "industry", "items", "address", "premises", "openDate", "taxType", "employees", "mallName", "mallUrl", "brandName"];
const MAX_SINKS_PER_RUN = 4;
/**
 * 연결하기 작업의 걸음 상한 — 이동 1 + 손님에게 넘기기 3 + 끝 1, 그리고 금고 카드 값 넣기(아이디 칸 · 아이디 · 비밀번호 칸 · 비밀번호 · 로그인 = 5걸음)를
 * 카드가 다시 뜨는 만큼(LOGIN_MAX_FAILS) — 대본이라 AI 비용은 0원 그대로다
 */
const CONNECT_MAX_STEPS = 12 + 5 * LOGIN_MAX_FAILS;

type Live = {
  id: string; owner: string; planId: string; run: AgentRun; driver: RemoteDriver; meter: CostMeter;
  /** 금고형 로그인 카드로 받은 시험 값(메모리) — 없으면 카드 값이 곧바로 금고에 */
  trial: TrialLogins | null;
  sinks: Set<LiveSink>; handoffTimer: Cancel | null; wallTimer: Cancel | null; fieldsTimer: ReturnType<typeof setInterval> | null; lastFields: string;
  /** 알림 — 봉인된 표(없으면 알리지 않는다) · 마지막으로 알린 상태 · 손님 화면이 마지막으로 붙어 있던 시각 */
  notify: string | null; notified: string; seenAt: number | null;
  /** 마지막으로 본 사이트 이름(호스트만) — 끝난 알림의 본문 한 줄(명세 04 의 2-2 · 실측 5장) */
  site?: string | null;
  /** 서버 브라우저가 스스로 죽었다 — 통로를 4410 browser_gone 으로 끊는다 */
  gone: boolean;
  /** 손님 입력 줄 — 차례대로 넣는다. moveSlot: 아직 넣지 않은 move(새 move 가 오면 이것을 바꾼다) · pressed: 누른 채인 기기와 마지막 자리 */
  inputs: Promise<void>; moveSlot: { input: HumanInput } | null; pressed: { sink: LiveSink; x: number; y: number } | null;
  /** 이진 그림 기기의 그림 문(흐름 조절 · 켬/끔) · 서버 브라우저 화면 중계를 켜 두었는가(보는 기기가 하나라도 있으면) */
  gates: Map<LiveSink, FrameGate>; casting: boolean;
  /** 영상 세션(기기마다 하나) — playing: 기기에서 영상이 섰다(그 기기에는 JPEG 를 보내지 않는다) */
  rtcs: Map<LiveSink, { session: RtcSession; playing: boolean }>;
  /** 기기 안 브라우저 작업 — 드라이버와 걸음을 실행하는 기기 통로(가장 나중에 붙은 device=1 기기 하나) */
  device: { driver: DeviceBrowserDriver; sink: LiveSink | null } | null;
  /** 저장 금지 실행(POST /runs allowSave:false — 손님) — 금고 없이 돌고 saveLogin 을 받지 않는다 */
  saveOff: boolean;
  /** 보여 주며 가르치기 — 넘겨받기 입력의 이름 기록(lib/staff-learn/record.ts). 다른 작업은 null */
  learn: { recorder: LearnRecorder; start: string } | null;
  /** AI 호출 한 번마다 한 줄(도구 이름과 숫자뿐) — 요약을 저장할 때 옆에 함께 저장한다 */
  calls: CallLog;
};
/** 끝난 보여 주기의 기록 — 오늘창업 서버가 한 번 받아 가면 지운다 · 받아 가지 않으면 keepMs 뒤에 지운다 */
type Learned = { owner: string; events: LearnEvent[]; truncated: boolean; start: string; until: number };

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

/** 준비된 게시물 — 사진 주소(우리 보관소의 공개 주소 · https · JPEG) 1~10장과 글. 모양이 하나라도 다르면 받지 않는다 */
export function cleanPost(raw: unknown, hosts: readonly string[]): { photos: string[]; caption: string } | null {
  if (!isObject(raw) || !Array.isArray(raw.photos) || typeof raw.caption !== "string") return null;
  if (!hosts.length || raw.photos.length < 1 || raw.photos.length > POST_LIMITS.photosMax || raw.caption.length > POST_LIMITS.captionMax) return null;
  const photos: string[] = [];
  for (const item of raw.photos) {
    // 받은 글 그대로가 주소여야 한다 — '..' · 인코딩 · 대문자 호스트처럼 읽는 쪽이 바꿔 읽는 꼴은 받지 않는다(아래에서 href 와 견준다)
    if (typeof item !== "string" || item.length > 500 || item.includes("..") || item.includes("%") || item.includes("\\")) return null;
    let url: URL;
    try { url = new URL(item); } catch { return null; }
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash || !hosts.includes(url.hostname.toLowerCase())) return null;
    if (!/^\/storage\/v1\/object\/public\/[a-z0-9-]+\/[A-Za-z0-9_\-./]+\.jpe?g$/.test(url.pathname) || url.pathname.includes("..")) return null;
    if (url.href !== item) return null;
    photos.push(url.href);
  }
  return { photos, caption: raw.caption };
}

export function cleanViewport(raw: unknown): Viewport {
  const side = (value: unknown, min: number, max: number, fallback: number) => (typeof value === "number" && Number.isFinite(value) ? Math.round(Math.min(Math.max(value, min), max)) : fallback);
  const input = isObject(raw) ? raw : {};
  return { width: side(input.width, 320, 1280, 412), height: side(input.height, 480, 1600, 640) };
}

/** 비율 좌표(0~1)를 화면 픽셀로 — 모양이 틀린 입력은 버린다(표는 lib/agent/remote/input.ts — 개발용 server.ts 도 같은 것을 쓴다) */
export function toHumanInput(body: Record<string, unknown>, size: Viewport): HumanInput | null { return parseHumanInput(body, size); }

export class RunnerCore {
  private readonly live = new Map<string, Live>();
  /** 자리 잡기 — 브라우저를 여는 동안에도 동시 실행 수에 들어간다(runId → owner) */
  private readonly slots = new Map<string, string>();
  private readonly learned = new Map<string, Learned>();
  /** 지금 도는 지켜보기 수 — 실행 중인 일과 같은 자리 상한(maxConcurrent)을 나눠 쓴다 */
  private watching = 0;
  private readonly now: () => number;
  private readonly schedule: (fn: () => void, ms: number) => Cancel;
  private closing = false;
  /** 내려가기(drain) — 한 번만 돈다 · 돌던 일이 다 끝나면 기다림을 깨운다 */
  private draining: Promise<{ finished: number; stopped: number }> | null = null;
  private drainWake: (() => void) | null = null;

  constructor(private readonly deps: CoreDeps) {
    this.now = deps.now ?? Date.now;
    this.schedule = deps.schedule ?? ((fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return () => clearTimeout(timer); });
  }

  get activeCount() { return this.slots.size; }

  /** GET /healthz — 숫자와 참/거짓만. active = 자리를 잡은 일 + 도는 지켜보기 */
  health(): { ok: true; draining: boolean; active: number } { return { ok: true, draining: this.closing, active: this.slots.size + this.watching }; }

  /** 자리가 하나 비었다 — 내려가는 중이고 남은 일이 0 이면 기다림을 깨운다 */
  private wakeDrain() { if (this.drainWake && this.slots.size + this.watching === 0) this.drainWake(); }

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

  /** 받아 가지 않은 보여 주기 기록 지우기(30분) */
  private sweepLearned() { for (const [id, kept] of this.learned) if (kept.until <= this.now()) this.learned.delete(id); }

  /** 끝난 지 오래된 요약 지우기(24시간) */
  sweep(): number {
    this.sweepLearned();
    let removed = 0;
    for (const item of this.deps.summaries.all()) if (item.endedAt !== null && item.endedAt + this.deps.config.summaryTtlMs <= this.now()) { this.deps.summaries.remove(item.id); removed++; }
    return removed;
  }

  private publicState(live: Live, state: RunState = live.run.state): PublicRun { return { ...state, owner: live.owner, planId: live.planId }; }
  /** 남겨 두는 요약 — 기기 안 브라우저 작업은 승인 카드의 이름–값(화면에 채워진 값)도 남기지 않는다(손님 화면에는 실시간 상태로만 간다) */
  private kept(live: Live, run: PublicRun): PublicRun {
    if (!live.device) return run;
    const bare = <T extends { pairs?: unknown }>(request: T): T => { const { pairs, ...rest } = request; void pairs; return rest as T; };
    return { ...run, request: run.request ? bare(run.request) : run.request, requests: run.requests?.map(bare) };
  }
  /** 호출 줄 저장 — 요약을 저장할 때마다 함께(돌던 중 서버가 다시 떠도 그때까지의 줄이 남는다) */
  private saveCalls(live: Live) { try { this.deps.summaries.putCalls?.(live.id, live.calls.lines()); } catch { /* 기록 실패는 일을 멈추지 않는다 */ } }
  private stored(id: string): PublicRun | null { return this.deps.summaries.all().find((item) => item.id === id) ?? null; }
  private lookup(id: string): PublicRun | null { const live = this.live.get(id); return live ? this.publicState(live) : this.stored(id); }

  /** 휴대폰 금고 길 — 열쇠 관리자가 없으면 없는 길 */
  private async phoneVault(method: string, path: string, raw: unknown): Promise<HttpReply> {
    const keys = this.deps.phoneKeys;
    if (!keys) return { status: 404, body: { error: "phone_vault_off" } };
    if (method === "GET" && path === "/vault/challenge") return { status: 200, body: keys.challenge() };
    if (method !== "POST" || !isObject(raw) || typeof raw.userId !== "string" || typeof raw.registeredSignPk !== "string") return { status: 400, body: { error: "bad_request" } };
    if (path === "/vault/grant") {
      const sealed = isObject(raw.sealed) ? { enc: raw.sealed.enc, ct: raw.sealed.ct } : { enc: null, ct: null };
      const result = await keys.acceptGrant({ sealed, registeredSignPk: raw.registeredSignPk, userId: raw.userId });
      return result.ok ? { status: 200, body: { ok: true, notAfterMs: result.notAfterMs } } : { status: 409, body: { error: "grant_rejected", reason: result.reason } };
    }
    if (path === "/vault/off") { await keys.forceOff(raw.userId); return { status: 200, body: { ok: true } }; }
    if (path === "/vault/revoke") return (await keys.acceptRevoke({ revoke: raw.revoke, sig: raw.sig, registeredSignPk: raw.registeredSignPk, userId: raw.userId })) ? { status: 200, body: { ok: true } } : { status: 409, body: { error: "revoke_rejected" } };
    return { status: 404, body: { error: "not_found" } };
  }

  /** 서버끼리 부르는 길 — 한 줄 로그를 남긴다 */
  async handle(req: HttpRequest): Promise<HttpReply> {
    const started = this.now();
    let route = "other", runId = "";
    let reply: HttpReply;
    try {
      const parts = req.path.split("/").filter(Boolean);
      const id = parts[0] === "runs" && RUN_ID.test(parts[1] ?? "") ? parts[1] : "";
      // 열쇠 없이 — 살아 있음 · 내려가는 중인가 · 남은 일 수(숫자만, 손님 · 작업 번호 없음). deploy.sh 가 '남은 일 0' 을 기다릴 때 읽는다
      if (req.method === "GET" && req.path === "/healthz") { route = "/healthz"; reply = { status: 200, body: this.health() }; }
      else if (!runnerKeyMatches(this.deps.config.runnerKey, header(req.headers, AGENT_KEY_HEADER))) reply = { status: 401, body: { error: "unauthorized" } };
      // 그 손님의 진행 중 작업 목록(머리글 x-agent-owner = 가명) — 화면을 열 때 알림 · 카드를 맞춘다(참고 앱 GET api/task-progress/displays, 명세 04 의 2-6)
      else if (req.method === "GET" && req.path === "/runs") { route = "/runs"; const owner = header(req.headers, "x-agent-owner") ?? ""; reply = OWNER.test(owner) ? { status: 200, body: { runs: [...this.live.values()].filter((live) => live.owner === owner && (live.run.state.status === "running" || live.run.state.status === "needs_human")).map((live) => ({ id: live.id, status: live.run.state.status })) } } : { status: 400, body: { error: "bad_request" } }; }
      else if (req.method === "POST" && req.path === "/runs") { route = "/runs"; reply = await this.startRun(await req.body()); runId = isObject(reply.body) && typeof reply.body.runId === "string" && reply.status === 200 ? reply.body.runId : ""; }
      // 본인확인 정보를 맡을 수 있는가(금고가 켜져 있는가) — 값은 오가지 않는다
      // 세션 세우기 상태(lib/agent/remote/session-ready.ts) — 이 손님이 지금 시작할 수 있는가 · 줄 서야 하는가. 값은 상태 이름과 다시 물을 초만
      else if (req.method === "POST" && req.path === "/establishment") { route = "/establishment"; const body = await req.body(); reply = isObject(body) && typeof body.owner === "string" && OWNER.test(body.owner) ? { status: 200, body: runnerEstablishment({ closing: this.closing, ownerActive: [...this.slots.values()].includes(body.owner), busy: this.slots.size + this.watching >= this.deps.config.maxConcurrent, pollAfterS: DEFAULT_POLL_AFTER_S }) } : { status: 400, body: { error: "bad_request" } }; }
      // 기다림의 지켜보기 한 번(lib/wait/session-probe.ts) — 맡겨 둔 로그인 상태로 그 화면을 읽어 판정만. 두뇌 · 하루 실행 장부를 쓰지 않는다
      else if (req.method === "POST" && req.path === "/watch") { route = "/watch"; reply = await this.watch(await req.body()); }
      else if (req.method === "GET" && req.path === "/identity") { route = "/identity"; reply = { status: 200, body: { ok: true, vault: Boolean(this.deps.saveIdentity) } }; }
      else if (req.method === "POST" && req.path === "/identity") { route = "/identity"; reply = await this.saveIdentity(await req.body()); }
      else if (req.method === "GET" && req.path === "/vault/item") { route = "/vault/item"; reply = { status: 200, body: { ok: true, vault: Boolean(this.deps.saveVaultItem) } }; }
      else if (req.method === "POST" && req.path === "/vault/item") { route = "/vault/item"; reply = await this.saveVaultItem(await req.body()); }
      // 휴대폰 금고 — 도전값 · 봉인된 허락 · 서명된 끄기(Workers 는 봉인된 채 넘기기만). 값은 로그에 없다
      else if (req.path.startsWith("/vault/")) { route = req.path; reply = await this.phoneVault(req.method, req.path, req.method === "POST" ? await req.body() : null); }
      else if (req.method === "GET" && id && parts.length === 2) { route = "/runs/:id"; runId = id; const found = this.lookup(id); reply = found ? { status: 200, body: { ...found, seenAt: this.seenAt(id) } } : { status: 404, body: { error: "not_found" } }; }
      else if (req.method === "POST" && id && parts.length === 3 && parts[2] === "answer") {
        // 승인 요청 카드의 답 — 대기 중인 그 카드이고 종류에 맞는 답일 때만 먹는다(엔진이 확인)
        route = "/runs/:id/answer"; runId = id;
        const live = this.live.get(id), body = await req.body();
        const answer = isObject(body) ? cleanAnswer(body.answer) : null;
        if (!live) reply = this.stored(id) ? { status: 200, body: { ok: false, error: "not_pending" } } : { status: 404, body: { error: "not_found" } };
        else if (!isObject(body) || typeof body.requestId !== "string" || !answer) reply = { status: 400, body: { error: "bad_request" } };
        else {
          // 답이 먹었는지만 기다린다 — 그 뒤의 일(이어 가기)은 기다리지 않는다
          const pending = live.run.state.request;
          const fits = Boolean(pending && pending.id === body.requestId && answerFits(pending, answer));
          if (fits) void live.run.answer(body.requestId, answer, { saveLogin: !live.saveOff && body.saveLogin === true }).catch(() => {});
          // 대기 중인 그 카드가 아니면(이미 답함 · 새 요청에 밀림 · 시간이 지남 · 맞지 않는 답) not_pending — 같은 답이 두 번 실행되지 않는다
          reply = { status: 200, body: fits ? { ok: true } : { ok: false, error: "not_pending" } };
        }
      }
      else if (req.method === "POST" && id && parts.length === 3 && parts[2] === "recording") {
        // 보여 주기 기록을 한 번만 내준다 — 주인(가명)이 같을 때만. 내주면 지운다
        route = "/runs/:id/recording"; runId = id;
        const body = await req.body();
        this.sweepLearned();
        const kept = this.learned.get(id);
        if (!isObject(body) || typeof body.owner !== "string" || !OWNER.test(body.owner)) reply = { status: 400, body: { error: "bad_request" } };
        else if (!kept || kept.owner !== body.owner) reply = { status: 404, body: { error: "not_found" } };
        else { this.learned.delete(id); reply = { status: 200, body: { events: kept.events, truncated: kept.truncated, start: kept.start } }; }
      }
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

  /** 본인확인 정보 받기 — 금고에 넣고 끝. 값은 이 함수 밖으로 나가지 않는다(답 · 로그에 없음) */
  private async saveIdentity(raw: unknown): Promise<HttpReply> {
    if (!isObject(raw) || typeof raw.owner !== "string" || !OWNER.test(raw.owner)) return { status: 400, body: { error: "bad_request" } };
    if (!this.deps.saveIdentity) return { status: 503, body: { error: "vault_off" } };
    const clean = cleanIdentity(raw.identity);
    if (!clean.ok) return { status: 400, body: { error: "bad_identity", field: clean.field } };
    try { await this.deps.saveIdentity(raw.owner, clean.facts); } catch { return { status: 502, body: { error: "vault_unavailable" } }; }
    return { status: 200, body: { ok: true } };
  }

  /** 금고형 로그인 항목 받기 — 열어서 금고에 넣고 끝. 값은 이 함수 밖으로 나가지 않는다(답 · 로그에 없음) */
  private async saveVaultItem(raw: unknown): Promise<HttpReply> {
    if (!isObject(raw) || typeof raw.owner !== "string" || !OWNER.test(raw.owner)) return { status: 400, body: { error: "bad_request" } };
    if (!this.deps.saveVaultItem) return { status: 503, body: { error: "vault_off" } };
    let result: RunnerSaveResult;
    // 이 손님의 일이 그 사이트의 금고형 로그인 카드를 기다리는 중이면 — 금고가 아니라 그 일의 시험 자리로(사이트가 로그인을 받아 준 뒤에 저장, lib/agent/vault-login/trial.ts)
    const item = isObject(raw.item) ? raw.item : null;
    const asked = item && item.kind === "login" && typeof item.site === "string" ? scopeHost(item.site) : "";
    const cardWaits = (live: Live) => live.owner === raw.owner && Boolean(live.trial) && live.run.state.status === "needs_human" && Boolean(live.run.state.request?.vault);
    // 대화 로그인 카드(사이트 이름만 아는 카드 — WAITING_RUN_SITE)는 이 손님의 일 가운데 금고 카드를 기다리는 하나로 간다(둘 이상이면 어느 것인지 몰라 받지 않는다)
    const byName = asked === WAITING_RUN_SITE ? [...this.live.values()].filter(cardWaits) : [];
    const waiting = asked === WAITING_RUN_SITE ? (byName.length === 1 ? byName[0] : undefined) : asked ? [...this.live.values()].find((live) => cardWaits(live) && live.run.state.request?.vault === asked) : undefined;
    const site = waiting && asked === WAITING_RUN_SITE ? waiting.run.state.request!.vault! : asked;
    // 일의 카드에서 온 값(forRun)은 그 일의 시험 자리로만 — 기다리는 일이 없으면 받지 않는다(로그인을 확인하지 않은 값은 금고에 넣지 않는다)
    if ((raw.forRun === true || asked === WAITING_RUN_SITE) && !waiting?.trial) return { status: 409, body: { error: "no_waiting_run" } };
    const put = waiting?.trial ? { ...item!, site } : raw.item;
    try { result = waiting?.trial ? await waiting.trial.put(site, put) : await this.deps.saveVaultItem(raw.owner, raw.item); } catch { return { status: 502, body: { error: "vault_unavailable" } }; }
    if (!result.ok) return { status: 400, body: { error: "bad_item", field: result.field } };
    // 대화 로그인 카드는 일의 연결(실시간 통로)이 없다 — 받았으면 작업 서버가 그 요청에 [다 했어요]를 대신 보낸다(일의 금고 카드는 화면이 보낸다)
    if (waiting && raw.answer === true && waiting.run.state.request?.id) void waiting.run.answer(waiting.run.state.request.id, { action: "done" }).catch(() => false);
    return { status: 200, body: { ok: true, saved: result.saved } };
  }

  private async startRun(raw: unknown): Promise<HttpReply> {
    const bad: HttpReply = { status: 400, body: { error: "bad_request" } };
    if (this.closing) return { status: 503, body: { error: "shutting_down" } };
    if (!isObject(raw)) return bad;
    const { owner } = raw;
    if (typeof owner !== "string" || !OWNER.test(owner)) return bad;
    // 알림 받을 손님의 봉인된 표 — 모양이 맞을 때만 맡아 둔다(틀리면 알림 없이 돈다)
    const notify = typeof raw.notify === "string" && NOTICE_HANDLE.test(raw.notify) ? raw.notify : null;
    // 휴대폰 금고 손님 — 허락이 오기 전에는 서버 열쇠로 새 항목을 만들지 않게 표시한다
    if (raw.custody === "phone") this.deps.phoneKeys?.markPhone(owner);
    // 저장 금지 실행(손님) — false 일 때만. 로그인 상태 저장이 목적인 연결하기는 열지 않는다
    // 보여 주며 가르치기(learn)도 저장 금지 실행 — 로그인을 저장하지 않고 금고 · 금고형 로그인 카드를 붙이지 않는다
    const saveOff = raw.allowSave === false || raw.kind === "learn";
    if (saveOff && raw.kind === "connect") return bad;
    const verify = this.deps.config.verify && this.deps.verifyTarget ? this.deps.verifyTarget : null;
    let viewport = cleanViewport(raw.viewport);
    // 주소 규칙에 더할 것 — 검증 전용 스위치의 가짜 사이트(내 컴퓨터) · 우리 자신의 주소(오늘창업 사이트 · 이 서버)
    const gate: UrlGate = { local: verify ? [...verify.allow] : [], self: [...(this.deps.config.selfHosts ?? []), ...this.deps.config.allowedOrigins.map((origin) => origin.replace(/^https?:\/\//, "").replace(/:\d+$/, "")).filter((host) => host.includes(".") && !/^[\d.]+$/.test(host))] };
    /** recipe: 참고 메모(자유 과제에는 없다) · task: 과제 · allow: 과제의 사이트에 더할 것 */
    let plan: { recipe?: AgentRecipe; task?: AgentTask; allow: string[]; start?: string; planId: string; vault: AgentVault; post?: { photos: string[]; caption: string }; connect?: { connection: AgentConnection; site: string; cookieSite: string }; learn?: { start: string } };

    if (raw.kind === "learn") {
      // 보여 주며 가르치기 — 시작 화면을 열고 곧바로 사람에게(AI 0번). 기기 안 브라우저 · 금고는 쓰지 않는다. 검증 전용 스위치에서는 가짜 사이트에서 시작한다
      const startUrl = typeof raw.startUrl === "string" ? raw.startUrl : "";
      if (!startUrl || startUrl.length > 500 || startUrl === "about:blank" || !checkUrl(startUrl, gate).ok) return { status: 400, body: { error: "bad_start" } };
      if (raw.where !== undefined) return { status: 400, body: { error: "bad_where" } };
      const start = verify ? `${verify.start}login` : startUrl;
      let host = "";
      try { host = new URL(start).host.replace(/^www\./, ""); } catch { return { status: 400, body: { error: "bad_start" } }; }
      plan = { task: { goal: "업무 보여 주기", title: "업무 가르치기", start }, allow: verify ? [...verify.allow] : [host], start, planId: "", vault: {}, learn: { start } };
    } else if (raw.kind === "connect") {
      // 앱 · 서비스 연결 — 열려 있고 로그인 상태를 받는 서비스만. 금고가 없으면 맡아 둘 곳이 없으니 시작하지 않는다
      const found = typeof raw.connectionId === "string" ? (this.deps.connections ?? findConnection)(raw.connectionId) : undefined;
      if (!found || !connectionStartable(found)) return { status: 400, body: { error: "connection_unavailable" } };
      if (!this.deps.sealedFor) return { status: 503, body: { error: "vault_off" } };
      // 검증 전용 스위치: 갈 곳만 가짜 사이트의 로그인 화면으로 바뀐다 — 금고의 자리 이름은 그 서비스 그대로다
      const connection: AgentConnection = verify ? { ...found, loginUrl: `${verify.start}login`, allow: [...verify.allow], loginPage: [/\/login(\?|$)/] } : found;
      const recipe: AgentRecipe = { id: `connect:${found.id}`, stage: "준비", title: `${found.name} 연결`, summary: found.summary, mode: "screen", site: { name: found.name, url: connection.loginUrl }, customerActions: ["로그인"], fields: [], guide: { login: connectionGuide(found) }, done: "연결됨으로 보여요.", status: "ready" };
      plan = { recipe, allow: [...connection.allow], planId: "", vault: {}, connect: { connection, site: found.site, cookieSite: verify ? verify.allow[0] : found.site } };
    } else if (raw.goal !== undefined) {
      // 자유 과제 — 목표 문장으로 시작한다. 작업 설명서(recipeId)는 있으면 참고 메모일 뿐이다
      const goal = typeof raw.goal === "string" ? raw.goal.replace(/\s+/g, " ").trim() : "";
      if (!goal || goal.length > 300) return bad;
      const planId = raw.planId === undefined ? "" : raw.planId;
      if (typeof planId !== "string" || (planId !== "" && !PLAN_ID.test(planId))) return bad;
      const vault = raw.vault === undefined ? {} : cleanVault(raw.vault);
      if (!vault) return bad;
      let recipe: AgentRecipe | undefined;
      if (raw.recipeId !== undefined) {
        recipe = typeof raw.recipeId === "string" ? (this.deps.recipes ?? findRecipe)(raw.recipeId) : undefined;
        if (!recipe || !targetOf(recipe)) return { status: 400, body: { error: "recipe_unavailable" } };
      }
      const startUrl = raw.startUrl === undefined ? "" : raw.startUrl;
      if (typeof startUrl !== "string" || startUrl.length > 500 || (startUrl && (startUrl === "about:blank" || !checkUrl(startUrl, gate).ok))) return { status: 400, body: { error: "bad_start" } };
      // 시작 주소 · 설명서가 없어도 목표만으로 시작한다(범용 비서) — 두뇌가 목표에서 처음 열 곳(그 사이트 검색 주소 · 웹 검색)을 정한다(lib/agent/run/claude-brain.ts GOAL_ONLY_START).
      // 두뇌가 여는 주소도 같은 주소 규칙(lib/agent/run/guard.ts · net-guard.ts)을 지난다 — 내부 주소 막기 · 승인 관문은 그대로
      // 검증 전용 스위치에서는 어떤 일이든 가짜 사이트에서 시작한다(작업 설명서 일과 같다) — 설명서 없는 일은 가짜 가게(/free)
      const start = verify ? (recipe ? verify.start : `${verify.start}free`) : startUrl || recipe?.site?.url || "";
      plan = { ...(recipe ? { recipe } : {}), task: { goal, ...(start ? { start } : {}) }, allow: verify ? [...verify.allow] : recipe ? targetOf(recipe)!.allow : [], ...(start ? { start } : {}), planId, vault };
      // 준비된 게시물(lib/agent/run/prepared-post.ts) — 사진 주소는 우리 보관소 것만, 올리는 곳은 표의 사이트만. 그 사이트 하나에 묶인다(다른 곳으로 가지 않는다)
      if (raw.post !== undefined) {
        const post = cleanPost(raw.post, this.deps.config.postHosts ?? []);
        const site = publishSite(startUrl);
        if (!post || !site || !this.deps.fetchPostFile || raw.where !== undefined) return { status: 400, body: { error: "post_unavailable" } };
        plan = { ...plan, allow: verify ? [...verify.allow] : [site.site], post };
        viewport = { ...POST_VIEWPORT };
      }
    } else {
      const { planId, recipeId } = raw;
      if (typeof planId !== "string" || !PLAN_ID.test(planId) || typeof recipeId !== "string") return bad;
      const vault = cleanVault(raw.vault);
      if (!vault) return bad;
      const recipe = (this.deps.recipes ?? findRecipe)(recipeId);
      // 검증 전용 스위치가 켜져 있어도 돌릴 수 있는 일(ready · screen)인지는 똑같이 본다 — 갈 곳만 가짜 사이트로 바뀐다
      const real = targetOf(recipe);
      if (!recipe || !real) return { status: 400, body: { error: "recipe_unavailable" } };
      // 작업 설명서로 시작한 일도 같은 길이다 — 목표는 그 일의 이름, 설명서는 메모
      plan = { recipe, task: { goal: recipe.title, title: recipe.title, start: verify?.start ?? recipe.site!.url }, allow: verify ? [...verify.allow] : real.allow, start: verify?.start, planId, vault };
    }
    const { recipe, vault } = plan;
    const target = { allow: plan.allow };
    // 단계 — 세 값 가운데 하나만 받고, 아니면 기본 단계(lib/prefs/autonomy.ts normalizeAutonomy). 결제 · 제출 · 비밀 칸 · 주소 규칙은 단계와 상관없이 guard 가 지킨다
    const autonomy = normalizeAutonomy(raw.autonomy);
    // 연결별 권한 표 — 있을 때만(스위치 꺼짐 · 예전 사이트는 싣지 않는다). 모르는 칸은 버리고, 버린 칸은 기본 '묻기'(lib/agent/connection-settings.ts)
    const connectionModes = raw.permissions === undefined || raw.permissions === null ? null : cleanPermissionTable(raw.permissions);
    // 어디서 열까 — device 면 서버 크롬 대신 손님 휴대폰 안 브라우저(같은 엔진 · 같은 걸음). 모르는 값 · 연결하기는 거절
    if (raw.where !== undefined && (raw.where !== "device" || plan.connect)) return { status: 400, body: { error: "bad_where" } };
    const device = raw.where === "device";
    // 휴대폰이 이어받을 수 있는 서버 브라우저 일(사이트 문지기가 기기 문이 열렸을 때만 싣는다) — QR 찍기 로그인을 만나면 넘기지 않고 끝낸다(runner.ts phoneLogin). 기기 일 · 연결하기에는 없다
    const phoneNext = raw.phoneNext === true && !device && !plan.connect;

    // 손님당 동시 1개 → 동시 실행 상한 → 하루 횟수 · 금액 상한. 여기부터 자리를 잡을 때까지 기다림(await)이 없다
    for (const [id, who] of this.slots) if (who === owner) return { status: 409, body: { reason: "owner_active", runId: id, ...(this.live.get(id)?.saveOff ? { saveOff: true } : {}) } };
    if (this.slots.size + this.watching >= this.deps.config.maxConcurrent) return { status: 429, body: { reason: "busy", pollAfterS: DEFAULT_POLL_AFTER_S } };
    const id = `run-${[...crypto.getRandomValues(new Uint8Array(10))].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    const { config } = this.deps;
    // 장부는 하루 하나 — 줄마다 손님 가명이 붙어 손님별 상한과 서버 전체 상한을 함께 센다(다시 떠도 이어서 센다)
    const meter = new CostMeter({ store: this.deps.ledgerFor(kstDay(this.now())), model: CLAUDE_BRAIN_MODEL, now: this.now, owner, limits: { runUsd: config.runUsd, totalUsd: config.dailyUsd, maxRuns: config.dailyRuns, ownerUsd: config.ownerDailyUsd ?? config.dailyUsd, ownerRuns: config.ownerDailyRuns ?? config.dailyRuns, maxCalls: config.runMaxSteps } });
    try { meter.begin(id, recipe?.id ?? "free"); }
    // 내 한도(그 손님의 하루) → daily_limit · 서버 전체 하루 상한 → server_limit. 사이트는 모르는 429 를 하루 상한으로 보인다
    catch (error) { if (error instanceof BudgetError) return { status: 429, body: { reason: error.scope === "owner" ? "daily_limit" : "server_limit" } }; throw error; }
    this.slots.set(id, owner);

    try {
      const live = { id, owner, planId: plan.planId, meter, sinks: new Set<LiveSink>(), handoffTimer: null, wallTimer: null, fieldsTimer: null, lastFields: "", notify, notified: "", seenAt: null, gone: false, inputs: Promise.resolve(), moveSlot: null, pressed: null, gates: new Map(), casting: true, rtcs: new Map(), device: null, saveOff, trial: null, learn: plan.learn ? { recorder: new LearnRecorder(this.now), start: plan.learn.start } : null, calls: new CallLog() } as unknown as Live;
      // 기기 안 브라우저 — 서버 크롬을 띄우지 않는다. 손님이 에이전트 차례에 화면을 만지면 엔진이 곧바로 멈추고 손님 차례로(runner.humanTook)
      const deviceDriver = device ? new DeviceBrowserDriver({ size: viewport, schedule: this.schedule, now: this.now, turnNow: () => (live.run?.state.status === "running" ? "agent" : "human"), ...(this.deps.deviceLimits ? { limits: this.deps.deviceLimits } : {}) }) : null;
      if (deviceDriver) { live.device = { driver: deviceDriver, sink: null }; deviceDriver.onTouched = () => { live.run?.humanTook(); }; }
      const made = deviceDriver ? { driver: deviceDriver as RemoteDriver, dispose: async () => {} } : await this.deps.createDriver({ runId: id, owner, viewport, onFrame: (frame) => this.castFrame(live, frame), onGone: () => this.browserGone(live), onBlocked: (why) => { live.run?.pageBlocked(why); } });
      live.driver = made.driver;
      this.castWhenSeen(live); // 아직 붙은 기기가 없다 — 화면 중계를 멈춰 둔다
      // 준비된 게시물의 사진을 그 일의 임시 폴더로 — 한 장이라도 못 받으면 시작하지 않는다(반쪽 게시물을 올리지 않는다)
      let postFiles: string[] | null = null;
      if (plan.post) {
        postFiles = [];
        for (const [index, url] of plan.post.photos.entries()) {
          const into = `${made.filesDir ?? ""}/post-${index + 1}.jpg`;
          if (!made.filesDir || !(await this.deps.fetchPostFile!(url, into).catch(() => false))) { postFiles = null; break; }
          postFiles.push(into);
        }
        if (!postFiles) { await made.dispose().catch(() => {}); this.slots.delete(id); meter.end(); this.wakeDrain(); return { status: 502, body: { error: "post_files" } }; }
      }
      const { connect, learn } = plan;
      // 기기 안 브라우저 · 저장 금지 실행(손님)은 금고를 붙이지 않는다 — 저장 제안 · 저장 · 금고형 로그인 카드가 모두 금고에 달려 있다(lib/agent/run/runner.ts)
      const sealed = device || saveOff ? undefined : this.deps.sealedFor?.(owner, id);
      // 연결하기도 금고 카드를 붙인다(2026-12-08 사장님: 연결의 로그인도 대화 안 카드 먼저 — 전체 화면은 손님이 [화면 보기]를 누를 때만)
      const vaultLogin = Boolean(this.deps.saveVaultItem && !device && !saveOff);
      // 금고형 로그인 카드의 값은 사이트가 로그인을 받아 준 뒤에만 금고에 — 그 전에는 이 실행의 메모리(lib/agent/vault-login/trial.ts)
      const save = this.deps.saveVaultItem, open = this.deps.openVaultItem;
      live.trial = sealed && vaultLogin && save && open ? new TrialLogins(sealed, (into, who, item) => open(into, who, item), async (item) => (await save(owner, item).catch((): RunnerSaveResult => ({ ok: false, field: "" }))).ok) : null;
      live.run = new AgentRun({
        id, ...(recipe ? { recipe } : {}), ...(plan.task ? { task: plan.task } : {}), vault, driver: made.driver, allow: target.allow, gate, now: this.now, ...(device ? { where: "device" as const } : {}), ...(phoneNext ? { phoneNext: true } : {}),
        // 연결하기는 그 서비스의 로그인 화면에 묶인다. 그 밖의 일은 공개 사이트를 읽을 수 있고, 손님 정보는 과제의 사이트에만 넣는다
        ...(postFiles ? { pin: true, post: { files: postFiles, caption: plan.post!.caption } } : {}),
        ...(connect ? { pin: true } : { autonomy, ...(connectionModes ? { connectionModes } : {}), ...(this.deps.paymentGuard ? { payment: true } : {}) }), ...(this.deps.resolveHost && !verify ? { resolveHost: this.deps.resolveHost } : {}),
        // 연결하기 · 보여 주며 가르치기는 대본으로 돈다 — AI 두뇌를 만들지도 부르지도 않는다(장부에는 0원 한 줄)
        brain: learn ? createLearnBrain(learn.start) : connect ? createConnectBrain(connect.connection) : this.deps.createBrain({ runId: id, ...(recipe ? { recipe } : {}), task: plan.task ?? { goal: recipe?.title ?? "" }, allow: target.allow, start: plan.start, screen: made.driver.size ?? viewport, meter, onTrace: (item) => live.calls.add(item) }),
        limits: { maxSteps: connect || learn ? CONNECT_MAX_STEPS : config.runMaxSteps, maxActiveMs: config.runMaxMs },
        // 기기 안 브라우저는 금고를 쓰지 않는다 — 로그인 상태는 손님 휴대폰에 남고, 본인확인 · 인증번호는 손님이 직접
        // 저장 금지 실행(손님)도 금고를 붙이지 않는다 — 저장 제안 · 저장 · 금고형 로그인 카드가 모두 금고에 달려 있다(lib/agent/run/runner.ts)
        ...(device || saveOff ? {} : { sealed: live.trial ?? sealed }), ...(live.trial ? { trial: live.trial } : {}), ...(vaultLogin ? { vaultLogin: true } : {}), stepDelayMs: this.deps.stepDelayMs ?? 700, ...(this.deps.identityWaitMs === undefined ? {} : { identityWaitMs: this.deps.identityWaitMs }),
        ...(connect ? { connect: { site: connect.site, label: `${connect.connection.name} 로그인`, cookieSite: connect.cookieSite } } : {}),
        // 저장해 둔 로그인 상태 — 이 일의 사이트에 속한 것만 되돌린다. 검증 전용 스위치에서는 모든 일이 가짜 사이트로 가므로 저장된 로그인도 모두 그 사이트 것이다
        ...(verify ? { sessions: { matches: () => true, cookieSite: () => verify.allow[0] } } : {}),
        onChange: (state) => this.onChange(live, state),
        onEnd: async (state) => {
          // 보여 주기가 [다 했어요]로 끝났으면 — 열린 칸을 마지막 화면으로 닫고 기록을 30분 둔다(브라우저를 닫기 전에 읽는다). 멈춤 · 시간 초과는 버린다
          if (live.learn && state.status === "done") {
            const recording = live.learn.recorder.finish(await this.learnSnapshot(live));
            this.learned.set(id, { owner, events: recording.events, truncated: recording.truncated, start: learnPage(live.learn.start), until: this.now() + LEARN_LIMITS.keepMs });
          }
          live.learn = null;
          this.clearTimers(live);
          meter.end();
          this.live.delete(id); this.slots.delete(id);
          this.deps.summaries.put(this.kept(live, this.publicState(live, state)));
          this.saveCalls(live);
          this.emit(live, state);
          for (const sink of live.sinks) sink.close(CLOSE_RUN_ENDED, live.gone ? BROWSER_GONE : "ended");
          live.sinks.clear();
          for (const gate of live.gates.values()) gate.dispose();
          live.gates.clear();
          const rtcs = [...live.rtcs.values()]; live.rtcs.clear();
          for (const rtc of rtcs) rtc.session.close();
          await made.dispose().catch(() => {});
          const usd = meter.current?.usd ?? 0;
          // 숫자 대조로 뺀 줄 수(unchecked) — 화면 글 없이 수만 남긴다(lib/agent/run/number-guard.ts)
          this.deps.log(`run end run=${id} status=${state.status} steps=${state.steps.length} usd=${usd.toFixed(4)} unchecked=${state.result?.unchecked ?? 0} ${callTally(live.calls.lines())}`);
          // 브라우저 · 프로필을 다 치운 뒤에 — 내려가는 중이면 남은 일이 0 인지 본다
          this.wakeDrain();
        },
      });
      this.live.set(id, live);
      this.deps.summaries.put(this.kept(live, this.publicState(live)));
      // 손님을 기다린 시간까지 합친 절대 상한 — 넘겨받기가 여러 번이어도 브라우저를 끝없이 잡고 있지 않는다
      live.wallTimer = this.schedule(() => { void live.run.stop(failLine("too_long")); }, config.runMaxMs + 2 * config.handoffTimeoutMs);
      this.deps.log(`run start run=${id} ${learn ? "learn=demo" : `${connect ? "connect" : recipe ? "recipe" : "task"}=${connect ? connect.connection.id : recipe ? recipe.id : "free"}`}${connect || learn ? "" : ` autonomy=${autonomy}`}${device ? " where=device" : ""}`);
      void live.run.start();
      // post:true — 준비된 게시물을 알아듣고 그 길로 시작했다는 표시(웹 서버가 이 표시 없이는 멈춘다 — 예전 판이 자유 과제로 돌리지 않게)
      return { status: 200, body: { runId: id, ...(saveOff ? { saveOff: true } : {}), ...(postFiles ? { post: true } : {}) } };
    } catch {
      this.slots.delete(id); this.live.delete(id); meter.end();
      this.wakeDrain();
      return { status: 500, body: { error: "server_error" } };
    }
  }

  /**
   * 지켜보기 한 번(watch.ts) — 모양이 틀리면 400 · 자리가 없으면 429(다음 차례에) · 금고가 없는 서버면 브라우저를 열지 않고 막힘(login).
   * 금고 창구는 맡긴 일과 같은 sealedFor(가명, 기다림 번호 — 금고 사용 기록의 '어느 작업'). 화면은 중계하지 않는다. 답은 판정만
   */
  async watch(raw: unknown): Promise<HttpReply> {
    const input = cleanWatch(raw);
    if (!input) return { status: 400, body: { error: "bad_request" } };
    if (this.closing || this.slots.size + this.watching >= this.deps.config.maxConcurrent) return { status: 429, body: { reason: "busy", pollAfterS: DEFAULT_POLL_AFTER_S } };
    if (!this.deps.sealedFor) return { status: 200, body: { state: "blocked", reason: "login" } };
    this.watching += 1;
    try {
      const verdict = await watchOnce({ url: input.url, test: input.test }, {
        sealed: this.deps.sealedFor(input.owner, input.watchId),
        open: async () => {
          const made = await this.deps.createDriver({ runId: input.watchId, owner: input.owner, viewport: cleanViewport(null), onFrame: () => {}, onGone: () => {} });
          try {
            if (typeof made.driver.open === "function") await made.driver.open();
            try { const done = made.driver.setViewing?.(false); if (done) void done.catch(() => {}); } catch { /* 중계 없음 */ }
          } catch (error) { await made.dispose().catch(() => {}); throw error; }
          return made;
        },
      });
      return { status: 200, body: verdict.state === "blocked" ? { state: verdict.state, reason: verdict.reason } : { state: verdict.state } };
    } finally {
      this.watching -= 1;
      this.wakeDrain();
    }
  }

  /** 서버 브라우저가 스스로 죽었다 — 작업을 멈춘다(통로는 onEnd 가 4410 browser_gone 으로 끊는다). 기기는 다시 붙지 않는다 */
  private browserGone(live: Live) {
    if (live.gone || !this.live.has(live.id)) return;
    live.gone = true;
    this.deps.log(`browser gone run=${live.id}`);
    void live.run.stop(BROWSER_GONE_REASON);
  }

  /**
   * 손님 입력을 한 줄로 — 앞 입력이 브라우저에 다 들어간 뒤 다음 것. 밀린 move 는 최신 하나만 남긴다(브라우저가 따라오는 만큼만).
   * 붙여넣기는 비밀 칸이면 128자까지 — 넘으면 넣지 않는다. 글은 브라우저에 넣고 버린다(로그 · 상태 · 기록에 없다)
   */
  private enqueue(live: Live, input: HumanInput, sink: LiveSink) {
    if (input.type === "down") live.pressed = { sink, x: input.x, y: input.y };
    else if (input.type === "up") live.pressed = null;
    else if (input.type === "move" && live.pressed) live.pressed = { sink, x: input.x, y: input.y };
    if (input.type === "move") {
      if (live.moveSlot) { live.moveSlot.input = input; return; }
      const slot = { input };
      live.moveSlot = slot;
      live.inputs = live.inputs.then(async () => { if (live.moveSlot === slot) live.moveSlot = null; await this.applyInput(live, slot.input); });
      return;
    }
    live.moveSlot = null;
    live.inputs = live.inputs.then(() => this.applyInput(live, input));
  }
  private async applyInput(live: Live, input: HumanInput) {
    try {
      if (input.type === "paste" && input.text.length > LIVE_INPUT_LIMITS.pasteSecret && await (live.driver.focusedSecret?.() ?? Promise.resolve(false)).catch(() => true)) return;
      // 보여 주며 가르치기 — 브라우저에 넣기 직전에 이름으로만 적는다(입력 글은 보지 않는다 · 사람 차례일 때만)
      if (live.learn && live.run.state.status === "needs_human") await live.learn.recorder.note(input, () => this.learnSnapshot(live)).catch(() => {});
      // 사람이 필요한 순간에만 받는다(엔진이 확인)
      await live.run.humanInput(input);
    } catch { /* 브라우저가 바쁘거나 닫힘 — 입력 하나를 버린다 */ }
  }

  /** 보여 주기 기록용 화면 — 주소와 요소 이름(드라이버는 비밀 칸 값을 읽지 않는다). 못 읽으면 null */
  private async learnSnapshot(live: Live): Promise<LearnSnapshot | null> {
    try { const [url, screen] = await Promise.all([live.driver.url(), live.driver.read()]); return { url, screen }; } catch { return null; }
  }

  private clearTimers(live: Live) {
    live.handoffTimer?.(); live.handoffTimer = null;
    live.wallTimer?.(); live.wallTimer = null;
    if (live.fieldsTimer) { clearInterval(live.fieldsTimer); live.fieldsTimer = null; }
  }

  /** 손님 화면이 마지막으로 붙어 있던 시각 — 지금 붙어 있으면 지금, 끝난 작업은 null */
  private seenAt(id: string): number | null {
    const live = this.live.get(id);
    if (!live) return null;
    return live.sinks.size > 0 ? this.now() : live.seenAt;
  }

  /** 상태가 바뀌었으면(상태 · 넘김 시각) 오늘창업 서버에 알린다 — 같은 상태는 한 번만. 글은 싣지 않는다 */
  private emit(live: Live, state: RunState) {
    if (!live.notify || !this.deps.notify) return;
    const mark = `${state.status}|${state.handoff?.since ?? ""}`;
    if (mark === live.notified) return;
    live.notified = mark;
    try {
      this.deps.notify({
        runId: live.id,
        body: {
          owner: live.owner, notify: live.notify, seenAt: live.sinks.size > 0 ? this.now() : live.seenAt,
          state: { id: live.id, status: state.status, steps: state.steps.map((step) => ({ at: step.at, by: step.by === "system" ? "system" : "agent" })), handoff: state.handoff ? { reason: state.handoff.reason, since: state.handoff.since } : null, startedAt: state.startedAt, endedAt: state.endedAt, ended: state.status === "failed" || state.status === "stopped" ? state.ended : null, site: live.site ?? null },
        },
      });
    } catch { /* 알림이 안 되어도 작업은 그대로 */ }
  }

  private broadcast(live: Live, message: Parameters<LiveSink["send"]>[0]) { for (const sink of live.sinks) { try { sink.send(message); } catch { /* 끊긴 통로 */ } } }
  /** 화면 그림 한 장 — 이진 기기는 그림 문(흐름 조절 · 켬/끔)으로, 예전 기기는 JSON 그대로 */
  private castFrame(live: Live, frame: Frame) {
    for (const sink of live.sinks) {
      try {
        const gate = live.gates.get(sink), rtc = live.rtcs.get(sink);
        // 영상 세션에는 화면이 보일 때만 · 영상이 선 기기에는 JPEG 를 보내지 않는다
        if (rtc && (gate?.viewing ?? true)) rtc.session.push(frame);
        if (gate) { if (!rtc?.playing) gate.offer(frame); } else sink.send({ event: "frame", data: frame });
      } catch { /* 끊긴 통로 */ }
    }
  }
  /**
   * 영상(WebRTC) 신호 — 기존 입장권 통로로만. start: 이진 기기 · 켜져 있음 · 동시 세션 상한(동시 작업 수) 안에서만, 아니면 곧바로 closed(기기는 JPEG 그대로)
   * answer: 기기의 답(글 · 7,000자 이하 — 통로 한 줄 상한 8KB 안) · playing: 기기에서 영상이 섰다 → 그 기기에 JPEG 0장 · stop: 기기가 그만둠 → JPEG 최신 한 장부터
   * 세션이 스스로 끝나면(ffmpeg 끝 · 연결 실패) 기기에 closed 를 알리고 JPEG 로 돌린다. SDP 는 어디에도 기록하지 않는다
   */
  private rtcMessage(live: Live, sink: LiveSink, gate: FrameGate | null, raw: Record<string, unknown>) {
    const closed = (turn = false) => { try { sink.send({ event: "rtc", data: turn ? { op: "closed", turn: true } : { op: "closed" } }); } catch { /* 끊긴 통로 */ } };
    const current = live.rtcs.get(sink);
    if (raw.op === "start") {
      if (current) return;
      // 영상은 사람 차례일 때만(ffmpeg 를 놀리지 않는다) — 차례가 아니면 turn:true(기기는 다음 차례에 다시 시작할 수 있다)
      if (live.run.state.status !== "needs_human") { closed(true); return; }
      const open = [...this.live.values()].reduce((sum, item) => sum + item.rtcs.size, 0);
      const create = this.deps.createRtc;
      if (!create || !gate || open >= this.deps.config.maxConcurrent) { closed(); return; }
      const entry = { session: null as unknown as RtcSession, playing: false };
      live.rtcs.set(sink, entry);
      try {
        entry.session = create({
          onOffer: (sdp) => { if (live.rtcs.get(sink) === entry) { try { sink.send({ event: "rtc", data: { op: "offer", sdp } }); } catch { /* 끊긴 통로 */ } } },
          onClose: () => { if (live.rtcs.get(sink) !== entry) return; live.rtcs.delete(sink); closed(); if (live.driver.lastFrame) gate.offer(live.driver.lastFrame); },
        });
      } catch { live.rtcs.delete(sink); closed(); return; }
      entry.session.active(gate.viewing);
      if (gate.viewing && live.driver.lastFrame) entry.session.push(live.driver.lastFrame);
      return;
    }
    if (!current) return;
    if (raw.op === "answer") { if (typeof raw.sdp === "string" && raw.sdp.length <= RTC_LIMITS.answerMax) void current.session.answer(raw.sdp).catch(() => this.rtcStop(live, sink)); return; }
    if (raw.op === "playing") { current.playing = true; return; }
    if (raw.op === "stop") this.rtcStop(live, sink);
  }
  /** 영상 세션을 닫고 그 기기를 JPEG 로 — 최신 한 장부터 */
  private rtcStop(live: Live, sink: LiveSink) {
    const entry = live.rtcs.get(sink);
    if (!entry) return;
    live.rtcs.delete(sink);
    entry.session.close();
    const gate = live.gates.get(sink);
    if (gate && live.driver.lastFrame) gate.offer(live.driver.lastFrame);
  }
  /** 보는 기기(화면을 켠 이진 기기 · 예전 기기)가 하나라도 있으면 서버 브라우저 화면 중계를 켜고, 없으면 끈다 — 바뀔 때만 */
  private castWhenSeen(live: Live) {
    const seen = [...live.sinks].some((sink) => live.gates.get(sink)?.viewing ?? true);
    if (seen === live.casting) return;
    live.casting = seen;
    try { const done = live.driver.setViewing?.(seen); if (done) void done.catch(() => {}); } catch { /* 닫히는 브라우저 */ }
  }

  private onChange(live: Live, state: RunState) {
    const publicState = this.publicState(live, state);
    this.deps.summaries.put(this.kept(live, publicState));
    this.saveCalls(live);
    this.broadcast(live, { event: "state", data: publicState });
    if (state.status === "running" || state.status === "needs_human") void live.driver.url().then((url) => { live.site = siteHostOf(url) ?? live.site ?? null; }, () => undefined);
    this.emit(live, state);
    const waiting = state.status === "needs_human";
    // 기기 안 브라우저 — 지금 누구 차례인지 기기에 알린다(에이전트 차례에만 '손님이 만지면 멈춤')
    if (live.device) live.device.driver.setTurn(state.status === "running" ? "agent" : "human");
    // 사람 차례가 끝나면 영상 세션을 모두 닫는다(기기가 먼저 멈추지 않아도) — 기기에는 turn:true, 화면은 JPEG 최신 한 장부터
    if (!waiting && live.rtcs.size) for (const sink of [...live.rtcs.keys()]) { this.rtcStop(live, sink); try { sink.send({ event: "rtc", data: { op: "closed", turn: true } }); } catch { /* 끊긴 통로 */ } }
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

  /** 기기 안 브라우저로 도는 작업인가 — 붙는 문(main.ts)이 기기 답을 받을 큰 통로를 이 작업에만 연다 */
  deviceRun(runId: string): boolean { return Boolean(this.live.get(runId)?.device); }

  /** 붙은 뒤 — 지금 상태 · 마지막 화면부터 보내고, 입장권이 만료되면 끊는다. 받은 입력은 넘겨받기 통로로만 간다 */
  attach(runId: string, exp: number, sink: LiveSink, wants?: LiveAttach): { onMessage(raw: unknown): void; detach(): void } {
    const live = this.live.get(runId);
    if (!live) {
      const ended = this.stored(runId);
      if (ended) sink.send({ event: "state", data: ended });
      sink.close(CLOSE_RUN_ENDED, "ended");
      return { onMessage() {}, detach() {} };
    }
    live.sinks.add(sink);
    live.seenAt = this.now();
    // 이진 그림 기기 — 그림 문을 단다(확인 안 된 64KB 넘으면 최신 한 장만 · 화면을 끄면 0장)
    const bin = sink.binary;
    const gate = wants?.bin && bin ? createFrameGate({ send: (bytes) => bin.call(sink, bytes), clock: { now: () => this.now(), after: (fn, ms) => this.schedule(fn, ms) }, viewing: wants.view }) : null;
    if (gate) live.gates.set(sink, gate);
    // 맨 먼저 이 서버가 받는 입력 · 살아 있음 간격을 알린다 — 예전 화면은 모르는 사건이라 버린다
    sink.send({ event: "hello", data: this.deps.createRtc ? { ...LIVE_HELLO, rtc: true } : LIVE_HELLO });
    sink.send({ event: "state", data: this.publicState(live) });
    if (live.driver.lastFrame) { if (gate) gate.offer(live.driver.lastFrame); else sink.send({ event: "frame", data: live.driver.lastFrame }); }
    this.castWhenSeen(live);
    if (live.lastFields) sink.send({ event: "fields", data: JSON.parse(live.lastFields) as unknown });
    // 기기 안 브라우저 작업에 그것을 돌릴 수 있는 앱이 붙었다 — 엔진의 걸음을 이 기기로(가장 나중에 붙은 기기 하나)
    if (wants?.device && live.device) { const device = live.device; device.sink = sink; device.driver.link((command) => { try { sink.send({ event: "device", data: command }); } catch { /* 끊긴 통로 */ } }); }
    // 살아 있음 신호 — 20초마다(화면이 멈춰 있어 프레임이 없어도 기기가 통로를 검사할 수 있다)
    let beat: Cancel | null = null;
    const pulse = () => { beat = this.schedule(() => { if (!live.sinks.has(sink)) return; try { sink.send({ event: "tick", data: {} }); } catch { /* 끊긴 통로 */ } pulse(); }, HANDOVER_TIMING.heartbeatMs); };
    pulse();
    /* 떨어질 때 — 누른 채였으면 뗀 것으로 마무리한다(서버 브라우저에 마우스가 눌린 채 남지 않게) */
    const leave = () => {
      beat?.(); beat = null;
      if (live.pressed?.sink === sink) { const { x, y } = live.pressed; this.enqueue(live, { type: "up", x, y }, sink); }
      if (live.sinks.delete(sink)) live.seenAt = this.now();
      if (live.device?.sink === sink) { live.device.sink = null; live.device.driver.link(null); }
      gate?.dispose(); live.gates.delete(sink);
      const rtc = live.rtcs.get(sink);
      if (rtc) { live.rtcs.delete(sink); rtc.session.close(); }
      this.castWhenSeen(live);
    };
    const cancel = this.schedule(() => { leave(); sink.close(CLOSE_TOKEN_EXPIRED, "token_expired"); }, Math.max(exp * 1000 - this.now(), 0));
    return {
      onMessage: (raw) => {
        if (!live.sinks.has(sink) || !isObject(raw)) return;
        if (raw.type === "answer") { const answer = cleanAnswer(raw.answer); if (typeof raw.requestId === "string" && answer) void live.run.answer(raw.requestId, answer, { saveLogin: !live.saveOff && raw.saveLogin === true }).catch(() => {}); return; }
        if (raw.type === "resume") { void live.run.resume({ saveLogin: !live.saveOff && raw.saveLogin === true }); return; }
        // 기기 안 브라우저의 답 · 알림 — 걸음을 실행하는 그 기기에서 온 것만(lib/agent/device/protocol.ts 가 모양을 본다)
        if (raw.type === "device") { if (live.device?.sink === sink) live.device.driver.receive(raw); return; }
        // 이진 그림 기기 — 받은 그림 확인 · 화면이 보이는지(안 보이면 0장, 아무도 안 보면 화면 중계를 멈춘다)
        if (raw.type === "ack") { gate?.ack(raw.seq); return; }
        if (raw.type === "view") { if (gate && typeof raw.on === "boolean") { gate.view(raw.on); live.rtcs.get(sink)?.session.active(raw.on); this.castWhenSeen(live); } return; }
        if (raw.type === "rtc") { this.rtcMessage(live, sink, gate, raw); return; }
        if (raw.type !== "input" || !isObject(raw.input)) return;
        const input = toHumanInput(raw.input, live.driver.size ?? { width: 412, height: 640 });
        // 사람이 필요한 순간에만 받는다(엔진이 확인) — 내용은 어디에도 남기지 않는다
        if (input) this.enqueue(live, input, sink);
      },
      detach: () => { cancel(); leave(); },
    };
  }

  /**
   * 내려가기(SIGTERM · 새 판 올리기 — main.ts) — 새 일은 받지 않고(POST /runs 503 shutting_down · /watch 429 · /establishment failed),
   * 돌던 일은 config.drainMaxMs(DRAIN) 안에 스스로 끝나기를 기다린다. 그 안에 끝난 일은 제 결과(done · failed · stopped)로 기록된다.
   * 한도에 닿으면 남은 일(손님 차례를 기다리는 일 포함)은 shutdown() 이 RESTART_REASON 한 줄과 함께 멈춘다. 그동안 붙은 화면 · 답 · 넘겨받기는 그대로 통한다.
   * 로그는 숫자만(남은 일 수 · 한도 초 · 끝난 수 · 멈춘 수)
   */
  drain(): Promise<{ finished: number; stopped: number }> {
    if (this.draining) return this.draining;
    this.closing = true;
    this.draining = (async () => {
      const limit = Math.max(0, this.deps.config.drainMaxMs ?? 0);
      const before = new Set(this.live.keys());
      this.deps.log(`drain start active=${this.slots.size + this.watching} limit=${Math.round(limit / 1000)}s`);
      if (limit > 0 && this.slots.size + this.watching > 0) {
        await new Promise<void>((resolve) => {
          let cancel: Cancel | null = null;
          const wake = () => { this.drainWake = null; cancel?.(); resolve(); };
          this.drainWake = wake;
          cancel = this.schedule(wake, limit);
        });
      }
      const left = this.live.size;
      const finished = [...before].filter((id) => !this.live.has(id)).length;
      await this.shutdown();
      this.deps.log(`drain end finished=${finished} stopped=${left}`);
      return { finished, stopped: left };
    })();
    return this.draining;
  }

  /** 곧바로 내려갈 때(내려가기 한도에 닿음 · 시험 정리) — 새 작업을 받지 않고, 도는 작업을 모두 닫는다(브라우저 · 프로필 정리 포함) */
  async shutdown(): Promise<void> {
    this.closing = true;
    // 닫히면서 마지막 상태가 손님 화면에 가고(onChange), 통로는 onEnd 가 끊는다
    await Promise.all([...this.live.values()].map((live) => live.run.stop(RESTART_REASON).catch(() => {})));
  }
}
