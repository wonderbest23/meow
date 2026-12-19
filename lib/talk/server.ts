import { agentDeps, agentIdentity } from "../agent/remote/server";
import { agentRemoteStatus } from "../agent/remote/service";
import type { LLMConfig } from "../llm/complete";
import { anthropicConfigFrom } from "../llm/config";
import { streamToolTurn } from "../llm/tool-turn";
import { withUsageContext } from "../llm/usage-context";
import { resolvePlanAccess } from "../plan-builder/access";
import { saveIntakeCommand } from "../plan-builder/intake-service";
import { loadPlanState } from "../plan-builder/plan-server-store";
import { checkRateLimit, rateLimitRefunds, refundRateLimit } from "../rate-limit";
import { TALK_USAGE_BUCKET } from "../prefs/usage";
import type { BusinessStore } from "./business";
import { TALK_USAGE_KIND, talkMaxOutputTokens, talkModel, talkModelTakesFallbacks } from "./config";
import type { TalkModel } from "./engine";
import { NEXT_SAY_FILL, type NextSayFill } from "./next-say-fill";
import { talkGate, type TalkIdentity } from "./gate";
import type { TalkAdmissionDeps } from "./service";
import type { TalkToolContext } from "./tools";
import { workAi } from "../work/ai";
import type { WorkStore } from "../work/checklist";
import { serverWorkStore, withBoardPlan } from "../work/board-store";
import type { WorkDeps } from "../work/tool";
import type { WorkAi } from "../work/types";
import { koreaToday } from "../agent/vault";
import { talkWorkId } from "./documents";
import { talkDailyLimitMeter } from "./daily-limit-server";
import { talkPlanCapReached } from "./plan-cap";

/*
 * /api/talk · /plan/talk 가 같이 쓰는 서버 쪽 연결 — 로그인 · 운영자 판별은 실행형 에이전트와 같은 곳(lib/agent/remote/server.ts),
 * 저장은 기존 대화와 같은 함수(saveIntakeCommand), AI 호출은 기존 호출 계층(lib/llm), 하루 횟수는 기존 공유 한도 카운터(checkRateLimit).
 */
const DAY_MS = 24 * 60 * 60 * 1000;

export const talkIdentity = (): Promise<TalkIdentity | null> => agentIdentity();
export const talkPageGate = async () => talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });

/** 대화 모델 설정 — 기존 Anthropic 열쇠에 자율 채팅 모델 이름만 바꿔 쓴다. 열쇠가 없으면 null */
export function talkModelConfig(): LLMConfig | null {
  const base = anthropicConfigFrom();
  return base ? { provider: "anthropic", apiKey: base.apiKey, model: talkModel() } : null;
}

export const talkAdmissionDeps: TalkAdmissionDeps = {
  isOperator: agentDeps.isOperator,
  modelReady: () => Boolean(talkModelConfig()),
  // 대화별 비용 상한은 오늘 창만 센다(거절 줄이 '내일 다시' — lib/talk/plan-cap.ts)
  planCapReached: (planId) => talkPlanCapReached(planId),
  // 끊긴 차례로 돌려준 수만큼 한도를 늘려 센다(lib/talk/limits.ts · refundTalkTurn)
  // 대화 하루 한도(TALK_DAILY_LIMIT_ENABLED — 새벽 4시 창 · lib/talk/daily-limit.ts)가 켜져 있고 표가 있으면 그것으로, 계량기가 null 이면 기존 공유 카운터로
  countDailyTurn: async (userId, limit) => {
    const daily = await talkDailyLimitMeter(false, { allowance: limit })?.admit(userId) ?? null;
    if (daily !== null) return { ok: daily.ok, retryAfterSeconds: daily.ok ? 0 : daily.retryAfterSeconds };
    const back = await rateLimitRefunds(TALK_DAILY_BUCKET, userId, { windowMs: DAY_MS }); const result = await checkRateLimit(TALK_DAILY_BUCKET, userId, { limit: limit + back, windowMs: DAY_MS }); return { ok: result.ok, retryAfterSeconds: result.retryAfterSeconds }; },
  // 같은 말 번호는 하루에 한 번만 센다 — 같은 공유 카운터에 '이 번호를 받았다'를 한 칸으로
  firstMessage: async (userId, clientMsgId) => (await checkRateLimit("talk-message-seen", `${userId}:${clientMsgId}`, { limit: 1, windowMs: DAY_MS })).ok,
};

/** 기존 저장소 — 자율 채팅은 값을 넣기만 한다(AI 작업을 만들지 않는다). 결제 뒤 잠금 규칙은 기존 그대로 */
export const talkStore: BusinessStore = {
  async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
  async save(ownerHash, command) {
    const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false, isPaid: async (item) => (await resolvePlanAccess(item.planType, item.id)).paid });
    return { plan, snapshot };
  },
};

