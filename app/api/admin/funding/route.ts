import { fundingAdminRoute, fundingErrorResponse, NO_STORE } from "../../../../lib/funding/server";
import { pledgedTotal, publishBlockers } from "../../../../lib/funding/domain";

export const runtime = "nodejs";

/* 운영자 — 확인 대기 · 모집 중 · 마감된 모집 목록(관리자 세션). 스위치 꺼짐 = 404 */
export async function GET(request: Request) {
  const route = await fundingAdminRoute(request);
  if ("response" in route) return route.response;
  try {
    const { deps } = route;
    const rows = [];
    for (const campaign of await deps.store.listCampaignsByStatus(["review", "public", "succeeded", "failed"])) {
      const pledges = await deps.store.listPledgesByCampaign(campaign.id);
      rows.push({
        id: campaign.id, title: campaign.title, status: campaign.status, goalAmount: campaign.goalAmount, deadline: campaign.deadline, seller: campaign.seller,
        total: pledgedTotal(pledges, campaign.chargeMode ?? deps.mode), payout: await deps.store.getPayout(campaign.id),
        stuck: pledges.filter((pledge) => pledge.status === "charging").length, failed: pledges.filter((pledge) => pledge.status === "charge_failed").length,
        blockers: campaign.status === "review" ? publishBlockers(campaign, deps.feeBps, deps.now()) : [],
      });
    }
    return Response.json({ campaigns: rows, feeBps: deps.feeBps, mode: deps.mode }, { headers: NO_STORE });
  } catch (error) { return fundingErrorResponse(error); }
}
