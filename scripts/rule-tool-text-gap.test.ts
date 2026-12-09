import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 도구 앞 말과 뒤 말은 붙지 않는다 — 2026-12-09 손님 대화 점검 10 · 12 · 13 · 17 · 19 · 20: "찾아볼게요.강남역 근처 …"(띄어쓰기도 없이 붙음).
 * 서버 웹 검색은 한 AI 걸음 안에서 돌아서, 걸음이 바뀔 때 넣던 문단 나눔이 없었다. 규칙은 하나: 어떤 도구든 앞에 나온 말 뒤에 나온 말은 TOOL_TEXT_GAP(빈 줄) 다음에 온다.
 *   1) 같은 걸음 안 서버 도구(웹 검색) 한 번 · 여러 번 — 문장 끝(. ! ? 요 다) 바로 뒤에 글자가 붙지 않는다
 *   2) 걸음이 바뀌는 우리 도구 — 예전처럼 빈 줄
 *   3) 거르는 차례(결과 차례 — guard) 에서도 같다
 *   4) 도구 앞에 말이 없으면 앞에 빈 줄을 만들지 않는다 · 도구가 없는 답은 한 글자도 바뀌지 않는다
 * 가짜 AI 대본만(실제 AI 0원)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 문장이 끝났는데 바로 글자가 붙은 곳 — "요.강" · "다.인" · "요!다" */
const GLUE = /[.!?][가-힣A-Za-z0-9]/;
const done = (calls: ToolTurnResult["calls"] = []): ToolTurnResult => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
type Piece = { text: string } | { server: string };

async function main() {
  const { runTalkTurn, TOOL_TEXT_GAP } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const SERVER = [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }];

  /** 걸음마다 조각 대본(글 · 서버 도구 시작) — 마지막 조각 뒤 calls 가 있으면 우리 도구를 부른다 */
  async function say(steps: Array<{ pieces: Piece[]; calls?: ToolTurnResult["calls"] }>, guard?: (text: string) => string) {
    const events: TalkEvent[] = [];
    const context = { ownerHash: "rule-gap", planId: null, said: ["q"], store: { async loadPlan() { return null; }, async save() { throw new Error("no"); } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-09T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
    let at = 0;
    const model: TalkModel = async (request) => {
      const step = steps[at++];
      for (const piece of step.pieces) if ("text" in piece) request.onText(piece.text); else request.onServerTool?.(piece.server);
      return done(step.calls);
    };
    await runTalkTurn({ message: "q", history: [], state: "[상태]", ...(guard ? { guard } : {}) }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 4, serverTools: SERVER });
    return [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
  }

  await rule("1) 같은 걸음 안 서버 도구 앞뒤 말은 빈 줄로 나뉜다(한 번 · 여러 번)", async () => {
    const one = await say([{ pieces: [{ text: "강남역 근처 비상주 사무실 가격을 찾아볼게요." }, { server: "web_search" }, { text: "강남역 근처는 월 2만 9천 원부터 있어요." }] }]);
    assert.doesNotMatch(one, GLUE, one);
    assert.equal(one, `강남역 근처 비상주 사무실 가격을 찾아볼게요.${TOOL_TEXT_GAP}강남역 근처는 월 2만 9천 원부터 있어요.`);
    const many = await say([{ pieces: [{ text: "먼저 찾아볼게요." }, { server: "web_search" }, { server: "web_search" }, { text: "한 곳 더 볼게요." }, { server: "web_search" }, { text: "정리했어요." }] }]);
    assert.doesNotMatch(many, GLUE, many);
    assert.equal(many.split(TOOL_TEXT_GAP).length, 3);
  });

  await rule("2) 걸음이 바뀌는 우리 도구 앞뒤 말도 빈 줄", async () => {
    const text = await say([{ pieces: [{ text: "목록을 볼게요." }], calls: [{ id: "c1", name: "list_tasks", input: {} }] }, { pieces: [{ text: "할 수 있는 일이 있어요." }] }]);
    assert.doesNotMatch(text, GLUE, text);
    assert.ok(text.includes(`목록을 볼게요.${TOOL_TEXT_GAP}할 수 있는 일이 있어요.`), text);
  });

  await rule("3) 거르는 차례(결과 차례)에서도 같다", async () => {
    const text = await say([{ pieces: [{ text: "확인해 볼게요." }, { server: "web_search" }, { text: "결과는 이래요." }] }], (held) => held);
    assert.doesNotMatch(text, GLUE, text);
  });

  await rule("4) 도구 앞 말이 없으면 앞에 빈 줄이 없고 · 도구 없는 답은 그대로", async () => {
    const first = await say([{ pieces: [{ server: "web_search" }, { text: "찾았어요." }] }]);
    assert.equal(first, "찾았어요.");
    const plain = await say([{ pieces: [{ text: "안녕하세요. " }, { text: "무엇을 도와드릴까요?" }] }]);
    assert.equal(plain, "안녕하세요. 무엇을 도와드릴까요?");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; }
  else console.log("\nall tool-text-gap rules passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
