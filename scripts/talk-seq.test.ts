import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MemoryTalkHistoryStore, TalkHistory, talkTurnRecorder } from "../lib/talk/history";
import { cleanTalkMessages } from "../lib/talk/storage";
import { parseTalkRequest } from "../lib/talk/service";
import { TALK_IN_PROGRESS, talkPageQuery, talkReplayEvents, talkResend, talkSeqEnabled, TALK_SEQ_LIMIT } from "../lib/talk/seq";
import { epochChanged, keepAcrossEpoch, placeLive, TALK_SYNC_REASONS } from "../lib/talk/seq-sync";

/*
 * 같은 요청 두 번 막기 · 번호(seq) · 이어 받기 · 되감기 — 참고 앱 앱 코드 사실(명세 02 §2-2 `J/j32.java:266-471` · §3-2 `B/z22.java` · §3-3 `B/eq2.java:627-656,926` · `B/up2.java`).
 *   스위치  TALK_SEQ_ENABLED=1(기본 꺼짐) + 서버 기록이 켜져 있을 때만
 *   보내기  같은 clientMsgId 를 다시 보내면 AI 를 부르지 않는다 — 끝난 답은 기록에서 그대로(replay), 만드는 중이면 409 TALK_IN_PROGRESS, 끊긴 답이면 다시 한다
 *           흐름 첫 줄 accepted{clientMsgId, seq, prevSeq}
 *   기록    GET ?afterSeq · ?beforeSeq · limit → items · nextAfter · hasMore · headSeq · logEpoch · rewindFloorSeq
 *   되감기  만드는 중이면 503 rewind_in_progress, 대상이 없거나 다른 대화면 409. 되감으면 logEpoch +1 · rewindFloorSeq = 대상 번호
 *   화면    prevSeq ≤ 내 마지막 → 바로 붙임, 아니면 afterSeq=내 마지막으로 빈 곳 받기(live) · logEpoch 가 바뀌면 기기 기록을 버리고 다시
 * 실제 AI 0원.
 */
