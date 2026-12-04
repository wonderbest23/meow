import { agentDeps, agentIdentity, agentJson } from "../../../../lib/agent/remote/server";
import { readConnectionSettingsList } from "../../../../lib/agent/connection-settings-api";
import { connectionPrefsStore } from "../../../../lib/agent/connection-settings-server";

export const runtime = "nodejs";

/* 연결 권한 · 공유 목록(설정 화면 첫 장) — 스위치 + 운영자만(아니면 404). AI 를 부르지 않는다 */
export async function GET() {
  return agentJson(await readConnectionSettingsList(await agentIdentity(), { ...agentDeps, store: connectionPrefsStore() }));
}
