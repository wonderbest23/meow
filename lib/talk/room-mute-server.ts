import { getServerSupabase } from "../persistence";
import { memoryRoomMuteStore, roomIsMuted, roomMuteEnabled, supabaseRoomMuteStore, type RoomMuteStore } from "./room-mute";

/* 사업(대화)별 알림 끄기 저장소를 고르는 한 곳 — 스위치(TALK_ROOM_MUTE_ENABLED)가 꺼져 있으면 null. 운영 DB 가 있으면 표 talk_room_prefs, 없으면 프로세스 메모리 */
const MEMORY_KEY = "__oneulstartRoomMutes";
export function roomMuteStore(env: Record<string, string | undefined> = process.env): RoomMuteStore | null {
  if (!roomMuteEnabled(env)) return null;
  const supabase = getServerSupabase();
  if (supabase) return supabaseRoomMuteStore(supabase);
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: RoomMuteStore };
  return (holder[MEMORY_KEY] ??= memoryRoomMuteStore());
}
/** 보내기 직전 — 끈 방이면 true(스위치가 꺼져 있으면 언제나 false) */
export const roomMutedServer = (owner: string, planId: string | null | undefined) => roomIsMuted(roomMuteStore(), owner, planId);
