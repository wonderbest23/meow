import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { listPushDisplays, savePushDisplay } from "../../../../lib/push/service";
import { pushJson, pushServiceDeps } from "../../../../lib/push/app-server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 진행 표시(아이폰 잠금 화면) — GET 앱을 열 때 맞추기(그 기기의 진행 중 표시 목록, 명세 04 2-6) · POST 진행 표시 갱신 토큰 등록.
 * 규칙은 lib/push/service.ts(시험 scripts/app-push.test.ts). 토큰은 기록하지 않는다.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  return pushJson(await listPushDisplays(await agentIdentity(), { deviceId: url.searchParams.get("deviceId"), contentHidden: url.searchParams.get("contentHidden") }, pushServiceDeps()));
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("push-displays", request, { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 2_000).catch(() => null);
  return pushJson(await savePushDisplay(await agentIdentity(), body, pushServiceDeps()));
}
