import { adminCampaigns } from "../../../../lib/funding/service";
import { fundingAdminRoute, fundingErrorResponse, NO_STORE } from "../../../../lib/funding/server";

export const runtime = "nodejs";

/* 운영자 — 확인 대기 · 모집 중 · 마감된 모집 목록(관리자 세션). 스위치 꺼짐 = 404. 정산 계좌는 이 응답(운영자 화면)에서만 보인다 */
export async function GET(request: Request) {
  const route = await fundingAdminRoute(request);
  if ("response" in route) return route.response;
  try {
    const { deps } = route;
    return Response.json({ campaigns: await adminCampaigns(deps), feeBps: deps.feeBps, mode: deps.mode, model: deps.model, maxGoal: deps.maxGoal }, { headers: NO_STORE });
  } catch (error) { return fundingErrorResponse(error); }
}
