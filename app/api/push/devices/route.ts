import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { registerPushDevice } from "../../../../lib/push/service";
import { pushJson, pushServiceDeps } from "../../../../lib/push/app-server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 앱 알림 기기 등록(아이폰 앱만 부른다 — lib/native-push.ts). 규칙은 lib/push/service.ts(시험 scripts/app-push.test.ts).
 * 토큰은 기록하지 않는다(console · 분석 없음). PUSH_ENABLED 가 꺼져 있으면 없는 길.
 */
export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("push-devices", request, { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 2_000).catch(() => null);
  return pushJson(await registerPushDevice(await agentIdentity(), body, pushServiceDeps()));
}
