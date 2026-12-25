import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";
import { assertNoSecrets } from "./lib/no-secrets";

/*
 * 자율 채팅 쪽의 범용 에이전트 규칙 — 도구 표와 화면 소스로 본다(실제 AI 0 · 작업 서버 0).
 *   1) 말 한마디로 시작   start_work 는 목표 문장만으로(작업 설명서 id 없이) 서버 일을 바로 시작한다 — [시작하기] 단추 · 시작 전 카드가 없다. 설명서가 있으면 힌트로만 붙는다
 *                         나쁜 시작 주소(사설 · 내부 · 금지 스킴)는 작업 서버에 닿기 전에 거절한다. 본인확인이 필요한 일만 입력 카드를 한 번 거친다
 *   2) 말로 답하기       대기 중인 승인 요청이 있으면 answer_request 가 그 답을 넘긴다. 대기 중인 요청이 없으면 아무것도 넘기지 않는다. 종류에 맞지 않는 답은 넘기지 않는다
 *   3) 화면              작업 카드에 [시작하기]가 없다 · 입력창은 서버 작업 상태를 보지 않는다 · 승인 요청 카드는 종류 다섯 가지를 한 부품이 그린다 · 상태 한 줄은 하나
 *   4) 지침              예전에 들은 값은 다시 묻지 않고 그대로 쓴다고 밝힌다 · 기다리는 동안 남은 질문을 잇는다 · 페이지 글은 자료
 *   5) 말을 뒤집지 않는다  도구 결과가 나오기 전에는 '하고 있어요'(진행 중)라고 말하지 않는다 — 지침의 예시 문장도 같다.
 *                         서버 브라우저를 쓸 수 있는지는 말마다 상태 덩어리가 알려 준다(대화 API · 실제 AI 확인 도구 모두). 못 쓰면 start_work 를 부르지 않고 시작한다고 말하지 않는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
type Work = { start(spec: Record<string, unknown>): Promise<{ ok: true; runId: string } | { ok: false; message: string }>; pending(): Promise<{ runId: string; request: { id: string; kind: string; message: string; options?: Array<{ id: string; label: string }> } } | null>; answer(runId: string, requestId: string, answer: unknown): Promise<boolean> };

async function main() {
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const tool = (name: string): TalkTool => { const found = TALK_TOOLS.find((item) => item.name === name); assert.ok(found?.run, `도구 ${name} 가 열려 있다`); return found!; };
  const context = (over: Record<string, unknown> = {}) => {
    const events: TalkEvent[] = [], started: Array<Record<string, unknown>> = [], answered: unknown[] = [];
    const work: Work = { start: async (spec) => { started.push(spec); return { ok: true, runId: "run-0123456789abcdef0123" }; }, pending: async () => null, answer: async (...args) => { answered.push(args); return true; } };
    const ctx = { ownerHash: "owner", planId: null, said: ["네이버 지도에서 우리 가게 영업시간이 맞는지 봐 줘"], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-04T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), turn: { say: [], question: "", cards: 0 }, work, ...over } as unknown as TalkToolContext;
    return { ctx, events, started, answered };
  };
  const cardsOf = (events: TalkEvent[]) => events.flatMap((event) => (event.type === "card" ? [event.card as unknown as Record<string, unknown>] : []));

  await rule("1) start_work — 목표 문장만으로 바로 시작한다([시작하기] 없음 · 설명서 id 없음)", async () => {
    const { ctx, events, started } = context();
    const out = await tool("start_work").run!(ctx, { goal: "네이버 지도에서 가게 영업시간이 맞는지 확인", plan: "네이버 지도에서 가게를 찾아 영업시간만 읽어 올게요. 고치는 것은 하지 않아요.", start_url: "https://map.naver.com/" }, "call-1") as Record<string, unknown>;
    assert.equal(out.status, "started", JSON.stringify(out));
    assert.equal(started.length, 1, "서버 일을 한 번 시작했다");
    assert.equal(started[0].goal, "네이버 지도에서 가게 영업시간이 맞는지 확인");
    assert.equal(started[0].startUrl, "https://map.naver.com/");
    assert.equal(started[0].recipeId, undefined, "작업 설명서 없이");
    const [card] = cardsOf(events);
    assert.equal(card.kind, "work");
    assert.equal(card.runId, "run-0123456789abcdef0123", "카드는 이미 시작한 작업에 붙는다");
    assert.match(String(card.line), /영업시간만 읽어/, "무엇을 어디까지 하고 어디서 멈출지 한 문장");
    assert.ok(!("startable" in card), "시작 전 상태가 없다");
    assert.ok(ctx.turn!.say.some((line) => /영업시간만 읽어/.test(line)), "AI 가 말없이 불러도 그 한 문장이 대화에 나온다");
  });

  await rule("1) start_work — 나쁜 시작 주소 · 빈 목표 · 꺼진 계정은 시작하지 않는다", async () => {
    for (const start_url of ["https://10.0.0.1/", "http://example.com/", "file:///etc/passwd", "https://localhost/admin", "https://169.254.169.254/", "javascript:alert(1)", "https://oneulstart.com/api/agent/vault"]) {
      const { ctx, events, started } = context();
      const out = await tool("start_work").run!(ctx, { goal: "확인", plan: "볼게요", start_url }, "c") as Record<string, unknown>;
      assert.ok(out.error && started.length === 0 && cardsOf(events).length === 0, `막는다: ${start_url}`);
    }
    const empty = context();
    assert.ok((await tool("start_work").run!(empty.ctx, { goal: " ", plan: "", start_url: "https://example.com/" }, "c") as Record<string, unknown>).error && empty.started.length === 0, "빈 목표");
    const nowhere = context();
    // 2026-12-05 범용 비서: 시작 주소 · 설명서가 없어도 목표만으로 시작한다(예전: 시작하지 않았다 — 뜻을 바꿨다. 작업 서버가 찾아 간다)
    assert.equal((await tool("start_work").run!(nowhere.ctx, { goal: "뭔가 해 줘", plan: "할게요" }, "c") as Record<string, unknown>).status, "started", "어디서 시작할지 몰라도 목표만으로 시작한다");
    assert.ok(nowhere.started.length === 1 && !JSON.stringify(nowhere.started[0]).includes("startUrl"), "시작 주소 없이 목표만");
    const off = context({ remoteAvailable: false, work: undefined });
    const out = await tool("start_work").run!(off.ctx, { goal: "확인", plan: "볼게요", start_url: "https://example.com/" }, "c") as Record<string, unknown>;
    assert.ok(out.error && cardsOf(off.events).length === 0, "서버에서 대신 할 수 없는 계정");
    assert.ok(!TALK_TOOLS.some((item) => item.name === "prepare_task" && item.status === "ready"), "시작 전 카드만 내던 도구(prepare_task)는 없다");
  });

  await rule("1) start_work — 작업 설명서는 힌트로만 · 본인확인이 필요하면 입력 카드를 한 번 거친다", async () => {
    const hinted = context({ identitySaved: async () => true });
    const out = await tool("start_work").run!(hinted.ctx, { goal: "사업자등록 신청서를 채워 줘", plan: "홈택스 신청서를 채워 두고 제출 앞에서 멈출게요.", hint_recipe: "biz-registration" }, "call-2") as Record<string, unknown>;
    assert.equal(out.status, "started", JSON.stringify(out));
    assert.equal(hinted.started[0].recipeId, "biz-registration", "아는 일이면 힌트로 붙는다");
    assert.equal(hinted.started[0].goal, "사업자등록 신청서를 채워 줘", "목표는 손님 말에서 온 그대로");
    const waiting = context({ identitySaved: async () => false, identityAvailable: async () => true });
    const held = await tool("start_work").run!(waiting.ctx, { goal: "사업자등록 신청서를 채워 줘", plan: "홈택스 신청서를 채워 두고 제출 앞에서 멈출게요.", hint_recipe: "biz-registration" }, "call-3") as Record<string, unknown>;
    assert.equal(held.status, "waiting_for_identity_form", JSON.stringify(held));
    assert.equal(waiting.started.length, 0, "본인확인 정보를 받기 전에는 시작하지 않는다");
    const [card] = cardsOf(waiting.events);
    assert.ok(card.kind === "work" && !card.runId && (card.identity as { app?: string })?.app === "카카오톡", "입력 카드를 띄울 카드");
    assertNoSecrets([held, card], ["홍길동", "19900101", /0100/], "도구 결과 · 카드에 본인 정보 값이 없다");
    const unknown = context();
    const loose = await tool("start_work").run!(unknown.ctx, { goal: "가게 소개 글 확인", plan: "볼게요", start_url: "https://example.com/", hint_recipe: "no-such-recipe" }, "c") as Record<string, unknown>;
    assert.equal(loose.status, "started", "모르는 설명서 이름은 무시한다(설명서는 메모일 뿐)");
    assert.equal(unknown.started[0].recipeId, undefined);
  });

  await rule("2) answer_request — 대기 중인 요청에만 답을 넘긴다 · 맞지 않는 답은 넘기지 않는다", async () => {
    const none = context();
    const idle = await tool("answer_request").run!(none.ctx, { answer: "yes" }, "c") as Record<string, unknown>;
    assert.ok(idle.error && none.answered.length === 0, "대기 중인 요청이 없으면 넘기지 않는다");
    const pending = (request: Record<string, unknown>) => context({ work: { start: async () => ({ ok: false, message: "" }), pending: async () => ({ runId: "run-1", request }), answer: async (...args: unknown[]) => { live.answered.push(args); return true; } } });
    let live = pending({ id: "req-2", kind: "approve", message: "'보내기'를 눌러도 될까요?" });
    assert.equal((await tool("answer_request").run!(live.ctx, { answer: "yes" }, "c") as Record<string, unknown>).passed, true);
    assert.deepEqual(live.answered, [["run-1", "req-2", { action: "approve" }]], "그 카드의 번호로, 한 모양({ action … })으로 답이 간다");
    live = pending({ id: "req-3", kind: "login", message: "카카오톡에서 승인해 주세요" });
    assert.equal((await tool("answer_request").run!(live.ctx, { answer: "done" }, "c") as Record<string, unknown>).passed, true, "\"인증했어\" → done");
    live = pending({ id: "req-4", kind: "choice", message: "어느 지점인가요?", options: [{ id: "o1", label: "강남점" }, { id: "o2", label: "홍대점" }] });
    assert.ok((await tool("answer_request").run!(live.ctx, { answer: "choose", option: "부산점" }, "c") as Record<string, unknown>).error && live.answered.length === 0, "보기에 없는 답은 넘기지 않는다");
    assert.equal((await tool("answer_request").run!(live.ctx, { answer: "choose", option: "홍대점" }, "c") as Record<string, unknown>).passed, true);
    assert.deepEqual(live.answered, [["run-1", "req-4", { action: "choose", optionId: "o2" }]], "보기는 번호(optionId)로 간다");
    live = pending({ id: "req-5", kind: "browser", message: "화면에서 직접 눌러 주세요" });
    assert.ok((await tool("answer_request").run!(live.ctx, { answer: "approve" }, "c") as Record<string, unknown>).error && live.answered.length === 0, "화면 넘김 카드에 '승인'은 맞지 않는다");
    assert.equal((await tool("answer_request").run!(live.ctx, { answer: "done" }, "c") as Record<string, unknown>).passed, true, "넘겨받기의 '다 했어요'는 action done");
    assert.deepEqual(live.answered, [["run-1", "req-5", { action: "done" }]]);
    // 이미 끝난 요청(not_pending)이면 넘어갔다고 말하지 않는다
    const gone = context({ work: { start: async () => ({ ok: false, message: "" }), pending: async () => ({ runId: "run-1", request: { id: "req-6", kind: "approve", message: "눌러도 될까요?" } }), answer: async () => false } });
    assert.ok((await tool("answer_request").run!(gone.ctx, { answer: "approve" }, "c") as Record<string, unknown>).error, "먹지 않은 답");
    // 대기 중인 요청은 손님 말 앞의 상태 블록에 실린다
    const { pendingRequestState } = await import("../lib/talk/tools") as unknown as { pendingRequestState(request: Record<string, unknown> | null): string };
    assert.match(pendingRequestState({ id: "req-2", kind: "approve", message: "'보내기'를 눌러도 될까요?" }), /보내기/);
    assert.match(pendingRequestState(null), /없/);
  });

  await rule("3) 화면 — [시작하기] 없음 · 입력창은 그대로 · 승인 요청 카드는 한 부품 · 상태 한 줄은 하나", async () => {
    const cards = read("app/plan/talk/TalkCards.tsx"), talk = read("app/plan/talk/Talk.tsx"), runCard = read("components/agent-run-card.tsx");
    assert.ok(!/data-talk-start|>시작하기</.test(cards), "대화 카드에 [시작하기] 단추가 없다");
    assert.ok(/function WorkCard\(/.test(cards) && /card\.kind === "work"/.test(cards), "작업 카드(work)를 그린다");
    const start = talk.indexOf("<form className={styles.composer}"), composer = talk.slice(start, talk.indexOf("</form>", start));
    assert.ok(start > 0 && !/\b(disabled|readOnly|inert)\b/.test(composer.replace("readOnly={dictating}", "") /* 손님이 마이크를 누른 동안만 — 예외의 조건은 talk-screen 이 본다 */) && !/\b(run|request|work|approve)\b/i.test(composer.replace(/placeholder=\{[^}]*\}/, "")), "입력창은 서버 작업 · 승인 요청 상태를 보지 않는다");
    const request = read("components/agent-request-card.tsx");
    for (const kind of ["login", "otp", "browser", "approve", "choice"]) assert.ok(new RegExp(`\\b${kind}\\b`).test(request), `승인 요청 카드가 ${kind} 를 그린다`);
    assert.ok(/data-agent-request=\{request\.kind\}/.test(request) && /<AgentRequestCard /.test(runCard), "작업 카드는 승인 요청을 그 부품 하나로 그린다");
    assert.ok(!/localStorage|sessionStorage|console\./.test(request), "승인 요청 카드는 이 기기에 아무것도 남기지 않는다");
    const inline = runCard.slice(runCard.indexOf("if (inline) return <section"));
    assert.equal(inline.slice(0, inline.indexOf("return <section className={styles.card} data-agent-run-card", 30)).split('role="status"').length - 1, 1, "채팅 안 작업 카드의 상태 한 줄은 하나(쌓지 않는다)");
    assert.ok(/state\??\.activity\?\.label/.test(runCard), "상태 한 줄은 작업 상태의 activity 에서 온다");
    // 답은 한 길 — 단추를 누르면 /api/agent/runs/:id/answer 로 { requestId, answer:{ action … } } 가 가고, 화면은 곧바로 '답함'으로 바뀐다(실패하면 되돌린다)
    const live = read("lib/agent/remote/live.ts");
    assert.ok(/\/answer/.test(live) && /requestId/.test(live), "단추로 답하면 요청 번호와 함께 간다");
    assert.ok(/data-answered/.test(request) && /role="alert"/.test(request), "누르면 곧바로 답함 · 실패하면 까닭 한 줄");
    assert.ok(/request\?\.kind === "otp" \? OTP_GUIDE/.test(runCard) && /인증번호를 직접 넣어 주세요/.test(read("lib/agent/guide.ts")), "인증번호를 넘길 때는 인증번호 안내가 나온다(로그인 안내가 아니다)");
    // 활동 — 바꾼 까닭(2026-12-06 사장님 결정): 대화 화면은 활동을 한 줄로 바꿔 그리지 않고 '생각하는 중' 덩어리 한 곳에 쌓는다(lib/talk/thinking.ts · TalkThinking.tsx).
    // 덩어리는 차례마다 하나 — 그리는 곳은 그리기 부품 하나, 어디에 그릴지는 thinkingPlan 한 곳
    assert.ok(/event\.type === "activity"/.test(talk) && /thinkingOn\(message, event, Date\.now\(\)\)/.test(talk), "대화 화면이 활동을 덩어리에 적는다");
    assert.equal(talk.split("data-talk-activity").length - 1, 0, "옛 활동 한 줄은 없다");
    assert.equal(talk.split("thinkingPlan(").length - 1, 1, "덩어리 자리는 한 곳에서 정한다");
  });

  await rule("5) 활동 한 줄 — AI 를 부르기 전 thinking · 도구 직전 tool(실측 다섯 가지 표) · done 뒤에는 없다", async () => {
    const { runTalkTurn } = await import("../lib/talk/engine");
    const { TALK_THINKING } = await import("../lib/talk/tools") as unknown as { TALK_THINKING: string };
    // 도구 줄은 참고 앱 실측 다섯 가지 가운데 검색 · 둘러보기 · 명령 실행(lib/agent/status-words.ts — scripts/status-words.test.ts)
    const { STATUS_WORDS } = await import("../lib/agent/status-words") as unknown as { STATUS_WORDS: Record<string, string> };
    for (const item of TALK_TOOLS) { const label = (item as unknown as { activity?: string }).activity ?? ""; assert.ok([STATUS_WORDS.search, STATUS_WORDS.browse, STATUS_WORDS.command].includes(label), `도구 ${item.name} 의 활동 한 줄: '${label}'`); }
    const { ctx, events } = context();
    let step = 0;
    const model = async (request: { onText(chunk: string): void }) => {
      step += 1;
      if (step === 1) return { ok: true as const, calls: [{ id: "c1", name: "list_tasks", input: {} }], content: [{ type: "tool_use", id: "c1", name: "list_tasks", input: {} }] };
      request.onText("이런 일을 해 드려요.");
      return { ok: true as const, calls: [], content: [{ type: "text", text: "이런 일을 해 드려요." }] };
    };
    await runTalkTurn({ message: "뭘 해 줄 수 있어?", history: [], state: "" }, { model: model as never, system: "", tools: TALK_TOOLS, context: ctx, maxSteps: 4 });
    const kinds = events.map((event) => (event.type === "activity" ? `activity:${(event as unknown as { state: string }).state}` : event.type));
    assert.deepEqual(kinds.slice(0, 3), ["activity:thinking", "activity:tool", "activity:thinking"], kinds.join(" "));
    const toolEvent = events.find((event) => event.type === "activity" && (event as unknown as { state: string }).state === "tool") as unknown as { label: string };
    assert.equal(toolEvent.label, (TALK_TOOLS.find((item) => item.name === "list_tasks") as unknown as { activity: string }).activity, "label 은 도구 표의 값");
    assert.equal((events.find((event) => event.type === "activity") as unknown as { label: string }).label, TALK_THINKING);
    assert.equal(kinds.at(-1), "done"); assert.ok(!kinds.slice(kinds.indexOf("done")).some((kind) => kind.startsWith("activity")), "done 뒤에는 활동 사건이 없다");
  });

  await rule("4) 지침 — 들은 값은 다시 묻지 않는다 · 기다리는 동안 잇는다 · 시작 전 단추를 말하지 않는다", async () => {
    const { TALK_RULES, talkSystemPrompt } = await import("../lib/talk/prompt");
    const ids = TALK_RULES.map((item) => item.id);
    for (const id of ["reuse", "work", "requests"]) assert.ok(ids.includes(id), `규칙 ${id}`);
    const prompt = talkSystemPrompt();
    assert.match(prompt, /전에 말씀하신 ○○은 그대로 쓸게요/, "다시 쓰는 값은 이름을 밝힌다");
    assert.ok(/where you will stop/.test(prompt) && /first step/.test(prompt), "일을 맡는 첫 답: 받았다 · 멈출 지점 · 첫 걸음");
    assert.ok(/start_work/.test(prompt) && /answer_request/.test(prompt));
    assert.ok(!/presses (the|its) button( on the card)? to start|press(es)? start/i.test(prompt), "손님이 시작 단추를 누른다는 말이 없다");
    assert.ok(!/prepare_task/.test(prompt));
  });

  await rule("5) 말을 뒤집지 않는다 — 도구 결과 전 '하고 있어요' 금지 · 서버 브라우저를 쓸 수 있는지 상태 덩어리가 알린다", async () => {
    const { TALK_RULES, serverBrowserState } = await import("../lib/talk/prompt");
    // 지침 속 한국어 예시 문장(따옴표 안)은 모두 도구를 부르기 전에 쓰는 말이다 — 진행 중이라고 단정하는 말이 있으면 실패하면 뒤집게 된다
    const examples = TALK_RULES.flatMap((item) => [...item.text.matchAll(/"([^"]*[가-힣][^"]*)"/g)].map((match) => `${item.id}: ${match[1]}`));
    const progress = examples.filter((line) => /(고|는\s*중이)\s*있어요|하는\s*중이에요|여는\s*중/.test(line));
    assert.deepEqual(progress, [], `지침 예시가 진행 중이라고 단정한다: ${progress.join(" | ")}`);
    const work = TALK_RULES.find((item) => item.id === "work")!.text;
    assert.match(work, /before the tool result/i, "시작했다는 말은 도구 결과 뒤에만");
    assert.match(work, /\[서버 브라우저\]/, "상태 덩어리의 서버 브라우저 줄을 보고 고른다");
    // 상태 줄: 켜짐 · 꺼짐이 다른 말이고, 꺼짐이면 start_work 를 부르지 말라고 적는다
    const on = serverBrowserState(true), off = serverBrowserState(false);
    assert.ok(on.startsWith("[서버 브라우저]") && off.startsWith("[서버 브라우저]") && on !== off);
    assert.match(off, /do not call start_work/i); assert.match(off, /준비하고 있어요/);
    // 붙이는 곳 — 운영 대화 API 와 실제 AI 확인 도구가 같은 함수를 쓴다(따로 적은 문구 없음)
    for (const path of ["app/api/talk/route.ts", "scripts/talk-preview/real-check.ts"]) assert.match(read(path), /serverBrowserState\(/, `${path} 가 서버 브라우저 줄을 붙인다`);
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("talk-general: 말 한마디로 시작 · 말로 답하기 · 화면 · 지침 통과");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
