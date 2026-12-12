import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkCard, TalkEvent, TalkMessage } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: AI 차례가 끝났고 손님이 눌러야 할 것(카드 · 보기 칩)이 없으면 마지막 답 아래 다음 말 2~3개가 칩으로 붙는다 — 판정은 코드가 차례 끝에(2026-12-12 사장님 '채팅이 끝나면 그다음 채팅을 유도하는 형태').
 *   값은 AI 가 같은 응답에서 suggest_next 로 함께 낸다(AI 추가 호출 0) · 값이 없거나 거른 뒤 둘이 안 되면 붙이지 않는다(지어낸 뻔한 줄 없음)
 *   칩 줄은 보기 칩과 같은 줄(누르면 손님 말) · 값은 next 사건 · TalkMessage.next · 기기 저장 · 서버 기록 meta.next(표 변경 없음) — 새 답이 오면 옛 칩은 사라진다(마지막 답에만)
 * 칸: 끝 종류(말로 끝남 · 제안만 부름 · 도구 뒤 이어 씀 · 멈춤 · 결과 차례 · 첫마디 · 걸음 상한 · 실패 · 할 말 없음 · 고정 질문)
 *   (결과 차례 · 예약 실행에는 제안 도구를 주지 않는다 — deps.nextSay 는 손님 대화 차례만)
 *   × 이 차례의 카드(없음 · 누를 카드 · 보기만 하는 카드 · 보기 칩) × 값(좋음 · 없음 · 나쁨 · 낡음)
 * 표: data/talk/next-say.json · 판정 lib/talk/next-say.ts · 엔진 lib/talk/engine.ts · 가짜 AI 대본(실제 AI 0원)
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

type Call = ToolTurnResult["calls"][number];
type Step = { text?: string; calls?: Array<Omit<Call, "id"> & { id?: string }>; fail?: boolean };
let ids = 0;
const result = (step: Step): ToolTurnResult => step.fail
  ? { ok: false, content: [], text: "", calls: [], stopReason: null, usage: null, failure: "unavailable" }
  : { ok: true, content: [], text: step.text ?? "", calls: (step.calls ?? []).map((call) => ({ id: call.id ?? `call-${++ids}`, ...call })), stopReason: step.calls?.length ? "tool_use" : "end_turn", usage: null };

