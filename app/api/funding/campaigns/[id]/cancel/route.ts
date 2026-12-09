import { cancelCampaign } from "../../../../../../lib/funding/service";
import { fundingErrorResponse, fundingRoute, NO_STORE } from "../../../../../../lib/funding/server";

export const runtime = "nodejs";

/* 창업자 — 마감 전 모집 취소(참여자 예약은 결제 없이 끝난다) */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const route = await fundingRoute(request, { write: true, limit: 10, bucket: "campaign" });
  if ("response" in route) return route.response;
  const { id } = await params;
  try { return Response.json(await cancelCampaign(route.deps, { kind: "owner", ownerHash: route.ownerHash! }, id.slice(0, 64)), { headers: NO_STORE }); }
  catch (error) { return fundingErrorResponse(error); }
}
