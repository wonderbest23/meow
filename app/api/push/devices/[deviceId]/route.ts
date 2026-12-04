import { agentIdentity, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { removePushDevice } from "../../../../../lib/push/service";
import { pushJson, pushServiceDeps } from "../../../../../lib/push/app-server";

export const runtime = "nodejs";

/* 로그아웃 때 그 기기의 앱 알림 등록을 지운다(명세 04 1-8). 규칙은 lib/push/service.ts */
export async function DELETE(request: Request, context: { params: Promise<{ deviceId: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const { deviceId } = await context.params;
  return pushJson(await removePushDevice(await agentIdentity(), deviceId, pushServiceDeps()));
}