/** 걸음 하나 — 사용량 기록(llm_usage)에 지금 사업을 붙인다(사업별 비용 상한이 이 길도 센다) */
export function talkModelCall(config: LLMConfig, context: Pick<TalkToolContext, "ownerHash" | "planId">, signal: AbortSignal): TalkModel {
  return (request) => withUsageContext({ planId: context.planId ?? undefined, ownerHash: context.ownerHash }, () => streamToolTurn(config, {
    system: request.system, tools: request.tools, messages: request.messages, onText: request.onText, serverTools: request.serverTools, onServerTool: request.onServerTool,
    // 글만 쓰게 부르는 걸음(답 없는 차례의 마지막 다시 부르기 — lib/talk/engine.ts) — 도구 정의는 그대로 두고 도구를 못 부르게만 한다
    ...(request.textOnly ? { toolChoice: { type: "none" } } : {}),
    maxOutputTokens: talkMaxOutputTokens(), effort: "low", kind: TALK_USAGE_KIND, timeoutMs: 60_000, signal, fallbacks: talkModelTakesFallbacks(config.model),
  }));
}

/**
 * 다음 말 채우기 호출 — 같은 Anthropic 열쇠에 표의 가장 싼 모델(data/talk/next-say.json fill.model), 제안 도구 강제, 짧은 시간 제한.
 * 사용량 기록은 따로 센 이름(fill.kind)으로 지금 사업에 붙인다 — 사업별 하루 무료 AI 비용 상한이 이 값도 센다. 손님 하루 대화 수 · 검색 수는 건드리지 않는다(입장 때 말 하나에 한 번 세는 것 그대로)
 */
export function talkNextSayFill(config: LLMConfig, context: Pick<TalkToolContext, "ownerHash" | "planId">, signal: AbortSignal): NextSayFill {
  return { call: (request) => withUsageContext({ planId: context.planId ?? undefined, ownerHash: context.ownerHash }, () => streamToolTurn({ ...config, model: request.model }, {
    system: request.system, tools: request.tools, messages: request.messages, toolChoice: request.toolChoice,
    maxOutputTokens: request.maxOutputTokens, effort: "low", kind: request.kind, timeoutMs: NEXT_SAY_FILL.timeoutMs,
    signal: typeof AbortSignal.any === "function" ? AbortSignal.any([signal, request.signal]) : request.signal,
  })) };
}

export const talkRemoteAvailable = (identity: TalkIdentity) => agentRemoteStatus(identity, agentDeps).remote;

/*
 * 서류 카드(document_checklist · prepare_documents · bundle_documents)의 저장 위치 — 이 함수 한 곳에서 고른다. /api/talk 와 카드의 손(/api/talk/documents — 있어요 · 파일 올리기 · 지금 모양 · 묶음)이 같은 것을 쓴다.
 * 고르기는 lib/work/board-store.ts serverWorkStore — 지속 저장 모드(운영)면 판은 운영 표 work_boards 라 서버가 다시 뜨거나(배포) 요청이 다른 서버 조각으로 가도 남는다.
 * 올린 파일 내용은 아직 메모리(비공개 버킷 · 사본 보관 표가 없다 — board-store.ts 주석). 지속 저장이 아니면(데모 · 시험) 판도 메모리.
 * 규칙 시험: scripts/rule-card-hands-durable.test.ts
 */
export function talkWorkStore(): WorkStore {
  return serverWorkStore();
}

/** 서류 부품이 쓰는 것 — AI 는 기존 공통 호출(lib/work/ai.ts)이고, 사용량 기록에 지금 사업을 붙인다(사업별 비용 상한이 이 길도 센다) */
export function talkWorkDeps(config: LLMConfig, context: Pick<TalkToolContext, "ownerHash" | "planId">, signal: AbortSignal): WorkDeps {
  const ai = workAi(config, { signal });
  const scoped = <T>(work: () => Promise<T>) => withUsageContext({ planId: context.planId ?? undefined, ownerHash: context.ownerHash }, work);
  const wrapped: WorkAi = { extract: (input) => scoped(() => ai.extract(input)), transcribe: (input) => scoped(() => ai.transcribe(input)) };
  // 새로 만드는 판에는 지금 사업을 붙인다(운영 표 plan_id 칸) — 저장할 때 읽는다(차례 중에 사업이 정해질 수 있다)
  return { ai: wrapped, store: withBoardPlan(talkWorkStore(), () => context.planId), now: () => new Date(), today: () => koreaToday(), newId: talkWorkId };
}

/** 하루 말 횟수 카운터 이름 — 내 설정의 오늘 사용량(lib/prefs/usage.ts)이 같은 이름을 읽는다 */
const TALK_DAILY_BUCKET = TALK_USAGE_BUCKET;
/** 끊긴 차례(AI 가 아무것도 못 낸 실패)를 하루 횟수에서 뺀다 */
export const refundTalkTurn = async (userId: string) => {
  // 하루 한도 계량기가 켜져 있고 돌려주기에 성공하면 그것으로(그 차례를 센 곳), 아니면 기존 공유 카운터
  const daily = talkDailyLimitMeter(false);
  if (daily && await daily.refund(userId)) return;
  await refundRateLimit(TALK_DAILY_BUCKET, userId, { windowMs: DAY_MS });
};
