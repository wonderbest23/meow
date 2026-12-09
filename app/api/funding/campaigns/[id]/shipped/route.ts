import { markShipped } from "../../../../../../lib/funding/service";
import { fundingErrorResponse, fundingRoute, NO_STORE } from "../../../../../../lib/funding/server";

export const runtime = "nodejs";

/* 창업자 — '보냈어요'(달성한 모집 · 한 번). 이 날 + 청약철회 기간이 지나면 2차 지급을 준비할 수 있다 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const route = await fundingRoute(request, { write: true, limit: 10, bucket: "campaign" });
  if ("response" in route) return route.response;
  const { id } = await params;
  try { return Response.json(await markShipped(route.deps, route.ownerHash!, id.slice(0, 64)), { headers: NO_STORE }); }
  catch (error) { return fundingErrorResponse(error); }
}
