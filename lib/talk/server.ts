import { agentDeps, agentIdentity } from "../agent/remote/server";
import { agentRemoteStatus } from "../agent/remote/service";
import type { LLMConfig } from "../llm/complete";
import { anthropicConfigFrom } from "../llm/config";
import { planFreeAiCapReached } from "../llm/plan-cost-cap";
import { streamToolTurn } from "../llm/tool-turn";
import { withUsageContext } from "../llm/usage-context";
import { resolvePlanAccess } from "../plan-builder/access";
import { saveIntakeCommand } from "../plan-builder/intake-service";
import { loadPlanState } from "../plan-builder/plan-server-store";
import { checkRateLimit } from "../rate-limit";
import type { BusinessStore } from "./business";
import { TALK_USAGE_KIND, talkMaxOutputTokens, talkModel, talkModelTakesFallbacks } from "./config";
import type { TalkModel } from "./engine";
import { talkGate, type TalkIdentity } from "./gate";
import type { TalkAdmissionDeps } from "./service";
import type { TalkToolContext } from "./tools";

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
  planCapReached: (planId) => planFreeAiCapReached(planId),
  countDailyTurn: async (userId, limit) => (await checkRateLimit("talk-turn-daily", userId, { limit, windowMs: DAY_MS })).ok,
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
    system: request.system, tools: request.tools, messages: request.messages, onText: request.onText,
    maxOutputTokens: talkMaxOutputTokens(), effort: "low", kind: TALK_USAGE_KIND, timeoutMs: 60_000, signal, fallbacks: talkModelTakesFallbacks(config.model),
  }));
}

export const talkRemoteAvailable = (identity: TalkIdentity) => agentRemoteStatus(identity, agentDeps).remote;
