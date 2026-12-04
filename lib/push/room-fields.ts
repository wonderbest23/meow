import { aiBubbles } from "../talk/bubbles";

/*
 * 메시지 알림의 방 칸 — 참고 앱 앱 코드(저장소 밖 명세 04 §1-3 · §1-6) 그대로.
 *   room_id   대화방 — 묶음 · 읽음 처리 기준
 *   seq       방 안 메시지 번호 — 이 기기가 이미 읽은 번호(read seq) 이하이면 알림을 띄우지 않는다(seq ≤ 읽은 번호 → READ)
 *   bubbles   그 메시지의 말풍선 개수 — 동기화 전 자리 표시용
 *   unread    방의 안 읽은 수 — 읽음 처리 때 갱신
 * 우리 쪽: 방 = 사업 대화(talk_threads 의 planKey), 번호 = talk_messages.seq, 읽은 번호 = talk_threads.read_seq(서버 대화 기록).
 *   서버가 먼저 거른다 — 이미 읽은 번호의 메시지 알림은 보내지 않는다(진행 표시는 그대로). 앱은 받은 칸을 그대로 실어 둔다.
 *   스위치 PUSH_ROOM_FIELDS_ENABLED=1(기본 꺼짐) + PUSH_ENABLED. 방 칸을 채우는 곳은 앱 알림 길의 room(userId, notice) — 작업 번호로 그 일을 보고한 대화를 찾는다.
 * 규칙 시험: scripts/push-room-fields.test.ts
 */
export const ROOM_FIELDS_SWITCH = "PUSH_ROOM_FIELDS_ENABLED";
export function roomFieldsEnabled(env?: Record<string, string | undefined>): boolean {
  const source = env ?? (typeof process !== "undefined" ? process.env : {});
  return source[ROOM_FIELDS_SWITCH] === "1";
}
export type RoomFields = { roomId: string; seq: number; bubbles: number; unread: number; readSeq: number };
const ROOM = /^[^\s\u0000-\u001f]{1,120}$/;
const count = (value: unknown, max: number) => (typeof value === "number" && Number.isInteger(value) && value >= 0 ? Math.min(value, max) : null);

/** 모양이 맞을 때만 — 하나라도 틀리면 null(방 칸 없이 지금처럼) */
export function cleanRoomFields(raw: unknown): RoomFields | null {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  if (!input || typeof input.roomId !== "string" || !ROOM.test(input.roomId)) return null;
  const seq = count(input.seq, 1e9), bubbles = count(input.bubbles, 50), unread = count(input.unread, 999), readSeq = count(input.readSeq, 1e9);
  if (seq === null || seq === 0 || bubbles === null || unread === null || readSeq === null) return null;
  return { roomId: input.roomId, seq, bubbles, unread, readSeq };
}
/** seq ≤ 읽은 번호 → 이미 읽음(알림 안 띄움) */
export const alreadyRead = (room: Pick<RoomFields, "seq" | "readSeq">): boolean => room.seq <= room.readSeq;
/** 안 읽은 수 = 마지막 번호 − 읽은 번호(0 아래 없음) */
export const unreadOf = (lastSeq: number, readSeq: number): number => Math.max(0, Math.min(999, lastSeq - readSeq));
/** 말풍선 개수 — 화면이 그리는 것과 같은 나누기(lib/talk/bubbles.ts aiBubbles), 최소 1 */
export const bubbleCount = (text: string): number => Math.max(1, Math.min(50, aiBubbles(text).length));

/** 아이폰 꾸러미 칸 */
export const apnsRoomFields = (room: RoomFields) => ({ room_id: room.roomId, seq: room.seq, bubbles: room.bubbles, unread: room.unread });
/** 안드로이드 데이터 칸(전부 글자) */
export const fcmRoomFields = (room: RoomFields): Record<string, string> => ({ room_id: room.roomId, seq: String(room.seq), bubbles: String(room.bubbles), unread: String(room.unread) });
