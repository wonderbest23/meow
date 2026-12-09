import { nicepayClientKey, nicepaySdkUrl } from "../../../../lib/payments/nicepay-client";
import { paymentRequestOrigin } from "../../../../lib/payments/request-origin";
import { confirmCard, myPledges, startPledge } from "../../../../lib/funding/service";
import { fundingErrorResponse, fundingRoute, NO_STORE } from "../../../../lib/funding/server";

export const runtime = "nodejs";

/* 참여자 — 내 참여 목록 · 참여 시작(카드 등록 창 값을 서버가 정한다 — 금액을 브라우저에서 만들지 않는다) */
export async function GET(request: Request) {
  const route = await fundingRoute(request, { write: false, limit: 60, bucket: "read" });
  if ("response" in route) return route.response;
  try { return Response.json({ pledges: await myPledges(route.deps, route.ownerHash!) }, { headers: NO_STORE }); }
  catch (error) { return fundingErrorResponse(error); }
}

export async function POST(request: Request) {
  const route = await fundingRoute(request, { write: true, limit: 6, bucket: "pledge" });
  if ("response" in route) return route.response;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const started = await startPledge(route.deps, route.ownerHash!, {
      campaignId: typeof body.campaignId === "string" ? body.campaignId.slice(0, 64) : "",
      rewardId: typeof body.rewardId === "string" ? body.rewardId.slice(0, 64) : "",
      quantity: typeof body.quantity === "number" ? body.quantity : 0,
      agreements: body.agreements && typeof body.agreements === "object" ? body.agreements as Record<string, boolean> : {},
    });
    // 합성 미리보기(가짜 결제 포트) — 결제창 없이 바로 카드 등록을 마친다
    if (route.deps.payments?.kind === "fake") {
      await confirmCard(route.deps, { orderId: started.window.orderId, tid: `preview_${started.pledge.id.slice(0, 8)}`, amount: started.window.amount });
      return Response.json({ done: true, pledgeId: started.pledge.id }, { headers: NO_STORE });
    }
    return Response.json({
      pledgeId: started.pledge.id, clientId: nicepayClientKey(), sdkUrl: nicepaySdkUrl(), method: "card",
      orderId: started.window.orderId, amount: started.window.amount, isBill: started.window.isBill ? "Y" : undefined, goodsName: started.window.goodsName,
      returnUrl: new URL("/api/funding/billing/return", paymentRequestOrigin(request)).toString(),
    }, { headers: NO_STORE });
  } catch (error) { return fundingErrorResponse(error); }
}
