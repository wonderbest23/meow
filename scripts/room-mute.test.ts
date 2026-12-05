import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NEW_THREAD } from "../lib/talk/history";
import { cleanMuted, listRoomMutes, memoryRoomMuteStore, NEW_ROOM, roomIsMuted, roomKeyOf, roomMuteEnabled, ROOM_MUTE_ENV, setRoomNotifications, type RoomMuteStore } from "../lib/talk/room-mute";

/*
 * 사업(대화)별 알림 끄기(명세 04 143줄 set_room_notifications) — 규칙:
 *   (a) 스위치 기본 꺼짐 · 운영자만(아니면 404) · 몸통은 참/거짓만
 *   (b) 끈 방은 서버가 보내지 않는다 — 예약 작업 기기 알림 · 서버 일 알림 둘 다 보내기 직전에 같은 함수(roomMutedServer)를 본다
 *   (c) 끄고 켜면 제자리(목록 muted 와 저장이 한 벌) · 다른 손님 방은 건드리지 않는다
 *   (d) 못 읽으면 보낸다(알림 하나 더 > 결과를 놓침) · 새 표는 마이그레이션 · 준비 점검 · 탈퇴 지우기 · AI 예외에 다 있다
 */
let passed = 0;
const rule = async (name: string, body: () => void | Promise<void>) => { await body(); passed += 1; console.log(`  ✓ ${name}`); };
const read = (path: string) => readFileSync(path, "utf8");
const ON = { [ROOM_MUTE_ENV]: "1" };
const me = { ownerHash: "owner-a", email: "op@example.com" }, other = { ownerHash: "owner-b", email: "op2@example.com" };

async function main() {
  await rule("(a) 스위치 · 운영자 · 몸통", async () => {
    const store = memoryRoomMuteStore();
    assert.equal(roomMuteEnabled({}), false); assert.equal(roomMuteEnabled({ [ROOM_MUTE_ENV]: "true" }), false);
    assert.equal((await listRoomMutes(me, { env: {}, isOperator: () => true, store })).status, 404, "스위치 꺼짐");
    assert.equal((await listRoomMutes(me, { env: ON, isOperator: () => false, store })).status, 404, "운영자 아님");
    assert.equal((await listRoomMutes(null, { env: ON, isOperator: () => true, store })).status, 401);
    for (const bad of [{ muted: "true" }, { muted: 1 }, {}, null, "x"]) assert.equal(cleanMuted(bad), null);
    assert.equal((await setRoomNotifications(me, "plan_1", { muted: "yes" }, { env: ON, isOperator: () => true, store })).status, 400);
    assert.equal((await setRoomNotifications(me, "../x", { muted: true }, { env: ON, isOperator: () => true, store })).status, 404, "이상한 방 번호");
    assert.equal(NEW_ROOM, NEW_THREAD, "사업 전 대화 방 번호가 대화 기록과 같다");
    assert.equal(roomKeyOf("new"), "new"); assert.equal(roomKeyOf("a".repeat(81)), null);
  });

  await rule("(b) 끈 방은 보내지 않는다 — 두 길 모두 보내기 직전", async () => {
    const schedule = read("lib/schedule/server.ts"), service = read("lib/agent/remote/service.ts"), wire = read("lib/agent/remote/server.ts");
    assert.match(schedule, /async push\(row, playbook\) \{ if \(await roomMutedServer\(playbook\.ownerHash, playbook\.body\.planId\)\) return null;/, "예약 작업 기기 알림");
    assert.match(service, /const notify = deps\.noticeHandle && !muted \?/, "서버 일 알림 — 끈 방이면 봉인 표를 싣지 않는다");
    assert.match(wire, /roomMuted: \(ownerHash, planId\) => roomMutedServer\(ownerHash, planId\)/);
    const store = memoryRoomMuteStore();
    await setRoomNotifications(me, "plan_1", { muted: true }, { env: ON, isOperator: () => true, store });
    assert.equal(await roomIsMuted(store, me.ownerHash, "plan_1"), true);
    assert.equal(await roomIsMuted(store, me.ownerHash, "plan_2"), false);
    assert.equal(await roomIsMuted(null, me.ownerHash, "plan_1"), false, "스위치가 꺼지면(저장소 없음) 예전 그대로 보낸다");
  });

  await rule("(c) 끄고 켜면 제자리 · 다른 손님은 그대로", async () => {
    const store = memoryRoomMuteStore(), deps = { env: ON, isOperator: () => true, store };
    await setRoomNotifications(other, "plan_1", { muted: true }, deps);
    const off = await setRoomNotifications(me, "plan_1", { muted: true }, deps);
    assert.deepEqual(off.body, { room: "plan_1", muted: true, line: "이 사업의 알림을 껐어요." });
    await setRoomNotifications(me, "new", { muted: true }, deps);
    assert.deepEqual((await listRoomMutes(me, deps)).body, { muted: ["new", "plan_1"] });
    await setRoomNotifications(me, "plan_1", { muted: false }, deps);
    assert.deepEqual((await listRoomMutes(me, deps)).body, { muted: ["new"] });
    assert.deepEqual((await listRoomMutes(other, deps)).body, { muted: ["plan_1"] }, "남의 방은 그대로");
    const ui = read("app/plan/PlanList.tsx");
    assert.match(ui, /mutes\.muted\.includes\(p\.id\) \? "알림 켜기" : "알림 끄기"/, "끄는 자리 = 사업 줄 ⋯ 메뉴");
    assert.match(ui, /data-room-muted=\{p\.id\}/, "대화 목록 칸에 muted 표시");
    // 훅은 먼저 돌려보내는 줄(로딩 · 로그인 화면)보다 위 — 아래에 두면 목록이 '화면을 불러오지 못했어요'로 깨진다(미리보기에서 잡음)
    assert.ok(ui.indexOf("const mutes = useRoomMutes()") > 0 && ui.indexOf("const mutes = useRoomMutes()") < ui.indexOf("if (signedIn === null) return"), "useRoomMutes 는 첫 return 보다 위");
  });

  await rule("(d) 못 읽으면 보낸다 · 새 표 둘레", async () => {
    const broken: RoomMuteStore = { muted: async () => { throw new Error("down"); }, set: async () => undefined, forget: async () => 0 };
    assert.equal(await roomIsMuted(broken, "o", "plan_1"), false);
    assert.match(read("supabase/migrations/20261207160000_talk_room_prefs.sql"), /create table if not exists public\.talk_room_prefs/);
    assert.match(read("lib/schema-readiness.ts"), /20261207160000_talk_room_prefs\.sql.*onlyWhen: \{ env: "TALK_ROOM_MUTE_ENABLED"/);
    assert.match(read("lib/account-delete.ts"), /optionalDelete\("talk_room_prefs", "owner_hash", ownerHash\)/);
    const exempt = read("lib/consent/ai-routes.ts");
    assert.ok(exempt.includes('"/api/talk/rooms"') && exempt.includes('"/api/talk/rooms/[id]/notifications"'));
  });

  console.log(`\nroom-mute: ${passed}개 규칙 통과`);
}
main().catch((error) => { console.error(error); process.exit(1); });
