/*
 * 메시지 알림의 방 칸 규칙(참고 앱 앱 코드 — 저장소 밖 명세 04 §1-3 · §1-6 · 작업표 21 S13)
 *   1) 칸 이름 그대로 — room_id · seq · bubbles · unread(아이폰 꾸러미 칸 / 안드로이드 데이터 칸은 글자)
 *   2) seq ≤ 읽은 번호 → 이미 읽음 → 메시지 알림을 보내지 않는다(진행 표시는 그대로)
 *   3) 안 읽은 수 = 마지막 번호 − 읽은 번호 · 말풍선 수 = 화면 나누기(aiBubbles), 최소 1
 *   4) 모양이 틀리거나 못 찾으면 방 칸 없이 지금처럼 · 스위치(PUSH_ROOM_FIELDS_ENABLED) 꺼짐이면 칸도 거르기도 없음
 *   5) 방 찾기 — 알림 자리 work:{runId} → 그 일 카드(kind work · runId)가 있는 대화
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildWorkNotice, type WorkEvent } from "../lib/notify-work/content";
import { fakeSender } from "../lib/push/apns";
import { fakeFcmSender } from "../lib/push/fcm";
import { memoryPushStore } from "../lib/push/app-devices";
import { appPushChannel } from "../lib/push/app-channel";
import { alertMessage, androidAlertMessage } from "../lib/push/payload";
import { alreadyRead, bubbleCount, cleanRoomFields, roomFieldsEnabled, unreadOf, type RoomFields } from "../lib/push/room-fields";
import { runIdOfSlot } from "../lib/push/room-server";

const USER = "11111111-aaaa-4aaa-8aaa-111111111111";
const event = (status: WorkEvent["status"], stamp: number): WorkEvent => ({ runId: "run_abc", owner: "o".repeat(32), stamp, status, siteName: "가짜가게몰" });

async function main() {
  const room: RoomFields = { roomId: "plan-1", seq: 42, bubbles: 2, unread: 3, readSeq: 39 };
  const notice = buildWorkNotice(event({ kind: "done" }, 20));

  // 1) 칸
  const ios = alertMessage(notice, { account: "tagA", topic: "com.oneulstart.app", room });
  assert.deepEqual([ios.body.room_id, ios.body.seq, ios.body.bubbles, ios.body.unread], ["plan-1", 42, 2, 3]);
  assert.equal("readSeq" in ios.body || "read_seq" in ios.body, false, "읽은 번호는 싣지 않는다(서버가 거른다)");
  const android = androidAlertMessage(notice, { account: "tagA", room });
  assert.deepEqual([android.data.room_id, android.data.seq, android.data.bubbles, android.data.unread], ["plan-1", "42", "2", "3"], "안드로이드는 전부 글자");
  assert.equal(alertMessage(notice, { account: "tagA", topic: "t" }).body.room_id, undefined, "방 칸이 없으면 지금처럼");

  // 2) · 3)
  assert.equal(alreadyRead({ seq: 5, readSeq: 5 }), true); assert.equal(alreadyRead({ seq: 6, readSeq: 5 }), false);
  assert.equal(unreadOf(10, 7), 3); assert.equal(unreadOf(3, 9), 0);
  assert.equal(bubbleCount(""), 1); assert.ok(bubbleCount("첫 문단이에요.\n\n둘째 문단이에요.") >= 2, "문단마다 말풍선");

  // 4) 모양
  assert.equal(cleanRoomFields({ roomId: "a b", seq: 1, bubbles: 1, unread: 0, readSeq: 0 }), null);
  assert.equal(cleanRoomFields({ roomId: "a", seq: 0, bubbles: 1, unread: 0, readSeq: 0 }), null, "번호 0 은 없다");
  assert.equal(cleanRoomFields({ roomId: "a", seq: 1.5, bubbles: 1, unread: 0, readSeq: 0 }), null);
  assert.deepEqual(cleanRoomFields(room), room);
  assert.equal(roomFieldsEnabled({}), false); assert.equal(roomFieldsEnabled({ PUSH_ROOM_FIELDS_ENABLED: "1" }), true);

  // 2) 채널에서 거르기
  const store = memoryPushStore();
  await store.register(USER, "tagA", { deviceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", token: "a1".repeat(32), platform: "ios", appBuild: null, taskProgress: false, contentHidden: false, startToken: null });
  await store.register(USER, "tagA", { deviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", token: "f".repeat(140), platform: "android", appBuild: "1", taskProgress: false, contentHidden: false, startToken: null });
  const send = async (on: boolean, found: RoomFields | null) => {
    const apns = fakeSender(), fcm = fakeFcmSender();
    const before = process.env.PUSH_ROOM_FIELDS_ENABLED;
    if (on) process.env.PUSH_ROOM_FIELDS_ENABLED = "1"; else delete process.env.PUSH_ROOM_FIELDS_ENABLED;
    try {
      const channel = appPushChannel({ enabled: () => true, sender: apns, fcm, store, topic: "com.oneulstart.app", now: () => Date.parse("2026-12-07T12:00:00+09:00"), room: async () => found });
      await channel.send(notice, { iosPush: { userId: USER } });
    } finally { if (before === undefined) delete process.env.PUSH_ROOM_FIELDS_ENABLED; else process.env.PUSH_ROOM_FIELDS_ENABLED = before; }
    return { apns: apns.sent, fcm: fcm.sent };
  };
  let sent = await send(true, room);
  assert.equal(sent.apns.length, 1); assert.equal(sent.apns[0].message.body.seq, 42); assert.equal(sent.fcm[0].message.data.room_id, "plan-1");
  sent = await send(true, { ...room, readSeq: 42, unread: 0 });
  assert.equal(sent.apns.length + sent.fcm.length, 0, "이미 읽은 번호면 메시지 알림을 보내지 않는다");
  sent = await send(true, null);
  assert.equal(sent.apns.length, 1); assert.equal(sent.apns[0].message.body.room_id, undefined, "못 찾으면 방 칸 없이 그대로 보낸다");
  sent = await send(false, { ...room, readSeq: 42 });
  assert.equal(sent.apns.length, 1); assert.equal(sent.apns[0].message.body.room_id, undefined, "스위치가 꺼져 있으면 칸도 거르기도 없다");

  // 5) 방 찾기
  assert.equal(runIdOfSlot("work:run_abc"), "run_abc"); assert.equal(runIdOfSlot("work:x1f"), "x1f"); assert.equal(runIdOfSlot("other"), null);
  const server = readFileSync("lib/push/room-server.ts", "utf8");
  assert.ok(/\.eq\("owner_hash", ownerHash\)\.contains\("cards", \[\{ kind: "work", runId \}\]\)/.test(server), "그 계정의 일 카드에서만 찾는다");
  assert.ok(/room: db \? roomResolver\(db\) : undefined/.test(readFileSync("lib/push/app-channel.ts", "utf8")), "운영 연결");
  console.log("push-room-fields: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
