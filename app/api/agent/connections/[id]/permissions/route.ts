import { agentDeps, agentIdentity, agentJson, crossSiteBlocked } from "../../../../../../lib/agent/remote/server";
import { readConnectionSettings, saveConnectionPermission } from "../../../../../../lib/agent/connection-settings-api";
import { connectionPrefsStore } from "../../../../../../lib/agent/connection-settings-server";

export const runtime = "nodejs";

/*
 * 연결 하나의 권한(묶음 읽기 · 쓰기와 지우기 × 바로 하기 · 먼저 묻기 · 하지 않기) — 참고 앱 save_connection_permission(provider, connection_id, kind, mode) → PUT …/permissions {kind, mode} 와 같은 몸통.
 * 스위치 AGENT_CONNECTION_SETTINGS_ENABLED + 운영자만(아니면 404). AI 를 부르지 않는다 · AI 도구가 아니다(손님 화면만). 규칙은 lib/agent/connection-settings-api.ts
 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return agentJson(await readConnectionSettings(await agentIdentity(), id, { ...agentDeps, store: connectionPrefsStore() }));
}

export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const { id } = await context.params;
  const body = await request.json().catch(() => null);
  return agentJson(await saveConnectionPermission(await agentIdentity(), id, body, { ...agentDeps, store: connectionPrefsStore() }));
}
