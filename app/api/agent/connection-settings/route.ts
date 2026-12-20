import { agentDeps, agentIdentity, agentJson } from "../../../../lib/agent/remote/server";
import { readConnectionSettingsList } from "../../../../lib/agent/connection-settings-api";
import { connectionPrefsStore } from "../../../../lib/agent/connection-settings-server";
import { connectedConnectionIds } from "../../../../lib/connect/apps-server";

export const runtime = "nodejs";

/* 연결 권한 · 공유 목록(설정 화면 첫 장) — 스위치 + 운영자만(아니면 404). AI 를 부르지 않는다 */
export async function GET() {
  const identity = await agentIdentity();
  // 연결한 서비스만(화면과 같은 거르기 — scripts/rule-final-ui-pass.test.ts U3)
  return agentJson(await readConnectionSettingsList(identity, { ...agentDeps, store: connectionPrefsStore(), connectedIds: () => connectedConnectionIds(identity) }));
}
