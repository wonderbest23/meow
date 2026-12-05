/*
 * 놀이 요소 · 통화 통계 규칙(참고 앱 usage/status · 영상 통화 통계 — 저장소 밖 명세 00a L059 · L111 · 작업표 21 S16)
 *   1) energy_pct = 오늘 남은 대화 비율(0~100) · 날이 바뀌면 다시 100
 *   2) XP — 대화 +10 · 출석 +20, 레벨 n 은 100 × (n−1)² XP
 *   3) 젤리 — 출석 하루 한 번 · 통화 5분마다 하나(하루 6개까지)
 *   4) 통화 초는 서버가 자른다(음수 · 글 · 3시간 넘음) · 끊김은 통화 초를 넘지 못함 · "영상 끊김 N초 (계속 진행)"
 *   5) 스위치(PLAY_STATS_ENABLED) 꺼짐이면 셈 · API 없음, 운영자만 · 탈퇴하면 지움 · 표는 파일만
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addCall, addTurn, attend, emptyStats, levelOf, MemoryPlayStore, playStatsEnabled, playStatus, stallLine, updateStats, xpForLevel } from "../lib/play/stats";

async function main() {
  const t0 = new Date("2026-12-07T03:00:00Z"), nextDay = new Date("2026-12-07T16:00:00Z"); // 한국 시간 12/8 01:00
  let stats = emptyStats("o1", t0);

  // 1) 에너지
  assert.equal(playStatus(stats, { dailyLimit: 50, now: t0 }).energy_pct, 100);
  for (let i = 0; i < 10; i++) stats = addTurn(stats, t0);
  assert.equal(playStatus(stats, { dailyLimit: 50, now: t0 }).energy_pct, 80, "50번 중 10번 = 80%");
  for (let i = 0; i < 60; i++) stats = addTurn(stats, t0);
  assert.equal(playStatus(stats, { dailyLimit: 50, now: t0 }).energy_pct, 0, "0 아래로 가지 않는다");
  assert.equal(playStatus(stats, { dailyLimit: 50, now: nextDay }).energy_pct, 100, "한국 날짜가 바뀌면 다시 가득");

  // 2) XP · 레벨
  assert.equal(stats.xp, 700);
  assert.equal(levelOf(0), 1); assert.equal(levelOf(99), 1); assert.equal(levelOf(100), 2); assert.equal(levelOf(400), 3); assert.equal(xpForLevel(3), 400);
  assert.equal(playStatus(stats, { dailyLimit: 50, now: t0 }).level, 3); assert.equal(playStatus(stats, { dailyLimit: 50, now: t0 }).next_level_xp, 900);

  // 3) 젤리 — 출석
  const once = attend(stats, t0);
  assert.equal(once.rewarded, true); assert.equal(once.stats.jelly, 1); assert.equal(once.stats.xp, 720);
  const twice = attend(once.stats, t0);
  assert.equal(twice.rewarded, false, "하루 한 번"); assert.equal(twice.stats.jelly, 1);
  assert.equal(attend(once.stats, nextDay).rewarded, true, "다음 날 다시");
  // 통화 젤리
  let call = addCall(once.stats, { seconds: 11 * 60, stallSeconds: 4.4 }, t0);
  assert.equal(call.jelly, 3, "11분 = 젤리 둘"); assert.equal(call.calls, 1); assert.equal(call.callSeconds, 660); assert.equal(call.stallSeconds, 4);
  call = addCall(call, { seconds: 3 * 3600, stallSeconds: 0 }, t0);
  assert.equal(call.callJellyToday, 6, "하루 6개까지"); assert.equal(call.jelly, 7);
  assert.equal(addCall(call, { seconds: 600, stallSeconds: 0 }, nextDay).callJellyToday, 2, "다음 날 다시 센다");

  // 4) 서버가 자른다
  const odd = addCall(emptyStats("o2", t0), { seconds: -5, stallSeconds: 99 }, t0);
  assert.equal(odd.callSeconds, 0); assert.equal(odd.stallSeconds, 0); assert.equal(odd.calls, 0, "0초 통화는 세지 않는다");
  assert.equal(addCall(emptyStats("o2", t0), { seconds: "600", stallSeconds: null }, t0).callSeconds, 0, "글은 숫자로 받지 않는다");
  assert.equal(addCall(emptyStats("o2", t0), { seconds: 99_999, stallSeconds: 99_999 }, t0).callSeconds, 3 * 3600, "3시간까지");
  assert.equal(addCall(emptyStats("o2", t0), { seconds: 30, stallSeconds: 99 }, t0).stallSeconds, 30, "끊김은 통화 초를 넘지 못한다");
  assert.equal(stallLine(12.4), "영상 끊김 12초 (계속 진행)", "참고 앱 문자열 꼴");

  // 저장
  const store = new MemoryPlayStore();
  await updateStats(store, "o3", t0, (current) => addTurn(current, t0));
  await updateStats(store, "o3", t0, (current) => addTurn(current, t0));
  assert.equal((await store.get("o3"))!.turnsToday, 2);
  assert.equal(await store.removeOwner("o3"), 1);
  assert.deepEqual(Object.keys(playStatus(stats, { dailyLimit: 1, now: t0 })).sort(), ["attended_today", "call", "energy_pct", "jelly", "level", "next_level_xp", "xp"], "화면에 보내는 칸 — 계정 해시 없음");

  // 5) 스위치 · 연결
  assert.equal(playStatsEnabled({}), false); assert.equal(playStatsEnabled({ PLAY_STATS_ENABLED: "1" }), true);
  const api = readFileSync("lib/play/api.ts", "utf8");
  assert.ok(api.indexOf("playStatsEnabled()") < api.indexOf("talkIdentity()") && /agentDeps\.isOperator\(who\.email\)/.test(api), "스위치가 먼저, 운영자만");
  assert.ok(/if \(playStatsEnabled\(\) && agentDeps\.isOperator\(identity\.email\)\) void updateStats/.test(readFileSync("app/api/talk/route.ts", "utf8")), "대화 차례 셈은 스위치 · 운영자일 때만, 기다리지 않는다");
  assert.ok(/SupabasePlayStore\(supabase\)\.removeOwner/.test(readFileSync("lib/account-delete.ts", "utf8")), "탈퇴하면 지운다");
  assert.ok(/20261207182000_play_stats\.sql[\s\S]*?onlyWhen: \{ env: "PLAY_STATS_ENABLED"/.test(readFileSync("lib/schema-readiness.ts", "utf8")));
  console.log("play-stats: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
