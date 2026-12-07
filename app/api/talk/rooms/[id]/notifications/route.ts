import { agentIdentity, agentJson, crossSiteBlocked } from "../../../../../../lib/agent/remote/server";
import { seesOperatorFeaturesByEmail } from "../../../../../../lib/landing/editor-preview";
import { readBoundedJson } from "../../../../../../lib/http/bounded-json";
import { setRoomNotifications } from "../../../../../../lib/talk/room-mute";
import { roomMuteStore } from "../../../../../../lib/talk/room-mute-server";

export const runtime = "nodejs";

/** set_room_notifications(room_id, muted) — 참고 앱 PUT api/rooms/{id}/notifications {muted} 와 같은 몸통. 손님이 누를 때만(AI 도구가 아니다) */
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const { id } = await context.params;
  const body = await readBoundedJson(request, 1024).catch(() => null);
  return agentJson(await setRoomNotifications(await agentIdentity(), id, body, { isOperator: seesOperatorFeaturesByEmail, store: roomMuteStore() }) as never);
}