const GOOD = ["마포구 말고 서대문구도 찾아줘", "준비 서류도 알려줘", "월세 시세도 알려줘"];
const SAID = "망원동 공유오피스 가격 찾아줘";
const next = (says: unknown = GOOD) => ({ name: "suggest_next", input: { says } });

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { NEXT_SAY, cleanNextSays, nextSayFor, cardWaits } = await import("../lib/talk/next-say").catch(() => ({} as never));
  const { NO_AI_TURNS } = await import("../lib/talk/no-ai-turns");
  const cardText = JSON.parse(read("data/talk/card-text.json")) as { kinds: Record<string, string[]> };

  /*
   * 가짜 도구 — 운영 도구와 같은 길(context.emit · ends)로 카드 · 보기 · 멈춤을 낸다
   */
  const waitCard: TalkCard = { kind: "login", id: "c-login", title: "홈택스 로그인", line: "로그인이 필요해요", site: "홈택스" };
  const freeCard = { kind: "link", id: "c-link", title: "example.com", line: "example.com", url: "https://example.com" } as TalkCard;
  const tools: TalkTool[] = [
    { name: "show_wait", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { context.emit({ type: "card", card: waitCard }); return { shown: true }; } },
    { name: "show_free", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { context.emit({ type: "card", card: freeCard }); return { shown: true }; } },
    { name: "offer_choices", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, ends: true, async run(context) { context.emit({ type: "choices", options: ["강남점", "홍대점"] }); return { shown: 2 }; } },
    { name: "look_up", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run() { return { found: 3 }; } },
    { name: "stop_work", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, ends: (out) => (out as { stopped?: unknown }).stopped === true, async run(context) { context.turn?.tail?.push("하던 일을 멈췄어요."); return { stopped: true }; } },
    { name: "opening", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async run(context) { if (context.turn) context.turn.opening = true; return { opening: true }; } },
  ];
  const fixedTool: TalkTool = { name: "fixed_ask", status: "ready", activity: "생각하는 중" as never, when: "", description: "", input_schema: { type: "object" }, async before(context) { context.turn?.tail?.push("어떤 문서에 서명을 받을까요?"); return { narrated: true }; } };

  /** 한 차례 — 나간 보기 칩 · AI 부른 수 · 끝 */
  async function turn(steps: Step[], options: { message?: string; shown?: string[]; history?: Array<{ role: "user" | "assistant"; text: string }>; extra?: TalkTool[]; maxSteps?: number; report?: boolean; off?: boolean } = {}) {
    const events: TalkEvent[] = [];
    let calls = 0;
    const definitions: string[][] = [];
    const model: TalkModel = async (request) => { calls += 1; definitions.push(request.tools.map((tool) => tool.name)); const step = steps.shift() ?? { text: "" }; if (step.text) request.onText(step.text); return result(step); };
    const context = { ownerHash: "rule-next-say", planId: null, said: [], store: {} as never, remoteAvailable: false, now: () => new Date("2026-12-12T03:00:00Z"), emit: (event: TalkEvent) => { events.push(event); }, ...(options.shown ? { lastChoices: options.shown } : {}) } as unknown as TalkToolContext;
    const out = await runTalkTurn({ message: options.message ?? SAID, history: options.history ?? [], state: "[지금 상태] 사업 없음", ...(options.report ? { fallback: "" } : {}) }, { ...(options.off ? {} : { nextSay: true }), model, system: "s", tools: [...(options.extra ?? []), ...tools], context, maxSteps: options.maxSteps ?? 4 });
    const chips = events.flatMap((event) => (event.type === "choices" ? [event.options] : event.type === "next" ? [event.says] : []));
    const nexts = events.filter((event) => event.type === "next").length;
    const final = events.find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
    return { chips, nexts, calls, out, final, definitions, events };
  }

  await rule("0) 표 한 곳 — 카드 종류 모두(card-text kinds 와 같음) · 끝 꼴마다 붙임/안 붙임 + 까닭 · AI 를 부르지 않는 차례 종류 모두 · 거르기 까닭 모두", () => {
    assert.ok(NEXT_SAY, "data/talk/next-say.json · lib/talk/next-say.ts 가 있다");
    assert.deepEqual(Object.keys(NEXT_SAY.cards).sort(), Object.keys(cardText.kinds).sort(), "카드 종류마다 누를 것인가가 표에 있다");
    for (const [kind, row] of Object.entries(NEXT_SAY.cards as Record<string, { waits: string; why: string }>)) { assert.ok(["waits", "free", "field"].includes(row.waits), `${kind}: waits | free | field`); assert.ok(row.why.length > 8, `${kind}: 까닭`); }
    const codes = new Set(NEXT_SAY.ends.map((row: { code: string }) => row.code));
    for (const code of ["shown", "report", "card", "choices", "opening", "steps", "failed", "silent", "fixed", "missing", "bad", "no-ai"]) assert.ok(codes.has(code), `끝 꼴 ${code} 가 표에 있다`);
    for (const row of NEXT_SAY.ends as Array<{ attach: string; why: string }>) { assert.ok(["values", "never"].includes(row.attach)); assert.ok(row.why.length > 8, "까닭"); }
    const noAi = NEXT_SAY.ends.find((row: { code: string }) => row.code === "no-ai") as { turns?: string[] };
    for (const item of NO_AI_TURNS) assert.ok(noAi.turns?.includes(item.kind), `AI 0회 차례 ${item.kind} 가 표(no-ai turns)에 — 새 종류는 붙일지 정해 넣는다`);
    assert.ok(NEXT_SAY.min >= 2 && NEXT_SAY.max <= 3, "2~3개");
  });

  await rule("1) 말로 끝남 × 카드 없음 × 좋은 값 — 같은 응답의 제안으로 칩 2~3개, AI 는 한 번만 부른다", async () => {
    const got = await turn([{ text: "망원동에서 가격을 공개한 곳은 세 곳이에요.", calls: [next()] }]);
    assert.equal(got.calls, 1, "제안만 부른 걸음은 결과를 다시 주려고 AI 를 또 부르지 않는다(추가 호출 0)");
    assert.deepEqual(got.chips, [GOOD], "거른 값 그대로 칩");
    assert.ok(got.definitions[0].includes("suggest_next"), "AI 에게 제안 도구가 늘 간다");
    assert.equal(got.out.reason, "end");
    assert.ok(!/suggest_next/.test(got.final), "확정 답에 도구 이름 없음");
  });

  await rule("2) 말로 끝남 × 카드 없음 × 값 없음 — 칩 없음(지어내지 않는다)", async () => {
    const got = await turn([{ text: "망원동에서 가격을 공개한 곳은 세 곳이에요." }]);
    assert.deepEqual(got.chips, []);
    assert.equal(nextSayFor({ end: "end", cards: [], choices: false, final: "답", raw: undefined, message: SAID }).why, "missing");
  });

  await rule("3) 나쁜 값 — 거른 뒤 둘이 안 되면 칩 없음 · 하나만 나쁘면 나머지 둘", async () => {
    const bad = await turn([{ text: "세 곳이에요.", calls: [next(["더 궁금한 점이 있으신가요?", "고마워요", SAID])] }]);
    assert.deepEqual(bad.chips, [], "뻔한 말 · 손님 말 되풀이뿐이면 붙이지 않는다");
    const mixed = await turn([{ text: "세 곳이에요.", calls: [next(["준비 서류도 알려줘", "확인해 보세요", "월세 시세도 알려줘"])] }]);
    assert.deepEqual(mixed.chips, [["준비 서류도 알려줘", "월세 시세도 알려줘"]]);
    const junk = await turn([{ text: "세 곳이에요.", calls: [next("준비 서류도 알려줘")] }]);
    assert.deepEqual(junk.chips, [], "배열이 아닌 값");
  });

  await rule("4) 누를 카드가 있으면(로그인 · 승인 · 신청 …) 값이 좋아도 칩 없음 · 보기만 하는 카드(링크 · 비교 · 결과)는 칩", async () => {
    const wait = await turn([{ text: "홈택스 로그인이 필요해요.", calls: [{ name: "show_wait", input: {} }, next()] }, { text: "" }]);
    assert.deepEqual(wait.chips, [], "로그인 카드");
    const free = await turn([{ text: "찾은 사이트예요.", calls: [{ name: "show_free", input: {} }, next()] }, { text: "", calls: [next(["준비 서류도 알려줘", "다른 동네도 찾아줘"])] }]);
    assert.deepEqual(free.chips, [["준비 서류도 알려줘", "다른 동네도 찾아줘"]], "링크 카드 뒤 — 마지막 걸음의 제안");
  });

  await rule("5) 보기 칩(offer_choices)을 낸 차례 — 다음 말 칩을 겹치지 않는다(칩 줄은 하나)", async () => {
    const got = await turn([{ text: "어느 지점으로 할까요?", calls: [{ name: "offer_choices", input: {} }, next()] }]);
    assert.deepEqual(got.chips, [["강남점", "홍대점"]], "보기만");
    assert.equal(got.nexts, 0);
  });

  await rule("6) 도구 뒤 이어 쓴 답 — 제안 뒤에 새 글이 나왔고 다시 제안하지 않았으면 낡은 값(칩 없음) · 다시 제안하면 그 값", async () => {
    const stale = await turn([{ text: "찾아볼게요.", calls: [{ name: "look_up", input: {} }, next(["옛 제안 하나 줘", "옛 제안 둘 줘"])] }, { text: "세 곳을 찾았어요." }]);
    assert.equal(stale.calls, 2);
    assert.deepEqual(stale.chips, [], "글 앞의 제안은 이 답의 것이 아니다");
    const fresh = await turn([{ text: "찾아볼게요.", calls: [{ name: "look_up", input: {} }] }, { text: "세 곳을 찾았어요.", calls: [next()] }]);
    assert.deepEqual(fresh.chips, [GOOD]);
    assert.equal(fresh.calls, 2, "마지막 걸음이 제안만이면 AI 를 더 부르지 않는다");
    const tail = await turn([{ text: "세 곳을 찾았어요.", calls: [{ name: "look_up", input: {} }, next()] }, { text: "" }]);
    assert.deepEqual(tail.chips, [GOOD], "제안 뒤 글 없이 끝나면 그 제안");
  });

  await rule("7) 멈춤('그만') — 멈춤 한 줄 뒤에도 AI 가 같은 응답에서 준 제안은 붙는다 · 없으면 없음", async () => {
    const with_ = await turn([{ text: "", calls: [{ name: "stop_work", input: {} }, next(["조건 바꿔서 다시 해줘", "지금까지 찾은 것 보여줘"])] }], { message: "그만" });
    assert.ok(with_.final.includes("멈췄어요"));
    assert.deepEqual(with_.chips, [["조건 바꿔서 다시 해줘", "지금까지 찾은 것 보여줘"]]);
    const without = await turn([{ text: "", calls: [{ name: "stop_work", input: {} }] }], { message: "그만" });
    assert.deepEqual(without.chips, []);
  });

  await rule("8) 결과 차례 · 예약 실행(deps.nextSay 없음) — 제안 도구를 주지 않고 칩도 없다 · 대화 API 는 손님 대화 차례에만 켠다", async () => {
    const got = await turn([{ text: "가격을 공개한 곳 세 곳을 찾았어요." }], { report: true, maxSteps: 1, off: true });
    assert.ok(!got.definitions[0].includes("suggest_next"), "도구 목록에 없다(결과 차례의 도구는 표 하나뿐 — talk-result-cards 3)");
    assert.deepEqual(got.chips, []);
    const route = read("app/api/talk/route.ts");
    assert.match(route, /nextSay: !\(report && !otherWay\)/, "대화 API — 결과 차례가 아닌 손님 차례에 켠다");
  });

  await rule("9) 사업 첫마디(질문마다 보기 셋) — 칩 없음", async () => {
    const got = await turn([{ text: "꽃집을 여시려는군요.\n1. 손님은 누가 될까요? (동네 주민 · 직장인 · 온라인 손님)", calls: [{ name: "opening", input: {} }, next(["동네 주민이요", "직장인이요"])] }], { message: "꽃집을 열고 싶어요" });
    assert.deepEqual(got.chips, []);
  });

  await rule("10) 걸음 상한 · AI 실패 · 할 말 없음 · 코드 고정 질문 — 칩 없음", async () => {
    const steps = await turn([{ text: "찾아볼게요.", calls: [{ name: "look_up", input: {} }, next()] }, { text: "", calls: [{ name: "look_up", input: {} }] }], { maxSteps: 2 });
    assert.equal(steps.out.reason, "steps"); assert.deepEqual(steps.chips, []);
    const failed = await turn([{ fail: true }]);
    assert.equal(failed.out.reason, "failed"); assert.deepEqual(failed.chips, []);
    const silent = await turn([{ text: "", calls: [next()] }]);
    assert.deepEqual(silent.chips, [], "말풍선 없는 차례에 칩만 남지 않는다");
    const fixed = await turn([], { extra: [fixedTool] });
    assert.equal(fixed.calls, 0); assert.deepEqual(fixed.chips, []);
  });

  await rule("11) 거르기 — 손님 입말 · 한 줄 · 짧게 · 기술 말 · 하지 않는 일 · 방금 손님 말 · 직전 제안 · 서로 겹침", () => {
    const keep = (says: unknown[], extra: { shown?: string[]; said?: string[] } = {}) => cleanNextSays(says, { message: SAID, ...extra });
    const whys = (says: unknown[], extra: { shown?: string[]; said?: string[] } = {}) => keep(says, extra).dropped.map((item) => item.why);
    assert.deepEqual(keep(GOOD).kept, GOOD, "좋은 값 그대로");
    assert.deepEqual(keep(["  \"준비 서류도 알려줘.\" ", "🔎 다른 동네도 찾아줘"]).kept, ["준비 서류도 알려줘", "다른 동네도 찾아줘"], "따옴표 · 그림 글자 · 끝 마침표만 다듬는다");
    assert.deepEqual(whys(["", 3, "줄\n둘"]), ["empty", "empty", "lines"]);
    assert.deepEqual(whys(["마포구 서교동 합정동 망원동 연남동 성산동 상암동 공유오피스 다 찾아줘"]), ["long"]);
    assert.deepEqual(whys(["suggest_next 다시", "API 로 보내줘", "https://a.kr 열어줘", "서버 브라우저 열어줘"]), ["tech", "tech", "tech", "tech"]);
    assert.deepEqual(whys(["서류를 알려 드릴까요?", "직접 확인해 보세요", "신청하시겠어요?", "궁금하신 점 있나요"]), ["ai-voice", "ai-voice", "ai-voice", "ai-voice"]);
    assert.deepEqual(whys(["네", "고마워요", "다른 궁금한 거 물어볼게"]), ["generic", "generic", "generic"]);
    assert.deepEqual(whys(["보증금 송금해줘", "비밀번호 넣어줘", "주식 투자 알려줘"]), ["cannot", "cannot", "cannot"]);
    assert.deepEqual(whys([SAID, "준비 서류도 알려줘"], { shown: ["준비 서류도 알려줘"] }), ["said", "repeat"], "방금 손님 말 · 직전 제안");
    assert.deepEqual(whys(["예산은 얼마야"], { said: ["예산은 얼마야?"] }), ["said"], "앞서 손님이 한 말");
    assert.deepEqual(whys(["서류 알려줘", "서류 알려줘!", "준비 서류 알려줘"]), ["same", "same"], "겹치는 줄");
    assert.equal(keep(["가 알려줘", "나 알려줘", "다 알려줘", "라 알려줘"]).kept.length, 3, "많아야 셋");
    // 거른 칩은 320 폭 한 줄에 든다(칩 글자 15px · 안쪽 여백 24 · 대화 칸 288)
    for (const say of keep(GOOD).kept) assert.ok(say.length <= 24);
  });

  await rule("12) 직전 제안과 같은 제안 — 거른 뒤 둘이 안 되면 칩 없음(같은 칩이 잇달아 서지 않는다)", async () => {
    const got = await turn([{ text: "세 곳이에요.", calls: [next(GOOD)] }], { shown: GOOD });
    assert.deepEqual(got.chips, []);
  });

  await rule("13) 카드 종류마다 판정 — 값으로 정하는 종류(일 · 값 요약 · 승인 · 선택지 · 전화 · 연락 · 금고 로그인)", () => {
    assert.equal(cardWaits({ kind: "work", id: "w", title: "", line: "", goal: "", runId: "r" } as TalkCard), true, "도는 일 — 결과 차례에서 붙는다");
    assert.equal(cardWaits({ kind: "work", id: "w", title: "", line: "", goal: "", identity: { app: "홈택스" } } as TalkCard), true, "본인확인 기다림");
    assert.equal(cardWaits({ kind: "work", id: "w", title: "", line: "", goal: "", runId: "r", outcome: { status: "done", line: "끝" } } as TalkCard), false);
    assert.equal(cardWaits({ kind: "task", startable: true } as never), true);
    assert.equal(cardWaits({ kind: "task", startable: false } as never), false);
    assert.equal(cardWaits({ kind: "approval", chosen: "approve" } as never), false);
    assert.equal(cardWaits({ kind: "call" } as never), true);
    assert.equal(cardWaits({ kind: "contact", picked: "sms" } as never), false);
    assert.equal(cardWaits({ kind: "contact" } as never), true);
    assert.equal(cardWaits({ kind: "vault_login", state: "saved" } as never), false);
    for (const kind of ["confirm-plan", "outbound", "apply", "schedule", "settings", "login", "otp", "payment", "connections", "suggestions"]) assert.equal(cardWaits({ kind }), true, kind);
    for (const kind of ["result", "documents", "browser", "artifact", "compare", "link"]) assert.equal(cardWaits({ kind }), false, kind);
    assert.equal(cardWaits({ kind: "새-종류" }), true, "표에 없는 종류는 누를 것이 있다고 본다");
  });

  await rule("14) 칩은 보기 칩 길 — 기기 저장 · 서버 기록을 지나도 그대로(다시 열어도 마지막 답의 칩) · 마지막 답에만", async () => {
    const { cleanTalkMessages } = await import("../lib/talk/storage");
    const { talkFailChips } = await import("../lib/talk/fail-table");
    const answer: TalkMessage = { id: "a1", role: "assistant", text: "세 곳이에요.", at: 2, next: GOOD };
    const back = cleanTalkMessages(JSON.parse(JSON.stringify([{ id: "u1", role: "user", text: SAID, at: 1 }, answer])));
    assert.deepEqual(back.at(-1)?.next, GOOD, "기기 저장 왕복");
    assert.equal(back.at(-1)?.choices, undefined, "보기 칩(질문의 답)과 섞이지 않는다");
    const { messageToRow, safeTalkRow } = await import("../lib/talk/history");
    const up = safeTalkRow(messageToRow(back.at(-1)!)!);
    assert.deepEqual(up?.meta?.next, GOOD, "기기 → 서버 기록 올림도 meta.next");
    assert.equal(up?.choices, null);
    const fat = safeTalkRow({ ...up!, meta: { next: GOOD, thinking: { v: 1, at: 1, lines: Array.from({ length: 40 }, () => "가".repeat(40)) } as never } });
    assert.ok(new TextEncoder().encode(JSON.stringify(fat?.meta ?? {})).length <= 2048, "DB meta 칸(2048바이트)을 넘지 않는다");
    const { MemoryTalkHistoryStore, TalkHistory, talkTurnRecorder, rowToMessage } = await import("../lib/talk/history");
    const store = new MemoryTalkHistoryStore(() => 1_000);
    const history = new TalkHistory(store, { now: () => 1_000, log: () => undefined });
    const recorder = talkTurnRecorder(history, "o-next", { clientMsgId: "m-next-1", message: SAID, history: [] } as never, SAID, () => 1_000);
    assert.ok(recorder);
    const got = await turn([{ text: "세 곳이에요.", calls: [next()] }]);
    for (const event of got.events) recorder!.see(event);
    await recorder!.finish(false);
    const { rows } = await store.list("o-next", "new");
    const saved = rows.map((row) => rowToMessage(row)).find((message) => message.role === "assistant");
    assert.deepEqual(saved?.next, GOOD, "서버 기록 meta.next(표를 바꾸지 않는다)");
    assert.equal(saved?.choices, undefined);
    assert.deepEqual(talkFailChips(saved!, "이어서 해 줘"), GOOD, "화면의 칩 줄은 마지막 답의 다음 말");
    assert.deepEqual(talkFailChips({ ...saved!, choices: ["강남점", "홍대점"] }, "이어서 해 줘"), ["강남점", "홍대점"], "보기 칩이 있으면 보기 칩이 먼저");
    assert.deepEqual(talkFailChips({ ...saved!, failed: true }, "이어서 해 줘"), ["이어서 해 줘"], "실패 답은 실패 칩");
    const { talkReplayEvents } = await import("../lib/talk/seq");
    assert.ok(talkReplayEvents({ kind: "replay", accepted: { seq: 1, at: 1 } as never, answer: rows.find((row) => row.role === "assistant")! } as never).some((event) => event.type === "next"), "끊긴 뒤 다시 받기(기록 재생)에도 다음 말");
    const talk = read("app/plan/talk/Talk.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(talk, /const chips = last && last\.role === "assistant"[^\n]*talkFailChips\(last,/, "칩은 마지막 답에서만 계산한다(새 답이 오면 옛 칩은 사라진다)");
    assert.match(talk, /data-talk-choices>\{chips\.map\(\(text\) => <button[^>]*onClick=\{\(\) => send\(text\)\}/, "누르면 그 글이 손님 말로 간다");
  });
}

main().then(() => {
  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\n다음 말 제안 규칙 통과");
}).catch((error) => { console.error(error); process.exit(1); });