async function main() {
  // ── 스위치 ──
  assert.equal(talkSeqEnabled({}), false, "기본 꺼짐");
  assert.equal(talkSeqEnabled({ TALK_SEQ_ENABLED: "true" }), false, `"1" 만 켠다`);
  assert.equal(talkSeqEnabled({ TALK_SEQ_ENABLED: "1" }), true);

  let now = Date.parse("2026-12-05T01:00:00Z");
  const store = new MemoryTalkHistoryStore(() => now), history = new TalkHistory(store, { now: () => now });

  // ── 받은 말에 번호 — accepted{seq, prevSeq} ──
  const first = talkTurnRecorder(history, "A", { clientMsgId: "m1", message: "안녕" }, "안녕", () => now)!;
  const a1 = await first.accepted();
  assert.deepEqual(a1, { clientMsgId: "m1", seq: 1, prevSeq: 0 }, "첫 말: 앞 번호 0");
  first.see({ type: "text", text: "안녕하세요." });
  await first.finish(false);
  const second = talkTurnRecorder(history, "A", { clientMsgId: "m2", message: "찾아 줘" }, "찾아 줘", () => now)!;
  const a2 = await second.accepted();
  assert.deepEqual(a2, { clientMsgId: "m2", seq: 3, prevSeq: 2 }, "앞 번호 = 이 대화의 바로 앞 말(답 줄 2)");
  // 다른 계정 말은 앞 번호에 끼지 않는다
  const other = talkTurnRecorder(history, "B", { clientMsgId: "x1", message: "남" }, "남", () => now)!;
  assert.equal((await other.accepted())?.prevSeq, 0, "다른 계정 대화와 섞이지 않는다");

  // ── 같은 번호를 다시 보냄 ──
  const priorDone = await history.prior("A", "m1");
  const done = talkResend(priorDone, now);
  assert.equal(done.kind, "replay", "끝난 답이 있으면 AI 를 부르지 않고 그대로");
  if (done.kind === "replay") {
    const events = talkReplayEvents(done);
    assert.deepEqual(events.map((event) => event.type), ["accepted", "text", "done"], "accepted → 기록의 글 → done");
    assert.deepEqual(events[0], { type: "accepted", clientMsgId: "m1", seq: 1, prevSeq: 0 }, "같은 번호 · 같은 앞 번호");
    assert.equal((events[1] as { text: string }).text, "안녕하세요.");
  }
  const sending = talkResend(await history.prior("A", "m2"), now);
  assert.equal(sending.kind, "in_progress", "만드는 중이면 409");
  assert.equal(TALK_IN_PROGRESS.status, 409);
  assert.equal(TALK_IN_PROGRESS.code, "TALK_IN_PROGRESS");
  assert.equal(talkResend(await history.prior("A", "m2"), now + 4 * 60_000).kind, "again", "3분 넘게 멈춘 답(서버가 죽음)은 다시 한다");
  assert.equal(talkResend(await history.prior("A", "새말"), now).kind, "again", "처음 보는 번호는 보통 차례");
  assert.equal(talkResend(null, now).kind, "again", "서버 기록을 못 읽으면 보통 차례(지금과 같음)");
  await second.finish(true);
  assert.equal(talkResend(await history.prior("A", "m2"), now).kind, "again", "끊긴 답이면 다시 한다([다시 보내기])");
  // 카드 · 보기 칩도 그대로
  const third = talkTurnRecorder(history, "A", { clientMsgId: "m3", message: "골라" }, "골라", () => now)!;
  await third.accepted();
  third.see({ type: "text", text: "어느 쪽?" }); third.see({ type: "choices", options: ["가", "나"] });
  await third.finish(false);
  const r3 = talkResend(await history.prior("A", "m3"), now);
  assert.ok(r3.kind === "replay" && talkReplayEvents(r3).some((event) => event.type === "choices"), "보기 칩도 다시 보낸다");

  // ── 기록 이어 받기 · 앞쪽 넘기기 ──
  for (let index = 4; index <= 9; index += 1) {
    const turn = talkTurnRecorder(history, "A", { clientMsgId: `m${index}`, message: `말 ${index}` }, `말 ${index}`, () => now)!;
    await turn.accepted(); turn.see({ type: "text", text: `답 ${index}` }); await turn.finish(false);
  }
  const all = await history.page("A", null, {});
  assert.ok(all && all.messages.length === 18 && all.hasMore === false && all.headSeq === all.messages.at(-1)?.seq, "처음 받기: 전부 · 더 없음 · 머리 번호");
  assert.ok(all!.messages.every((message, index, list) => !index || (message.seq ?? 0) > (list[index - 1].seq ?? 0)), "번호 차례");
  const delta = await history.page("A", null, { afterSeq: 12, limit: 3 });
  assert.deepEqual(delta?.messages.map((message) => message.seq), [13, 14, 15], "afterSeq 뒤로 limit 개");
  assert.equal(delta?.hasMore, true); assert.equal(delta?.nextAfter, 15, "다음은 15 뒤로");
  const older = await history.page("A", null, { beforeSeq: 5, limit: 2 });
  assert.deepEqual(older?.messages.map((message) => message.seq), [3, 4], "beforeSeq 앞쪽 limit 개(오래된 것 → 새것 차례)");
  assert.equal(older?.hasMore, true, "그 앞에 더 있다");
  assert.equal(all?.logEpoch, 1); assert.equal(all?.rewindFloorSeq, 0);
  assert.deepEqual(talkPageQuery(new URLSearchParams("afterSeq=12&limit=999")), { afterSeq: 12, limit: TALK_SEQ_LIMIT }, "limit 상한");
  assert.deepEqual(talkPageQuery(new URLSearchParams("beforeSeq=-1&afterSeq=x")), {}, "틀린 값은 버린다");
  assert.equal(talkPageQuery(new URLSearchParams("afterSeq=1&beforeSeq=9")), null, "둘 다는 안 된다");

  // ── 되감기 ──
  const busy = talkTurnRecorder(history, "A", { clientMsgId: "m10", message: "길게" }, "길게", () => now)!;
  await busy.accepted();
  assert.deepEqual(await history.rewindChecked("A", null, "m4"), { ok: false, code: "rewind_in_progress" }, "만드는 중이면 503");
  await busy.finish(false);
  assert.deepEqual(await history.rewindChecked("A", null, "없는말"), { ok: false, code: "conflict" }, "없는 대상은 409");
  assert.deepEqual(await history.rewindChecked("A", "다른사업", "m4"), { ok: false, code: "conflict" }, "다른 대화의 대상은 409");
  const rewound = await history.rewindChecked("A", null, "m4");
  assert.ok(rewound?.ok && rewound.removed > 0, "되감음");
  const after = await history.page("A", null, {});
  const target = after!.messages.find((message) => message.id === "m4")!;
  assert.equal(after?.logEpoch, 2, "되감으면 logEpoch +1");
  assert.equal(after?.rewindFloorSeq, target.seq, "rewindFloorSeq = 대상 번호");
  assert.equal(after?.messages.at(-1)?.id, "m4", "대상 뒤는 지워진다(대상은 남는다)");

  // ── 화면 규칙 ──
  assert.equal(placeLive(9, { seq: 10, prevSeq: 9 }), "append", "앞 번호 = 내 마지막 → 바로 붙임");
  assert.equal(placeLive(9, { seq: 10, prevSeq: 7 }), "append", "앞 번호 < 내 마지막 → 바로 붙임");
  assert.equal(placeLive(9, { seq: 12, prevSeq: 11 }), "fetch", "사이가 비면 afterSeq=내 마지막으로 받기(live)");
  assert.equal(placeLive(9, { seq: 9, prevSeq: 8 }), "have", "이미 가진 번호는 버린다");
  assert.equal(epochChanged(1, 2), true); assert.equal(epochChanged(undefined, 1), false, "처음 보는 epoch 은 바뀜이 아니다"); assert.equal(epochChanged(2, 2), false);
  assert.ok(keepAcrossEpoch({ id: "u", role: "user", text: "x", at: 1, sendError: "끊김" }), "보내지 못한 말은 남긴다");
  assert.ok(!keepAcrossEpoch({ id: "u", role: "user", text: "x", at: 1, seq: 4 }), "서버 번호가 붙은 기기 말은 버린다(서버 것을 다시 받는다)");
  assert.deepEqual([...TALK_SYNC_REASONS], ["attach", "live", "hint", "provisional", "retry", "foreground"], "다시 받는 까닭 이름 = 앱 코드 사실");
  assert.deepEqual(cleanTalkMessages([{ id: "a", role: "user", text: "x", at: 1, seq: 7 }, { id: "b", role: "user", text: "y", at: 2, seq: -1 }]).map((message) => message.seq), [7, undefined], "기기 저장은 양의 정수 번호만 남긴다");

  // ── 보기 칩을 눌러 보낸 말(context) ──
  const turn = parseTalkRequest({ message: "나", shown: ["가", "나"], clientMsgId: "c1", history: [] });
  assert.deepEqual(turn?.context ?? null, { kind: "choice", index: 1 }, "앞 차례 보기 칩과 같은 말 = 몇 번째 칩");
  const typed = parseTalkRequest({ message: "다른 말", shown: ["가", "나"], clientMsgId: "c2", history: [] });
  assert.equal(typed ? typed.context : "x", undefined, "칩이 아니면 context 없음");

  // ── 연결 ──
  const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
  assert.ok(/talkSeqEnabled\(\)/.test(route) && /talkResend\(/.test(route), "대화 API 가 같은 번호를 먼저 본다(스위치)");
  assert.ok(/TALK_IN_PROGRESS\.status/.test(route) && /talkReplayEvents\(/.test(route), "409 · 다시 보내기");
  assert.ok(/recorder\.accepted\(\)/.test(route), "흐름 첫 줄 accepted");
  const historyRoute = readFileSync(new URL("../app/api/talk/history/route.ts", import.meta.url), "utf8");
  assert.ok(/talkPageQuery\(/.test(historyRoute) && /rewindChecked\(/.test(historyRoute) && /rewind_in_progress/.test(historyRoute), "기록 API: 이어 받기 · 되감기 응답");
  const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
  assert.ok(/event\.type === "accepted"/.test(talk), "화면은 accepted 번호를 손님 말에 붙인다");
  assert.ok(/epochChanged\(/.test(talk), "화면은 logEpoch 가 바뀌면 기기 기록을 버린다");
  const readiness = readFileSync(new URL("../lib/schema-readiness.ts", import.meta.url), "utf8");
  assert.ok(/20261207171000_talk_seq\.sql[\s\S]*?onlyWhen: \{ env: "TALK_SEQ_ENABLED"/.test(readiness), "운영 상태 검사는 스위치를 켰을 때만");
  console.log("talk-seq: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
