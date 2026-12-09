import { cleanCampaignInput, createCampaign, myCampaigns } from "../../../../lib/funding/service";
import { cleanPayoutAccount } from "../../../../lib/funding/billkey-vault";
import { fundingErrorResponse, fundingRoute, NO_STORE } from "../../../../lib/funding/server";

export const runtime = "nodejs";

/* 창업자 — 내 모집 목록(현황) · 새 모집(초안). 스위치 꺼짐 = 404 */
export async function GET(request: Request) {
  const route = await fundingRoute(request, { write: false, limit: 60, bucket: "read" });
  if ("response" in route) return route.response;
  try { return Response.json({ campaigns: await myCampaigns(route.deps, route.ownerHash!) }, { headers: NO_STORE }); }
  catch (error) { return fundingErrorResponse(error); }
}

export async function POST(request: Request) {
  const route = await fundingRoute(request, { write: true, limit: 10, bucket: "campaign" });
  if ("response" in route) return route.response;
  try {
    const { campaign, problems } = await createCampaign(route.deps, route.ownerHash!, campaignBody(await request.json().catch(() => null)));
    return Response.json({ id: campaign.id, problems }, { status: 201, headers: NO_STORE });
  } catch (error) { return fundingErrorResponse(error); }
}

/** 몸통 → 모집 입력. 정산 계좌는 새로 적었을 때만(모양이 맞을 때만) — 봉인해 저장하고 응답 · 기록에 다시 싣지 않는다 */
function campaignBody(raw: unknown) {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return cleanCampaignInput(body, cleanPayoutAccount(body.payoutAccount));
}
