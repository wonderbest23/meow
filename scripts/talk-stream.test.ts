import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import { aiBubbles } from "../lib/talk/bubbles";
import { runTalkTurn, type TalkModel } from "../lib/talk/engine";
import { MemoryTalkHistoryStore, TalkHistory, talkTurnRecorder } from "../lib/talk/history";
import type { TalkEvent, TalkMessage } from "../lib/talk/protocol";
import { bubbleParts, normalizeParts, splitByParts, talkBubbles, talkModelRetryEnabled, talkStreamText, TALK_BUBBLE_MAX, TALK_RETRYING } from "../lib/talk/stream-events";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 대화 흐름 사건(명세 02 §2-3 · 01 §2-3 · 00 §5 앱 코드 사실, 01 ② A-3 · A-4 · B-7) — 가짜 AI 만, 실제 AI 0원.
 *   typing      thinking + typing:true 는 AI 글 첫 조각 바로 앞에 걸음마다 한 번(`JADX/b12.java:100-113`)
 *   toolUsed    이번 차례에 도구를 한 번이라도 쓰면 뒤 activity 에 켜진 채 남는다(`JADX/rr1.java:31`)
 *   seg         글 조각마다 덩어리 번호 — 같은 seg 는 이어 붙이고 바뀌면 새 덩어리(`B/r93.java` delta{seg,text})
 *   assistant   끝에 확정 답 한 번 — 글 + parts(말풍선 자르는 위치, `B/g7f.java:1232-1257`). 말풍선 하나는 400자 이하
 *   retract     다시 시도하기 전 그 걸음에 이미 나간 글을 거둔다(assistant_partial{retracted:true})
 *   retrying    AI 호출을 다시 시도하면 activity{retrying, "다시 시도하는 중"} — 운영자 스위치 TALK_MODEL_RETRY(기본 꺼짐), 걸음마다 한 번까지
 *   system      글이 나오다 끊기면 system{event:"chat_response_interrupted"}(`J/e12.java:14,112`)
 */

