import { reusedNote } from "./reply-style";
import type { ToolDefinition, ToolTurnResult, TurnBlock, TurnMessage } from "../llm/tool-turn";
import { maskPii } from "./pii";
import { TALK_MESSAGES, type TalkEndReason, type TalkEvent, type TalkHistoryTurn } from "./protocol";
import { readyTools, TALK_THINKING, type TalkTool, type TalkToolContext } from "./tools";
import { TALK_LIMITS } from "./config";

/*
 * 자율 채팅의 엔진 — 손님 말 하나에 대해 "Claude 에게 (지침 · 도구 · 대화)를 주고 → 도구를 부르면 실행해 결과를 다시 주고 → 말로 끝날 때까지"를 돈다.
 * AI 호출(model)과 도구가 닿는 저장소(context)를 넘겨받으므로 시험은 가짜 AI 대본으로 전부 돈다(실제 AI 0원).
 * 안전장치(scripts/talk-engine.test.ts):
 *   걸음 상한   한 번의 손님 말에 model 을 maxSteps 번까지만 부른다. 닿으면 정직하게 멈춘다고 말하고 끝낸다
 *   도구        표에 없는 도구 · 자리만 있는 도구 · 읽지 못한 입력은 실행하지 않고 오류 결과로 답한다. 거절 · 잘림으로 끝난 걸음의 도구도 실행하지 않는다
 *   차례 끝     보기 칩(ends)을 부르면 결과를 다시 주려고 AI 를 한 번 더 부르지 않는다. 일 시작(start_work)은 시작됐을 때 차례가 끝난다 — 뒤에 덧말 · 설정 질문 걸음이 없다(scripts/talk-flow.test.ts)
 *   활동 한 줄   AI 를 부르기 전에 activity(thinking), 도구를 실행하기 직전에 activity(tool, 그 도구 표 줄의 쉬운 한국어)가 먼저 나간다. done 뒤에는 나가지 않는다
 *   말 먼저     차례가 끝났는데 보인 말이 없으면 도구가 한 일에서 한 줄을 조립해 보인다(AI 를 더 부르지 않는다). 보기 칩은 카드와 겹치지 않고, 같은 보기를 잇달아 내지 않는다
 *   대화 기록   손님 기기에서 온 글만 쓴다(도구 부름 · 생각 블록은 걸음 사이에만 그대로 돌려주고 손님 말을 넘어 남기지 않는다). 개인 식별 정보 모양은 가려 보낸다
 */
export type TalkModel = (request: { system: string; tools: ToolDefinition[]; messages: TurnMessage[]; onText(chunk: string): void }) => Promise<ToolTurnResult>;
/** fallback: AI 가 아무 말도 하지 않고 끝났을 때 대화에 나갈 한 줄(결과 차례 — lib/talk/report.ts). 말했으면 붙이지 않는다 */
export type TalkTurnInput = { message: string; history: TalkHistoryTurn[]; state: string; fallback?: string; /** 이번 말에 붙인 사진 · 파일 블록(lib/talk/attach.ts attachmentBlocks) — 손님 말 앞에 놓인다 */ attachments?: TurnBlock[] };
export type TalkTurnDeps = { model: TalkModel; system: string; tools: readonly TalkTool[]; context: TalkToolContext; maxSteps: number };
export type TalkTurnResult = { reason: TalkEndReason; steps: number; toolCalls: string[] };

/** 지난 대화를 AI 에게 줄 모양으로 — 글만, 길이 제한, 손님 말로 시작, 개인 식별 정보 모양은 가린다 */
export function talkMessages(input: TalkTurnInput): TurnMessage[] {
  const turns = input.history.filter((turn) => (turn.role === "user" || turn.role === "assistant") && typeof turn.text === "string" && turn.text.trim()).slice(-TALK_LIMITS.historyTurns);
  while (turns.length && turns[0].role !== "user") turns.shift();
  const past: TurnMessage[] = turns.map((turn) => ({ role: turn.role, content: maskPii(turn.text.trim().slice(0, TALK_LIMITS.historyText)) }));
  // 사업 상태(서버가 만든 자료)는 손님 말 앞 블록에 — 지침(캐시)에는 넣지 않는다
  // 첨부(그림 · 문서)는 맨 앞, 사업 상태 · 손님 말은 그 뒤 글 블록 — 캐시 꼬리는 글 블록에 걸린다. 첨부만 보낸 말이면 손님 말 블록이 없다
  const said = maskPii(input.message);
  return [...past, { role: "user", content: [...(input.attachments ?? []), { type: "text", text: input.state }, ...(said.trim() ? [{ type: "text", text: said }] : [])] }];
}

