import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent, TalkMessage } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 할 말이 없는 차례는 화면에도 기록에도 아무것도 남기지 않는다.
 * 2026-12-07 운영: 같은 부탁을 두 번 보내 둘째가 줄에 섰다가 숨은 차례로 다시 보내졌을 때, 대화에 '2초 동안 생각함' 아래 "(답장 없음)" 말풍선이 그대로 보였다.
 *   우리 코드에 없는 글자 — '아무 말도 쓰지 말라'는 지시를 AI 가 글자로 옮겼다. 바로 다음에 진짜 결과(가격 답)는 정상으로 나왔다.
 * 칸(실제 AI 0 · 작업 서버 0 — 가짜 AI 대본으로 엔진을 실제로 돌린다):
 *   ① 판별 한 곳 — 자리표시 글(괄호 · 영문 · 빈 괄호 · 공백 · 점뿐)은 '말 없음', 문장 속에 그 글자가 든 정상 답 · 짧은 정상 답은 아니다
 *   ② 엔진 — AI 가 자리표시만 쓰고 끝낸 차례는 확정 답이 빈 글(화면 · 기록이 같은 함수로 모은다)
 *   ③ 엔진 — 정상 답 속의 "(답장 없음)" 은 그대로
 *   ④ 구조 — 같은 말(quiet) · 말없이 줄만 세운 차례: 도구 결과가 silent, 그 걸음의 AI 글은 거둔다(AI 가 도구 앞에 말했어도)
 *   ⑤ 구조 — 도구 결과 · 상태 줄이 AI 에게 '쓰지 말라'고 부탁하지 않는다(그 말을 글자로 옮긴다)
 *   ⑥ 기록 — 할 말 없는 차례는 빈 글 · 생각 덩어리 없이 적고, 기기 기록으로 올리지 않는다
 *   ⑦ 화면 — 할 말 없는 답(예전에 적힌 "(답장 없음)" 포함)은 말풍선도 'N초 동안 생각함' 줄도 그리지 않는다. 흐르는 중인 답은 그린다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
type Call = { name: string; input: Record<string, unknown> };
const step = (calls: Call[], text = "") => ({ ok: true as const, text, calls: calls.map((call, i) => ({ id: `call-${i}`, ...call })), content: [...(text ? [{ type: "text", text }] : []), ...calls.map((call, i) => ({ type: "tool_use", id: `call-${i}`, ...call }))] });
const PLACEHOLDERS = ["(답장 없음)", "(답장없음)", "[응답 없음]", "（답변 없음）", "(no reply)", "(No response)", "*(no reply)*", "()", "[]", "  ", "", "...", "…", "(없음)", "(empty)", "답장 없음.", "\n\n(답장 없음)\n"];
const NORMAL = ["메일함에서 '(답장 없음)' 표시가 붙은 메일은 3통이에요.", "없음", "네", "없어요.", "(참고) 가격은 12,000원이에요.", "no reply 라고 쓰인 메일이 있어요."];

