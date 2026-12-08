import { cancelPledge } from "../../../../../../lib/funding/service";
import { fundingErrorResponse, fundingRoute, NO_STORE } from "../../../../../../lib/funding/server";

export const runtime = "nodejs";

/* 참여자 — 마감 전 내 참여 취소(남의 참여는 404) */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const route = await fundingRoute(request, { write: true, limit: 10, bucket: "pledge" });
  if ("response" in route) return route.response;
  const { id } = await params;
  try { return Response.json(await cancelPledge(route.deps, route.ownerHash!, id.slice(0, 64)), { headers: NO_STORE }); }
  catch (error) { return fundingErrorResponse(error); }
}
