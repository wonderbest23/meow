import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { connectCardShown, connectDeferReply, connectionIdFor, connectRecap, needConnectionCard, overclaimed, CONNECT_DEFER_REPLY, CONNECT_SAFE_LINE, NEED_CONNECTION, WORK_AFTER_CONNECT_CARD } from "../lib/talk/connect-need";
import { spellDates } from "../lib/talk/spell-date";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import { mv } from "../lib/measured/index.mjs";

/*
 * 규칙 — 대화에서 '로그인 · 연결이 필요한 일'을 받았을 때(2026-12-06 행동 실측 상황 3 · 6, 규칙 9 · 10 · 11 — 기록은 저장소 밖).
 *   한 흐름: 연결이 필요한 일 → 연결 카드 → 되말하기 → 미루면 한 줄. 서비스마다 조건을 덧붙이지 않는다(lib/talk/connect-need.ts).
 *   main 에서는: 연결 카드 도구가 없어(connect_app 은 자리만 — 준비 중) AI 가 사이트를 열고 로그인 화면을 넘겼고, 카드 한 장 · 되말하기 · '나중에' 한 줄이 없었다.
 *   실제 AI 0원 — 가짜 AI 대본(scripts/synthetic-e2e/fake-anthropic.mjs)과 손으로 쓴 대본만.
 *   1) 연결이 필요한 일은 사이트를 열지 않고 연결 카드부터 — 카드를 낸 차례는 끝나고 같은 차례의 start_work 는 거절된다(AI 한 번)
 *   2) 서비스 하나 = 카드 한 장([연결하기] 하나 + 안내 한 문장), 여럿 = 목록 카드(줄마다 [연결하기])
 *   3) 카드 바로 뒤 말풍선 = 연결하면 바로 해 줄 일 — 상대 날짜는 풀어서 처음 한 곳 굵게, 카드가 들고 다녀 카드 바로 뒤에만 그려진다
 *   4) 이미 연결된 서비스는 카드를 내지 않는다(일부만 연결이면 남은 것만)
 *   2026-12-08 바꿈: 카드에는 연결 표에서 시작할 수 있는 서비스만 싣는다(누를 수 없는 [연결하기]를 내지 않는다 — scripts/rule-connect-card-startable.test.ts).
 *     그래서 표에 없거나 준비 중인 서비스(구글 캘린더 · 네이버 캘린더 · Microsoft 365)를 카드로 기대하던 자리는 시작할 수 있는 서비스로 바꾸고,
 *     일정 부탁(가짜 AI 대본)은 카드 없이 start_work 로 바로 시작하는 것을 본다.
 *   5) '나중에 할게' — AI 없이 한 줄, 다시 권하지 않고 다른 길도 말하지 않는다 · 카드는 살아 있다
 *   6) 대화 API — '나중에'는 AI 를 부르기 전에 판단, 대화 카드 스위치 뒤 · 한 줄 + done(하루 횟수는 되돌리지 않는다)
 *   7) 비밀 · 과장 — 서비스 이름 · 되말하기에 비밀 모양이 없고, 안내 문구는 지킬 수 있는 것만('우리도 못 본다' · '누구나 검증' 없음 — 제품 글 전체를 훑는다)
 *   8) 스위치 — 대화 카드 스위치(운영자 + TALK_CARDS_REST_ENABLED)가 꺼져 있으면 연결 카드 도구가 AI 에게 안 보이고 '나중에' 판단도 안 한다
 *   9) 가짜 AI 대본으로 끝까지 — 메일 확인(카드 한 장) · 일정 만들기(미리 연결할 수 없는 캘린더 → 카드 없이 바로 시작) · '나중에 할게'
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/^\s*\/\/.*$/gm, "");
/** 잰 날(2026-12-06 일요일, 한국 시간 오전) — '다음 주 화요일' = 12월 8일(화) */
const MEASURED_DAY = new Date("2026-12-05T23:10:00Z");

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.SYNTHETIC_TALK_DELAY_MS = "0";
  const { TALK_TOOLS, readyTools } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { talkHistory } = await import("../lib/talk/storage");
  const { restStates, cleanRestCard } = await import("../lib/talk/cards-rest");
  const { talkBubbles, bubbleParts } = await import("../lib/talk/stream-events");
  type Ctx = Parameters<typeof runTalkTurn>[1]["context"];

  /** 손으로 쓴 대본 — 한 걸음에 도구 여럿 */
  let n = 0;
  const step = (blocks: Array<{ name: string; input?: Record<string, unknown> }>, text = ""): ToolTurnResult => {
    n += 1;
    return { ok: true, text, stopReason: blocks.length ? "tool_use" : "end_turn", usage: null,
      content: [...(text ? [{ type: "text" as const, text }] : []), ...blocks.map((block, index) => ({ type: "tool_use" as const, id: `c${n}-${index}`, name: block.name, input: block.input ?? {} }))],
      calls: blocks.map((block, index) => ({ id: `c${n}-${index}`, name: block.name, input: block.input ?? {} })) };
  };
  function context(over: Partial<Ctx> = {}) {
    const events: TalkEvent[] = [], started: string[] = [];
    const ctx: Ctx = {
      ownerHash: `connect-${randomUUID()}`, planId: null, said: [], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하지 않는다"); } } as never,
      remoteAvailable: true, now: () => MEASURED_DAY, emit: (event) => events.push(event), restCards: true, connections: async () => [],
      work: { start: async (spec) => { started.push(spec.goal); return { ok: true as const, runId: "run-1" }; }, pending: async () => null, answer: async () => false, active: async () => null },
      ...over,
    };
    return { ctx, events, started };
  }
  const cardsOf = (events: TalkEvent[]) => events.flatMap((event) => (event.type === "card" ? [event.card] : []));
  const textOf = (events: TalkEvent[]) => events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");

  await rule("1) 연결이 필요한 일은 사이트를 열지 않고 연결 카드부터 — 차례가 끝나고 같은 차례 start_work 는 거절(AI 한 번)", async () => {
    const { ctx, events, started } = context();
    let calls = 0;
    const model: TalkModel = async (request) => { calls += 1; request.onText("네이버 메일을 확인하려면 먼저 연결이 필요해요."); return step([{ name: NEED_CONNECTION, input: { services: ["네이버 메일"], then: "안 읽은 메일 수부터 바로 확인해 드릴게요" } }, { name: "start_work", input: { goal: "네이버 메일 안 읽은 메일 수", plan: "메일함을 열어 볼게요", title: "메일 확인", start_url: "https://mail.naver.com/" } }], "네이버 메일을 확인하려면 먼저 연결이 필요해요."); };
    const result = await runTalkTurn({ message: "네이버 메일에서 안 읽은 메일 몇 통인지 알려 줘", history: [], state: "[지금 상태]" }, { model, system: "", tools: TALK_TOOLS, context: ctx, maxSteps: 6 });
    assert.equal(calls, 1, "AI 는 한 번 — 카드를 낸 차례는 거기서 끝난다");
    assert.equal(result.reason, "asked");
    assert.deepEqual(started, [], "사이트를 열지 않았다(서버 브라우저 일을 시작하지 않음)");
    assert.equal(connectCardShown(ctx), true, "이 차례에 연결 카드를 냈다고 기억한다");
    const cards = cardsOf(events);
    assert.equal(cards.length, 1, "카드는 연결 카드 하나뿐(일 카드 없음)");
    assert.equal(cards[0].kind, "connections");
    assert.ok(textOf(events).startsWith("네이버 메일을 확인하려면 먼저 연결이 필요해요."), "카드 앞에는 무엇을 하려는지 한 줄");
    assert.deepEqual(WORK_AFTER_CONNECT_CARD.started, false);
    // AI 가 말 없이 도구만 불러도 카드 앞 한 줄이 있다(코드가 조립)
    const quiet = context();
    await runTalkTurn({ message: "쿠팡 판매자센터에서 내일 나갈 주문 알려 줘", history: [], state: "[지금 상태]" }, { model: async () => step([{ name: NEED_CONNECTION, input: { services: ["쿠팡 판매자센터"], then: "내일 나갈 주문을 바로 알려 드릴게요" } }]), system: "", tools: TALK_TOOLS, context: quiet.ctx, maxSteps: 6 });
    assert.match(textOf(quiet.events), /쿠팡 판매자센터는 먼저 연결이 필요해요\./, textOf(quiet.events));
  });

  await rule("2) 서비스 하나 = 카드 한 장([연결하기] 하나 + 안내 한 문장), 여럿 = 목록 카드(줄마다 [연결하기])", () => {
    const one = needConnectionCard({ id: "k1", services: ["네이버 메일"], then: "안 읽은 메일 수부터 바로 확인해 드릴게요", now: MEASURED_DAY });
    assert.ok(one.ok && one.card.apps.length === 1, "서비스 하나 → 줄 하나");
    assert.ok(one.ok && one.card.ids?.[0] === "naver", "우리 연결 표의 서비스로 잇는다(네이버 메일 → 네이버 로그인)");
    const stores = ["쿠팡 판매자센터", "배민 사장님", "구글 캘린더", "쿠팡 판매자센터", "Microsoft 365"];
    const many = needConnectionCard({ id: "k2", services: stores, then: "주문을 볼게요", now: MEASURED_DAY });
    assert.ok(many.ok && many.card.apps.join() === "쿠팡 판매자센터,배민 사장님", "여럿 → 목록(같은 이름은 한 번 · 연결 표에서 시작할 수 없는 서비스는 싣지 않는다)");
    assert.ok(many.ok && many.card.ids?.join() === "coupang-wing,baemin-ceo", "줄마다 시작할 수 있는 연결 id");
    assert.equal(connectionIdFor("네이버 캘린더 일정"), "naver-calendar", "긴 이름 먼저(네이버 캘린더 > 네이버)");
    assert.ok(!needConnectionCard({ id: "k3", services: [], then: "", now: MEASURED_DAY }).ok, "서비스가 없으면 카드 없음");
    const view = code(read("components/talk-rest-cards.tsx"));
    const single = view.slice(view.indexOf("function ConnectOne"), view.indexOf("function Connections"));
    assert.equal((single.match(/>연결하기</g) ?? []).length, mv("act/3/connectCard.buttons"), "한 장 카드의 단추는 [연결하기] 하나(잰 값 — 닫기 · 나중에 없음)");
    assert.equal((single.match(/<(?:button|Link)\b/g) ?? []).length, mv("act/3/connectCard.buttons"), "누를 것은 그 단추뿐");
    assert.match(single, /\{CONNECT_SAFE_LINE\}/, "한 장 카드에 안내 한 문장");
    assert.ok(!/onSay|<input|<form|password/i.test(single), "한 장 카드는 아무것도 받지 않는다(칸 · 손님 말 없음)");
    assert.match(view, /if \(card\.apps\.length === 1\) return <ConnectOne card=\{card\} \/>/, "줄 수로 생김새를 정한다");
    const list = view.slice(view.indexOf("function Connections"));
    assert.match(list, /card\.apps\.map\(\(app, at\) => <li[\s\S]*?>연결하기<\/Link>/, "목록 카드는 줄마다 [연결하기]");
    assert.equal((CONNECT_SAFE_LINE.match(/[.!?]/g) ?? []).length, 1, "안내는 한 문장");
    assert.equal(mv("doc10/12-19/connect.label"), "연결하기", "단추 글은 잰 값 그대로");
  });

  await rule("3) 카드 바로 뒤 되말하기 — 연결하면 바로 해 줄 일, 상대 날짜는 풀어 처음 한 곳 굵게", () => {
    const out = needConnectionCard({ id: "k4", services: ["쿠팡 판매자센터", "배민 사장님"], then: "다음 주 화요일 오후 3시 할인 공지를 바로 올려 둘게요", now: MEASURED_DAY });
    assert.ok(out.ok, "카드가 나온다");
    assert.equal(out.ok && out.card.then, "위 카드에서 쓰시는 것을 하나 연결해 주시면 **12월 8일(화) 오후 3시** 할인 공지를 바로 올려 둘게요.");
    assert.equal(connectRecap({ apps: ["네이버 메일"], then: "안 읽은 메일 수부터 바로 확인해 드릴게요", now: MEASURED_DAY }), "위 카드에서 네이버 메일을 연결해 주시면 안 읽은 메일 수부터 바로 확인해 드릴게요.");
    assert.equal(connectRecap({ apps: ["네이버 메일"], then: "위 카드에서 네이버 메일을 연결해 주시면 바로 볼게요", now: MEASURED_DAY }), "위 카드에서 네이버 메일을 연결해 주시면 바로 볼게요.", "AI 가 앞머리까지 써도 한 번만");
    assert.match(connectRecap({ apps: ["네이버 메일"], then: "", now: MEASURED_DAY }), /^위 카드에서 네이버 메일을 연결해 주시면 \S/, "AI 가 빠뜨려도 되말하기 자리는 있다");
    const day = (text: string, at = MEASURED_DAY) => spellDates(text, at).text;
    assert.equal(day("다음 주 화요일"), "12월 8일(화)", "일요일의 다음 주 화요일 = 이틀 뒤(주는 월요일 시작 — 실측과 같다)");
    assert.equal(day("내일 오전 10시 · 모레"), "12월 7일(월) 오전 10시 · 12월 8일(화)");
    assert.equal(day("다다음 주 월요일"), "12월 14일(월)");
    assert.equal(day("오늘창업에서 오늘 할 일"), "오늘창업에서 12월 6일(일) 할 일", "서비스 이름 '오늘창업'은 날짜가 아니다");
    assert.equal(day("내일", new Date("2026-12-06T16:00:00Z")), "12월 8일(화)", "한국 시간 기준(UTC 16시 = 한국 다음 날 새벽)");
    assert.equal(day("3월에 · 화요일 · 12월 9일"), "3월에 · 화요일 · 12월 9일", "날이 없는 말 · 요일만 · 이미 달력 날짜는 그대로");
    assert.equal(spellDates("내일 3시 반이랑 모레", MEASURED_DAY, { bold: true }).text, "**12월 7일(월) 3시 반**이랑 12월 8일(화)", "굵게는 처음 한 곳(시각까지)");
    const cards = code(read("app/plan/talk/TalkCards.tsx"));
    assert.match(cards, /<TalkRestCard [^\n]*<\/div>\s*\{card\.kind === "connections" && card\.then \? <p className=\{styles\.ai\} data-talk-bubble=""[^\n]*boldOnce\(card\.then\)/, "되말하기는 카드가 들고 다녀 카드 바로 뒤 AI 말풍선으로 그려진다");
  });

  await rule("4) 이미 연결된 서비스는 카드를 내지 않는다 — 일부만 연결이면 남은 것만", async () => {
    const all = needConnectionCard({ id: "k5", services: ["네이버 메일"], then: "메일을 볼게요", now: MEASURED_DAY, connected: [{ id: "naver", connected: true }] });
    assert.ok(!all.ok && all.status === "already_connected", "다 연결됐으면 카드 없음");
    const some = needConnectionCard({ id: "k6", services: ["네이버 메일", "배민 사장님"], then: "주문을 볼게요", now: MEASURED_DAY, connected: [{ id: "naver", connected: true }, { id: "baemin-ceo", connected: false }] });
    assert.ok(some.ok && some.card.apps.join() === "배민 사장님", "남은 것만");
    const { ctx, events } = context({ connections: async () => [{ id: "naver", connected: true }] });
    let resumed = false;
    await runTalkTurn({ message: "네이버 메일 안 읽은 거 알려 줘", history: [], state: "[지금 상태]" }, { model: async (request) => { const back = JSON.stringify(request.messages.at(-1)?.content ?? ""); if (back.includes("already_connected")) { resumed = true; return step([], "네, 바로 볼게요."); } return step([{ name: NEED_CONNECTION, input: { services: ["네이버 메일"], then: "바로 볼게요" } }]); }, system: "", tools: TALK_TOOLS, context: ctx, maxSteps: 6 });
    assert.equal(cardsOf(events).length, 0, "카드를 내지 않는다");
    assert.ok(resumed, "차례가 끝나지 않고 '이미 연결됨'을 받은 AI 가 일을 잇는다(start_work)");
    assert.equal(connectCardShown(ctx), false);
  });

  await rule("5) '나중에 할게' — AI 없이 한 줄, 다시 권하지 않는다 · 카드는 살아 있다", () => {
    const shown = needConnectionCard({ id: "k7", services: ["네이버 메일"], then: "안 읽은 메일 수부터 바로 확인해 드릴게요", now: MEASURED_DAY });
    assert.ok(shown.ok);
    const card = (shown as { card: TalkCard }).card;
    const messages = [
      { id: "u1", role: "user" as const, text: "네이버 메일에서 안 읽은 메일 몇 통인지 알려 줘", at: 1 },
      { id: "a1", role: "assistant" as const, text: "네이버 메일을 확인하려면 먼저 연결이 필요해요.", at: 2, cards: [card] },
    ];
    const history = talkHistory(messages);
    for (const later of ["나중에 할게", "나중에 할게요", "다음에 할게!", "지금은 됐어", "괜찮아요", "이따 할게"]) assert.equal(connectDeferReply({ message: later, history }), CONNECT_DEFER_REPLY, later);
    assert.ok(!/[?？]|연결하기|카드|대신|다른/.test(CONNECT_DEFER_REPLY) && !CONNECT_DEFER_REPLY.includes("\n"), "한 줄 · 물음 없음 · 다시 권하거나 다른 길을 말하지 않는다");
    assert.equal(talkBubbles(CONNECT_DEFER_REPLY, bubbleParts(CONNECT_DEFER_REPLY)).length, mv("act/3b/later.bubbles"), "말풍선 수 = 잰 값");
    for (const other of ["나중에 메일도 정리해 줘", "연결할게", "나중에 하면 어떻게 돼?", "네이버 지도에서 약국 찾아 줘", "고마워 근데 오늘 날씨는 어때 알려 줘"]) assert.equal(connectDeferReply({ message: other, history }), null, `AI 가 답한다: ${other}`);
    assert.equal(connectDeferReply({ message: "나중에 할게", history: talkHistory([messages[0], { ...messages[1], cards: [] }]) }), null, "바로 앞 AI 차례에 연결 카드가 없으면 AI 가 답한다");
    assert.equal(connectDeferReply({ message: "나중에 할게", history, report: { runId: "r" } }), null, "결과 차례는 아니다");
    const after = [...messages, { id: "u2", role: "user" as const, text: "나중에 할게", at: 3 }, { id: "a2", role: "assistant" as const, text: CONNECT_DEFER_REPLY, at: 4 }];
    assert.deepEqual(restStates(after).get(card.id), { state: "waiting" }, "미뤄도 카드는 살아 있다(답함 · 대체됨이 아니다)");
    const again = cleanRestCard(JSON.parse(JSON.stringify(card)));
    assert.deepEqual(again, card, "기기 저장 왕복 — 되말하기 · id 가 그대로");
  });

  await rule("6) 대화 API — '나중에'는 AI 를 부르기 전에 판단, 대화 카드 스위치 뒤 · 한 줄 + done", () => {
    const route = read("app/api/talk/route.ts");
    const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function GET"));
    const ask = post.indexOf("connectDeferReply(turn)"), model = post.indexOf("talkModelCall("), engine = post.indexOf("await runTalkTurn(");
    assert.ok(ask > 0 && ask < model && ask < engine, "AI 를 부르기 전에 판단한다");
    assert.match(post, /const later = !report && restCardsOn\(sees\) \? connectDeferReply\(turn\) : null;/, "대화 카드 스위치(운영자 + TALK_CARDS_REST_ENABLED) 뒤");
    assert.match(post, /if \(later\) \{ emit\(\{ type: "text", text: later, seg: 1 \}\); emit\(\{ type: "assistant", text: later, parts: bubbleParts\(later\) \}\); emit\(\{ type: "done", reason: "end", steps: 0 \}\);/, "한 줄 + 확정 답 + done(AI 0번)");
    const end = post.slice(post.indexOf("if (later) {"), post.indexOf("\n", post.indexOf("if (later) {")));
    assert.ok(!end.includes("refundTalkTurn"), "하루 횟수는 되돌리지 않는다(말 번호당 한 번 센다)");
    assert.match(post, /connections: async \(\) => \{ const listed = await listConnections\(identity, \{ \.\.\.agentDeps, vault: agentVaultStore\(\) \}\); return "items" in listed\.body \? listed\.body\.items\.map\(\(item\) => \(\{ id: item\.id, connected: item\.connected \}\)\) : \[\]; \}/, "연결 상태는 id · 연결됨만 넘긴다(금고 값 없음)");
  });

  await rule("7) 비밀 · 과장 — 서비스 이름 · 되말하기에 비밀 모양이 없고, 안내 문구는 지킬 수 있는 것만", () => {
    const leaky = needConnectionCard({ id: "k8", services: ["네이버 메일", "비밀번호 hunter2!!"], then: "카드 번호 4111 1111 1111 1111 로 결제해 둘게요", now: MEASURED_DAY });
    assert.ok(leaky.ok);
    const blob = JSON.stringify(leaky);
    assert.ok(!/hunter2|4111/.test(blob), "비밀 모양은 카드 어디에도 없다");
    const proud = connectRecap({ apps: ["네이버 메일"], then: "연결 정보는 오늘창업도 볼 수 없어요", now: MEASURED_DAY });
    assert.ok(!overclaimed(proud) && !proud.includes("오늘창업도"), "지킬 수 없는 안심 문구가 든 되말하기는 버린다");
    assert.equal(overclaimed(CONNECT_SAFE_LINE), false, "카드 안내 문구는 지킬 수 있는 것만");
    for (const bad of ["계정 정보는 암호화되어 보관되며, 오늘창업도 볼 수 없어요.", "저희는 절대 볼 수 없어요", "누구나 검증할 수 있어요"]) assert.equal(overclaimed(bad), true, bad);
    // 제품 글 전체(lib · components · app · mobile)를 훑는다 — 규칙 표(lib/rules)는 규칙 문장이라 뺀다
    const hits: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (name === "node_modules" || name.startsWith(".") || path === join("lib", "rules")) continue; if (statSync(path).isDirectory()) walk(path); else if (/\.(ts|tsx|json|mjs)$/.test(name)) { for (const line of code(readFileSync(path, "utf8")).split("\n")) if (overclaimed(line)) hits.push(`${path}: ${line.trim().slice(0, 80)}`); } } };
    for (const dir of ["lib", "components", "app", "mobile"]) { try { walk(dir); } catch { /* 없는 폴더 */ } }
    assert.deepEqual(hits, [], "열쇠가 운영자 쪽에 있는 동안 '우리도 못 본다' · '누구나 검증'이라고 쓰지 않는다");
  });

  await rule("8) 스위치 — 대화 카드 스위치가 꺼져 있으면 연결 카드 도구가 AI 에게 안 보인다", async () => {
    const off = context({ restCards: false });
    assert.ok(!readyTools(TALK_TOOLS, off.ctx).some((tool) => tool.name === NEED_CONNECTION), "꺼져 있으면 도구 없음");
    assert.ok(readyTools(TALK_TOOLS, context().ctx).some((tool) => tool.name === NEED_CONNECTION), "켜져 있으면 도구 있음");
    const tool = TALK_TOOLS.find((item) => item.name === NEED_CONNECTION)!;
    const refused = await tool.run!(off.ctx, { services: ["네이버 메일"], then: "볼게요" }, "x");
    assert.ok(!off.events.length && (refused as { error?: string }).error, "꺼져 있으면 불러도 카드를 내지 않는다");
    assert.equal(connectCardShown(off.ctx), false);
  });

  await rule("9) 가짜 AI 대본으로 끝까지 — 메일(카드 한 장) · 일정(미리 연결할 수 없는 캘린더 → 카드 없이 바로 시작) · '나중에 할게' 한 줄", async () => {
    await import("./synthetic-e2e/fake-anthropic.mjs" as string);
    const { streamToolTurn } = await import("../lib/llm/tool-turn");
    const { talkModel, TALK_USAGE_KIND } = await import("../lib/talk/config");
    const { talkSystemPrompt } = await import("../lib/talk/prompt");
    const CONFIG = { provider: "anthropic" as const, apiKey: "synthetic-not-a-real-key", model: talkModel({}) };
    const model: TalkModel = (request) => streamToolTurn(CONFIG, { ...(request as Parameters<typeof streamToolTurn>[1]), maxOutputTokens: 1500, kind: TALK_USAGE_KIND }) as never;
    const say = async (message: string) => {
      const { ctx, events, started } = context();
      await runTalkTurn({ message, history: [], state: "[지금 상태] 아직 만든 사업이 없어요" }, { model, system: talkSystemPrompt({ tools: TALK_TOOLS }), tools: TALK_TOOLS, context: ctx, maxSteps: 6 });
      return { ctx, events, started, cards: cardsOf(events), text: textOf(events) };
    };
    const mail = await say("네이버 메일에서 안 읽은 메일 몇 통인지 알려 줘");
    assert.deepEqual(mail.started, [], "사이트를 열지 않는다");
    assert.equal(mail.cards.length, 1, mail.text);
    const one = mail.cards[0] as Extract<TalkCard, { kind: "connections" }>;
    assert.deepEqual(one.apps, ["네이버 메일"], "카드 한 장");
    assert.equal(one.then, "위 카드에서 네이버 메일을 연결해 주시면 안 읽은 메일 수부터 바로 확인해 드릴게요.");
    assert.equal(connectCardShown(mail.ctx), true);
    const cal = await say("다음 주 화요일 오후 3시에 치과 일정 하나 만들어 줘");
    assert.equal(cal.cards.filter((card) => card.kind === "connections").length, 0, "연결 표에서 미리 연결할 수 없는 캘린더는 누를 수 없는 카드를 내지 않는다");
    assert.equal(connectCardShown(cal.ctx), false);
    assert.deepEqual(cal.started, ["다음 주 화요일 오후 3시에 치과 일정 하나 만들어 줘"], "카드 없이 같은 차례에 일을 바로 시작한다(로그인은 대화 안 로그인 카드)");
    const history = talkHistory([{ id: "u", role: "user", text: "네이버 메일에서 안 읽은 메일 몇 통인지 알려 줘", at: 1 }, { id: "a", role: "assistant", text: mail.text, at: 2, cards: mail.cards }]);
    assert.equal(connectDeferReply({ message: "나중에 할게", history }), CONNECT_DEFER_REPLY, "미루면 AI 없이 한 줄");
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk connect card: 연결이 필요한 일 → 카드 → 되말하기 → 미루면 한 줄");
}
void main();