async function main() {
  const { isNoReply, isSilentAnswer } = await import("../lib/talk/no-reply").catch(() => ({} as Record<string, undefined>)) as { isNoReply?: (text: string) => boolean; isSilentAnswer?: (message: Partial<TalkMessage>) => boolean };
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { talkStreamText } = await import("../lib/talk/stream-events");

  /** 엔진 한 차례 — 화면 · 기록과 같은 함수(talkStreamText)로 모은 마지막 글 */
  const turn = async (script: Array<{ text?: string; calls?: Call[] }>, over: { work?: unknown; history?: Array<{ role: string; text: string }> } = {}) => {
    const events: TalkEvent[] = [];
    let calls = 0;
    const context = { ownerHash: "owner", planId: null, said: ["교보문고에서 책 가격 알려 줘"], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: Boolean(over.work), now: () => new Date("2026-12-07T01:00:00Z"), emit: (event: TalkEvent) => events.push(event),
      history: over.history ?? [], ...(over.work ? { work: over.work } : {}) } as unknown as TalkToolContext;
    const model = async (input: { onText?: (chunk: string) => void }) => { const now = script[calls++] ?? {}; if (now.text) input.onText?.(now.text); return step(now.calls ?? [], now.text ?? ""); };
    await runTalkTurn({ message: "교보문고에서 책 가격 알려 줘", history: (over.history ?? []) as never, state: "" }, { model: model as never, system: "", tools: TALK_TOOLS, context, maxSteps: 4 });
    const reader = talkStreamText();
    let text = "";
    for (const event of events) text = reader.apply(text, event);
    return { text, events };
  };

  await rule("① 판별 한 곳(lib/talk/no-reply.ts isNoReply) — 자리표시 글만 '말 없음', 정상 답은 아니다", () => {
    assert.equal(typeof isNoReply, "function", "판별 함수 isNoReply 가 있다");
    for (const text of PLACEHOLDERS) assert.equal(isNoReply!(text), true, `자리표시: ${JSON.stringify(text)}`);
    for (const text of NORMAL) assert.equal(isNoReply!(text), false, `정상 답: ${JSON.stringify(text)}`);
  });

  await rule("② AI 가 자리표시만 쓰고 끝낸 차례 — 확정 답이 빈 글(화면 · 기록에 '(답장 없음)'이 남지 않는다)", async () => {
    for (const said of ["(답장 없음)", "(no reply)", "  "]) {
      const t = await turn([{ text: said }]);
      assert.equal(t.text.trim(), "", `남은 글: ${JSON.stringify(t.text)}`);
      const last = t.events.filter((event) => event.type === "assistant").at(-1) as { text: string } | undefined;
      assert.equal(last?.text ?? "", "", "확정 답(assistant)이 빈 글");
    }
  });

  await rule("③ 정상 답 속의 그 글자는 그대로", async () => {
    const said = "메일함에서 '(답장 없음)' 표시가 붙은 메일은 3통이에요.";
    const t = await turn([{ text: said }]);
    assert.equal(t.text.trim(), said);
  });

  const ASK = "교보문고에서 책 가격 알려 줘";
  const workCall: Call = { name: "start_work", input: { goal: ASK, plan: `${ASK} 할게요.`, title: "책 가격 찾기", emoji: "🔎" } };
  const busyWork = () => ({ start: async () => ({ ok: false as const, message: "busy" }), pending: async () => null, answer: async () => true, active: async () => ({ runId: "run-a", state: "running" as const }), reap: async () => false });

  await rule("④ 같은 말(quiet) — AI 가 도구 앞에 말했어도 그 차례는 아무것도 남기지 않는다(도구 결과 silent)", async () => {
    const t = await turn([{ text: "(답장 없음)", calls: [workCall] }, { text: "다시 말하면 안 된다" }], { work: busyWork(), history: [{ role: "user", text: ASK }, { role: "assistant", text: "(서버에서 하고 있는 일: 책 가격 찾기)" }] });
    assert.equal(t.text.trim(), "", `남은 글: ${JSON.stringify(t.text)}`);
    const t2 = await turn([{ text: "지금 찾고 있어요.", calls: [workCall] }], { work: busyWork(), history: [{ role: "user", text: ASK }, { role: "assistant", text: "(서버에서 하고 있는 일: 책 가격 찾기)" }] });
    assert.equal(t2.text.trim(), "", `같은 말에는 답이 없다(#709): ${JSON.stringify(t2.text)}`);
  });

  await rule("④-2 한 차례에 일을 시작하고 둘째를 말없이 줄 세운 걸음 — 시작한 일의 말은 남긴다(silent 는 그 걸음 도구가 모두 조용할 때만)", async () => {
    let started = 0;
    const work = { start: async () => ({ ok: true as const, runId: `run-${++started}` }), pending: async () => null, answer: async () => true, active: async () => null, reap: async () => false };
    const second: Call = { name: "start_work", input: { goal: "알라딘에서도 찾아 줘", plan: "알라딘도 볼게요.", title: "알라딘 가격", emoji: "🔎" } };
    const t = await turn([{ text: "두 곳에서 찾아볼게요.", calls: [workCall, second] }], { work });
    assert.ok(t.text.includes("두 곳에서 찾아볼게요."), `시작한 일의 말: ${JSON.stringify(t.text)}`);
  });

  await rule("⑤ 도구 결과 · 상태 줄이 AI 에게 '쓰지 말라'고 부탁하지 않는다(그 말을 글자로 옮긴다) — 조용한 차례는 코드가 닫는다", async () => {
    const { runningWorkState } = await import("../lib/talk/stop");
    const quietOut = await (async () => {
      const outs: unknown[] = [];
      const tool = TALK_TOOLS.find((item) => item.name === "start_work")!;
      const context = { ownerHash: "owner", planId: null, said: [ASK], store: {}, remoteAvailable: true, now: () => new Date(), emit: () => undefined, history: [{ role: "user", text: ASK }, { role: "assistant", text: "(서버에서 하고 있는 일: 책 가격 찾기)" }], work: busyWork(), turn: { say: [], question: "", cards: 0, tail: [], reused: [], message: ASK } } as unknown as TalkToolContext;
      outs.push(await tool.run!(context, workCall.input, "call-0"));
      return outs[0] as { status?: string; silent?: boolean; note?: string };
    })();
    assert.equal(quietOut.silent, true, `같은 말 결과는 silent: ${JSON.stringify(quietOut)}`);
    const asks = /\b(say|write|output|reply with) nothing\b|아무 말도 (쓰지|하지)/i;
    assert.doesNotMatch(quietOut.note ?? "", asks, "quiet 결과의 note");
    assert.doesNotMatch(runningWorkState(true), asks, "도는 일 상태 줄");
    assert.doesNotMatch(read("lib/talk/tools.ts").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""), asks, "lib/talk/tools.ts 의 도구 결과");
  });

  await rule("⑥ 기록 — 할 말 없는 차례는 빈 글 · 생각 덩어리 없이 적고, 기기 기록으로 올리지 않는다", async () => {
    const { talkTurnRecorder, MemoryTalkHistoryStore, messageToRow, TalkHistory } = await import("../lib/talk/history") as unknown as Record<string, any>;
    const store = new MemoryTalkHistoryStore();
    const history = new TalkHistory(store);
    for (const [i, events] of [[], [{ type: "text", text: "(답장 없음)", seg: 1 }, { type: "assistant", text: "(답장 없음)", parts: [] }, { type: "done", reason: "end", steps: 1 }]].entries()) {
      const id = `msg-${i}`;
      const recorder = talkTurnRecorder(history, "owner", { clientMsgId: id, message: ASK }, ASK);
      for (const event of events) recorder.see(event);
      await recorder.finish(false);
      const listed = await store.list("owner", "new", 0);
      const answer = listed.rows.find((row: { clientMsgId: string }) => row.clientMsgId === `${id}-a`);
      assert.ok(answer, "답 줄");
      assert.equal(answer.text, "", `글: ${JSON.stringify(answer.text)}`);
      assert.equal(answer.meta?.thinking, undefined, "생각 덩어리를 적지 않는다");
    }
    assert.equal(messageToRow({ id: "x-a", role: "assistant", text: "(답장 없음)", at: 1, thinking: { startedAt: 0, endedAt: 2000, lines: [] } }), null, "기기 기록으로 올리지 않는다");
    assert.notEqual(messageToRow({ id: "y-a", role: "assistant", text: "가격은 12,000원이에요.", at: 1 }), null, "정상 답은 올린다");
  });

  await rule("⑦ 화면 — 할 말 없는 답은 말풍선도 'N초 동안 생각함' 줄도 그리지 않는다(예전 기록 포함) · 흐르는 중인 답은 그린다", async () => {
    assert.equal(typeof isSilentAnswer, "function", "isSilentAnswer 가 있다");
    const { thinkingPlan } = await import("../lib/talk/thinking");
    const thinking = { startedAt: 0, endedAt: 2000, lines: [{ text: "부탁 읽는 중", at: 0 }] };
    const messages: TalkMessage[] = [{ id: "m1", role: "user", text: ASK, at: 0 }, { id: "m1-a", role: "assistant", text: "(답장 없음)", at: 1, thinking }, { id: "m2", role: "user", text: ASK, at: 2 }, { id: "m2-a", role: "assistant", text: "", at: 3, thinking }, { id: "m3-a", role: "assistant", text: "가격은 12,000원이에요.", at: 4, thinking }];
    const plan = thinkingPlan(messages, { now: 5000 });
    assert.equal(plan.top.has("m1-a"), false, "'(답장 없음)' 답의 생각 줄");
    assert.equal(plan.top.has("m2-a"), false, "빈 답의 생각 줄");
    assert.equal(plan.top.has("m3-a"), true, "정상 답의 생각 줄은 그대로");
    assert.equal(thinkingPlan(messages, { now: 5000, streaming: "m2-a" }).top.has("m2-a"), true, "흐르는 중에는 덩어리가 보인다");
    assert.equal(isSilentAnswer!({ role: "assistant", text: "", failed: true }), false, "실패 답은 그 한 줄을 보인다");
    const screen = read("app/plan/talk/Talk.tsx");
    assert.match(screen, /isSilentAnswer\(/, "대화 화면이 같은 판별로 할 말 없는 답을 그리지 않는다");
    assert.match(screen, /message\.id !== reply\.id \|\| !isSilentAnswer\(message\)/, "차례가 끝나면 할 말 없는 답을 화면 기록에서 뺀다(공백만이 아니라 판별 함수로)");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-no-empty-reply: all rules passed");
}
void main();
