import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { promoConsent } from "../../../../lib/push/kinds-service";
import { pushJson, pushKindDeps } from "../../../../lib/push/app-server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/* 광고 받기 동의(계정 단위) — GET 읽기 · PUT { promo } 바꾸기. 규칙은 lib/push/kinds-service.ts */
export async function GET() {
  return pushJson(await promoConsent(await agentIdentity(), undefined, pushKindDeps()));
}

export async function PUT(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("push-promo", request, { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  return pushJson(await promoConsent(await agentIdentity(), await readBoundedJson(request, 500).catch(() => null), pushKindDeps()));
}
