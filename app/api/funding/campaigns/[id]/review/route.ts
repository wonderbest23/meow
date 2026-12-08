import { requestReview } from "../../../../../../lib/funding/service";
import { fundingErrorResponse, fundingRoute, NO_STORE } from "../../../../../../lib/funding/server";

export const runtime = "nodejs";

/* 창업자 — 오늘창업 확인 요청(빠진 칸 · 금지 문구가 있으면 문제 목록으로 거절) */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const route = await fundingRoute(request, { write: true, limit: 10, bucket: "campaign" });
  if ("response" in route) return route.response;
  const { id } = await params;
  try { return Response.json(await requestReview(route.deps, route.ownerHash!, id.slice(0, 64)), { headers: NO_STORE }); }
  catch (error) { return fundingErrorResponse(error); }
}
