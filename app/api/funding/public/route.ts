import { publicCampaigns } from "../../../../lib/funding/service";
import { fundingErrorResponse, fundingRoute, NO_STORE } from "../../../../lib/funding/server";

export const runtime = "nodejs";

/* 찾아보기 › 사업 구경 › 펀딩 · 투자의 실제 모집 띠 — 지금 모집 중인 것(제목 · 만드는 곳 · 달성률 · 남은 날만). 스위치 꺼짐 = 404 → 띠 없음 */
export async function GET(request: Request) {
  const route = await fundingRoute(request, { write: false, limit: 60, bucket: "read", login: false });
  if ("response" in route) return route.response;
  try { return Response.json({ campaigns: await publicCampaigns(route.deps) }, { headers: NO_STORE }); }
  catch (error) { return fundingErrorResponse(error); }
}
