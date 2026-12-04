import { completeText } from "../llm/complete";
import { withUsageContext } from "../llm/usage-context";
import { getServerSupabase } from "../persistence";
import { checkRateLimit } from "../rate-limit";
import { suggestDailyLimit } from "../schedule/config";
import { businessState, loadBusiness } from "../talk/business";
import type { TalkIdentity } from "../talk/gate";
import { talkHistoryServer } from "../talk/history-server";
import { talkModelConfig, talkStore } from "../talk/server";
import { memoryOfferStore, offerStoreFor, SUGGEST_AI_TRIES_PER_DAY, type EnsureDeps, type OfferStore, type SuggestModel } from "./offers";

/*
 * 먼저 하는 제안의 서버 쪽 연결 — 저장(표 talk_offers · 없으면 이 서버의 메모리) · AI 한 번(기존 호출 계층 · 사용량 기록에 사업을 붙인다) · 재료(사업 정보 · 서버 대화 기록의 손님 말).
 * 부르는 곳: POST /api/talk/offers(동의 문지기를 지난다 — lib/consent/ai-routes.ts). 그날 제안이 있으면 AI 를 부르지 않고, 없어도 하루 SUGGEST_AI_TRIES_PER_DAY 번까지(lib/suggest/offers.ts ensureOffers).
 */
const MEMORY = globalThis as typeof globalThis & { __talkOfferMemory?: OfferStore };
export const offerStoreServer = (): OfferStore => offerStoreFor(getServerSupabase(), (MEMORY.__talkOfferMemory ??= memoryOfferStore()));

export const SUGGEST_USAGE_KIND = "talk-suggest";
/** 운영 AI — 열쇠가 없으면 null(제안 없이 빈 목록) */
export function suggestModelServer(identity: TalkIdentity, planId: string | null): SuggestModel | null {
  const config = talkModelConfig();
  if (!config) return null;
  return (input) => withUsageContext({ planId: planId ?? undefined, ownerHash: identity.ownerHash }, () => completeText(config, { system: input.system, user: input.user, maxOutputTokens: 600, kind: SUGGEST_USAGE_KIND, timeoutMs: 30_000, jsonObject: true }));
}

export function ensureDepsServer(identity: TalkIdentity, planId: string | null, now: () => Date = () => new Date()): EnsureDeps {
  return {
    store: offerStoreServer(), model: suggestModelServer(identity, planId), now, limit: suggestDailyLimit(),
    // 하루 AI 횟수 — 계정 · 한국 날짜로 센다(rate-limit 저장 — 기본은 이 서버의 메모리, RATE_LIMIT_BACKEND=supabase 면 DB)
    allowAi: async (day) => (await checkRateLimit("talk-offers-ai", `${identity.ownerHash}:${day}`, { limit: SUGGEST_AI_TRIES_PER_DAY, windowMs: 26 * 3600_000 })).ok,
    async context() {
      const current = await loadBusiness(talkStore, identity.ownerHash, planId).catch(() => null);
      const read = await talkHistoryServer()?.read(identity.ownerHash, planId);
      const said = (read?.messages ?? []).filter((message) => message.role === "user").map((message) => message.text);
      return { businessState: businessState(current?.business ?? null), said };
    },
  };
}
