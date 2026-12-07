import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryTalkHistoryStore, TalkHistory, talkTurnRecorder } from "../lib/talk/history";
import type { ServerTalk } from "../lib/talk/history-sync";
import type { TalkMessage } from "../lib/talk/protocol";
import { recoverTalkAnswer, talkFinishOnServerEnabled, TALK_FINISH_BAND, TALK_FINISH_HEADER, TALK_RECONNECT_STEPS_MS } from "../lib/talk/finish-turn";

/*
 * 서버가 끝까지 — 앱 쪽 끊김(강제 종료 · 비행기 모드)은 '중단'이 아니다(명세 10 §12-5 [실측]: 칩이 안 뜨고, 다시 붙으면 끝난 답이 한꺼번에 들어온다).
 *   스위치   TALK_FINISH_ON_DISCONNECT=1(기본 꺼짐) + 서버 기록이 켜져 있을 때만
 *   서버     손님 연결이 끊겨도 AI 차례를 멈추지 않고(Workers ctx.waitUntil) 기록을 '완료'로 닫는다 — 끊김은 AI 가 실패했을 때만
 *   화면     흐름이 도중에 끊기면 실패 문구 · [이어서 해 줘] 대신 회색 띠, 1·2·4·8·15·30초(명세 02 §3-1 `J/ds4.java:12`)로 서버 기록을 다시 받아 끝난 답을 채운다
 *   칩       서버 쪽에서 끊긴 답(AI 실패 · 오래 멈춘 답)에만 남는다(12-5 결론)
 * 실제 AI 0원.
 */
