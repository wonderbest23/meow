import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { apiFail, featureGate, NO_STORE } from "../../../../lib/schedule/api";
import { ensureOffers, publicOffer } from "../../../../lib/suggest/offers";
import { ensureDepsServer } from "../../../../lib/suggest/server";
import { getServerSupabase } from "../../../../lib/persistence";
import { koreaDay } from "../../../../lib/schedule/rule";
import { talkOwnerRefusal } from "../../../../lib/talk/owner-refusal";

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

/*
 * 지난 제안 기록 지우기 — 오늘 전(한국 날짜)의 제안을 그 계정 안에서 지운다. 오늘 제안은 남긴다(지우면 다음 열기에 AI 를 다시 불러 비용이 든다 —
 * 오늘 것은 거절로 닫고, 내일 이 길이나 보관 기간 청소(365일, lib/retention/rules.ts offers)가 지운다). 규칙 시험: scripts/retention-purge.test.ts
 */
export async function DELETE(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const gate = await featureGate("suggest");
  if (!gate.ok) return gate.response;
  // 내 설정의 지우기 줄은 그 화면의 주인을 싣는다 — 로그인이 다른 계정으로 바뀐 줄 모르는 옛 화면이 지금 계정의 기록을 지우지 않게(lib/talk/owner-refusal.ts)
  const stale = talkOwnerRefusal(request, gate.identity.ownerHash);
  if (stale) return stale;
  const db = getServerSupabase();
  if (!db) return NextResponse.json({ deleted: 0 }, { headers: NO_STORE });
  const { error, count } = await db.from("talk_offers").delete({ count: "exact" }).eq("owner_hash", gate.identity.ownerHash).lt("day", koreaDay(new Date()));
  if (error) return apiFail(503, "OFFERS_DELETE_FAILED", "지금은 지우지 못했어요.");
  return NextResponse.json({ deleted: count ?? 0 }, { headers: NO_STORE });
}
