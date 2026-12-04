import { readBoundedJson } from "../../../../../lib/http/bounded-json";
import { agentIdentity, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { startSubscription, subscriptionState } from "../../../../../lib/payments/subscription-service";
import { subDeps, subJson } from "../../../../../lib/payments/subscription-server";
import { enforceRateLimit } from "../../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 앱 구독 — GET 상품(설정 IAP_SUB_PRODUCTS) · 지금 구독 / POST 결제창 열기 전(상품 · 구매자 표시). 규칙은 lib/payments/subscription-service.ts
 * IAP_SUB_ENABLED 가 꺼져 있거나 운영자가 아니면 없는 길(404). 결제 — 사장님 병합 필요.
 */
export async function GET() {
  return subJson(await subscriptionState(await agentIdentity(), subDeps()));
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("iap-subscription", request, { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  return subJson(await startSubscription(await agentIdentity(), await readBoundedJson(request, 1_000).catch(() => null), subDeps()));
}
