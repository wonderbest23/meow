import { approveCampaign, cancelCampaign, closeCampaign, refundPledge, preparePayout, recordTransfer, rejectCampaign } from "../../../../../lib/funding/service";
import { fundingAdminRoute, fundingErrorResponse, NO_STORE } from "../../../../../lib/funding/server";

export const runtime = "nodejs";

/*
 * 운영자 — 모집 하나에 하는 일(관리자 세션 · 같은 출처).
 *   approve 확인 · 공개(수수료율이 정해져야) / reject 초안으로 되돌림 / cancel 마감 전 취소
 *   close    마감 처리(마감일이 지난 뒤 — 미달이면 결제분 전액 취소 · 예약 해제, 달성이면 그대로). 다시 누르면 '확인 필요'를 이어서 끝낸다
 *   payout   stage(1 · 2) 보낼 금액 계산(결제 확인 → 정산 → 지급 줄). 직접 판매는 '이체 전'으로 남고, 중개형은 나이스페이 지급대행
 *   transfer [이체했어요] — 이체한 날 · 금액을 다시 적어 맞아야 기록(같은 지급은 한 번)
 *   refund   참여 하나 환불(2차 지급 전 — 1차 뒤 환불은 2차에서 빠진다)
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
        const result = await preparePayout(deps, campaignId, body.stage === 2 ? 2 : 1);
        return Response.json({ payout: result.payout, already: result.already, ...("waiting" in result ? { waiting: result.waiting } : {}) }, { headers: NO_STORE });
      }
      case "transfer": {
        const result = await recordTransfer(deps, campaignId, body.stage === 2 ? 2 : 1, {
          transferredOn: typeof body.transferredOn === "string" ? body.transferredOn.slice(0, 10) : "",
          amount: typeof body.amount === "number" ? body.amount : Number.NaN,
        });
        return Response.json(result, { headers: NO_STORE });
      }
      case "refund": return Response.json(await refundPledge(deps, typeof body.pledgeId === "string" ? body.pledgeId.slice(0, 64) : "", typeof body.reason === "string" ? body.reason : ""), { headers: NO_STORE });
      default: return Response.json({ error: "ACTION_UNKNOWN" }, { status: 400, headers: NO_STORE });
    }
  } catch (error) { return fundingErrorResponse(error); }
}