async function main() {
// ── 말풍선 자르는 위치 ──
{
  const samples = ["안녕하세요.", "첫 문단이에요.\n\n둘째 문단이에요.", "할 일이 있어요.\n\n1. 하나\n2. 둘\n\n끝이에요.", "  앞뒤 빈칸 \n\n\n 셋째 \n"];
  for (const text of samples) assert.deepEqual(splitByParts(text, bubbleParts(text)), aiBubbles(text), `400자 안쪽은 빈 줄 경계 그대로 — ${JSON.stringify(text)}`);
  const long = `${"가나다라마바사아자차카타파하 ".repeat(20)}끝났어요. ${"이어지는 문장입니다 ".repeat(30)}마지막이에요.`;
  const pieces = splitByParts(long, bubbleParts(long));
  assert.ok(pieces.length >= 2, "400자 넘는 말풍선은 자른다");
  for (const piece of pieces) assert.ok(piece.length <= TALK_BUBBLE_MAX, `말풍선 하나는 ${TALK_BUBBLE_MAX}자 이하 — ${piece.length}`);
  assert.ok(pieces[0].endsWith("끝났어요."), `문장 끝에서 자른다 — ${JSON.stringify(pieces[0].slice(-12))}`);
  assert.equal(pieces.join(" ").replace(/\s+/g, " "), long.trim().replace(/\s+/g, " "), "자르기만 하고 글자를 잃지 않는다");
  // 앱 코드 사실: 위치를 0~글 길이로 묶고, 앞보다 작으면 앞 값으로
  assert.deepEqual(normalizeParts([5, 3, -2, 99], 10), [5, 5, 5, 10]);
  assert.deepEqual(splitByParts("가나다라마바사", [3, 1, 99]), ["가나다", "라마바사"], "거꾸로 · 넘친 위치는 앞 값 · 끝으로 고쳐 빈 조각 없이");
  assert.deepEqual(talkBubbles("하나\n\n둘", undefined), ["하나", "둘"], "parts 가 없으면(예전 기록) 같은 함수로 계산");
  assert.deepEqual(talkBubbles("하나\n\n둘", [2]), ["하나", "둘"]);
  assert.deepEqual(talkBubbles("**굵게**\n\n# 제목", undefined), ["굵게", "제목"], "서식 표시는 말풍선마다 지운다(지금 규칙 유지)");
}

// ── 스위치 ──
assert.equal(talkModelRetryEnabled({}), false, "다시 시도는 기본 꺼짐");
for (const value of ["0", "true", "yes", ""]) assert.equal(talkModelRetryEnabled({ TALK_MODEL_RETRY: value }), false, `"1" 만 켠다(${value})`);
assert.equal(talkModelRetryEnabled({ TALK_MODEL_RETRY: "1" }), true);
assert.equal(TALK_RETRYING, "다시 시도하는 중", "명세 01 ② A-4 문구 그대로");

// ── 엔진 ──
const ok = (text: string, calls: Array<{ name: string }> = []): ToolTurnResult => ({ ok: true, text, stopReason: calls.length ? "tool_use" : "end_turn", usage: null,
  content: [...(text ? [{ type: "text", text }] : []), ...calls.map((call, index) => ({ type: "tool_use", id: `t${index}`, name: call.name, input: {} }))],
  calls: calls.map((call, index) => ({ id: `t${index}`, name: call.name, input: {} })) });
const fail = (failure: ToolTurnResult["failure"]): ToolTurnResult => ({ ok: false, text: "", content: [], calls: [], stopReason: null, usage: null, failure });
const probe: TalkTool = { name: "probe", status: "ready", activity: "살펴보는 중", when: "test", description: "test", input_schema: { type: "object", properties: {} }, run: async () => ({ ok: true }) } as unknown as TalkTool;
async function run(steps: Array<{ chunks: string[]; result: ToolTurnResult }>, options: { retry?: boolean; maxSteps?: number } = {}) {
  const events: TalkEvent[] = [];
  let calls = 0;
  const model: TalkModel = async (request) => { const step = steps[calls++]; if (!step) return ok(""); step.chunks.forEach((chunk) => request.onText(chunk)); return step.result; };
  const context = { ownerHash: "o", planId: null, said: [], store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => new Date(), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
  const result = await runTalkTurn({ message: "안녕", history: [], state: "" }, { model, system: "", tools: [probe], context, maxSteps: options.maxSteps ?? 4, ...(options.retry ? { retry: true } : {}) });
  return { events, calls, result };
}
const textOf = (events: TalkEvent[]) => { const reader = talkStreamText(); let text = ""; for (const event of events) text = reader.apply(text, event); return text; };
{
  const { events } = await run([{ chunks: ["먼저 ", "볼게요."], result: ok("먼저 볼게요.", [{ name: "probe" }]) }, { chunks: ["다 봤어요."], result: ok("다 봤어요.") }]);
  const kinds = events.map((event) => (event.type === "activity" ? `${event.state}${event.typing ? "+typing" : ""}${event.toolUsed ? "+used" : ""}` : event.type));
  assert.deepEqual(kinds, ["thinking", "thinking+typing", "text", "text", "tool+used", "thinking+used", "thinking+typing+used", "text", "assistant", "done"], `사건 차례 — ${kinds.join(" ")}`);
  const texts = events.filter((event): event is Extract<TalkEvent, { type: "text" }> => event.type === "text");
  assert.deepEqual(texts.map((event) => event.seg), [1, 1, 2], "글 조각마다 걸음 번호(seg)");
  const final = events.find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")!;
  assert.equal(final.text, "먼저 볼게요.\n\n다 봤어요.", "확정 답 = 흘려보낸 글 그대로");
  assert.deepEqual(final.parts, bubbleParts(final.text), "parts = 말풍선 자르는 위치");
  assert.equal(textOf(events), final.text);
  assert.ok(!events.slice(events.findIndex((event) => event.type === "done")).some((event) => event.type === "activity"), "done 뒤에는 activity 가 없다");
}
{
  // 글이 나오다 끊김 — 확정 답 없이 system 사건
  const { events, calls } = await run([{ chunks: ["찾아보는 중인데"], result: fail("unavailable") }]);
  assert.equal(calls, 1, "스위치가 꺼져 있으면 다시 부르지 않는다");
  assert.ok(events.some((event) => event.type === "system" && event.event === "chat_response_interrupted"), "끊기면 chat_response_interrupted");
  assert.ok(!events.some((event) => event.type === "assistant"), "끊긴 답은 확정 답이 아니다");
  assert.ok(!events.some((event) => event.type === "activity" && event.state === "retrying"));
  const quiet = await run([{ chunks: [], result: fail("unavailable") }]);
  assert.ok(!quiet.events.some((event) => event.type === "system"), "글이 하나도 없이 실패하면 끊김이 아니라 실패");
}
{
  // 다시 시도(스위치 켬) — 그 걸음에 나간 글을 거두고, retrying 한 줄 뒤 다시
  const { events, calls, result } = await run([
    { chunks: ["먼저 ", "볼게요."], result: ok("먼저 볼게요.", [{ name: "probe" }]) },
    { chunks: ["반쯤 쓰다가"], result: fail("unavailable") },
    { chunks: ["다 봤어요."], result: ok("다 봤어요.") },
  ], { retry: true });
  assert.equal(calls, 3); assert.equal(result.reason, "end");
  const retrying = events.findIndex((event) => event.type === "activity" && event.state === "retrying");
  assert.ok(retrying > 0, "retrying 사건");
  const line = events[retrying] as Extract<TalkEvent, { type: "activity" }>;
  assert.equal(line.label, TALK_RETRYING); assert.equal(line.toolUsed, true, "도구를 쓴 뒤라 toolUsed 는 켜진 채");
  const retract = events.findIndex((event) => event.type === "retract");
  assert.ok(retract > 0 && retract < retrying && (events[retract] as Extract<TalkEvent, { type: "retract" }>).seg === 2, "다시 시도 전에 그 걸음(seg 2)의 글을 거둔다");
  const final = events.find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")!;
  assert.equal(final.text, "먼저 볼게요.\n\n다 봤어요.", `거둔 글은 확정 답에 없다 — ${JSON.stringify(final.text)}`);
  assert.equal(textOf(events), final.text, "화면이 모은 글도 같다");
  const once = await run([{ chunks: [], result: fail("unavailable") }, { chunks: [], result: fail("unavailable") }, { chunks: ["안 와야 함"], result: ok("x") }], { retry: true });
  assert.equal(once.calls, 2, "걸음마다 한 번만 다시 시도");
  assert.equal(once.result.reason, "failed");
  const bad = await run([{ chunks: [], result: fail("invalid_request") }, { chunks: ["x"], result: ok("x") }], { retry: true });
  assert.equal(bad.calls, 1, "다시 해도 같은 실패(요청 모양 · 인증 · 거절 · 취소)는 다시 부르지 않는다");
}

// ── 화면 · 기록이 같은 규칙으로 읽는다 ──
{
  const reader = talkStreamText();
  let text = "";
  for (const event of [{ type: "text", text: "가", seg: 1 }, { type: "text", text: "\n\n나", seg: 2 }, { type: "retract", seg: 2 }, { type: "text", text: "\n\n다", seg: 2 }] as TalkEvent[]) text = reader.apply(text, event);
  assert.equal(text, "가\n\n다");
  assert.equal(reader.apply(text, { type: "assistant", text: "확정", parts: [] }), "확정", "확정 답이 오면 그것으로 바꾼다");
  const message: TalkMessage = { id: "m-a", role: "assistant", text: "", at: 1 };
  const applied = [{ type: "text", text: "쓰다가", seg: 1 }, { type: "system", event: "chat_response_interrupted" }].reduce((current, event) => talkStreamText.message(current, event as TalkEvent, reader), message);
  assert.equal(applied.cut, true, "끊김 사건이면 [이어서 해 줘]가 붙는 cut");
  const done = talkStreamText.message(message, { type: "assistant", text: "하나\n\n둘", parts: [4] }, talkStreamText());
  assert.deepEqual(done.parts, [4], "확정 답의 parts 를 말에 남긴다");

  const store = new MemoryTalkHistoryStore();
  const recorder = talkTurnRecorder(new TalkHistory(store), "owner", { clientMsgId: "m1", message: "안녕" }, "안녕")!;
  for (const event of [{ type: "text", text: "가", seg: 1 }, { type: "text", text: "\n\n나", seg: 2 }, { type: "retract", seg: 2 }, { type: "text", text: "\n\n다", seg: 2 }] as TalkEvent[]) recorder.see(event);
  await recorder.finish(false);
  assert.equal(store.dump().find((row) => row.clientMsgId === "m1-a")?.text, "가\n\n다", "서버 기록도 거둔 글을 빼고 적는다");
}

// ── 연결 ──
{
  const talk = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
  assert.ok(/talkStreamText/.test(talk) && /talkBubbles\(/.test(talk), "대화 화면은 같은 읽기 함수 · 말풍선 함수를 쓴다");
  const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
  assert.ok(/retry:\s*talkModelRetryEnabled\(\)/.test(route), "/api/talk 가 스위치를 엔진에 넘긴다");
  assert.ok(/chat_response_interrupted/.test(route), "/api/talk 의 예외 길도 끊김 사건을 낸다");
}
  {
    const { TALK_TYPING } = await import("../lib/talk/stream-events");
    assert.equal(TALK_TYPING, "입력하는 중", "thinking + typing:true 는 '입력 중' 활동 줄(앱 안 상태 Typing)");
    const talkSrc = readFileSync(new URL("../app/plan/talk/Talk.tsx", import.meta.url), "utf8");
    // 바꾼 까닭(2026-12-06 사장님 결정 — 진행은 머리줄 한 줄이 아니라 대화 안 '생각하는 중' 덩어리): 도구 씀 표시는 그 덩어리에 단다
    const blockSrc = readFileSync(new URL("../app/plan/talk/TalkThinking.tsx", import.meta.url), "utf8");
    assert.ok(/setToolUsed\(Boolean\(event\.toolUsed\)\)/.test(talkSrc) && /<TalkThinkingBlock[^>]*toolUsed=\{[^}]*toolUsed\}/.test(talkSrc) && /data-tool-used=\{toolUsed/.test(blockSrc), "화면은 도구 씀 상태를 들고 생각하는 중 덩어리에 단다(activity_tool_used_local)");
  }
console.log("talk-stream: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
