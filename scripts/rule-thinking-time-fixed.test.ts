import assert from "node:assert/strict";
import type { TalkEvent, TalkMessage } from "../lib/talk/protocol";

/*
 * 규칙: 'N초 동안 생각함'의 N 은 하나다 — 손님이 보낸 때부터 답이 처음 보인 때까지. 답이 끝난 뒤에는 바뀌지 않는다.
 * 2026-12-09 손님 대화 점검 5차: 숫자가 다 끝난 뒤 바뀌었고(7→4 · 10→2 · 16→15), 실제 기다린 시간보다 한참 짧았다(9: 7초 기다렸는데 '2초').
 *   까닭 ① 덩어리가 AI 글 첫 조각 · '입력 중' 소식에 멈췄다 — 말풍선은 다 쓴 뒤에야 한꺼번에 보여서(lib/talk/stream-events.ts settledBubbles) 손님은 몇 초 더 기다렸다
 *   까닭 ② 화면이 서버 기록과 합칠 때 서버 줄의 덩어리(서버가 받은 때부터 잰 값)로 바꿨다(lib/talk/history-sync.ts mergeTalk)
 * 칸(실제 AI 0):
 *   1) 화면 — 입력 중 소식 · 다 쓰지 않은 글 조각에는 멈추지 않고, 확정 답(또는 다 쓴 첫 말풍선 · 카드)이 보인 때 멈춘다
 *   2) 서버 기록 — 같은 소식 · 같은 시각이면 화면과 같은 숫자(같은 함수)
 *   3) 합치기 — 이 기기가 끝까지 잰 덩어리가 서버 줄 덩어리를 이긴다(끝난 답의 숫자가 바뀌지 않는다) · 이 기기에 없으면 서버 것
 *   4) 쓰는 동안 덩어리는 '답 쓰는 중'으로 돈다(숫자는 아직 없다)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const T0 = 1_765_000_000_000;

async function main() {
  const T = await import("../lib/talk/thinking");
  const { talkStreamText } = await import("../lib/talk/stream-events");
  const { TalkHistory, MemoryTalkHistoryStore, talkTurnRecorder, rowToMessage } = await import("../lib/talk/history");
  const { mergeTalk } = await import("../lib/talk/history-sync");

  // 실제 차례 모양 — 0초 보냄 · 1초 생각 · 2초 입력 중 + 첫 조각 · 4초 둘째 조각 · 7초 확정 답(말풍선 하나라 이때 처음 보인다)
  const ANSWER = "춘천 카페로 세무사 상담 신청서를 띄워 드릴게요. 신청서에서 내용을 확인하고 직접 신청해 주세요.";
  const timeline: Array<[number, TalkEvent]> = [
    [1_000, { type: "activity", state: "thinking", label: "생각 중…" }],
    [2_000, { type: "activity", state: "thinking", label: "입력하는 중", typing: true }],
    [2_000, { type: "text", text: ANSWER.slice(0, 20), seg: 1 }],
    [4_000, { type: "text", text: ANSWER.slice(20), seg: 1 }],
    [7_000, { type: "assistant", text: ANSWER, parts: [] }],
  ];
  /** 화면 — Talk.tsx 처럼 소식마다 thinkingOn 다음 글을 붙인다 */
  const screen = (events: Array<[number, TalkEvent]>) => {
    let message: TalkMessage = { id: "u1-a", role: "assistant", text: "", at: T0, thinking: T.thinkingStart(T0) };
    const reader = talkStreamText();
    for (const [at, event] of events) {
      message = T.thinkingOn(message, event, T0 + at);
      if (event.type === "text" || event.type === "assistant" || event.type === "retract") message = talkStreamText.message(message, event, reader);
    }
    return T.thinkingEnd(message, T0 + 7_500);
  };
  const head = (message: TalkMessage) => T.thinkingHead(T.thinkingPlan([message], {}).top.get(message.id)!);

  await rule("1) 화면 — 입력 중 · 다 쓰지 않은 조각에는 멈추지 않고, 답이 보인 때(7초) 멈춘다", () => {
    const message = screen(timeline);
    assert.equal(head(message), "7초 동안 생각함", `보낸 때부터 답이 보인 때까지: ${head(message)}`);
    // 말풍선 둘 — 첫 말풍선이 다 쓰인 때(둘째 문단이 시작된 때) 멈춘다
    const two = screen([[1_000, { type: "activity", state: "thinking", label: "생각 중…" }], [3_000, { type: "text", text: "첫 문단이에요.", seg: 1 }], [5_000, { type: "text", text: "\n\n둘째 문단을 쓰는 중이에요", seg: 1 }], [9_000, { type: "assistant", text: "첫 문단이에요.\n\n둘째 문단을 쓰는 중이에요.", parts: [] }]]);
    assert.equal(head(two), "5초 동안 생각함", head(two));
    // 카드가 먼저 보이면 그때
    const card = screen([[3_000, { type: "card", card: { kind: "browser", id: "b", title: "t", line: "l" } }], [6_000, { type: "assistant", text: "끝", parts: [] }]]);
    assert.equal(head(card), "3초 동안 생각함");
  });

  await rule("2) 서버 기록 — 같은 소식 · 같은 시각이면 화면과 같은 숫자", async () => {
    let clock = T0;
    const store = new MemoryTalkHistoryStore(() => clock), history = new TalkHistory(store, { now: () => clock, log: () => undefined });
    const recorder = talkTurnRecorder(history, "A", { planId: "p1", clientMsgId: "u1", message: "춘천 카페 세무사 상담" }, "춘천 카페 세무사 상담", () => clock)!;
    await recorder.begin();
    for (const [at, event] of timeline) { clock = T0 + at; recorder.see(event); }
    clock = T0 + 7_500; await recorder.finish(false);
    const back = rowToMessage(store.dump().find((row) => row.clientMsgId === "u1-a")!, clock);
    assert.equal(head(back), head(screen(timeline)), `서버 ${head(back)} · 화면 ${head(screen(timeline))}`);
  });

  await rule("3) 합치기 — 이 기기가 끝까지 잰 덩어리가 이긴다 · 이 기기에 없으면 서버 것", () => {
    const mine = screen(timeline);
    const server: TalkMessage = { ...mine, thinking: { startedAt: T0 + 1_500, endedAt: T0 + 3_000, end: "done", lines: [] } };
    const { merged } = mergeTalk([server], [mine], null);
    assert.equal(head(merged[0]!), "7초 동안 생각함", `합친 뒤 숫자가 바뀌었다: ${head(merged[0]!)}`);
    const other = mergeTalk([server], [], null).merged[0]!;
    assert.equal(head(other), "2초 동안 생각함", "다른 기기(이 기기 기록 없음)는 서버 것");
  });

  await rule("4) 쓰는 동안 — 덩어리는 '답 쓰는 중'으로 돌고 숫자가 없다", () => {
    let message: TalkMessage = { id: "u1-a", role: "assistant", text: "", at: T0, thinking: T.thinkingStart(T0) };
    const reader = talkStreamText();
    for (const [at, event] of timeline.slice(0, 3)) { message = T.thinkingOn(message, event, T0 + at); if (event.type === "text") message = talkStreamText.message(message, event, reader); }
    const view = T.thinkingPlan([message], { streaming: message.id, writing: message.id }).top.get(message.id)!;
    assert.equal(view.state, "live");
    assert.equal(view.lines.at(-1)?.text, T.THINKING_WORDS.write);
    assert.equal(T.thinkingHead(view), T.THINKING_WORDS.live);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-thinking-time-fixed: all rules passed");
}
void main();
