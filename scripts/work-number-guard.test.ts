import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NUMBER_RULE } from "../lib/agent/run/claude-brain";
import { COMPUTED_MARK, groundNumbers, lineGrounded, NUMBER_BOOK_MAX, NumberBook, numberBookOf, numberKey, UNCHECKED_NOTE } from "../lib/agent/run/number-guard";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, Brain } from "../lib/agent/run/types";
import { runTalkTurn } from "../lib/talk/engine";
import type { TalkEvent } from "../lib/talk/protocol";
import { TALK_REPORT_SAID, workReport } from "../lib/talk/report";
import { groundedSaid, RESULT_CARD_TOOLS, resultLines, resultSaid } from "../lib/talk/result-cards";
import type { TalkToolContext } from "../lib/talk/tools";
import { FakeWeb } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * 맡긴 일의 답에 나가는 숫자 — 그 일에서 엔진이 실제로 읽은 화면 글에 그대로 있어야 한다(2026-12-06 운영 실제 AI 시험: 환율 답에 화면 어디에도 없는 '전일 대비 28.9원(-2.14%)'이 섞였다).
 * 사례 하나가 아니라 일반 규칙(판정은 코드 — 계획서 인용 지킴이와 같은 꼴, AI 에게 다시 묻지 않는다). 실제 AI 0 · 작업 서버 0(가짜 웹 · 정해 둔 두뇌 · 가짜 대화 AI).
 *   1) 같은 수 — 쉼표 · 띄어쓰기 · 전각 · 앞자리 0 · 소수 끝 0 · 3만 1천 = 31,000 은 같은 수. 단위 · 퍼센트 · 날짜 · 시각 · 금액은 모두 본다
 *   2) 확인 못 한 숫자가 든 줄만 뺀다 — 남은 글은 말이 되고(조사 · 맺음 · 빈칸), 끝에 한 마디. (계산) 표시가 있는 줄만 화면에 없는 수가 지난다
 *   3) 엔진 — 그 일에서 읽은 모든 화면(앞 쪽 포함) · 손님 부탁의 숫자만 확인된 수. 두뇌가 지은 수는 결과 글 · 접수 번호 · 결과 표에서 빠지고, 기록에는 뺀 줄 수만
 *   4) 대화 — 결과 차례 AI 의 맺음 글도 결과 글(과 손님 부탁 · 이미 보인 비교 카드)에 없는 숫자가 든 줄은 한 조각도 나가지 않는다(모았다가 거른 뒤 한 번에). 결과 표 · 내려앉기는 결과 글에서만
 *   5) 기록 — 화면 글을 남기지 않는다(작업 상태 · 결과 어디에도 화면에만 있던 수 없음), 작업 서버 로그에는 unchecked=뺀 줄 수
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 6).join(" / ") : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/* 환율 화면(운영 시험과 같은 모양의 가짜 글) — 전일 대비는 0.40(-0.03%) */
const FX = "https://finance.example/fx";
const FX_TEXT = "미국 USD 1,320.60 원 ▼ 0.40 -0.03%\n현찰 사실 때 1,343.71 현찰 파실 때 1,297.49\n송금 보내실 때 1,333.50 받으실 때 1,307.70\n고객센터 1588-0000";
const WRONG = "1달러당 1,320.60원이에요. 현찰 살 때 1,343.71원, 팔 때 1,297.49원이에요. 전일 대비 28.9원(-2.14%) 하락했어요.";

