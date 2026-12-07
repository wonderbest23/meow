/*
 * 실시간 통로(SSE) 규칙(참고 앱 앱 코드 — 저장소 밖 명세 02 §3-1 · 작업표 21 S3)
 *   1) 사건 모양 — event: 이름 / data: JSON. 아는 이름(stream · room · sync)만 받는다
 *   2) stream{stream_id, expires_in} 처음 한 번 · 연장은 만료 25초 전
 *   3) room — 새 말이면 advanced(한 줄이고 다 됐으면 그 말을 실음) · 답 준비 중 켜짐/꺼짐 pending · 대화가 지워지면 removed. 바뀐 것만
 *   4) 다시 붙기 · 보는 주기 1 · 2 · 4 · 8 · 15 · 30초, Retry-After 를 따른다, 꺼짐 · 로그인 · 운영자 아님이면 다시 붙지 않는다
 *   5) 스위치(TALK_EVENTS_ENABLED) 꺼짐이면 404, 운영자만 — 길 · 화면 연결 확인
 *   6) 화면 — 뒤로 가면 끊고 앞으로 오면 다시, 받은 사건은 화면이 앞 번호로 판단(applyLive — 이어지면 붙이고 비면 빈 곳만 · 그 규칙은 talk-bubble-delivery 4)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkHistoryRow } from "../lib/talk/history";
import { LIVE_STEPS_MS, liveGiveUp, parseRooms, parseSse, reconnectDelay, renewAfterMs, RoomWatcher, roomsRev, sseChunk, stepDelay, STREAM_EXPIRES_S, talkEventsEnabled, validStreamId, newStreamId } from "../lib/talk/live-events";

const row = (seq: number, role: "user" | "assistant", status: TalkHistoryRow["status"], text = "말"): TalkHistoryRow => ({ seq, clientMsgId: `m${seq}`, role, kind: role === "user" ? "said" : "answer", status, text, cards: null, choices: null, meta: null, at: new Date(1_000_000 + seq).toISOString() });

async function main() {
  // 1) 모양
  // advanced 에 앞 번호(prev_seq)가 붙었다 — 화면이 빈 번호만 받으려면 이 사건 앞의 마지막 번호가 있어야 한다(talk-bubble-delivery 4)
  const chunk = sseChunk({ event: "room", data: { room_id: "plan-1", kind: "advanced", last_seq: 7, prev_seq: 6 } });
  assert.equal(chunk, 'event: room\ndata: {"room_id":"plan-1","kind":"advanced","last_seq":7,"prev_seq":6}\n\n');
  const parsed = parseSse(chunk + ": ping\n\nevent: weird\ndata: {}\n\nevent: sync\ndata: {broken\n\nevent: stream\ndata: {\"stream_id\":\"a\"");
  assert.deepEqual(parsed.events, [{ event: "room", data: { room_id: "plan-1", kind: "advanced", last_seq: 7, prev_seq: 6 } }], "주석 · 모르는 이름 · 깨진 JSON 은 버린다");
  assert.equal(parsed.rest, 'event: stream\ndata: {"stream_id":"a"', "덜 온 덩어리는 다음으로 넘긴다");

  // 2) 줄기 번호 · 연장
  assert.ok(validStreamId(newStreamId())); assert.equal(validStreamId("짧"), false); assert.equal(validStreamId("a".repeat(65)), false);
  assert.equal(STREAM_EXPIRES_S, 3600, "대입: 로그인 접근 토큰 수명");
  assert.equal(renewAfterMs(3600), 3575_000, "만료 25초 전"); assert.equal(renewAfterMs(10), 0);

  // 방 고르기
  assert.deepEqual(parseRooms("new,plan-1,plan-1,bad key,a,b,c,d", "0,5"), [{ key: "new", after: 0 }, { key: "plan-1", after: 5 }, { key: "a", after: 0 }, { key: "b", after: 0 }, { key: "c", after: 0 }], "모양 맞는 방만 · 겹침 없이 · 5개까지");
  assert.equal(roomsRev(["a", "b"]), roomsRev(["b", "a"]), "방 목록 지문은 순서와 상관없다"); assert.notEqual(roomsRev(["a"]), roomsRev(["a", "b"]));

  // 3) 방 보기
  let rows: TalkHistoryRow[] = [row(1, "user", "received"), row(2, "assistant", "done")];
  const reads: Array<[string, number]> = [];
  const read = async (key: string, after: number) => { reads.push([key, after]); const shown = rows.filter((item) => item.seq > after); return { rows: shown, lastSeq: rows.at(-1)?.seq ?? 0 }; };
  const watcher = new RoomWatcher([{ key: "plan-1", after: 2 }], read, () => 2_000_000);
  assert.deepEqual(await watcher.tick(), [], "화면이 준 번호와 같으면 아무것도 없다");
  assert.deepEqual(reads.at(-1), ["plan-1", 0], "끝 두 줄을 다시 읽으려고 둘 앞부터");
  rows = [...rows, row(3, "user", "received", "다른 기기에서")];
  const step1 = await watcher.tick();
  assert.equal(step1.length, 2);
  assert.deepEqual(step1[0].data, { room_id: "plan-1", kind: "advanced", last_seq: 3, prev_seq: 2, element: { v: 1, message: { id: "m3", role: "user", text: "다른 기기에서", at: 1_000_003 } } }, "새 말 하나 → 그 말을 실어 보낸다");
  assert.deepEqual(step1[1].data, { room_id: "plan-1", kind: "pending", on: true, mine: true }, "손님 말 뒤 답이 없으면 준비 중");
  rows = [...rows, row(4, "assistant", "sending", "")];
  const step2 = await watcher.tick();
  assert.deepEqual(step2.map((item) => item.data), [{ room_id: "plan-1", kind: "advanced", last_seq: 4, prev_seq: 3 }], "아직 보내는 중인 답은 번호만(화면이 빠진 것을 받는다) · 준비 중은 그대로라 다시 보내지 않는다");
  rows = rows.map((item) => item.seq === 4 ? { ...item, status: "done", text: "답" } : item);
  assert.deepEqual((await watcher.tick()).map((item) => item.data), [{ room_id: "plan-1", kind: "pending", on: false, mine: true }], "답이 끝나면 번호는 그대로여도 준비 중 꺼짐");
  assert.equal(watcher.nextDelay, 1000, "바뀌었으면 1초");
  await watcher.tick(); await watcher.tick(); await watcher.tick();
  assert.equal(watcher.nextDelay, 8000, "조용할수록 늘인다");
  for (let i = 0; i < 9; i++) await watcher.tick();
  assert.equal(watcher.nextDelay, 30000, "30초까지");
  rows = [];
  assert.deepEqual((await watcher.tick()).map((item) => item.data), [{ room_id: "plan-1", kind: "removed" }], "대화가 지워지면 removed");
  assert.deepEqual(await watcher.tick(), [], "removed 는 한 번");
  rows = [row(1, "user", "received")];
  const fresh = new RoomWatcher([{ key: "new", after: 0 }], read);
  const first = await fresh.tick();
  assert.equal((first[0].data as { kind?: string }).kind, "advanced", "번호 없이 붙으면 붙은 직후 한 번 알린다(빠진 것 받기)");
  assert.equal((first[0].data as { prev_seq?: number }).prev_seq, 0, "번호 없이 붙었으면 앞 번호 0 — 화면은 제 번호와 비교해 판단");
  const failing = new RoomWatcher([{ key: "x", after: 3 }], async () => null);
  assert.deepEqual(await failing.tick(), [], "못 읽으면 아무것도 보내지 않는다");

  // 4) 다시 붙기
  assert.deepEqual([...LIVE_STEPS_MS], [1000, 2000, 4000, 8000, 15000, 30000]);
  assert.equal(stepDelay(0), 1000); assert.equal(stepDelay(5), 30000); assert.equal(stepDelay(99), 30000);
  assert.equal(reconnectDelay(0, "7"), 7000, "Retry-After 를 따른다"); assert.equal(reconnectDelay(2, null), 4000); assert.equal(reconnectDelay(1, "soon"), 2000, "깨진 Retry-After 는 간격표");
  for (const status of [401, 403, 404]) assert.equal(liveGiveUp(status), true, `${status} 는 다시 붙지 않는다`);
  for (const status of [429, 500, 503]) assert.equal(liveGiveUp(status), false, `${status} 는 다시 붙는다`);

  // 5) 스위치 · 문
  assert.equal(talkEventsEnabled({}), false); assert.equal(talkEventsEnabled({ TALK_EVENTS_ENABLED: "1" }), true);
  const route = readFileSync("app/api/talk/events/route.ts", "utf8");
  assert.ok(route.indexOf("talkEventsEnabled(env)") < route.indexOf("talkGate(") && /!checked\.ok \|\| !checked\.sees\) return OFF\(\)/.test(route), "스위치가 먼저, 운영자(또는 모두에게 열기)만");
  assert.ok(/text\/event-stream/.test(route) && /request\.signal\.aborted/.test(route) && /stopAt/.test(route), "SSE · 끊으면 멈춤 · 만료에 닫음");
  const auth = readFileSync("app/api/talk/events/authorization/route.ts", "utf8");
  assert.ok(/crossSiteBlocked/.test(auth) && /talkEventsEnabled/.test(auth) && /validStreamId/.test(auth), "연장 길 — 다른 사이트 막기 · 스위치 · 번호 모양");
  const consent = readFileSync("lib/consent/ai-routes.ts", "utf8");
  assert.ok(/"\/api\/talk\/events"/.test(consent) && /"\/api\/talk\/events\/authorization"/.test(consent), "AI 를 부르지 않는 길로 적었다");

  // 6) 화면
  const client = readFileSync("lib/talk/live-events-client.ts", "utf8");
  assert.ok(/visibilitychange/.test(client) && /visibilityState === "visible"\) void open\(\); else clear\(\)/.test(client), "뒤로 가면 끊고 앞으로 오면 다시");
  assert.ok(/retry-after/.test(client) && /liveGiveUp\(res\.status\)/.test(client) && /renewAfterMs/.test(client), "Retry-After · 그만두기 · 연장");
  const talk = readFileSync("app/plan/talk/Talk.tsx", "utf8");
  // 화면은 사건을 받아 applyLive 로 — 처음부터 다시 합치기(syncServer)는 그 안의 full 로 남는다(앞 번호가 비지 않으면 받으러 가지 않음 · talk-bubble-delivery 4)
  assert.ok(/useTalkLiveEvents\(ready && live \? planId \?\? "new" : null, \(data\) => \{ if \(!busy\.current\) void applyLive\(data, \{/.test(talk) && /full: \(\) => void syncServer\(plan\.current, all\.current\)/.test(talk), "화면은 받은 사건으로 판단하고, 처음부터는 이미 있는 서버 합치기로");
  assert.ok(/latest\.current\(data\)/.test(client), "통로는 받은 사건(data)을 화면에 넘긴다");
  assert.ok(talk.indexOf("useTalkLiveEvents(") < talk.indexOf("const empty = ready"), "훅은 그리기 전 위쪽에");
  // 규칙: 화면은 꺼진 기능의 주소를 부르지 않는다(2026-12-07 사이트 점검 A-70 — 스위치가 꺼졌는데 대화 화면마다 /api/talk/events 404).
  //   서버 화면이 스위치를 읽어 live 로 넘기고, 화면은 live 일 때만 통로를 연다. 통로를 여는 곳은 이 한 곳
  assert.match(readFileSync("app/plan/talk/page.tsx", "utf8"), /<Talk [^>]*live=\{talkEventsEnabled\(\)\}[^>]*\/>/, "대화 화면에 스위치 값을 넘긴다");
  assert.match(talk, /live = false \}: \{[^}]*live\?: boolean/, "기본은 꺼짐(넘기지 않으면 부르지 않는다)");
  assert.equal(talk.match(/useTalkLiveEvents\(/g)?.length, 1, "통로를 여는 곳은 하나");
  assert.match(talk, /<Conversation [^>]*live=\{live\} \/>/, "대화 몸통까지 스위치 값을 넘긴다");
  const { spawnSync } = await import("node:child_process");
  const callers = spawnSync("git", ["grep", "-l", "useTalkLiveEvents(", "--", "app", "components", "lib"], { encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean).sort();
  assert.deepEqual(callers, ["app/plan/talk/Talk.tsx", "lib/talk/live-events-client.ts"], "다른 화면이 스위치 없이 통로를 열지 않는다");
  console.log("talk-live-events: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
