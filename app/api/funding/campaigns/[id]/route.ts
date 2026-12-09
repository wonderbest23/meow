import { campaignView, cleanCampaignInput, updateCampaign } from "../../../../../lib/funding/service";
import { cleanPayoutAccount } from "../../../../../lib/funding/billkey-vault";
import { fundingErrorResponse, fundingRoute, NO_STORE, notFound } from "../../../../../lib/funding/server";

export const runtime = "nodejs";

/* 모집 읽기(공개 · 끝난 모집, 내 모집이면 초안도) · 창업자 초안 고치기 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const route = await fundingRoute(request, { write: false, limit: 120, bucket: "read", login: false });
  if ("response" in route) return route.response;
  const { id } = await params;
  try {
    const view = await campaignView(route.deps, id.slice(0, 64), route.ownerHash);
    return view ? Response.json(view, { headers: NO_STORE }) : notFound();
  } catch (error) { return fundingErrorResponse(error); }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const route = await fundingRoute(request, { write: true, limit: 30, bucket: "campaign" });
  if ("response" in route) return route.response;
  const { id } = await params;
  try {
    const { problems } = await updateCampaign(route.deps, route.ownerHash!, id.slice(0, 64), campaignBody(await request.json().catch(() => null)));
    return Response.json({ id, problems }, { headers: NO_STORE });
  } catch (error) { return fundingErrorResponse(error); }
}

/** 몸통 → 모집 입력. 정산 계좌는 새로 적었을 때만(모양이 맞을 때만) — 봉인해 저장하고 응답 · 기록에 다시 싣지 않는다 */
function campaignBody(raw: unknown) {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return cleanCampaignInput(body, cleanPayoutAccount(body.payoutAccount));
}
