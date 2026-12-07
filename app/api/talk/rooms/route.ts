import { agentIdentity, agentJson } from "../../../../lib/agent/remote/server";
import { seesOperatorFeaturesByEmail } from "../../../../lib/landing/editor-preview";
import { listRoomMutes } from "../../../../lib/talk/room-mute";
import { roomMuteStore } from "../../../../lib/talk/room-mute-server";

export const runtime = "nodejs";

/** 대화 목록 칸의 muted — 끈 사업(대화) 번호들. 스위치 TALK_ROOM_MUTE_ENABLED + 운영자만(아니면 404). AI 를 부르지 않는다 */
export async function GET() {
  return agentJson(await listRoomMutes(await agentIdentity(), { isOperator: seesOperatorFeaturesByEmail, store: roomMuteStore() }) as never);
}
