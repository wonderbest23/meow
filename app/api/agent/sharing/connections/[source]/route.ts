import { agentDeps, agentIdentity, agentJson, crossSiteBlocked } from "../../../../../../lib/agent/remote/server";
import { saveConnectionSharing } from "../../../../../../lib/agent/connection-settings-api";
import { connectionPrefsStore } from "../../../../../../lib/agent/connection-settings-server";

export const runtime = "nodejs";

/*
 * 연결한 앱에서 알게 된 내용을 남에게 말하는가 — 참고 앱 save_connection_sharing(source, audience) → PUT …/sharing/connections/{source} {audience} 와 같은 몸통.
 * 값은 none(말하지 않음 · 기본) | by_level(공개 범위에 따라). 스위치 + 운영자만(아니면 404). AI 를 부르지 않는다
 */
export async function PUT(request: Request, context: { params: Promise<{ source: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const { source } = await context.params;
  const body = await request.json().catch(() => null);
  return agentJson(await saveConnectionSharing(await agentIdentity(), source, body, { ...agentDeps, store: connectionPrefsStore() }));
}
