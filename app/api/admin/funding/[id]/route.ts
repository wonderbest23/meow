import { approveCampaign, cancelCampaign, closeCampaign, refundPledge, rejectCampaign, requestPayout } from "../../../../../lib/funding/service";
import { fundingAdminRoute, fundingErrorResponse, NO_STORE } from "../../../../../lib/funding/server";

export const runtime = "nodejs";

/*
 * 운영자 — 모집 하나에 하는 일(관리자 세션 · 같은 출처).
 *   approve 확인 · 공개(수수료율이 정해져야) / reject 초안으로 되돌림 / cancel 마감 전 취소
 *   close   마감 처리(마감일이 지난 뒤 — 달성이면 예약분 결제, 미달이면 결제 없음). 다시 눌러도 결제는 참여마다 한 번
 *   payout  지급 요청(결제 확인 → 정산 → 나이스페이 지급대행. 계약 전이면 '계약 전'으로 멈춘다)
 *   refund  참여 하나 환불(지급 요청 전)
 * 마감 처리는 아직 예약 실행(5분 크론)에 붙이지 않았다 — 처음에는 사람이 한 건씩 보고 누른다(설계 3-5 ④).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const route = await fundingAdminRoute(request);
  if ("response" in route) return route.response;
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const campaignId = id.slice(0, 64);
  try {
    const { deps } = route;
    switch (body.action) {
      case "approve": return Response.json(await approveCampaign(deps, campaignId), { headers: NO_STORE });
      case "reject": return Response.json(await rejectCampaign(deps, campaignId, typeof body.note === "string" ? body.note : ""), { headers: NO_STORE });
      case "cancel": return Response.json(await cancelCampaign(deps, { kind: "operator" }, campaignId), { headers: NO_STORE });
      case "close": return Response.json(await closeCampaign(deps, campaignId), { headers: NO_STORE });
      case "payout": {
        const result = await requestPayout(deps, campaignId);
        return Response.json({ status: result.payout.status, gross: result.payout.gross, fee: result.payout.fee, net: result.payout.net, already: result.already, ...("waiting" in result ? { waiting: result.waiting } : {}) }, { headers: NO_STORE });
      }
      case "refund": return Response.json(await refundPledge(deps, typeof body.pledgeId === "string" ? body.pledgeId.slice(0, 64) : "", typeof body.reason === "string" ? body.reason : ""), { headers: NO_STORE });
      default: return Response.json({ error: "ACTION_UNKNOWN" }, { status: 400, headers: NO_STORE });
    }
  } catch (error) { return fundingErrorResponse(error); }
}