async function main() {
  // ── 스위치 ──
  assert.equal(talkFinishOnServerEnabled({}), false, "기본 꺼짐");
  for (const value of ["0", "true", "yes", ""]) assert.equal(talkFinishOnServerEnabled({ TALK_FINISH_ON_DISCONNECT: value }), false, `"1" 만 켠다(${value})`);
  assert.equal(talkFinishOnServerEnabled({ TALK_FINISH_ON_DISCONNECT: "1" }), true);
  assert.deepEqual(TALK_RECONNECT_STEPS_MS, [1000, 2000, 4000, 8000, 15000, 30000], "다시 붙기 간격 = 앱 코드 사실");
  assert.ok(!/칩|이어서 해 줘/.test(TALK_FINISH_BAND) && TALK_FINISH_BAND.length <= 40, "띠는 한 줄 안내(칩을 권하지 않는다)");

  // ── 서버 기록: 끊긴 손님 쪽과 상관없이 차례를 끝까지 적고, 아직 만드는 중인 답을 알려 준다 ──
  {
    let now = Date.parse("2026-12-05T00:00:00Z");
    const store = new MemoryTalkHistoryStore(() => now), history = new TalkHistory(store, { now: () => now });
    const recorder = talkTurnRecorder(history, "owner", { clientMsgId: "m1", message: "찾아 줘" }, "찾아 줘", () => now)!;
    await recorder.begin();
    recorder.see({ type: "text", text: "찾아볼게요." });
    const midway = await history.read("owner", null);
    assert.deepEqual(midway?.sending, ["m1-a"], "만드는 중인 답 번호를 함께 준다");
    recorder.see({ type: "text", text: "\n\n결과예요." });
    await recorder.finish(false);
    const after = await history.read("owner", null);
    assert.deepEqual(after?.sending, [], "끝나면 만드는 중 목록에서 빠진다");
    assert.equal(after?.messages.find((message) => message.id === "m1-a")?.text, "찾아볼게요.\n\n결과예요.");
    // 오래 멈춘 답(서버가 중간에 죽음)은 만드는 중이 아니라 끊김
    const stale = talkTurnRecorder(history, "owner", { clientMsgId: "m2", message: "또" }, "또", () => now)!;
    await stale.begin();
    now += 4 * 60_000;
    const later = await history.read("owner", null);
    assert.deepEqual(later?.sending, [], "3분 넘게 멈춘 답은 만드는 중이 아니다");
    assert.equal(later?.messages.find((message) => message.id === "m2-a")?.failed, true);
  }

  // ── 화면: 끝난 답을 다시 받아 채운다 ──
  {
    const done: TalkMessage = { id: "m1-a", role: "assistant", text: "결과예요.", at: 1 };
    const reads: ServerTalk[] = [
      { enabled: false },
      { enabled: true, messages: [{ id: "m1", role: "user", text: "찾아 줘", at: 0 }], readSeq: 0, lastSeq: 1, sending: [] },
      { enabled: true, messages: [{ ...done, text: "결과" }], readSeq: 0, lastSeq: 2, sending: ["m1-a"] },
      { enabled: true, messages: [done], readSeq: 0, lastSeq: 2, sending: [] },
    ];
    const slept: number[] = [];
    let clock = 0;
    const got = await recoverTalkAnswer({ answerId: "m1-a", read: async () => reads.shift() ?? { enabled: false }, sleep: async (ms) => { slept.push(ms); clock += ms; }, now: () => clock });
    assert.deepEqual(got, done, "끝난 답을 그대로 돌려준다");
    assert.deepEqual(slept, [1000, 2000, 4000, 8000], "연결이 안 되거나 · 아직 없거나 · 만드는 중이면 간격을 늘려 다시");
    const cut = await recoverTalkAnswer({ answerId: "m1-a", read: async () => ({ enabled: true, messages: [{ ...done, cut: true }], readSeq: 0, lastSeq: 2, sending: [] }), sleep: async () => undefined, now: () => 0 });
    assert.equal(cut?.cut, true, "서버 쪽에서 끊긴 답이면 끊긴 그대로(그때만 칩)");
    clock = 0;
    const never = await recoverTalkAnswer({ answerId: "m1-a", read: async () => ({ enabled: false }), sleep: async (ms) => { clock += ms; }, now: () => clock, giveUpMs: 60_000 });
    assert.equal(never, null, "정한 시간 안에 못 받으면 null(화면이 지금처럼 실패 한 줄)");
    assert.ok(clock >= 60_000 && clock < 60_000 + 30_000, "포기 시각까지만 기다린다");
  }

  // ── 연결 ──
  {
    const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
    assert.ok(/const finishOnServer = talkFinishOnServerEnabled\(\) && Boolean\(recorder\)/.test(route), "스위치 + 서버 기록이 있을 때만");
    assert.ok(/addEventListener\("abort", \(\) => \{ if \(!finishOnServer\) abort\.abort\(\); \}/.test(route), "끝까지 모드에서는 손님 연결이 끊겨도 AI 를 멈추지 않는다");
    assert.ok(/cancel\(\) \{ if \(!finishOnServer\) abort\.abort\(\); \}/.test(route), "흐름 cancel 도 같다");
    assert.ok(/keepTurnAlive\(/.test(route), "응답 뒤에도 차례를 이어 간다(Workers ctx.waitUntil)");
    assert.ok(/\[TALK_FINISH_HEADER\]: "1"/.test(route) && TALK_FINISH_HEADER === "x-talk-finish", "화면에 끝까지 모드를 알린다");
    const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
    assert.ok(/res\.headers\.get\(TALK_FINISH_HEADER\) === "1"/.test(talk), "화면은 머리글을 본다");
    assert.ok(/recoverTalkTurn\(\{ answerId: reply\.id, saidId: said\.id/.test(talk), "흐름이 끊기면 서버 기록에서 끝난 답을(그 차례에서 줄 선 부탁과 함께) 받는다");
    // 칩은 실패 표가 고른다(lib/talk/fail-table.ts) — 서버 쪽 끊김(failed · cut)에만, 채워진 답에는 없다
    assert.ok(/talkFailChips\(last, CONTINUE\)/.test(talk), "답 아래 칩은 실패 표가 고른다");
    const { talkFailChips } = await import("../lib/talk/fail-table");
    assert.deepEqual(talkFailChips({ text: "조금 쓰다가", cut: true }, "이어서 해 줘"), ["이어서 해 줘"], "칩은 서버 쪽 끊김(failed · cut)에만");
    assert.equal(talkFailChips({ text: "서버 기록에서 채운 끝난 답이에요." }, "이어서 해 줘"), null, "앱 쪽 끊김은 채워진 답이라 칩이 없다");
    assert.ok(/for \(const id of server\.sending \?\? \[\]\) \{ const saidId = [^;]+; void recoverTalkTurn\(/.test(talk), "앱을 껐다 열었을 때 만드는 중인 답도 끝까지 받아 채운다(12-5 강제 종료 — 그 차례에서 줄 선 부탁도)");
    assert.ok(/setActivity\(""\); \}, 11_000\)/.test(talk), "끊긴 뒤 약 11초에 상태 줄 · 타자 중만 걷는다(12-5 실측)");
    const historyRoute = readFileSync(new URL("../app/api/talk/history/route.ts", import.meta.url), "utf8");
    assert.ok(/talkFinishOnServerEnabled\(\) \? \{\} : \{ sending: \[\] \}/.test(historyRoute), "스위치가 꺼져 있으면 만드는 중 목록을 주지 않는다(지금과 같음)");
  }
  console.log("talk-finish: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
