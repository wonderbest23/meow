import { readBoundedJson } from "../../../../../../lib/http/bounded-json";
import { agentIdentity, crossSiteBlocked } from "../../../../../../lib/agent/remote/server";
import { completeSubscription } from "../../../../../../lib/payments/subscription-service";
import { subDeps, subJson } from "../../../../../../lib/payments/subscription-server";
import { enforceRateLimit } from "../../../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 앱 구독 결제 뒤 확인 — 아이폰 { platform:"ios", jws } (애플 루트 G3 서명 확인) / 안드로이드 { platform:"android", purchaseToken } (subscriptionsv2).
 * 대입: 참고 앱 요금제 시트의 plan(platform, purchase_token, product_id) · store/purchases(23 문서 C-11), 우리 한 번 사는 상품 확인(/api/payments/iap/complete).
 * 반영한 뒤에만 앱이 거래를 마무리한다(답의 finish). IAP_SUB_ENABLED 꺼짐 · 운영자 아님이면 없는 길.
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("iap-subscription-complete", request, { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  return subJson(await completeSubscription(await agentIdentity(), await readBoundedJson(request, 24_000).catch(() => null), subDeps()));
}
