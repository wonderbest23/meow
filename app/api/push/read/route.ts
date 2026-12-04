import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { markReadElsewhere } from "../../../../lib/push/kinds-service";
import { pushJson, pushKindDeps } from "../../../../lib/push/app-server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/* 앱만 부른다(lib/native-push.ts) — 규칙은 lib/push/kinds-service.ts(시험 scripts/push-kinds.test.ts). PUSH_ENABLED 가 꺼져 있으면 없는 길 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("push-read", request, { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  return pushJson(await markReadElsewhere(await agentIdentity(), await readBoundedJson(request, 1_000).catch(() => null), pushKindDeps()));
}