export async function runTalkTurn(input: TalkTurnInput, deps: TalkTurnDeps): Promise<TalkTurnResult> {
  const { context } = deps, turn = (context.turn = { say: input.fallback ? [input.fallback] : [], question: "", cards: 0, tail: [] as string[], reused: [] as string[], message: input.message });
  // 카드를 냈는지 센다(보기 칩이 카드와 겹치지 않게) — 도구는 context.emit 으로 낸다
  const send = context.emit;
  const emit = (context.emit = (event) => { if (event.type === "card") turn.cards += 1; send(event); });
  /*
   * 말 먼저 — 차례가 끝났는데 손님에게 보인 말이 없으면(AI 가 도구만 불렀다) 도구가 한 일에서 한 줄을 조립해 보인다. AI 를 한 번 더 부르지 않는다.
   * 보기 칩을 냈으면 그 질문 문장을 덧붙인다(말 없이 칩만 나오지 않게).
   */
  const speakIfSilent = () => {
    if (!spoke) {
      const line = [[...new Set(turn.say.filter(Boolean))].join(" "), turn.question].filter(Boolean).join("\n\n");
      if (line) { spoke = true; said += line; emit({ type: "text", text: line }); }
    }
    // 예전 값을 다시 썼는데 AI 가 밝히지 않았으면 한 줄(lib/talk/reply-style.ts · 명세 01 ② C-13)
    const note = reusedNote(turn.reused ?? [], said);
    if (note) { emit({ type: "text", text: `${spoke ? "\n\n" : ""}${note}` }); spoke = true; said += note; }
    // 늘 붙는 줄 — 멈춤 답의 완료형(도구가 '멈췄다'를 돌려줄 때만 생긴다 · lib/talk/stop.ts). AI 가 말을 했어도 그 뒤 새 문단으로
    const tail = turn.tail.filter(Boolean).join(" ");
    if (tail) { emit({ type: "text", text: `${spoke ? "\n\n" : ""}${tail}` }); spoke = true; said += tail; turn.tail = []; }
  };
  const tools = readyTools(deps.tools, context), definitions = tools.map(({ name, description, input_schema }) => ({ name, description, input_schema }));
  const messages = talkMessages(input), toolCalls: string[] = [];
  let spoke = false, said = "";
  for (let step = 1; step <= deps.maxSteps; step++) {
    // 걸음이 바뀌면 문단도 바뀐다 — 도구를 부르기 전의 말과 그 뒤의 말이 한 줄로 붙지 않게, 이 걸음의 첫 글 앞에 빈 줄 하나
    let gap = spoke;
    emit({ type: "activity", state: "thinking", label: TALK_THINKING });
    const answer = await deps.model({ system: deps.system, tools: definitions, messages, onText: (chunk) => {
      if (!chunk) return;
      const text = gap ? `\n\n${chunk.replace(/^\s+/, "")}` : chunk;
      if (gap && !chunk.trim()) return;
      gap = false; spoke = true; said += text; emit({ type: "text", text });
    } });
    if (!answer.ok) {
      // 거절 · 잘림 · 호출 실패 — 그 걸음의 도구는 실행하지 않는다
      emit({ type: "error", code: answer.failure ?? "failed", message: TALK_MESSAGES.failed });
      emit({ type: "done", reason: "failed", steps: step });
      return { reason: "failed", steps: step, toolCalls };
    }
    if (!answer.calls.length) { speakIfSilent(); emit({ type: "done", reason: "end", steps: step }); return { reason: "end", steps: step, toolCalls }; }
    messages.push({ role: "assistant", content: answer.content });
    const results: TurnBlock[] = [];
    let ended = false;
    for (const call of answer.calls) {
      const tool = tools.find((item) => item.name === call.name);
      const reply = (content: unknown, isError = false) => results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify(content), ...(isError ? { is_error: true } : {}) });
      if (call.invalid !== undefined) { reply({ INVALID_JSON: call.invalid.slice(0, 2000) }, true); continue; }
      if (!tool?.run) { reply({ error: deps.tools.some((item) => item.name === call.name) ? "this tool is not available yet (준비 중)" : "unknown tool" }, true); continue; }
      toolCalls.push(call.name);
      // 지금 하는 일 한 줄 — 도구 표의 쉬운 한국어(AI 가 지은 말도, 도구 영문 이름도 아니다)
      emit({ type: "activity", state: "tool", label: tool.activity });
      // 차례 끝 — 보기 칩은 늘, 일 시작은 시작했을 때만(도구가 결과를 보고 정한다). 끝난 뒤에는 덧말 걸음이 없다(같은 말 두 번 · 끼어드는 질문 없음)
      try { const out = await tool.run(context, call.input, call.id); reply(out); if (typeof tool.ends === "function" ? tool.ends(out) : tool.ends) ended = true; }
      catch { reply({ error: "the tool failed - say you could not do it right now" }, true); }
    }
    if (ended) { speakIfSilent(); emit({ type: "done", reason: "asked", steps: step }); return { reason: "asked", steps: step, toolCalls }; }
    messages.push({ role: "user", content: results });
  }
  // 걸음 상한 — 더 부르지 않고 정직하게 멈춘다
  speakIfSilent();
  emit({ type: "text", text: `${spoke ? "\n\n" : ""}${TALK_MESSAGES.steps}` });
  emit({ type: "done", reason: "steps", steps: deps.maxSteps });
  return { reason: "steps", steps: deps.maxSteps, toolCalls };
}