async function main() {
  await rule("1) 같은 수 — 쉼표 · 띄어쓰기 · 전각 · 앞자리 0 · 소수 끝 0 · 한글 자리(3만 1천) · 단위 · 퍼센트 · 날짜 · 시각을 모두 본다", () => {
    const book = numberBookOf("합계 1320.6원 · 수수료 3 000원 · 3만원 · 2026.12.06 19:00 · 할인 12.5% · ２５,０００원 · 31,000원");
    for (const ok of ["1,320.60원", "1 320.60원", "3,000원", "30,000원", "12월 6일 19시", "12.50%", "25000원", "3만 1천원", "오늘 1320.600원"]) assert.ok(lineGrounded(ok, book), `같은 수: ${ok}`);
    for (const bad of ["1,320.61원", "12월 7일", "오후 8시", "12.4%", "28.9원", "4만원", "2025년"]) assert.ok(!lineGrounded(bad, book), `없는 수: ${bad}`);
    assert.equal(numberKey("０１,２００.５０"), "1200.5"); assert.equal(numberKey("007"), "7"); assert.equal(numberKey("1 000"), "1000");
    assert.ok(lineGrounded("숫자 없는 줄이에요", book), "숫자가 없으면 지난다");
    // 12시간 ↔ 24시간 — 오후 · 저녁 · 밤 N시 = N+12 시(양쪽 어느 쪽에 적혀 있어도)
    assert.ok(lineGrounded("저녁 7시에 예약돼요", numberBookOf("19:00 2인 예약 가능")));
    assert.ok(lineGrounded("오후 6시까지 열어요", numberBookOf("평일 09:00~18:00")));
    assert.ok(lineGrounded("18시까지 열어요", numberBookOf("평일 오전 9시~오후 6시")));
    assert.ok(!lineGrounded("오전 7시에 열어요", numberBookOf("19:00 개점")), "오전은 그대로");
  });

  await rule("2) 확인 못 한 숫자가 든 줄만 뺀다 — 남은 글이 말이 되고 끝에 한 마디 · (계산) 표시 줄만 화면에 없는 수가 지난다", () => {
    const book = numberBookOf(FX_TEXT, "1달러");
    const fx = groundNumbers(WRONG, book);
    assert.equal(fx.dropped, 1);
    assert.equal(fx.text, `1달러당 1,320.60원이에요. 현찰 살 때 1,343.71원, 팔 때 1,297.49원이에요. ${UNCHECKED_NOTE}`);
    // 같은 문장 끝 줄을 빼면 앞 줄이 문장 끝을 넘겨받고 해요체가 된다 · 가운데 줄을 빼도 쉼표가 겹치지 않는다
    const tail = groundNumbers("1달러당 1,320.60원이고, 전일 대비 28.9원 내렸어요.", book);
    assert.equal(tail.text, `1달러당 1,320.60원이에요. ${UNCHECKED_NOTE}`);
    const middle = groundNumbers("살 때 1,343.71원이고, 전일보다 28.9원 내렸고, 팔 때 1,297.49원이에요.", book);
    assert.equal(middle.text, `살 때 1,343.71원이고, 팔 때 1,297.49원이에요. ${UNCHECKED_NOTE}`);
    const dots = groundNumbers("살 때 1,343.71 · 전일 대비 28.9 · 팔 때 1,297.49", book);
    assert.equal(dots.text, `살 때 1,343.71 · 팔 때 1,297.49 ${UNCHECKED_NOTE}`);
    // 모든 줄이 빠지면 한 마디만 · 숫자 없는 글은 그대로 · 뺀 것이 없으면 한 마디도 없다
    assert.deepEqual(groundNumbers("전일 대비 28.9원 하락했어요.", book), { text: UNCHECKED_NOTE, dropped: 1 });
    assert.deepEqual(groundNumbers("오늘 환율을 확인했어요.", book), { text: "오늘 환율을 확인했어요.", dropped: 0 });
    assert.equal(groundNumbers("오늘 1,320.60원이에요.", book).text, "오늘 1,320.60원이에요.");
    // 계산 — 표시가 있는 줄만
    assert.equal(groundNumbers(`두 값의 차이는 46.22원${COMPUTED_MARK}이에요.`, book).dropped, 0);
    assert.equal(groundNumbers("두 값의 차이는 46.22원이에요.", book).dropped, 1);
    // 남은 글의 꼴 — 빈 괄호 · 겹친 쉼표 · 겹친 마침표 · 두 칸 띄어쓰기 없음, 해요체로 끝난다
    for (const text of [WRONG, "1달러당 1,320.60원이고, 전일 대비 28.9원 내렸어요.", "가 1,320.60원, 나 28.9원, 다 1,297.49원이에요.", "전일 대비 28.9원 하락, 1,320.60원이에요."]) {
      const out = groundNumbers(text, book).text;
      assert.ok(!/\(\s*\)|,\s*,|,\s*\.|\.\s*\.|\s{2}|,$/.test(out), `꼴: ${out}`);
      assert.match(out, /요\.$/, `해요체로 끝: ${out}`);
    }
    assert.ok(!/\d/.test(UNCHECKED_NOTE), "한 마디에는 숫자가 없다(표 줄로 골라지지 않는다)");
  });

  await rule("3) 엔진 — 두뇌가 지은 수는 결과 글 · 접수 번호 · 결과 표에서 빠진다(그 일에서 읽은 모든 화면 · 부탁의 숫자만 확인된 수), 기록에는 뺀 줄 수만", async () => {
    const LIST = "https://finance.example/list";
    const web = new FakeWeb({ [FX]: { text: FX_TEXT, elements: [{ label: "목록 보기", kind: "link", to: LIST }] }, [LIST]: { text: "다른 쪽 — 엔화 100엔 905.12" } });
    let at = 0;
    const script = (w: FakeWeb, summary: string, result?: { label: string; value: string }): Brain => ({ wantsScreenshot: false, async next() {
      // 누를 자리는 그 화면에 있을 때 잰다(다음 쪽에는 그 단추가 없다)
      const plan: Array<() => AgentAction> = [() => ({ kind: "navigate", url: FX }), () => ({ kind: "click", ...w.spot("목록 보기") }) as AgentAction, () => ({ kind: "done", summary, ...(result ? { result } : {}) })];
      return plan[Math.min(at++, plan.length - 1)]();
    } });
    const run = new AgentRun({ id: "run-fx", task: { goal: "오늘 1달러 환율 찾아줘", start: FX }, vault: FULL_VAULT, brain: script(web, `${WRONG} 100엔은 905.12원이에요.`, { label: "조회 번호", value: "Q-77421" }), driver: web, stepDelayMs: 0, sleep: async () => {} });
    const state = await run.start();
    assert.equal(state.status, "done");
    const summary = state.result?.summary ?? "";
    assert.ok(!summary.includes("28.9") && !summary.includes("2.14"), `지은 수가 빠진다 — ${summary}`);
    for (const value of ["1,320.60", "1,343.71", "1,297.49", "905.12"]) assert.ok(summary.includes(value), `읽은 화면(앞 쪽 포함)의 수는 남는다: ${value}`);
    assert.ok(summary.includes("1달러당"), "손님 부탁의 숫자(1달러)는 확인된 수");
    assert.ok(summary.endsWith(UNCHECKED_NOTE));
    assert.equal(state.result?.value, undefined, "화면에 없는 접수 번호는 싣지 않는다"); assert.equal(state.result?.label, undefined);
    assert.equal(state.result?.unchecked, 2, "뺀 줄 수(요약 한 줄 + 번호 하나)");
    // 맞는 결과는 손대지 않는다
    at = 0;
    const other = new FakeWeb({ [FX]: { text: FX_TEXT, elements: [{ label: "목록 보기", kind: "link", to: LIST }] }, [LIST]: { text: "" } });
    const clean = new AgentRun({ id: "run-fx2", task: { goal: "환율", start: FX }, vault: FULL_VAULT, brain: script(other, "1,320.60원이에요."), driver: other, stepDelayMs: 0, sleep: async () => {} });
    const fine = await clean.start();
    assert.equal(fine.result?.summary, "1,320.60원이에요."); assert.equal(fine.result?.unchecked, undefined);
    // 결과 표(여러 칸)도 같은 규칙 — 칸 하나라도 지은 수면 표를 싣지 않고 한 마디, 모든 칸이 화면에 있으면 그대로(상품 주소의 번호는 대조하지 않는다)
    const tableRun = (rows: Array<{ name: string; value: string }>) => {
      let n = 0;
      const page = new FakeWeb({ [FX]: { text: FX_TEXT } });
      const compare = { title: "환율 비교", columns: ["항목", "값"], rows, items: [{ name: "환전 상품", sub: "", url: "https://finance.example/p/88123" }] };
      const steps: AgentAction[] = [{ kind: "navigate", url: FX }, { kind: "done", summary: "1,320.60원이에요.", compare }];
      return new AgentRun({ id: "run-table", task: { goal: "환율", start: FX }, vault: FULL_VAULT, brain: { wantsScreenshot: false, async next() { return steps[Math.min(n++, steps.length - 1)]; } }, driver: page, stepDelayMs: 0, sleep: async () => {} }).start();
    };
    const good = await tableRun([{ name: "살 때", value: "1,343.71원" }, { name: "팔 때", value: "1,297.49원" }]);
    assert.ok(good.result?.compare, "모든 칸이 화면에 있으면 표를 싣는다"); assert.equal(good.result?.unchecked, undefined); assert.equal(good.result?.summary, "1,320.60원이에요.");
    const bad = await tableRun([{ name: "살 때", value: "1,343.71원" }, { name: "전일 대비", value: "28.9원" }]);
    assert.equal(bad.result?.compare, undefined, "지은 칸이 하나라도 있으면 표를 싣지 않는다");
    assert.equal(bad.result?.unchecked, 1); assert.equal(bad.result?.summary, `1,320.60원이에요. ${UNCHECKED_NOTE}`);
  });

  await rule("4) 대화 — 결과 차례 AI 의 맺음 글에서 결과 글에 없는 숫자가 든 줄은 한 조각도 나가지 않는다 · 결과 값은 내려앉기로 반드시 간다", async () => {
    const facts = "1달러당 1,320.60원이에요. 현찰 살 때 1,343.71원, 팔 때 1,297.49원이에요.";
    const done = workReport({ status: "done", result: { summary: facts }, ended: null, goal: "환율" })!;
    const events: TalkEvent[] = [];
    const ctx = { ownerHash: "owner", planId: null, said: [], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-06T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), workResult: done.work } as unknown as TalkToolContext;
    const CHUNKS = ["오늘 1달러는 1,320.60원이에요. ", "전일 대비 28.9원 ", "내렸어요. 구매는 안 했어요."];
    const model = async (request: { onText(chunk: string): void }) => {
      for (const chunk of CHUNKS) request.onText(chunk);
      return { ok: true as const, calls: [], content: [{ type: "text", text: CHUNKS.join("") }] };
    };
    await runTalkTurn({ message: TALK_REPORT_SAID, history: [], state: done.state, fallback: done.say, ensure: resultSaid(done.work!), guard: groundedSaid(done.work!) }, { model: model as never, system: "", tools: RESULT_CARD_TOOLS, context: ctx, maxSteps: 1 });
    const texts = events.flatMap((event) => (event.type === "text" ? [event.text] : []));
    assert.ok(texts.every((text) => !text.includes("28.9")), `거르기 전 조각이 나가지 않는다 — ${JSON.stringify(texts)}`);
    const final = events.flatMap((event) => (event.type === "assistant" ? [event.text] : [])).join("");
    assert.ok(final.includes("1,320.60") && final.includes("구매는 안 했어요"), `확인된 줄은 남는다 — ${final}`);
    assert.ok(final.includes("1,343.71") && final.includes("1,297.49"), "말에서 빠진 결과 값은 내려앉기(결과 글)로 간다");
    assert.ok(!final.includes("28.9"));
    // 거르지 않는 보통 차례는 예전처럼 조각마다 흘러간다
    const plain: TalkEvent[] = [];
    await runTalkTurn({ message: "안녕", history: [], state: "" }, { model: model as never, system: "", tools: [], context: { ...ctx, emit: (event: TalkEvent) => plain.push(event) } as TalkToolContext, maxSteps: 1 });
    assert.equal(plain.filter((event) => event.type === "text").length, CHUNKS.length, "보통 차례는 흘려보낸다");
    // 손님 부탁 · 이미 보인 비교 카드의 수도 확인된 수(결과 글 밖) — 맞는 줄은 빠지지 않고, 어디에도 없는 수만 빠진다
    const carded = workReport({ status: "done", result: { summary: "가장 싼 건 가람 생수예요.", compare: { title: "생수 값", columns: ["상품", "값"], rows: [{ name: "가람 생수", value: "5,840원" }, { name: "나래 생수", value: "6,200원" }], items: [] } }, ended: null, goal: "생수 2L 12개 최저가" })!;
    assert.ok(carded.card, "비교 카드가 있다");
    const cardGuard = groundedSaid(carded.work!);
    assert.equal(cardGuard("가람 생수 2L 12개가 5,840원으로 가장 싸요."), "가람 생수 2L 12개가 5,840원으로 가장 싸요.");
    assert.equal(cardGuard("배송비 3,000원이 붙어요."), "", "어디에도 없는 수");
    // 대조용 글(known)은 표 카드 · 내려앉기에 쓰이지 않는다 — 부탁의 숫자로 표 줄을 만들거나 결과 글처럼 덧붙이지 않는다
    assert.ok(!resultLines(carded.work!.facts).some((line) => line.includes("12개")), "표 줄은 결과 글에서만");
    assert.equal(resultSaid({ ...done.work!, known: "1,320.60 1,343.71 1,297.49" })("오늘 1달러는 1,320.60원이에요.", 0), done.work!.facts.replace(/\s+/g, " ").trim(), "내려앉기는 결과 글만 본다");
    // 결과 차례에 거르기를 건다 — 대화 길(route)이 결과 차례마다 groundedSaid 를 넘긴다
    assert.match(read("app/api/talk/route.ts"), /report\?\.work && !otherWay \? \{ guard: groundedSaid\(report\.work\) \} : \{\}/);
  });

  await rule("5) 기록 — 화면 글을 남기지 않는다(상태 · 결과에 화면에만 있던 수 없음) · 작업 서버 로그에 뺀 줄 수 · 두뇌 지시문에 숫자 규칙", async () => {
    const web = new FakeWeb({ [FX]: { text: FX_TEXT } });
    let at = 0;
    const plan: AgentAction[] = [{ kind: "navigate", url: FX }, { kind: "done", summary: "1,320.60원이에요. 어제보다 9.9원 올랐어요." }];
    const run = new AgentRun({ id: "run-rec", task: { goal: "환율", start: FX }, vault: FULL_VAULT, brain: { wantsScreenshot: false, async next() { return plan[Math.min(at++, plan.length - 1)]; } }, driver: web, stepDelayMs: 0, sleep: async () => {} });
    const state = await run.start();
    const all = JSON.stringify(state);
    for (const screenOnly of ["1588-0000", "1,333.50", "1,307.70", "0.40"]) assert.ok(!all.includes(screenOnly), `화면에만 있던 수가 기록에 없다: ${screenOnly}`);
    assert.equal(state.result?.unchecked, 1);
    assert.match(read("scripts/agent-runner/remote/core.ts"), /run end run=\$\{id\}[^`]*unchecked=\$\{state\.result\?\.unchecked \?\? 0\}/, "작업 서버 로그 끝 줄에 뺀 줄 수");
    assert.ok(!/numbers|NumberBook/.test(read("lib/agent/remote/service.ts")), "상태 응답에 숫자 열쇠가 없다");
    // 열쇠 상한 — 넘으면 더 모으지 않는다(확인 못 함 쪽)
    const book = new NumberBook(3);
    book.add("1 2 3 4 5");
    assert.equal(book.size, 3); assert.ok(!book.has("5")); assert.ok(NUMBER_BOOK_MAX >= 1000);
    assert.ok(read("lib/agent/run/claude-brain.ts").includes("NUMBER_RULE,"), "두뇌 지시문에 숫자 규칙");
    assert.match(NUMBER_RULE, /\(계산\)/); assert.ok(NUMBER_RULE.includes(COMPUTED_MARK));
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 떨어졌어요`); process.exit(1); }
  console.log("\n맡긴 일 답의 숫자 대조 규칙 모두 통과");
}
main();
