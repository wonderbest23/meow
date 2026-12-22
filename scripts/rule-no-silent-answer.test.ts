import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult, TurnBlock, TurnMessage } from "../lib/llm/tool-turn";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 손님 말에는 늘 보이는 답이 있다 — 2026-12-14 운영(iOS 앱, #908 배포 뒤 확인 중).
 *   손님 "식품위생교육은 어디서 받아?" → AI 가 웹 검색 두 번(+ 거르기 코드) 뒤 답 글 없이 suggest_next 만 불렀다(stop tool_use).
 *   엔진은 '제안만 부른 걸음'을 AI 를 다시 부르지 않고 닫는다 → 확정 답이 빈 글 → 화면에 아무 답 없음(서버 기록 next_say why=silent). 같은 말 세 번 중 두 번.
 * 까닭: 제안만 부른 걸음을 닫는 규칙(다음 말 제안 — 추가 호출 0)이 '그 걸음 앞에 답 글이 있다'를 전제했다. 답 글이 없는 경우를 아무도 보지 않았다.
 * 규칙(모든 손님 차례 — 엔진 한 곳 lib/talk/engine.ts unseen · 표 data/talk/next-say.json noAnswer):
 *   가 AI 걸음이 suggest_next 만 부르고 끝나는데 이 차례에 손님에게 보인 것(AI 글 · 카드 · 보기 · 도구가 쓴 한 줄 · 코드가 쓴 물음)이 하나도 없으면
 *      닫지 않고 그 도구 결과에 '답을 쓰라'(표 noAnswerNote)를 실어 AI 를 한 번만 더 부른다 — 웹 검색 뒤든 아니든 같다. 받은 블록(서버 도구 블록 포함)은 그대로 돌려보낸다.
 *   나 모든 거르기 뒤에도 보일 것이 없이 닫히는 손님 차례(두 번째도 빈 답 · 도구 없이 빈 답 · 자리표시만 · 거르면 비는 글 · 걸음 상한)는 말없이 닫지 않고
 *      흘러나간 글을 거둔 뒤 '답하지 못했어요' 실패 줄(손님이 다시 보낼 수 있게 — 화면은 흘러나간 글 뒤에 실패 줄을 붙이므로 먼저 거둔다).
 *   다 보인 것이 있는 차례는 예전 그대로 — 글이 있으면 제안만 부른 걸음은 AI 를 다시 부르지 않는다(추가 호출 0) · 카드 · 보기 · 도구 줄 · 결과 차례 줄이 있으면 한 번 더 부르지 않는다.
 *   라 일부러 조용히 닫는 차례(그 걸음 도구가 모두 silent 를 돌려주고 차례를 끝냄 — 같은 일이 돌고 있음 · 말없이 줄만 세움)는 그대로 조용하다 — 다시 부르지 않고 실패 줄도 없다.
 *   마 AI 에게도 — suggest_next 도구 설명에 '답 글을 먼저, 검색 직후에도 답 대신 부르지 않는다'(표 answerFirst).
 *   바 글은 보일 글로 본다 — 자리표시('(답장 없음)' · '…' · 빈칸)와 손님 글 거르기(도구 이름 문장 등)로 비는 글은 '글 없음'(대조 1차 지적: 거르기 뒤 빈 차례가 말없이 닫혔다).
 *   서버 기록 줄 [talk] no_answer(then ask_again · text_only · failed) — 운영에서 얼마나 자주 일어나는지 본다.
 *
 * 2026-12-19 운영(iOS 앱 · 찾아보기의 '지금 되는 일'을 종류마다 돌리던 중): '내 아이디어와 비슷한 사업 사례를 찾아 줘' · '마포구 연남동이에요'(상권 살피기)에
 *   AI 가 검색(+ 거르기 코드) 뒤 글 없이 suggest_next 만 → 한 번 더 불렀더니 또 거르기 코드 + suggest_next 만 → '답하지 못했어요'(서버 기록 ask_again → failed, 두 번 중 두 번).
 *   '이어서 해 줘'에는 저장 도구의 한 줄 '적어 뒀어요.'만 나오고 검색한 답이 없었다(저장 줄이 있어 '보인 것 있음'으로 닫혔다).
 *   사 한 번 더 부른 걸음도 글 없이 제안만 부르면, 닫기 전에 한 번은 도구를 못 부르게 하고 글만 쓰게 부른다(요청 textOnly → tool_choice none · lib/talk/server.ts). 그 걸음도 비면 실패 줄.
 *   아 검색(서버 도구)이 돈 차례는 도구가 쓴 한 줄(저장 알림 등)만으로 닫지 않는다 — AI 글 · 카드 · 보기 · 코드가 쓴 물음 · 코드가 쓸 답(owed)이 없으면 '답 없는 차례'로 보고 위 길을 탄다.
 *      끝내 글이 없으면 도구 줄이라도 보인다(실패 줄 아님 — 예전 그대로).
 *   차 검색한 차례의 답은 검색 뒤에 쓴 글이다 — 검색 앞에 쓴 글('먼저 찾아볼게요.')만 있고 검색 뒤 글이 없으면 답 없는 차례로 본다
 *      (같은 날 운영 '근처 경쟁 가게의 가격을 조사해 줘' → '연남동 카페 가격을 먼저 찾아볼게요.' 한 줄 + 칩만, 검색 결과 없음).
 *   자 기록 줄에 그 걸음의 블록 종류 · 글 길이만(내용 없음) — 왜 비었는지 운영에서 읽는다.
 *
 * 2026-12-19 밤 운영(iOS 앱 · 사업자 확인을 켠 직후 #954): '거래처 사업자번호 124-81-00998 이 정상 사업자인지 확인해 줘' →
 *   '사업자번호를 국세청 기준으로 확인해 볼게요.' + 조회 도구(check_business_number — 서버 검색이 아닌 우리 도구) → 다음 걸음은 글 없이 suggest_next 만 → 약속 한 줄 + 칩만(조회 결과 없음).
 *   타 조회 도구(결과를 AI 만 아는 도구)가 돈 차례의 답은 그 결과 뒤에 쓴 글이다 — 검색(차)과 같은 길. 결과 앞에 쓴 글만 있으면 답 없는 차례로 보고 한 번 더 부른다.
 *      어느 도구가 조회 도구인가: 도구 표에 informs 를 단 도구만(손님이 물은 것의 답이 그 결과에 있는 도구 — 사업자 확인 · 저장된 사업 보기 · 만든 것 목록). 엔진은 짐작하지 않는다.
 *      한 줄을 쓰는 조회 도구(사업자 확인의 '…계속사업자예요')는 끝내 AI 글이 없으면 그 한 줄이라도 보인다(아 그대로).
 *      달지 않은 도구는 예전 그대로다 — 적어 두는 도구(save_facts) · 권유를 거절하는 도구(make_plan) · 보기를 거절하는 도구(offer_choices)가 말없이 끝나도 그 차례의 답은 AI 가 이미 쓴 글이다.
 *      ('화면에 낸 것이 없으면 조회 도구'로 엔진이 짐작하게 했더니 이 평소 차례들에서 답을 거두고 한 번 더 불렀다 — 독립 대조 1 · 2차 FAIL. 그래서 실제 도구로 도는 칸을 둔다.)
 *
 * 2026-12-22 실제 AI 확인(지금 운영과 같은 지침): 저장된 반찬가게 손님 '모아 둔 돈이 2천만 원뿐인데 이걸로 가게를 열어도 될까요' → '적어 뒀어요.' 한 줄 + 칩만(검색 없음 · 걸음 2 / 상한 3).
 *   위 '아'는 검색이 돈 차례에서만 저장 줄을 답으로 치지 않았고, 검색이 없는 차례는 '예전 그대로'(저장 줄 = 답)로 이 시험이 잠가 두었다 — 그 칸을 바꾼다(만든 쪽이 정한 범위였고 사장님 말이 아니다).
 *   파 도구가 쓴 한 줄 가운데 알림 줄(저장 알림 — 쓴 도구가 표시한다 · lib/talk/notice-line.ts)만 있는 차례는 검색이 있든 없든 답한 차례가 아니다 — 위 길로 한 번 더(도구 부름 없이 끝난 걸음도).
 *      끝내 글이 없으면 알림 줄이라도 보인다(아 그대로). 알림이 아닌 도구 줄(카드의 한 줄 · 코드가 쓴 답 줄 · 조회 도구의 결과 줄)은 예전 그대로 답이다(다).
 *      자세한 칸(실제 저장 도구 · 보낸 메시지 모양)은 scripts/rule-save-notice-not-answer.test.ts
 */

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

type Call = ToolTurnResult["calls"][number];
type Step = { text?: string; calls?: Array<Omit<Call, "id"> & { id?: string }>; search?: boolean; /** 글을 먼저 쓰고 그 뒤에 검색(운영: '먼저 찾아볼게요.' → 검색) */ searchAfterText?: boolean; content?: TurnBlock[] };
type Asked = { textOnly: boolean };
let ids = 0;
const GOOD = ["온라인 교육도 있어요?", "영업신고 서류도 알려줘", "교육 시간은 얼마나 돼?"];
const SAID = "식품위생교육은 어디서 받아?";
const ANSWER = "식품위생교육은 한국휴게음식업중앙회 같은 영업자 단체에서 받아요. 온라인 교육도 있어요.";
const next = (says: unknown = GOOD) => ({ name: "suggest_next", input: { says } });
/** 운영과 같은 모양의 서버 검색 블록(웹 검색 · 결과) — 다시 부를 때 그대로 돌아가는지 본다 */
const SEARCH_BLOCKS: TurnBlock[] = [
  { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "식품위생교육 신청" } } as unknown as TurnBlock,
  { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [] } as unknown as TurnBlock,
];

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { NEXT_SAY, NEXT_SAY_TOOL, NO_ANSWER_NOTE } = await import("../lib/talk/next-say");
  const { talkFailLine } = await import("../lib/talk/fail-table");
  const { talkStreamText } = await import("../lib/talk/stream-events");
  const { sayNotice } = await import("../lib/talk/notice-line");
  const FAILED = talkFailLine("failed");

  const card: TalkCard = { kind: "link", id: "c-link", title: "식품안전나라", line: "foodsafetykorea.go.kr", url: "https://www.foodsafetykorea.go.kr" } as TalkCard;
  const tools: TalkTool[] = [
    { name: "show_card", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { context.emit({ type: "card", card }); return { shown: true }; } },
    { name: "offer_choices", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, ends: true, async run(context) { context.emit({ type: "choices", options: ["마포구", "서대문구"] }); return { shown: 2 }; } },
    { name: "note_line", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { context.turn?.tail?.push("하던 일을 멈췄어요."); return { done: true }; } },
    { name: "look_up", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run() { return { found: 3 }; } },
    // 조회 도구 — 화면에 아무것도 내지 않고 결과는 AI 만 안다(운영 get_business · list_artifacts): informs. 위 look_up 은 달지 않은 도구(예전 그대로)
    { name: "look_only", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, informs: true, async run() { return { found: 3 }; } },
    { name: "look_throws", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, informs: true, async run() { throw new Error("down"); } },
    // 일부러 조용히 닫는 차례 — 같은 일이 이미 돌고 있다(운영 start_work 의 quiet · lib/talk/tools.ts)
    { name: "same_work", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, ends: true, async run() { return { status: "already_running", silent: true }; } },
    // 도구가 쓴 한 줄(말 먼저 — 운영 save_facts 의 '적어 뒀어요' 같은 줄)
    // 글을 모두 쓰는 도구(운영 가격 찾기 — 못 찾은 답 줄을 코드가 쓴다 · narrated)
    { name: "code_answer", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { context.turn?.tail?.push("이 지역에서는 가격을 찾지 못했어요."); return { shown: 0, narrated: true }; } },
    { name: "code_say", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { context.turn?.say?.push("가격을 공개한 곳을 찾지 못했어요."); return { shown: 0, narrated: true }; } },
    // 조회 도구 — 결과 한 줄을 쓰지만 그 줄이 곧 답이다(운영 check_business_number · lib/documents/tool.ts): informs
    { name: "check_say", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, informs: true, async run(context) { context.turn?.say?.push("124-81-00998은 계속사업자예요."); return { status: "open" }; } },
    // 저장 알림 줄 — 운영 save_facts 와 같은 손으로 쓴다(알림 표시 · lib/talk/notice-line.ts)
    { name: "note_say", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { sayNotice(context.turn, "적어 뒀어요."); return { saved: true }; } },
    // 알림이 아닌 도구 줄 — 코드가 쓴 답 줄(운영 '… 아직 준비하고 있어요.' 같은 줄): 조회 도구도 아니고 글을 모두 쓰는 도구도 아니다
    { name: "answer_say", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { context.turn?.say?.push("세무사 신청: 아직 준비하고 있어요."); return { status: "being_prepared" }; } },
  ];

  /** 한 차례 — AI 부른 수 · 받은 요청 · 나간 사건 · 확정 답 · 서버 기록 줄 */
  async function turn(steps: Step[], options: { maxSteps?: number; report?: string; search?: boolean } = {}) {
    const events: TalkEvent[] = [], requests: TurnMessage[][] = [], logs: Array<Record<string, unknown>> = [], asked: Asked[] = [];
    let calls = 0;
    const model: TalkModel = async (request) => {
      calls += 1;
      requests.push(JSON.parse(JSON.stringify(request.messages)) as TurnMessage[]);
      asked.push({ textOnly: request.textOnly === true });
      const given = steps.shift() ?? { text: "" };
      // 글만 쓰게 부른 걸음은 도구를 부를 수 없다(운영 tool_choice none) — 가짜 AI 도 그 걸음의 도구 부름 · 검색을 버린다
      const step: Step = request.textOnly === true ? { text: given.text } : given;
      if (step.search && !step.searchAfterText) { request.onServerTool?.("web_search"); request.onServerTool?.("web_search"); }
      if (step.text) request.onText(step.text);
      if (step.search && step.searchAfterText) { request.onServerTool?.("web_search"); request.onServerTool?.("code_execution"); }
      const made = (step.calls ?? []).map((call) => ({ id: call.id ?? `toolu_${++ids}`, ...call }));
      const content: TurnBlock[] = step.content ?? [...(step.search ? SEARCH_BLOCKS : []), ...(step.text ? [{ type: "text", text: step.text } as TurnBlock] : []), ...made.map((call) => ({ type: "tool_use", id: call.id, name: call.name, input: call.input }) as unknown as TurnBlock)];
      return { ok: true, content, text: step.text ?? "", calls: made, stopReason: made.length ? "tool_use" : "end_turn", usage: null };
    };
    const context = { ownerHash: "rule-no-silent-answer", planId: null, said: [], store: {} as never, remoteAvailable: false, now: () => new Date("2026-12-14T03:00:00Z"), emit: (event: TalkEvent) => { events.push(event); } } as unknown as TalkToolContext;
    const original = console.log;
    console.log = (...args: unknown[]) => { if (args[0] === "[talk]" && typeof args[1] === "string") { try { const row = JSON.parse(args[1]); if (row.event === "no_answer") { logs.push(row); return; } } catch { /* 다른 줄 */ } } if (args[0] === "[talk]") return; original(...args); };
    try {
      const out = await runTalkTurn({ message: SAID, history: [], state: "[지금 상태] 카페 창업 준비", ...(options.report !== undefined ? { fallback: options.report } : {}) }, { nextSay: true, model, system: "s", tools, context, maxSteps: options.maxSteps ?? 4, ...(options.search ? { serverTools: [{ type: "web_search_20260209", name: "web_search" }] } : {}) });
      const final = events.find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
      const errors = events.filter((event): event is Extract<TalkEvent, { type: "error" }> => event.type === "error").map((event) => event.message);
      const chips = events.flatMap((event) => (event.type === "next" ? [event.says] : []));
      const cards = events.filter((event) => event.type === "card").length, choices = events.filter((event) => event.type === "choices").length;
      // 화면이 모으는 글 — 화면 · 기록과 같은 함수(talkStreamText)로 사건을 차례대로
      const reader = talkStreamText();
      let streamed = "";
      for (const event of events) streamed = reader.apply(streamed, event);
      return { calls, requests, out, final, errors, chips, cards, choices, logs, events, streamed, asked };
    } finally { console.log = original; }
  }
  /** 손님에게 보인 것이 있는가 — 확정 답 글 · 카드 · 보기 · 실패 줄. 실패 줄이면 흘러나간 글(자리표시 · 거른 글)은 남지 않는다 */
  const seen = (got: Awaited<ReturnType<typeof turn>>) => Boolean(got.final.trim()) || got.cards > 0 || got.choices > 0 || (got.errors.length > 0 && got.streamed === "");

  await rule("가) 운영 그대로 — 웹 검색 두 번 뒤 답 글 없이 suggest_next 만 → 닫지 않고 한 번 더 불러 답 글이 보인다(받은 블록 그대로 · 도구 결과에 '답을 쓰라')", async () => {
    const got = await turn([{ search: true, calls: [next()] }, { text: ANSWER, calls: [next()] }], { search: true });
    assert.equal(got.calls, 2, "AI 를 한 번 더 부른다");
    assert.equal(got.final, ANSWER, "두 번째 걸음의 답 글이 확정 답");
    assert.deepEqual(got.errors, [], "실패 줄 없음");
    assert.deepEqual(got.chips, [GOOD], "다음 말은 답 글을 쓴 걸음의 값");
    assert.equal(got.out.reason, "end");
    const second = got.requests[1], first = got.requests[0];
    assert.equal(second.length, first.length + 2, "받은 AI 응답 + 도구 결과 두 줄을 더해 부른다");
    const back = second.at(-2)!, result = second.at(-1)!;
    assert.equal(back.role, "assistant");
    assert.ok(Array.isArray(back.content) && back.content.some((block) => (block as { type?: string }).type === "server_tool_use") && back.content.some((block) => (block as { type?: string }).type === "web_search_tool_result"), "서버 검색 블록을 그대로 돌려보낸다(다시 검색하지 않게)");
    const useId = (back.content as Array<{ type?: string; id?: string; name?: string }>).find((block) => block.type === "tool_use" && block.name === "suggest_next")?.id;
    assert.equal(result.role, "user");
    const tr = (result.content as Array<{ type?: string; tool_use_id?: string; content?: string }>)[0];
    assert.equal(tr.type, "tool_result"); assert.equal(tr.tool_use_id, useId, "그 suggest_next 부름의 결과");
    assert.ok(String(tr.content).includes(NO_ANSWER_NOTE), "결과에 '답을 쓰라'(표 noAnswerNote)");
    assert.deepEqual(got.logs.map((row) => row.then), ["ask_again"], "서버 기록 줄 no_answer ask_again 한 번");
  });

  await rule("가) 웹 검색이 없어도 같다 — 글 없이 suggest_next 만 → 한 번 더", async () => {
    const got = await turn([{ calls: [next()] }, { text: ANSWER, calls: [next()] }]);
    assert.equal(got.calls, 2); assert.equal(got.final, ANSWER); assert.deepEqual(got.errors, []);
  });

  await rule("가) 한 번 더 부른 걸음이 도구를 부르면 보통 차례처럼 이어 간다(카드 · 글)", async () => {
    const got = await turn([{ search: true, calls: [next()] }, { text: "찾은 곳이에요.", calls: [{ name: "show_card", input: {} }] }, { text: "", calls: [next()] }], { search: true });
    assert.equal(got.cards, 1); assert.match(got.final, /찾은 곳이에요/); assert.deepEqual(got.errors, []);
    assert.equal(got.calls, 3, "카드 뒤 제안만 부른 걸음은 보인 것이 있어 더 부르지 않는다");
  });

  await rule("사) 운영 2026-12-19 그대로 — 검색 뒤 제안만 → 한 번 더 불러도 또 거르기 코드 + 제안만 → 닫지 않고 글만 쓰게 한 번 더(textOnly) → 답 글이 보인다", async () => {
    const got = await turn([{ search: true, calls: [next()] }, { search: true, calls: [next()] }, { text: ANSWER, calls: [next()] }], { search: true });
    assert.equal(got.calls, 3, "보통 한 번 + 글만 한 번");
    assert.deepEqual(got.asked.map((item) => item.textOnly), [false, false, true], "세 번째만 글만 쓰게 부른다");
    assert.equal(got.final, ANSWER, "글만 쓴 걸음의 답이 확정 답"); assert.equal(got.streamed, ANSWER);
    assert.deepEqual(got.errors, [], "실패 줄 없음"); assert.equal(got.out.reason, "end");
    assert.deepEqual(got.logs.map((row) => row.then), ["ask_again", "text_only"]);
    const third = got.requests[2], second = got.requests[1];
    assert.equal(third.length, second.length + 2, "받은 AI 응답 + 도구 결과를 더해 부른다");
    const tr = (third.at(-1)!.content as Array<{ type?: string; content?: string }>)[0];
    assert.equal(tr.type, "tool_result"); assert.ok(String(tr.content).includes(NO_ANSWER_NOTE), "결과에 '답을 쓰라'");
  });

  await rule("사) 글만 쓰게 부른 걸음도 비면 — 더 부르지 않고(네 번째 없음) 말없이 닫지 않고 실패 줄", async () => {
    const got = await turn([{ search: true, calls: [next()] }, { calls: [next()] }, { text: "" }, { text: ANSWER }], { search: true });
    assert.equal(got.calls, 3, "보통 한 번 + 글만 한 번, 그 뒤는 없다");
    assert.equal(got.final, ""); assert.deepEqual(got.errors, [FAILED], "'답하지 못했어요' 실패 줄");
    assert.equal(got.out.reason, "failed"); assert.deepEqual(got.chips, [], "실패 차례에 칩 없음");
    assert.deepEqual(got.logs.map((row) => row.then), ["ask_again", "text_only", "failed"]);
  });

  await rule("사) 걸음 상한 안에서만 — 글만 쓰게 부를 자리가 없으면 실패 줄", async () => {
    const got = await turn([{ search: true, calls: [next()] }, { calls: [next()] }, { text: ANSWER }], { search: true, maxSteps: 2 });
    assert.equal(got.calls, 2); assert.deepEqual(got.errors, [FAILED]);
  });

  await rule("아) 검색이 돈 차례는 도구가 쓴 한 줄('적어 뒀어요')만으로 닫지 않는다 — 한 번 더 불러 검색한 답이 보인다", async () => {
    const got = await turn([{ calls: [{ name: "note_say", input: {} }] }, { search: true, calls: [next()] }, { text: ANSWER, calls: [next()] }], { search: true });
    assert.equal(got.calls, 3, "저장 줄이 있어도 답을 쓰라고 한 번 더");
    assert.equal(got.final, ANSWER, "확정 답은 검색한 답(저장 줄에 밀리지 않는다)"); assert.deepEqual(got.errors, []);
    assert.deepEqual(got.logs.map((row) => row.then), ["ask_again"]);
    // 두 번 다 도구만 — 글만 쓰게 한 번 더
    const twice = await turn([{ calls: [{ name: "note_say", input: {} }] }, { search: true, calls: [next()] }, { search: true, calls: [next()] }, { text: ANSWER }], { search: true });
    assert.equal(twice.final, ANSWER); assert.deepEqual(twice.asked.map((item) => item.textOnly), [false, false, false, true]);
  });

  await rule("파) 검색이 돌지 않은 차례도 저장 알림 줄만으로 닫지 않는다 — 한 번 더 불러 답이 보인다(2026-12-22 · 예전에는 '저장 줄 = 답'으로 잠가 둔 칸) · 끝내 글이 없으면 알림 줄", async () => {
    for (const search of [true, false]) {
      const got = await turn([{ calls: [{ name: "note_say", input: {} }] }, { calls: [next()] }, { text: ANSWER, calls: [next()] }], { search });
      assert.equal(got.calls, 3, "저장 알림 줄뿐이면 한 번 더"); assert.equal(got.final, ANSWER, "확정 답은 손님 말의 답(알림 줄이 앞에 붙지 않는다)"); assert.equal(got.streamed, ANSWER);
      assert.deepEqual(got.errors, []); assert.deepEqual(got.logs.map((row) => row.then), ["ask_again"]);
      // 도구 부름 없이 끝난 걸음도 같다
      const bare = await turn([{ calls: [{ name: "note_say", input: {} }] }, {}, { text: ANSWER, calls: [next()] }], { search });
      assert.equal(bare.calls, 3, "빈 응답으로 끝내려 해도 한 번 더"); assert.equal(bare.final, ANSWER); assert.deepEqual(bare.errors, []); assert.deepEqual(bare.logs.map((row) => row.then), ["ask_again"]);
      // 정해진 횟수만 — 보통 한 번 + 글만 한 번, 그래도 없으면 알림 줄(실패 줄 아님)
      const never = await turn([{ calls: [{ name: "note_say", input: {} }] }, { calls: [next()] }, { calls: [next()] }, { text: "" }, { text: ANSWER }], { search });
      assert.equal(never.calls, 4, "네 번에서 멈춘다"); assert.deepEqual(never.asked.map((item) => item.textOnly), [false, false, false, true]);
      assert.equal(never.final, "적어 뒀어요."); assert.deepEqual(never.errors, []);
    }
  });

  await rule("파) 알림이 아닌 도구 줄(코드가 쓴 답 줄)은 예전 그대로 답이다 — 한 번 더 부르지 않는다(같은 말 두 번 없음)", async () => {
    for (const tail of [[next()], []]) {
      const got = await turn([{ calls: [{ name: "answer_say", input: {} }] }, { calls: tail }, { text: ANSWER }]);
      assert.equal(got.calls, 2, `제안 ${tail.length}: 다시 부르지 않는다`); assert.equal(got.final, "세무사 신청: 아직 준비하고 있어요."); assert.deepEqual(got.errors, []); assert.deepEqual(got.logs, []);
    }
    // 알림 줄 + 답 줄 — 답 줄이 하나라도 있으면 답한 차례
    const both = await turn([{ calls: [{ name: "note_say", input: {} }, { name: "answer_say", input: {} }] }, { calls: [next()] }, { text: ANSWER }]);
    assert.equal(both.calls, 2); assert.equal(both.final, "적어 뒀어요. 세무사 신청: 아직 준비하고 있어요."); assert.deepEqual(both.logs, []);
  });

  await rule("아) 검색 + 도구 줄인데 끝내 글이 없으면 — 도구 줄이라도 보인다(실패 줄 아님)", async () => {
    const got = await turn([{ calls: [{ name: "note_say", input: {} }] }, { search: true, calls: [next()] }, { calls: [next()] }, { text: "" }], { search: true });
    assert.equal(got.calls, 4); assert.equal(got.final, "적어 뒀어요."); assert.deepEqual(got.errors, []);
  });

  await rule("아) 검색이 돈 차례라도 카드 · 보기를 냈으면 예전 그대로 — 한 번 더 부르지 않는다", async () => {
    const withCard = await turn([{ search: true, calls: [{ name: "show_card", input: {} }] }, { calls: [next()] }], { search: true });
    assert.equal(withCard.calls, 2); assert.equal(withCard.cards, 1); assert.deepEqual(withCard.errors, []); assert.deepEqual(withCard.logs, []);
    const withChoices = await turn([{ search: true, calls: [{ name: "offer_choices", input: {} }] }], { search: true });
    assert.equal(withChoices.calls, 1); assert.deepEqual(withChoices.errors, []);
  });

  await rule("아) 검색이 돈 차례라도 코드가 쓴 답 줄은 답이다 — 덧붙는 줄(tail · 멈춤 · 못 찾은 답) · 글을 모두 쓰는 도구(narrated)의 줄은 한 번 더 부르지 않는다(같은 말 두 번 없음 — 대조 1차)", async () => {
    for (const name of ["code_answer", "code_say", "note_line"]) {
      const got = await turn([{ search: true, calls: [{ name, input: {} }] }, { calls: [next()] }, { text: "그 지역 가격은 못 찾았어요." }], { search: true });
      assert.equal(got.calls, 2, `${name}: 한 번 더 부르지 않는다`); assert.deepEqual(got.logs, [], `${name}: 기록 줄 없음`); assert.deepEqual(got.errors, []);
      assert.ok(got.final.trim() && !got.final.includes("그 지역 가격은"), `${name}: 코드가 쓴 줄 하나뿐`);
    }
  });

  await rule("차) 운영 그대로 — '먼저 찾아볼게요.'를 쓰고 검색한 뒤 제안만 → 약속 글만으로 닫지 않고 한 번 더 불러 검색한 답이 보인다(약속 글은 거둔다)", async () => {
    const PROMISE = "연남동 카페 가격을 먼저 찾아볼게요.";
    const got = await turn([{ text: PROMISE, search: true, searchAfterText: true, calls: [next()] }, { text: ANSWER, calls: [next()] }], { search: true });
    assert.equal(got.calls, 2, "한 번 더 부른다"); assert.equal(got.final, ANSWER, "확정 답은 검색한 답"); assert.equal(got.streamed, ANSWER, "화면에 약속 글이 남지 않는다");
    assert.deepEqual(got.errors, []); assert.deepEqual(got.logs.map((row) => row.then), ["ask_again"]);
    // 두 번 다 약속 글 + 검색 + 제안만 — 글만 쓰게 한 번 더
    const twice = await turn([{ text: PROMISE, search: true, searchAfterText: true, calls: [next()] }, { text: "다시 찾아볼게요.", search: true, searchAfterText: true, calls: [next()] }, { text: ANSWER }], { search: true });
    assert.equal(twice.final, ANSWER); assert.deepEqual(twice.asked.map((item) => item.textOnly), [false, false, true]);
    // 끝내 검색 뒤 글이 없으면 — 말없이 닫지 않고 실패 줄(약속 글만 남기지 않는다)
    const never = await turn([{ text: PROMISE, search: true, searchAfterText: true, calls: [next()] }, { calls: [next()] }, { text: "" }], { search: true });
    assert.deepEqual(never.errors, [FAILED]); assert.equal(never.streamed, "");
  });

  await rule("차) 검색 뒤에 글을 썼으면 예전 그대로 — 앞 약속 글 + 검색 + 답 글 + 제안: 다시 부르지 않는다 · 다음 걸음에 쓴 답도 검색 뒤 글이다", async () => {
    const same = await turn([{ search: true, text: ANSWER, calls: [next()] }], { search: true });
    assert.equal(same.calls, 1); assert.deepEqual(same.logs, []);
    const later = await turn([{ text: "먼저 찾아볼게요.", search: true, searchAfterText: true, calls: [{ name: "look_up", input: {} }] }, { text: ANSWER, calls: [next()] }], { search: true });
    assert.equal(later.calls, 2); assert.deepEqual(later.logs, [], "다음 걸음의 글은 검색 뒤 글"); assert.match(later.final, /식품위생교육은/);
    // 검색 없이 쓴 글은 예전 그대로 답
    const plain = await turn([{ text: "먼저 찾아볼게요.", calls: [next()] }], { search: true });
    assert.equal(plain.calls, 1); assert.deepEqual(plain.logs, []);
  });

  await rule("타) 운영 그대로 — '확인해 볼게요.' + 조회 도구(한 줄이 곧 답) → 제안만: 약속 글만으로 닫지 않고 한 번 더 불러 조회한 답이 보인다(약속 글은 거둔다)", async () => {
    const PROMISE = "사업자번호를 국세청 기준으로 확인해 볼게요.", TOLD = "124-81-00998은 지금 영업 중인 계속사업자예요.";
    const got = await turn([{ text: PROMISE, calls: [{ name: "check_say", input: {} }] }, { calls: [next()] }, { text: TOLD, calls: [next()] }]);
    assert.equal(got.calls, 3, "한 번 더 부른다"); assert.equal(got.final, TOLD, "확정 답은 조회한 답"); assert.equal(got.streamed, TOLD, "화면에 약속 글이 남지 않는다");
    assert.deepEqual(got.errors, []); assert.deepEqual(got.logs.map((row) => row.then), ["ask_again"]);
    // 끝내 글이 없으면 — 도구가 쓴 한 줄이라도 보인다(실패 줄 아님)
    const never = await turn([{ text: PROMISE, calls: [{ name: "check_say", input: {} }] }, { calls: [next()] }, { calls: [next()] }, { text: "" }]);
    assert.equal(never.final, "124-81-00998은 계속사업자예요.", "조회 결과 한 줄"); assert.deepEqual(never.errors, []);
  });

  await rule("타) 화면에 아무것도 내지 않는 조회 도구도 같다 — 약속 글 + 조회(결과는 AI 만 안다) → 제안만: 한 번 더 불러 답이 보인다 · 끝내 없으면 실패 줄 · 조회가 실패해도 약속 글만 남지 않는다", async () => {
    const PROMISE = "먼저 찾아볼게요.";
    const got = await turn([{ text: PROMISE, calls: [{ name: "look_only", input: {} }] }, { calls: [next()] }, { text: ANSWER, calls: [next()] }]);
    assert.equal(got.calls, 3); assert.equal(got.final, ANSWER); assert.equal(got.streamed, ANSWER, "약속 글이 남지 않는다"); assert.deepEqual(got.errors, []);
    const never = await turn([{ text: PROMISE, calls: [{ name: "look_only", input: {} }] }, { calls: [next()] }, { calls: [next()] }, { text: "" }]);
    assert.deepEqual(never.errors, [FAILED], "'답하지 못했어요' 실패 줄"); assert.equal(never.streamed, "", "약속 글만 남지 않는다");
    const SORRY = "지금은 찾지 못했어요. 잠시 뒤에 다시 해 볼게요.";
    const threw = await turn([{ text: PROMISE, calls: [{ name: "look_throws", input: {} }] }, { calls: [next()] }, { text: SORRY, calls: [next()] }]);
    assert.equal(threw.calls, 3, "조회 도구가 실패한 차례도 약속 글만으로 닫지 않는다"); assert.equal(threw.streamed, SORRY);
  });

  await rule("타) 달지 않은 도구는 예전 그대로 — 엔진은 짐작하지 않는다: 답 글 + 화면에 아무것도 내지 않는 도구 → 제안만이면 그 글이 답이다(다시 부르지 않는다 · 거두지 않는다)", async () => {
    const got = await turn([{ text: ANSWER, calls: [{ name: "look_up", input: {} }] }, { calls: [next()] }, { text: "다시", calls: [next()] }]);
    assert.equal(got.calls, 2); assert.equal(got.final, ANSWER); assert.equal(got.streamed, ANSWER); assert.deepEqual(got.errors, []);
  });

  await rule("타) 예전 그대로 — 조회 뒤에 글을 썼으면 다시 부르지 않는다 · 저장 알림 한 줄만 쓰는 도구는 AI 글이 있으면 다시 부르지 않는다 · 카드를 낸 도구도", async () => {
    const told = await turn([{ text: "확인해 볼게요.", calls: [{ name: "check_say", input: {} }] }, { text: ANSWER, calls: [next()] }]);
    assert.equal(told.calls, 2, "조회 뒤 글이 답 — 추가 호출 0"); assert.deepEqual(told.logs, []);
    const looked = await turn([{ text: "찾아볼게요.", calls: [{ name: "look_up", input: {} }] }, { text: ANSWER, calls: [next()] }]);
    assert.equal(looked.calls, 2); assert.deepEqual(looked.logs, []);
    const saved = await turn([{ text: ANSWER, calls: [{ name: "note_say", input: {} }] }, { calls: [next()] }]);
    assert.equal(saved.calls, 2, "답 글 + 저장 알림 도구 → 제안만: 다시 부르지 않는다"); assert.equal(saved.final, ANSWER); assert.deepEqual(saved.logs, []);
    const carded = await turn([{ text: "링크를 드릴게요.", calls: [{ name: "show_card", input: {} }] }, { calls: [next()] }]);
    assert.equal(carded.calls, 2, "카드를 낸 도구 — 보인 것 있음"); assert.deepEqual(carded.logs, []);
    // 글 없이 조회 도구(한 줄이 곧 답)만 → 제안만: 그 한 줄이 답(다시 부르지 않는다 — 예전 그대로)
    const line = await turn([{ calls: [{ name: "check_say", input: {} }] }, { calls: [next()] }]);
    assert.equal(line.calls, 2); assert.equal(line.final, "124-81-00998은 계속사업자예요."); assert.deepEqual(line.logs, []);
  });

  await rule("타) 실제 도구로 — 달지 않은 도구가 말없이 끝나도 답은 이미 쓴 글: save_facts(세 길) · make_plan 거절(두 길) · offer_choices 거절 → 제안만이면 다시 부르지 않는다 · 저장된 사업 보기(get_business)는 조회 도구다", async () => {
    process.env.PERSISTENCE_MODE = "demo-memory"; process.env.INTAKE_ESTIMATE = "1"; process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
    const { TALK_TOOLS } = await import("../lib/talk/tools");
    const { startBusiness } = await import("../lib/talk/business");
    const { planOptionalTools } = await import("../lib/talk/plan-optional");
    const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
    const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
    const store = {
      async loadPlan(owner: string, planId: string) { return (await loadPlanState(owner)).plans.find((plan) => plan.id === planId) ?? null; },
      async save(owner: string, command: never) { const { plan, snapshot } = await saveIntakeCommand(owner, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
    } as never;
    // 조회 도구 표 — 운영 도구 가운데 informs 를 단 도구는 이것뿐(더하려면 이 표와 아래 '실제 도구' 칸을 같이 · 적어 두는 도구 · 거절할 수 있는 도구에는 달지 않는다)
    //   지원사업 찾기(find_support_programs)는 조건을 물어야 하는 갈래만 조회 도구(함수 — 나머지 갈래는 코드가 글을 다 쓴다 · scripts/rule-support-finder.test.ts 3b)
    assert.deepEqual(TALK_TOOLS.filter((tool) => tool.informs !== undefined).map((tool) => tool.name).sort(), ["check_business_number", "find_support_programs", "get_business", "list_artifacts"]);
    // 모든 도구는 갈래가 정해져 있다 — 새 도구는 조회 도구인지(informs) 아닌지(아래 표) 정하고 들어온다. 표에 없는 도구가 생기면 이 시험이 멈춘다
    // (2026-12-20: #956 보다 먼저 만든 지원사업 찾기가 갈래 없이 합쳐질 뻔했다 — 조건을 묻는 차례에 '찾아볼게요.' 한 줄만 남을 수 있었다)
    //   아닌 도구 = 적어 두는 도구 · 카드 · 보기 · 승인 카드를 내는 도구 · 일을 시작 · 멈추는 도구 · 권유를 거절할 수 있는 도구 · 아직 자리만 있는 도구
    const NOT_LOOKUP = ["save_facts", "offer_choices", "make_plan", "list_tasks", "start_work", "answer_request", "stop_work", "change_work", "show_card", "forget_identity", "prepare_documents", "bundle_documents", "document_checklist", "contact_counterpart", "send_text", "request_signature", "draft_schedule", "open_settings", "make_document", "make_image", "make_miniapp", "show_request_card", "need_connection", "connect_app", "find_offices"];
    const undecided = TALK_TOOLS.filter((tool) => tool.informs === undefined && !NOT_LOOKUP.includes(tool.name)).map((tool) => tool.name);
    assert.deepEqual(undecided, [], `갈래가 정해지지 않은 도구: ${undecided.join(", ")} — 조회 도구면 informs 를, 아니면 이 표에`);
    assert.deepEqual(NOT_LOOKUP.filter((name) => !TALK_TOOLS.some((tool) => tool.name === name)), [], "표에만 있고 도구 표에 없는 이름이 없다");
    assert.deepEqual(NOT_LOOKUP.filter((name) => TALK_TOOLS.find((tool) => tool.name === name)?.informs !== undefined), [], "두 갈래에 다 들지 않는다");
    for (const name of ["save_facts", "make_plan", "offer_choices", "suggest_next", "start_work", "show_card"]) assert.equal(TALK_TOOLS.find((tool) => tool.name === name)?.informs, undefined, `${name} 에는 달지 않는다`);
    let owners = 0;
    async function real(message: string, steps: Step[], saved?: string, history: Array<{ role: "user" | "assistant"; text: string }> = [], offer: Record<string, boolean> = {}) {
      const ownerHash = `rule-no-silent-real-${++owners}`;
      let planId: string | null = null;
      if (saved) { const started = await startBusiness(store, ownerHash, saved); planId = started.ok ? started.business.planId : null; assert.ok(planId, "사업을 먼저 저장"); }
      const events: TalkEvent[] = [], logs: string[] = [];
      let calls = 0;
      const realTools = planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: false, hadBusiness: Boolean(planId), ...offer } as never);
      assert.equal(realTools.find((tool) => tool.name === "save_facts")?.informs, undefined, "감싼 도구에도 달려 있지 않다"); assert.equal(realTools.find((tool) => tool.name === "make_plan")?.informs, undefined);
      const model: TalkModel = async (request) => {
        const given = steps[calls++] ?? { text: "" };
        const step: Step = request.textOnly === true ? { text: given.text } : given;
        if (step.text) request.onText(step.text);
        const made = (step.calls ?? []).map((call) => ({ id: call.id ?? `toolu_${++ids}`, ...call }));
        return { ok: true, content: [], text: step.text ?? "", calls: made, stopReason: made.length ? "tool_use" : "end_turn", usage: null };
      };
      const context = { ownerHash, planId, said: [...history.filter((line) => line.role === "user").map((line) => line.text), message], history, store, remoteAvailable: false, now: () => new Date("2026-12-19T03:00:00Z"), emit: (event: TalkEvent) => { events.push(event); } } as unknown as TalkToolContext;
      const original = console.log;
      console.log = (...args: unknown[]) => { if (args[0] === "[talk]" && typeof args[1] === "string") { try { const row = JSON.parse(args[1]); if (row.event === "no_answer") logs.push(String(row.then)); } catch { /* 다른 줄 */ } return; } original(...args); };
      try { await runTalkTurn({ message, history, state: "[상태]" }, { nextSay: true, model, system: "s", tools: realTools, context, maxSteps: 6 }); } finally { console.log = original; }
      const reader = talkStreamText();
      let streamed = "";
      for (const event of events) streamed = reader.apply(streamed, event);
      return { calls, logs, streamed, retracts: events.filter((event) => event.type === "retract").length, errors: events.filter((event) => event.type === "error").length };
    }
    // 첫마디(사업 만들기 — 말없이 만든다) · 번호 질문 모양이 아닌 답
    const FLOWER = "꽃집은 입지와 꽃 매입처가 가장 중요해요. 동네 상권부터 같이 살펴봐요.";
    const opening = await real("동네에 작은 꽃집을 열고 싶어요", [{ text: FLOWER, calls: [{ name: "save_facts", input: { business: "동네에 작은 꽃집을 열고 싶어요" } }] }, { calls: [next()] }, { text: `${FLOWER} 다시`, calls: [next()] }]);
    assert.equal(opening.calls, 2, "첫마디 답 + 사업 만들기 → 제안만: 다시 부르지 않는다"); assert.deepEqual(opening.logs, []); assert.equal(opening.retracts, 0, "답을 거두지 않는다"); assert.equal(opening.streamed, FLOWER);
    // 저장된 사업 · 근거 구절이 손님 말에 없어 받지 않은 값(말없이 끝남)
    const DEPOSIT = "망원동 기준 보증금은 보통 1~3천만 원이에요.";
    const rejected = await real("예산은 한 3천 정도 생각해요. 가게 보증금이 얼마쯤 해요?", [{ text: DEPOSIT, calls: [{ name: "save_facts", input: { facts: [{ key: "budget", value: "3000만 원", quote: "예산 삼천만 원" }] } }] }, { calls: [next()] }, { text: "다시", calls: [next()] }], "망원동 꽃집");
    assert.equal(rejected.calls, 2, "답 + 받지 않은 값 → 제안만: 다시 부르지 않는다"); assert.deepEqual(rejected.logs, []); assert.equal(rejected.streamed, DEPOSIT);
    // 저장된 사업 · 사업 이름만 다시 넘김(말없이 끝남)
    const MARKET = "양재 꽃시장과 고속터미널 꽃시장이 대표적이에요.";
    const again = await real("망원동 꽃집 하려고 하는데 꽃 도매시장은 어디가 좋아요?", [{ text: MARKET, calls: [{ name: "save_facts", input: { business: "망원동 꽃집" } }] }, { calls: [next()] }, { text: "다시", calls: [next()] }], "망원동 꽃집");
    assert.equal(again.calls, 2, "답 + 사업 이름만 다시 → 제안만: 다시 부르지 않는다"); assert.deepEqual(again.logs, []); assert.equal(again.streamed, MARKET);
    // 계획서 권유를 거절하는 길(이미 권했다 · 사양했다 — 말없이 끝남): 답은 이미 쓴 글이다. 다시 부르는 걸음이 제안만 내도 실패 줄로 바뀌지 않는다
    const TALKED = [{ role: "user" as const, text: "망원동 꽃집 하려고요" }, { role: "assistant" as const, text: "사업계획서도 만들어 드릴 수 있어요. 아래 카드에서 눌러 보세요." }, { role: "user" as const, text: "음 좀 더 생각해 볼게요" }, { role: "assistant" as const, text: "네, 천천히 정하셔도 돼요." }];
    const LOAN = "정책자금은 사업자등록 뒤에 소상공인시장진흥공단에서 신청해요. 보통 사업계획서와 매출 자료가 필요해요.";
    const OFFERS: Array<Record<string, boolean>> = [{ offered: true, needs: true }, { offered: true, declined: true, needs: true }];
    for (const offer of OFFERS) {
      const refused = await real("정책자금 받으려면 뭐가 필요해?", [{ text: LOAN, calls: [{ name: "make_plan", input: {} }] }, { calls: [next()] }, { calls: [next()] }, { text: "" }], "망원동 꽃집", TALKED, offer);
      assert.equal(refused.calls, 2, `답 + 계획서 권유 거절(${JSON.stringify(offer)}) → 제안만: 다시 부르지 않는다`); assert.deepEqual(refused.logs, []); assert.equal(refused.retracts, 0); assert.equal(refused.errors, 0, "실패 줄로 바뀌지 않는다"); assert.equal(refused.streamed, LOAN);
    }
    // 금액 보기를 거절하는 길(말없이 끝남)
    const RENT = "망원동 기준 보증금은 보통 1~3천만 원이에요. 예산은 어느 정도 생각하세요?";
    const choices = await real("가게 보증금이 얼마쯤 해요?", [{ text: RENT, calls: [{ name: "offer_choices", input: { question: "예산은 어느 정도 생각하세요?", options: ["1천만 원 이하", "1천~3천만 원", "3천만 원 이상"] } }] }, { calls: [next()] }, { text: "다시", calls: [next()] }], "망원동 꽃집");
    assert.equal(choices.calls, 2, "답 + 금액 보기 거절 → 제안만: 다시 부르지 않는다"); assert.deepEqual(choices.logs, []); assert.equal(choices.streamed, RENT);
    // 저장된 사업 보기 — 결과는 AI 만 안다: '볼게요.' 한 줄만으로 닫지 않는다
    const SUMMARY = "지금 적어 둔 사업은 망원동 꽃집이에요.";
    const looked = await real("지금 내 사업 정리 좀 해 줘", [{ text: "지금 정리된 내용을 볼게요.", calls: [{ name: "get_business", input: {} }] }, { calls: [next()] }, { text: SUMMARY, calls: [next()] }], "망원동 꽃집");
    assert.equal(looked.calls, 3, "조회 뒤 글이 없으면 한 번 더"); assert.deepEqual(looked.logs, ["ask_again"]); assert.equal(looked.streamed, SUMMARY, "약속 글이 남지 않는다"); assert.equal(looked.errors, 0);
  });

  await rule("자) 기록 줄에 그 걸음의 블록 종류 · 글 길이만 — 내용은 없다", async () => {
    const got = await turn([{ search: true, text: "(답장 없음)", calls: [next()] }, { text: ANSWER, calls: [next()] }], { search: true });
    const row = got.logs[0] as { then?: string; blocks?: Record<string, number>; text?: number };
    assert.equal(row.then, "ask_again");
    assert.deepEqual(row.blocks, { server_tool_use: 1, web_search_tool_result: 1, text: 1, tool_use: 1 }, "블록 종류별 수");
    assert.equal(row.text, "(답장 없음)".length, "글 길이");
    assert.ok(!JSON.stringify(row).includes("답장"), "내용은 싣지 않는다");
  });

  await rule("사) 글만 쓰게 부르는 길 — 요청 textOnly 는 tool_choice none 으로 나가고 생각 여유는 그대로 · 도구 정의는 그대로(받은 도구 블록을 돌려보내려면 있어야 한다)", async () => {
    const { toolTurnBody } = await import("../lib/llm/tool-turn");
    const base = { system: "s", tools: [NEXT_SAY_TOOL], messages: [{ role: "user" as const, content: "안녕" }], maxOutputTokens: 1500, kind: "talk" as never, serverTools: [{ type: "web_search_20260209", name: "web_search" }] };
    const plain = toolTurnBody("claude-sonnet-5-5", base as never) as Record<string, unknown>;
    const only = toolTurnBody("claude-sonnet-5-5", { ...base, toolChoice: { type: "none" } } as never) as Record<string, unknown>;
    assert.equal(plain.tool_choice, undefined);
    assert.deepEqual(only.tool_choice, { type: "none" });
    assert.equal(only.max_tokens, plain.max_tokens, "글만 쓰는 걸음도 생각 여유를 그대로 갖는다");
    assert.deepEqual(only.tools, plain.tools, "도구 정의는 그대로");
    const server = read("lib/talk/server.ts");
    assert.ok(/request\.textOnly \? \{ toolChoice: \{ type: "none" \} \} : \{\}/.test(server), "대화 모델 부름이 textOnly 를 tool_choice none 으로 넘긴다");
  });

  await rule("나) 도구 없이 빈 답(end_turn · 글 없음) — 실패 줄(말없이 닫지 않음)", async () => {
    const got = await turn([{ search: true }], { search: true });
    assert.equal(got.calls, 1); assert.deepEqual(got.errors, [FAILED]); assert.equal(got.out.reason, "failed");
  });

  await rule("나) 걸음 상한 — 더 부를 자리가 없으면 실패 줄", async () => {
    const got = await turn([{ search: true, calls: [next()] }, { text: ANSWER }], { search: true, maxSteps: 1 });
    assert.equal(got.calls, 1); assert.deepEqual(got.errors, [FAILED]);
  });

  await rule("나) 도구만 돌고(보인 것 없는 도구) 다음 걸음이 제안만 → 한 번 더", async () => {
    const got = await turn([{ calls: [{ name: "look_up", input: {} }] }, { calls: [next()] }, { text: ANSWER, calls: [next()] }]);
    assert.equal(got.calls, 3); assert.equal(got.final, ANSWER); assert.deepEqual(got.errors, []);
  });

  await rule("다) 글이 있는 차례 — 제안만 부른 걸음은 예전 그대로 AI 를 다시 부르지 않는다(추가 호출 0)", async () => {
    const got = await turn([{ search: true, text: ANSWER, calls: [next()] }], { search: true });
    assert.equal(got.calls, 1); assert.equal(got.final, ANSWER); assert.deepEqual(got.errors, []); assert.deepEqual(got.chips, [GOOD]);
    assert.deepEqual(got.logs, [], "기록 줄 없음");
  });

  await rule("다) 카드를 낸 차례 · 보기를 낸 차례 · 도구가 쓴 한 줄 · 결과 차례 줄 — 글이 없어도 한 번 더 부르지 않고 실패 줄 없음", async () => {
    const withCard = await turn([{ calls: [{ name: "show_card", input: {} }] }, { calls: [next()] }]);
    assert.equal(withCard.calls, 2); assert.equal(withCard.cards, 1); assert.deepEqual(withCard.errors, []);
    const withChoices = await turn([{ calls: [{ name: "offer_choices", input: {} }] }]);
    assert.equal(withChoices.calls, 1); assert.equal(withChoices.choices, 1); assert.deepEqual(withChoices.errors, []);
    const withLine = await turn([{ calls: [{ name: "note_line", input: {} }] }, { calls: [next()] }]);
    assert.equal(withLine.calls, 2); assert.match(withLine.final, /하던 일을 멈췄어요/); assert.deepEqual(withLine.errors, []);
    const report = await turn([{ calls: [next()] }], { report: "가격을 공개한 곳 세 곳을 찾았어요." });
    assert.equal(report.calls, 1, "결과 차례는 제 줄이 있다"); assert.match(report.final, /세 곳을 찾았어요/); assert.deepEqual(report.errors, []);
  });

  await rule("라) 일부러 조용히 닫는 차례는 그대로 — 같은 일이 돌고 있음(그 걸음 도구가 모두 silent + 차례 끝): 다시 부르지 않고 실패 줄도 없음", async () => {
    const quiet = await turn([{ text: "이미 하고 있어요.", calls: [{ name: "same_work", input: {} }] }]);
    assert.equal(quiet.calls, 1); assert.equal(quiet.final, ""); assert.deepEqual(quiet.errors, []); assert.deepEqual(quiet.logs, []);
    assert.equal(quiet.streamed, "", "흘러나간 글도 거둔다(예전 그대로)");
    // 같은 걸음에 아무것도 보이지 않은 다른 도구가 있어도 — 일은 돌고 있다, '답하지 못했어요 · 다시 보내 주세요'는 틀린 말(대조 2차)
    const mixed = await turn([{ calls: [{ name: "look_up", input: {} }, { name: "same_work", input: {} }] }]);
    assert.equal(mixed.calls, 1); assert.deepEqual(mixed.errors, [], "조용한 도구가 끝낸 차례에 실패 줄 없음"); assert.equal(mixed.final, "");
  });

  await rule("다) 도구가 쓴 한 줄이 있는데 AI 가 자리표시만 — 자리표시를 거두고 도구 줄을 말한다(실패 줄 아님)", async () => {
    for (const tail of [[next()], []]) {
      // 알림 줄(저장 알림) — 정해진 횟수만 더 부른 뒤(파) 끝내 글이 없으면 그 줄
      const got = await turn([{ calls: [{ name: "note_say", input: {} }] }, { text: "(답장 없음)", calls: tail }]);
      assert.equal(got.final, "적어 뒀어요.", `제안 ${tail.length}: 확정 답은 도구 줄`); assert.equal(got.streamed, "적어 뒀어요.", "화면 글에 자리표시가 없다");
      assert.deepEqual(got.errors, []); assert.equal(got.calls, 4, "보통 한 번 + 글만 한 번 더 부르고 멈춘다");
      // 알림이 아닌 도구 줄 — 다시 부르지 않고 그 줄(예전 그대로)
      const line = await turn([{ calls: [{ name: "answer_say", input: {} }] }, { text: "(답장 없음)", calls: tail }]);
      assert.equal(line.final, "세무사 신청: 아직 준비하고 있어요."); assert.equal(line.streamed, "세무사 신청: 아직 준비하고 있어요.", "화면 글에 자리표시가 없다");
      assert.deepEqual(line.errors, []); assert.equal(line.calls, 2);
    }
  });

  await rule("바) 보일 글로 본다 — 자리표시 · 도구 이름 문장 · 빈칸만 쓰고 제안만 부르면 '글 없음': 흘러나간 글을 거두고 한 번 더, 답 글이 깨끗하게(앞 빈칸 없음)", async () => {
    for (const said of ["(답장 없음)", "…", "web_search 도구로 찾아볼게요.", "suggest_next 를 부를게요.", "   "]) {
      const got = await turn([{ search: true, text: said, calls: [next()] }, { text: ANSWER, calls: [next()] }], { search: true });
      assert.equal(got.calls, 2, `${JSON.stringify(said)}: 한 번 더`);
      assert.equal(got.final, ANSWER, `${JSON.stringify(said)}: 확정 답은 두 번째 걸음 글 그대로`);
      assert.equal(got.streamed, ANSWER, `${JSON.stringify(said)}: 화면에 흘러나간 글도 답 글만`);
      assert.deepEqual(got.errors, []);
    }
  });

  await rule("나) 끝 그물은 모든 거르기 뒤 — 두 번째도 자리표시 · 거르면 비는 글 · 도구 없이 자리표시만: 흘러나간 글을 거두고 실패 줄(자리표시는 보이지 않는다)", async () => {
    const again = await turn([{ calls: [next()] }, { text: "(답장 없음)", calls: [next()] }, { text: "(답장 없음)" }]);
    assert.equal(again.calls, 3, "보통 한 번 + 글만 한 번"); assert.deepEqual(again.errors, [FAILED]); assert.equal(again.streamed, "", "화면 글에 '(답장 없음)'이 남지 않는다"); assert.equal(again.out.reason, "failed");
    assert.deepEqual(again.logs.map((row) => row.then), ["ask_again", "text_only", "failed"]);
    const filtered = await turn([{ calls: [next()] }, { text: "web_search 도구로 찾아볼게요.", calls: [next()] }, { text: "web_search 도구로 찾아볼게요." }]);
    assert.deepEqual(filtered.errors, [FAILED]); assert.equal(filtered.streamed, "");
    const bare = await turn([{ text: "(답장 없음)" }]);
    assert.equal(bare.calls, 1, "제안 부름이 없으면 다시 부를 자리가 없다"); assert.deepEqual(bare.errors, [FAILED]); assert.equal(bare.streamed, "");
  });

  await rule("모든 칸 — 손님 차례는 끝에 늘 보이는 것이 있다(조용히 닫는 차례만 빼고)", async () => {
    const shapes: Array<[string, Step[], { maxSteps?: number; search?: boolean }]> = [
      ["제안만", [{ calls: [next()] }], {}], ["검색 뒤 제안만", [{ search: true, calls: [next()] }], { search: true }], ["빈 답", [{}], {}], ["검색 뒤 빈 답", [{ search: true }], { search: true }],
      ["도구 뒤 제안만", [{ calls: [{ name: "look_up", input: {} }] }, { calls: [next()] }], {}], ["도구 뒤 빈 답", [{ calls: [{ name: "look_up", input: {} }] }, {}], {}],
      ["제안만 · 상한 1", [{ calls: [next()] }], { maxSteps: 1 }], ["제안만 두 번", [{ calls: [next()] }, { calls: [next()] }], {}],
      ["자리표시 + 제안", [{ text: "(답장 없음)", calls: [next()] }], {}], ["자리표시 두 번", [{ text: "(답장 없음)", calls: [next()] }, { text: "(답장 없음)", calls: [next()] }], {}],
      ["도구 이름 문장 + 제안", [{ text: "web_search 도구로 찾아볼게요.", calls: [next()] }], {}], ["자리표시만", [{ text: "(답장 없음)" }], {}], ["빈칸만", [{ text: "  " }], {}],
      ["검색 뒤 거를 글 두 번", [{ search: true, text: "suggest_next 를 부를게요.", calls: [next()] }, { text: "web_search 다시 할게요.", calls: [next()] }], { search: true }],
    ];
    for (const [name, steps, options] of shapes) {
      const got = await turn(steps.map((step) => ({ ...step })), options);
      assert.ok(seen(got), `${name}: 화면에 아무것도 없다`);
    }
  });

  await rule("마) AI 에게도 — suggest_next 설명에 '답 글 먼저'(표 answerFirst) · 다시 부를 때 말은 표 noAnswerNote 한 곳", () => {
    assert.ok(typeof NEXT_SAY.answerFirst === "string" && NEXT_SAY.answerFirst.length > 20 && NEXT_SAY_TOOL.description.includes(NEXT_SAY.answerFirst), "도구 설명에 표의 answerFirst");
    assert.equal(NO_ANSWER_NOTE, NEXT_SAY.noAnswerNote);
    assert.ok(/Write your answer/.test(NO_ANSWER_NOTE), "답을 쓰라는 말");
    const engine = read("lib/talk/engine.ts");
    assert.ok(!/Write your answer/.test(engine), "엔진에 말을 적지 않는다(표 한 곳)");
    assert.ok(read("scripts/reliability-tests.mts").includes(`suites.push("rule-no-silent-answer")`), "신뢰성 시험에 등록");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nall ok");
}

main().catch((error) => { console.error(error); process.exit(1); });
