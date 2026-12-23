import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult, TurnBlock, TurnMessage } from "../lib/llm/tool-turn";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 저장 알림 한 줄은 답이 아니다 — 2026-12-22 실제 AI 확인(시작 말투 점검의 비교 묶음 = 지금 운영과 같은 지침, 모델 claude-sonnet-5-5).
 *   저장된 반찬가게 손님 "모아 둔 돈이 2천만 원뿐인데 이걸로 가게를 열어도 될까요" → 답 "적어 뒀어요." 한 줄 + 칩만(도구 save_facts · 걸음 2 / 상한 3 — 상한 탓 아님).
 *   손님은 물었는데 화면에는 저장했다는 말뿐이었다.
 * 까닭: 엔진의 '답 없는 차례'(lib/talk/engine.ts unseen · scripts/rule-no-silent-answer.test.ts)가 검색 · 조회가 없는 차례에서는 도구가 쓴 한 줄(turn.say)을
 *   종류를 가리지 않고 '보인 것 있음'으로 쳤다. 저장 도구의 줄("적어 뒀어요." · "그 부분은 제가 정해 둘게요." · 첫 사업의 "말씀하신 내용은 적어 뒀어요. …")은
 *   도구가 한 일을 알리기만 하는 줄이지 손님 말에 대한 답이 아닌데도, AI 글이 한 글자도 없이 차례가 닫혔다.
 *   (2026-12-19 #951 은 같은 일을 검색한 차례에서만 막았고, 검색이 없는 차례는 '예전 그대로'로 잠가 두었다 — 그 칸을 이 규칙으로 바꾼다.)
 * 규칙(모든 손님 차례 — 엔진 한 곳 · 알림 표시는 도구 한 곳 lib/talk/notice-line.ts):
 *   ① AI 가 쓴 글 · 카드 · 보기 · 코드가 쓴 물음 · 코드가 쓸 답 · 코드가 쓴 답 줄이 하나도 없고 도구의 알림 줄만 있는 차례는 답한 차례가 아니다 —
 *      닫기 전에 AI 를 한 번 더 불러 손님 말에 답하게 한다. 도구 부름 없이 끝난 걸음이든 ② 다음 말 제안만 부른 걸음이든 같다.
 *   ③ AI 글이 있으면 다시 부르지 않는다(같은 답 두 번 없음) · 답 글이 있으면 알림 줄은 앞에 붙지 않는다(화면에 '적어 뒀어요.'가 두 번 나오지 않는다).
 *   ④ 정해진 횟수만 — 보통 걸음으로 한 번, 그래도 글이 없으면 글만 쓰게 한 번(이미 있는 사다리 · 걸음 상한 안에서). 끝내 글이 없으면 예전처럼 알림 줄을 보인다(실패 줄 아님 — 빈 화면보다 낫다).
 *   ⑤ 코드가 쓴 물음(보기 칩의 질문 · turn.question)이 있는 차례는 예전 그대로 '보인 것 있음'이다 — 다시 부르지 않는다.
 *   ⑥ 알림이 아닌 도구 줄(코드가 쓴 답 줄 — '… 아직 준비하고 있어요.' 등)은 예전 그대로 답이다 — 다시 부르지 않는다(같은 말 두 번 없음).
 *   손님 말이 물음인지 낱말로 가리지 않는다(물음표 · '까요' 찾기 없음). 사실만 알려 준 말에도 한 번 더 부르는 값(호출 1번)은 받아들인다.
 * 도구 부름 없이 끝난 걸음은 결과를 실을 도구 부름이 없다 — 받은 응답은 돌려보내지 않고(빈 응답 · 생각 블록으로 끝나는 응답을 돌려보내면 요청이 거절된다) 바로 앞 손님 자리(도구 결과) 끝에 '답을 쓰라'(표 noAnswerNote) 한 줄을 붙인다.
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

type Call = ToolTurnResult["calls"][number];
type Step = { text?: string; calls?: Array<Omit<Call, "id"> & { id?: string }>; /** 서버 도구(웹 검색)가 서버 쪽 상한에 닿아 멈춘 걸음 — 엔진이 받은 블록을 AI 자리로 돌려보내고 이어 간다 */ pause?: boolean };
let ids = 0;
const GOOD = ["보증금은 아직 못 정했어요", "작게 시작하는 방법 알려줘", "손익분기 계산해 줘"];
const next = (says: unknown = GOOD) => ({ name: "suggest_next", input: { says } });
const SAVED = "집 근처에서 반찬가게를 준비하고 있어요";
const SAID = "모아 둔 돈이 2천만 원뿐인데 이걸로 가게를 열어도 될까요";
const ANSWER = "2천만 원으로 열 수 있는지는 보증금과 설비에 먼저 드는 돈, 그리고 연 뒤 몇 달을 버틸 수 있는지로 갈려요.";
const SAVE = { name: "save_facts", input: { facts: [{ key: "budget", value: "2천만 원", quote: "모아 둔 돈이 2천만 원" }] } };
const NOTICE = "적어 뒀어요.";
const count = (text: string, part: string) => text.split(part).length - 1;

/** AI 에게 보낸 메시지 모양이 받아들여지는 모양인가 — 손님 · AI 가 번갈아, AI 자리는 비지 않고 빈 글 · 생각 블록으로 끝나지 않고, 도구 부름과 결과가 짝이 맞고, 손님 자리에서 도구 결과가 글보다 앞 */
function assertSendable(messages: TurnMessage[], label: string) {
  assert.equal(messages[0]?.role, "user", `${label}: 손님 자리로 시작`);
  messages.forEach((message, index) => {
    if (index) assert.notEqual(message.role, messages[index - 1].role, `${label}: ${index}번째 — 같은 자리가 잇달아 오지 않는다`);
    if (message.role === "assistant") {
      assert.ok(Array.isArray(message.content) ? message.content.length > 0 : message.content.trim().length > 0, `${label}: ${index}번째 AI 자리가 비지 않는다`);
      if (!Array.isArray(message.content)) return;
      for (const block of message.content) if (block.type === "text") assert.ok(String(block.text ?? "").trim(), `${label}: ${index}번째 AI 자리에 빈 글 블록이 없다`);
      assert.notEqual(message.content.at(-1)?.type, "thinking", `${label}: ${index}번째 AI 자리가 생각 블록으로 끝나지 않는다`);
      const uses = message.content.filter((block) => block.type === "tool_use").map((block) => String(block.id));
      const after = messages[index + 1];
      const results = after && Array.isArray(after.content) ? after.content.filter((block) => block.type === "tool_result").map((block) => String(block.tool_use_id)) : [];
      assert.deepEqual([...results].sort(), [...uses].sort(), `${label}: ${index}번째 도구 부름마다 다음 손님 자리에 결과가 하나씩`);
      return;
    }
    if (!Array.isArray(message.content)) return;
    const kinds = message.content.map((block) => block.type);
    const lastResult = kinds.lastIndexOf("tool_result"), firstText = kinds.indexOf("text");
    if (lastResult >= 0 && firstText >= 0) assert.ok(lastResult < firstText, `${label}: ${index}번째 손님 자리에서 도구 결과가 글보다 앞`);
    if (lastResult >= 0) assert.equal(messages[index - 1]?.role, "assistant", `${label}: ${index}번째 도구 결과 앞은 AI 자리`);
  });
}

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory"; process.env.INTAKE_ESTIMATE = "1"; process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { NO_ANSWER_NOTE } = await import("../lib/talk/next-say");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { startBusiness } = await import("../lib/talk/business");
  const { planOptionalTools } = await import("../lib/talk/plan-optional");
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { talkStreamText } = await import("../lib/talk/stream-events");
  const { TALK_MESSAGES } = await import("../lib/talk/protocol");
  const store = {
    async loadPlan(owner: string, planId: string) { return (await loadPlanState(owner)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(owner: string, command: never) { const { plan, snapshot } = await saveIntakeCommand(owner, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  } as never;

  // 시험용 도구 둘 — 코드가 쓴 물음(보기 칩 없이 turn.question 만) · 알림이 아닌 도구 줄(코드가 쓴 답 줄: 운영 '… 아직 준비하고 있어요.' 같은 줄)
  const ASKED = "어느 동네에서 열까요?", PREPARING = "세무사 신청: 아직 준비하고 있어요.";
  const fakes: TalkTool[] = [
    { name: "ask_code", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { if (context.turn) context.turn.question = ASKED; return { asked: true }; } },
    { name: "answer_line", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { context.turn?.say.push(PREPARING); return { status: "being_prepared" }; } },
  ];

  let owners = 0;
  const everyRequest: Array<{ label: string; messages: TurnMessage[] }> = [];
  /** 한 차례 — 실제 도구 표(save_facts · offer_choices …) + 가짜 AI. saved: 먼저 저장해 둔 사업(없으면 사업 없는 계정) */
  async function turn(label: string, steps: Step[], options: { saved?: string | null; message?: string; maxSteps?: number } = {}) {
    const ownerHash = `rule-save-notice-${++owners}`, message = options.message ?? SAID;
    let planId: string | null = null;
    const saved = options.saved === undefined ? SAVED : options.saved;
    if (saved) { const started = await startBusiness(store, ownerHash, saved); planId = started.ok ? started.business.planId : null; assert.ok(planId, "사업을 먼저 저장"); }
    const events: TalkEvent[] = [], logs: string[] = [], asked: boolean[] = [], requests: TurnMessage[][] = [];
    let calls = 0;
    const tools = [...planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: false, hadBusiness: Boolean(planId) } as never), ...fakes];
    const model: TalkModel = async (request) => {
      requests.push(JSON.parse(JSON.stringify(request.messages)) as TurnMessage[]);
      everyRequest.push({ label: `${label} #${requests.length}`, messages: requests.at(-1)! });
      asked.push(request.textOnly === true);
      const given = steps[calls++] ?? {};
      // 글만 쓰게 부른 걸음은 도구를 부를 수 없다(운영 tool_choice none)
      const step: Step = request.textOnly === true ? { text: given.text } : given;
      if (step.text) request.onText(step.text);
      const made = (step.calls ?? []).map((call) => ({ id: call.id ?? `toolu_${++ids}`, ...call }));
      if (step.pause) return { ok: true, content: [{ type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "반찬가게 창업 비용" } } as unknown as TurnBlock, { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [] } as unknown as TurnBlock], text: "", calls: [], stopReason: "pause_turn", usage: null };
      const content: TurnBlock[] = [...(step.text ? [{ type: "text", text: step.text } as TurnBlock] : []), ...made.map((call) => ({ type: "tool_use", id: call.id, name: call.name, input: call.input }) as unknown as TurnBlock)];
      return { ok: true, content, text: step.text ?? "", calls: made, stopReason: made.length ? "tool_use" : "end_turn", usage: null };
    };
    const context = { ownerHash, planId, said: [message], history: [], store, remoteAvailable: false, now: () => new Date("2026-12-22T03:00:00Z"), emit: (event: TalkEvent) => { events.push(event); } } as unknown as TalkToolContext;
    const original = console.log;
    console.log = (...args: unknown[]) => { if (args[0] === "[talk]" && typeof args[1] === "string") { try { const row = JSON.parse(args[1]); if (row.event === "no_answer") logs.push(String(row.then)); } catch { /* 다른 줄 */ } return; } if (typeof args[0] === "string" && args[0].startsWith("[")) return; original(...args); };
    let out: Awaited<ReturnType<typeof runTalkTurn>>;
    try { out = await runTalkTurn({ message, history: [], state: "[지금 사업 상태 — 서버가 붙인 자료]" }, { nextSay: true, model, system: "s", tools, context, maxSteps: options.maxSteps ?? 6 }); } finally { console.log = original; }
    const reader = talkStreamText();
    let streamed = "";
    for (const event of events) streamed = reader.apply(streamed, event);
    const final = events.find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
    const errors = events.filter((event): event is Extract<TalkEvent, { type: "error" }> => event.type === "error").map((event) => event.message);
    const chips = events.flatMap((event) => (event.type === "next" ? [event.says] : []));
    return { calls, logs, asked, requests, streamed, final, errors, chips, out, choices: events.filter((event) => event.type === "choices").length, cards: events.filter((event) => event.type === "card").length };
  }
  const noteIn = (message: TurnMessage | undefined) => Array.isArray(message?.content) ? message.content.filter((block) => (block.type === "text" && block.text === NO_ANSWER_NOTE) || (block.type === "tool_result" && String(block.content).includes(NO_ANSWER_NOTE))).length : 0;

  await rule("① 저장 도구만 부르고 글 없이 끝냄 — 저장 알림 한 줄로 닫지 않고 한 번 더 불러 손님 물음의 답이 보인다(받은 빈 응답은 돌려보내지 않고 도구 결과 뒤에 '답을 쓰라')", async () => {
    const got = await turn("①", [{ calls: [SAVE] }, {}, { text: ANSWER, calls: [next()] }]);
    assert.equal(got.calls, 3, "AI 를 한 번 더 부른다");
    assert.equal(got.final, ANSWER, "확정 답은 손님 물음의 답"); assert.equal(got.streamed, ANSWER, "화면 글도 답 글만");
    assert.deepEqual(got.errors, [], "실패 줄 없음"); assert.deepEqual(got.logs, ["ask_again"], "서버 기록 줄 no_answer ask_again 한 번");
    assert.deepEqual(got.chips, [GOOD], "다음 말은 답 글을 쓴 걸음의 값"); assert.equal(got.out.reason, "end");
    const second = got.requests[1], third = got.requests[2];
    assert.equal(third.length, second.length, "빈 응답은 AI 자리로 돌려보내지 않는다");
    const last = third.at(-1)!;
    assert.equal(last.role, "user");
    assert.ok(Array.isArray(last.content) && last.content.some((block) => block.type === "tool_result"), "저장 도구 결과가 그대로 있다");
    assert.equal(noteIn(last), 1, "그 손님 자리 끝에 '답을 쓰라'(표 noAnswerNote) 한 줄");
    assert.equal(noteIn(second.at(-1)), 0, "처음 부를 때는 그 줄이 없다");
    // 멈췄다 이어 가던 걸음(마지막이 AI 자리) 뒤 빈 응답 — '답을 쓰라'는 새 손님 자리로(AI 자리가 잇달아 오지 않는다)
    const paused = await turn("① 멈췄다 이어 간 뒤", [{ calls: [SAVE] }, { pause: true }, {}, { text: ANSWER, calls: [next()] }]);
    assert.equal(paused.calls, 4); assert.equal(paused.final, ANSWER); assert.deepEqual(paused.errors, []); assert.deepEqual(paused.logs, ["ask_again"]);
    const asked = paused.requests[3];
    assert.equal(asked.at(-2)?.role, "assistant", "멈춘 걸음의 블록은 AI 자리로"); assert.equal(asked.at(-1)?.role, "user"); assert.equal(noteIn(asked.at(-1)), 1, "새 손님 자리에 '답을 쓰라' 한 줄");
  });

  await rule("② 저장 도구 뒤 다음 말 제안만 — 2026-12-22 실제 AI 답 그대로('적어 뒀어요.' + 칩만): 닫지 않고 한 번 더 불러 답이 보인다", async () => {
    const got = await turn("②", [{ calls: [SAVE] }, { calls: [next()] }, { text: ANSWER, calls: [next()] }]);
    assert.equal(got.calls, 3, "AI 를 한 번 더 부른다"); assert.equal(got.final, ANSWER); assert.equal(got.streamed, ANSWER);
    assert.deepEqual(got.errors, []); assert.deepEqual(got.logs, ["ask_again"]); assert.deepEqual(got.chips, [GOOD]);
    assert.equal(noteIn(got.requests[2].at(-1)), 1, "제안 도구 결과에 '답을 쓰라'");
    // 저장과 제안을 한 걸음에 부르고 다음 걸음이 빈 응답 — 같은 길
    const together = await turn("② 한 걸음", [{ calls: [SAVE, next()] }, {}, { text: ANSWER }]);
    assert.equal(together.calls, 3); assert.equal(together.final, ANSWER); assert.equal(together.streamed, ANSWER); assert.deepEqual(together.errors, []);
    // 자리표시만 쓴 걸음도 글 없음 — 자리표시는 화면에 남지 않는다
    const placeholder = await turn("② 자리표시", [{ calls: [SAVE] }, { text: "(답장 없음)" }, { text: ANSWER }]);
    assert.equal(placeholder.calls, 3); assert.equal(placeholder.streamed, ANSWER, "자리표시가 남지 않는다"); assert.deepEqual(placeholder.errors, []);
  });

  await rule("③ 저장 도구 + AI 글 — 다시 부르지 않는다(같은 답 두 번 없음) · 답 글이 있으면 알림 줄이 앞에 붙지 않는다('적어 뒀어요.'는 많아야 한 번)", async () => {
    const before = await turn("③ 글 먼저", [{ text: ANSWER, calls: [SAVE] }, { calls: [next()] }, { text: "다시" }]);
    assert.equal(before.calls, 2, "답 글 + 저장 → 제안만: 다시 부르지 않는다"); assert.equal(before.streamed, ANSWER); assert.deepEqual(before.logs, []);
    const after = await turn("③ 글 나중", [{ calls: [SAVE] }, { text: ANSWER, calls: [next()] }, { text: "다시" }]);
    assert.equal(after.calls, 2, "저장 뒤 답 글: 다시 부르지 않는다"); assert.equal(after.streamed, ANSWER, "알림 줄이 답 앞에 붙지 않는다"); assert.deepEqual(after.logs, []);
    const own = `2천만 원은 준비 예산으로 ${NOTICE} ${ANSWER}`;
    const said = await turn("③ AI 가 저장을 말함", [{ calls: [SAVE] }, { text: own, calls: [next()] }]);
    assert.equal(said.calls, 2); assert.equal(count(said.streamed, "적어 뒀어요"), 1, `'적어 뒀어요'는 한 번: ${said.streamed}`);
  });

  await rule("④ 다시 불러도 글이 없음 — 정해진 횟수만 부르고(보통 한 번 + 글만 한 번) 저장 알림 줄로 닫는다 · 실패 줄 아님 · 끝없이 부르지 않는다", async () => {
    const chips = await turn("④ 제안만 두 번", [{ calls: [SAVE] }, { calls: [next()] }, { calls: [next()] }, {}, { text: ANSWER }]);
    assert.equal(chips.calls, 4, "보통 한 번 + 글만 한 번, 그 뒤는 없다"); assert.deepEqual(chips.asked, [false, false, false, true], "마지막만 글만 쓰게");
    assert.equal(chips.final, NOTICE, "끝내 글이 없으면 알림 줄"); assert.equal(chips.streamed, NOTICE); assert.deepEqual(chips.errors, [], "실패 줄 아님");
    assert.deepEqual(chips.logs, ["ask_again", "text_only"]); assert.equal(chips.out.reason, "end");
    const empty = await turn("④ 빈 응답 세 번", [{ calls: [SAVE] }, {}, {}, {}, { text: ANSWER }]);
    assert.equal(empty.calls, 4); assert.deepEqual(empty.asked, [false, false, false, true]); assert.equal(empty.final, NOTICE); assert.deepEqual(empty.errors, []);
    assert.deepEqual(empty.logs, ["ask_again", "text_only"]);
    assert.equal(noteIn(empty.requests[3].at(-1)), 1, "'답을 쓰라' 줄은 같은 자리에 한 번만");
    const mixed = await turn("④ 빈 응답 뒤 제안만", [{ calls: [SAVE] }, {}, { calls: [next()] }, {}, { text: ANSWER }]);
    assert.equal(mixed.calls, 4); assert.equal(mixed.final, NOTICE); assert.deepEqual(mixed.errors, []);
    // 걸음 상한 안에서만 — 더 부를 자리가 없으면 알림 줄로 닫는다
    const capped = await turn("④ 상한 2", [{ calls: [SAVE] }, { calls: [next()] }, { text: ANSWER }], { maxSteps: 2 });
    assert.equal(capped.calls, 2); assert.equal(capped.final, NOTICE); assert.deepEqual(capped.errors, []);
    const cappedEmpty = await turn("④ 상한 2 · 빈 응답", [{ calls: [SAVE] }, {}, { text: ANSWER }], { maxSteps: 2 });
    assert.equal(cappedEmpty.calls, 2); assert.equal(cappedEmpty.final, NOTICE);
    // 걸음마다 말없이 저장만 되풀이해도 걸음 상한에서 멈춘다 — 알림 줄은 한 번
    const loop = await turn("④ 저장만 되풀이", Array.from({ length: 12 }, () => ({ calls: [SAVE] })), { maxSteps: 4 });
    assert.equal(loop.calls, 4, "걸음 상한만큼만"); assert.equal(count(loop.streamed, "적어 뒀어요"), 1); assert.ok(loop.streamed.includes(TALK_MESSAGES.steps), "걸음 상한 줄");
  });

  await rule("⑤ 코드가 쓴 물음이 있는 차례 — 예전 그대로 '보인 것 있음': 다시 부르지 않는다(알림 줄 + 물음)", async () => {
    const chips = await turn("⑤ 보기 칩", [{ calls: [SAVE, { name: "offer_choices", input: { question: ASKED, options: ["마포구", "서대문구"] } }] }, { text: "다시" }]);
    assert.equal(chips.calls, 1, "보기 칩을 낸 차례는 그 걸음에서 닫힌다"); assert.equal(chips.choices, 1); assert.deepEqual(chips.logs, []); assert.deepEqual(chips.errors, []);
    assert.equal(chips.streamed, `${NOTICE}\n\n${ASKED}`, "알림 줄 + 물음");
    const code = await turn("⑤ 코드가 쓴 물음", [{ calls: [SAVE, { name: "ask_code", input: {} }] }, { calls: [next()] }, { text: "다시" }]);
    assert.equal(code.calls, 2, "물음이 있으면 다시 부르지 않는다"); assert.deepEqual(code.logs, []); assert.equal(code.streamed, `${NOTICE}\n\n${ASKED}`);
    const codeEmpty = await turn("⑤ 코드가 쓴 물음 · 빈 응답", [{ calls: [SAVE, { name: "ask_code", input: {} }] }, {}, { text: "다시" }]);
    assert.equal(codeEmpty.calls, 2); assert.deepEqual(codeEmpty.logs, []); assert.equal(codeEmpty.streamed, `${NOTICE}\n\n${ASKED}`);
  });

  await rule("⑥ 알림이 아닌 도구 줄(코드가 쓴 답 줄)은 예전 그대로 답이다 — 다시 부르지 않는다(같은 말 두 번 없음)", async () => {
    const line = await turn("⑥ 답 줄", [{ calls: [{ name: "answer_line", input: {} }] }, { calls: [next()] }, { text: "다시" }]);
    assert.equal(line.calls, 2); assert.equal(line.final, PREPARING); assert.deepEqual(line.logs, []); assert.deepEqual(line.errors, []);
    const lineEmpty = await turn("⑥ 답 줄 · 빈 응답", [{ calls: [{ name: "answer_line", input: {} }] }, {}, { text: "다시" }]);
    assert.equal(lineEmpty.calls, 2); assert.equal(lineEmpty.final, PREPARING); assert.deepEqual(lineEmpty.logs, []);
    const both = await turn("⑥ 알림 + 답 줄", [{ calls: [SAVE, { name: "answer_line", input: {} }] }, { calls: [next()] }, { text: "다시" }]);
    assert.equal(both.calls, 2, "답 줄이 하나라도 있으면 답한 차례"); assert.equal(both.final, `${NOTICE} ${PREPARING}`); assert.deepEqual(both.logs, []);
    const bothEmpty = await turn("⑥ 알림 + 답 줄 · 빈 응답", [{ calls: [SAVE, { name: "answer_line", input: {} }] }, {}, { text: "다시" }]);
    assert.equal(bothEmpty.calls, 2); assert.equal(bothEmpty.final, `${NOTICE} ${PREPARING}`); assert.deepEqual(bothEmpty.logs, []);
  });

  await rule("⑦ 저장 도구의 다른 줄도 알림이다 — '그 부분은 제가 정해 둘게요.' · 첫 사업을 자세히 말한 차례의 줄만으로 닫지 않는다(끝내 글이 없으면 그 줄)", async () => {
    const LEFT = "그 부분은 제가 정해 둘게요.", PRICE = "네, 가격은 비슷한 반찬가게 값을 기준으로 제가 먼저 잡아 둘게요.";
    const unknown = { name: "save_facts", input: { unknown: ["price"] } };
    const left = await turn("⑦ 정해 달라", [{ calls: [unknown] }, { calls: [next()] }, { text: PRICE, calls: [next()] }], { message: "가격은 잘 모르겠어요. 정해 주세요" });
    assert.equal(left.calls, 3, "한 번 더 부른다"); assert.equal(left.streamed, PRICE); assert.deepEqual(left.logs, ["ask_again"]);
    const leftSilent = await turn("⑦ 정해 달라 · 끝내 글 없음", [{ calls: [unknown] }, { calls: [next()] }, { calls: [next()] }, {}], { message: "가격은 잘 모르겠어요. 정해 주세요" });
    assert.equal(leftSilent.final, LEFT, "끝내 글이 없으면 그 줄"); assert.deepEqual(leftSilent.errors, []);
    const DETAIL = "망원동에 꽃집을 열고 싶어요. 예산은 3천만 원이고 직장인 손님을 생각해요", STARTED = "말씀하신 내용은 적어 뒀어요. 나머지는 제가 먼저 정해 둘게요.";
    const FLOWER = "망원동은 직장인 유동이 평일 저녁에 몰려요. 3천만 원이면 보증금과 냉장 쇼케이스가 가장 큰 몫이에요.";
    const first = await turn("⑦ 첫 사업", [{ calls: [{ name: "save_facts", input: { business: DETAIL } }] }, { calls: [next()] }, { text: FLOWER, calls: [next()] }], { saved: null, message: DETAIL });
    assert.equal(first.calls, 3, "첫 사업 줄만으로 닫지 않는다"); assert.equal(first.streamed, FLOWER); assert.deepEqual(first.logs, ["ask_again"]);
    const firstSilent = await turn("⑦ 첫 사업 · 끝내 글 없음", [{ calls: [{ name: "save_facts", input: { business: DETAIL } }] }, {}, {}, {}], { saved: null, message: DETAIL });
    assert.equal(firstSilent.final, STARTED, "끝내 글이 없으면 그 줄"); assert.deepEqual(firstSilent.errors, []);
  });

  await rule("⑧ 이 시험이 AI 에게 보낸 모든 요청은 받아들여지는 모양이다 — 빈 AI 자리 · 빈 글 블록 · 짝 없는 도구 결과가 없다", () => {
    assert.ok(everyRequest.length > 40, `요청 ${everyRequest.length}개`);
    for (const request of everyRequest) assertSendable(request.messages, request.label);
  });

  await rule("⑨ 알림 표시는 도구 한 곳 — 저장 도구는 말 먼저 줄을 알림으로만 쓴다 · 엔진은 줄의 글자를 보지 않는다 · 신뢰성 시험에 등록", () => {
    const tools = read("lib/talk/tools.ts");
    const block = tools.slice(tools.indexOf(`name: "save_facts"`), tools.indexOf(`name: "get_business"`));
    assert.ok(block.length > 500, "저장 도구 칸을 찾는다");
    assert.ok(!/say\.push\(/.test(block), "저장 도구는 turn.say 에 바로 쓰지 않는다(알림 표시가 빠진다)");
    assert.ok((block.match(/sayNotice\(/g) ?? []).length >= 2, "저장 도구의 줄은 sayNotice 로");
    const engine = read("lib/talk/engine.ts");
    const code = engine.split("\n").filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line)).map((line) => line.replace(/\/\/.*$/, "")).join("\n");
    assert.ok(!code.includes("적어 뒀어요") && !code.includes("정해 둘게요"), "엔진 코드에 저장 문장이 없다(글자로 가리지 않는다)");
    assert.ok(/toolAnswered\(turn\)/.test(code), "엔진은 알림이 아닌 도구 줄이 있는지를 본다");
    assert.ok(read("scripts/reliability-tests.mts").includes(`"rule-save-notice-not-answer"`), "신뢰성 시험에 등록");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nall ok");
}

main().catch((error) => { console.error(error); process.exit(1); });
