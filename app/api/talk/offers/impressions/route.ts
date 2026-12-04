import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../../lib/http/bounded-json";
import { apiFail, featureGate, NO_STORE } from "../../../../../lib/schedule/api";
import { offerStoreServer } from "../../../../../lib/suggest/server";

export const runtime = "nodejs";

/** 제안이 화면에 보였다 — 참고 앱 POST api/offers/impressions. 몸통 { ids: [제안 번호…] }(20개까지). 그 계정 것만 · AI 없음 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const gate = await featureGate("suggest");
  if (!gate.ok) return gate.response;
  const body = await readBoundedJson(request, 4_000).catch(() => null) as { ids?: unknown } | null;
  const ids = (Array.isArray(body?.ids) ? body.ids : []).filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9-]{1,64}$/.test(id)).slice(0, 20);
  if (!ids.length) return apiFail(400, "OFFERS_BAD_REQUEST", "보인 제안이 없어요.");
  try { return NextResponse.json({ ok: true, counted: await offerStoreServer().impressions(gate.identity.ownerHash, ids) }, { headers: NO_STORE }); }
  catch { return apiFail(503, "OFFERS_NOT_SAVED", "지금은 저장하지 못했어요."); }
}
