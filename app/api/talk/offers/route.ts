import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { apiFail, featureGate, NO_STORE } from "../../../../lib/schedule/api";
import { ensureOffers, publicOffer } from "../../../../lib/suggest/offers";
import { ensureDepsServer } from "../../../../lib/suggest/server";

export const runtime = "nodejs";

/*
 * 오늘 제안 — 이미 있으면 그대로, 없으면 AI 한 번으로 만든다(하루 상한 TALK_SUGGEST_DAILY_LIMIT). AI 를 부를 수 있어 동의 문지기가 먼저 본다(lib/consent/ai-routes.ts 의 '막는 길').
 * 몸통: { planId? } — 그 사업의 정보 · 대화를 재료로. 운영자 + TALK_SUGGEST_ENABLED 일 때만.
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("talk-offers", request, { limit: 10, windowMs: 60_000, message: "잠시 후 다시 해 주세요." });
  if (limited) return limited;
  const gate = await featureGate("suggest");
  if (!gate.ok) return gate.response;
  const body = await readBoundedJson(request, 2_000).catch(() => null) as { planId?: unknown } | null;
  const planId = typeof body?.planId === "string" && /^[^\s\u0000-\u001f]{1,120}$/.test(body.planId) ? body.planId : null;
  try {
    const result = await ensureOffers(gate.identity.ownerHash, ensureDepsServer(gate.identity, planId));
    return NextResponse.json({ offers: result.offers.map(publicOffer) }, { headers: NO_STORE });
  } catch {
    return apiFail(503, "OFFERS_FAILED", "지금은 제안을 불러오지 못했어요.");
  }
}
