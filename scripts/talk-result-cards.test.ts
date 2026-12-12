import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertNoSecrets } from "./lib/no-secrets";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 맡긴 일의 최종 답 짜임 — 참고 앱 실측(2026-12-06, 저장소 밖 측정 폴더 01 · 02 · 07 · 08): 일을 맡으면 "…확인해 볼게요!" 한 줄이 먼저 오고(① — 이미 있는 시작 차례),
 * 끝나면 ② 표 카드(이름 | 값) → ③ 링크 카드(본 페이지) → ④ 맺음 글("구매는 안 했고 …") 순서로 한꺼번에 온다.
 * 이 시험은 ② → ④ 를 본다(표 카드 → 맺음 글). 방문한 주소에는 인증 값이 섞일 수 있어(경로 · 쿼리 · 해시) 주소를 아예 남기지 않는다.
 * ③ 링크 카드는 방문 주소가 아니라 그 일의 사이트 첫 화면 주소 하나를 코드가 놓는다 — 규칙은 scripts/talk-result-link.test.ts
 * 일반 규칙(실제 AI 0 · 작업 서버 0, 가짜 AI 대본):
 *   1) 결과 차례에 손님에게 가는 어떤 값에도 방문 주소가 없다 — 도구는 show_table 하나 · 작업 서버가 주소를 적지 않는다 · 상태 응답에 pages 없음 · AI 자료 · 카드 · 화면에 닿는 길 없음
 *   2) 항목이 둘 이상이고 값이 있으면 표 카드 — AI 는 번호 붙은 결과 줄의 번호만 고른다(show_table 입력칸은 lines 뿐). 한 줄뿐이면 표 없음 · 작업 서버가 이미 비교 카드를 줬으면 또 만들지 않는다
 *   3) 짜임 순서 — 같은 AI 차례 안에서 표 카드 → 말(맺음 글), 그 밖의 카드는 말 뒤. 결과 차례는 AI 한 번 부름으로 끝난다(걸음 상한 문구 없음)
 *   5) 성질 — 표 카드의 모든 이름 · 값은 결과 글 한 줄의 연속된 부분 글자다(AI 는 줄 번호만 고른다 · 가르기 · 제목 · 열 이름은 코드)
 *   4) 내려앉기 — 표가 나가지 않았고(안 부름 · 거절 · 입력 못 읽음) 결과 값이 AI 말에 없으면 작업 서버 결과 글이 덧붙는다. 값이 손님에게 반드시 간다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
type Model = (request: { system: string; tools: Array<{ name: string }>; messages: Array<{ role: string; content: unknown }>; onText(chunk: string): void }) => Promise<unknown>;
const say = (text: string, calls: Array<{ id: string; name: string; input: Record<string, unknown> }> = []) => ({ ok: true as const, calls, content: [...(text ? [{ type: "text", text }] : []), ...calls.map((call) => ({ type: "tool_use", ...call }))] });

const SEARCH = "https://search.shop.example/search?q=%EB%AC%B4%EC%84%A0%EC%B2%AD%EC%86%8C%EA%B8%B0";
const PAGES = [
  { url: "https://www.shop.example/", title: "가격비교 첫 화면" },
  { url: SEARCH, title: "무선청소기 : 가격비교" },
];
const SUMMARY = "가격비교 검색 결과에서 무선청소기 최저가를 확인했어요. 가람 핸디 WD7201 2,510원, 나래 COMS YC913 16,000원, 다솜 CM-100W 20,680원이에요.";

async function main() {
  const { RESULT_CARD_TOOLS, resultSaid, turnCards } = await import("../lib/talk/result-cards");
  const { workReport, TALK_REPORT_SAID } = await import("../lib/talk/report");
  const { readyTools } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_MESSAGES } = await import("../lib/talk/protocol");
  const tool = (name: string) => { const found = (RESULT_CARD_TOOLS as TalkTool[]).find((item) => item.name === name); assert.ok(found?.run, `${name} 도구가 있다`); return found!; };
  const context = (work: unknown) => {
    const events: TalkEvent[] = [];
    const ctx = { ownerHash: "owner", planId: null, said: [], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-06T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), ...(work ? { workResult: work } : {}) } as unknown as TalkToolContext;
    return { ctx, events, cards: () => events.flatMap((event) => (event.type === "card" ? [event.card] : [])) };
  };
  const done = workReport({ status: "done", result: { summary: SUMMARY }, ended: null, goal: "무선 청소기 최저가 알려 줘", pages: PAGES } as never)!;

  await rule("1) 결과 차례에 손님에게 가는 어떤 값에도 방문 주소가 없다 — 도구는 show_table 하나 · 작업 서버가 주소를 적지 않는다 · 상태 응답에 pages 없음", async () => {
    assert.deepEqual((RESULT_CARD_TOOLS as TalkTool[]).map((item) => item.name), ["show_table"], "결과 차례 도구는 표 하나(show_page 없음)");
    assert.ok(done.work, "끝난 일의 결과 차례에는 표 자료(결과 글)가 있다");
    // known — 맺음 글 숫자 대조에만 쓰는 글(손님 부탁 · 비교 카드 · 제한 줄, scripts/work-number-guard.test.ts). 아래 주소 검사가 그 글도 함께 본다
    assert.deepEqual(Object.keys(done.work!).sort(), ["facts", "known", "table"], "카드 자료에 방문한 쪽이 없다");
    // 작업 서버가 (옛 판처럼) pages 를 보내도 AI 자료 · 손님에게 가는 한 줄에 주소가 실리지 않는다
    assertNoSecrets([done.state, done.say, done.work], ["https://", "http://", "shop.example", "show_page", "방문한 쪽"], "결과 차례의 AI 자료 · 한 줄 · 카드 자료");
    assert.ok(!readyTools(RESULT_CARD_TOOLS, context(done.work).ctx).some((item) => item.name !== "show_table"));
    assert.equal(readyTools(RESULT_CARD_TOOLS, context(null).ctx).length, 0, "결과 차례가 아니면 이 도구는 없다");
    assert.equal(workReport({ status: "failed", result: null, ended: "막힘", goal: "x", pages: PAGES } as never)!.work, undefined, "끝내지 못한 일은 표 카드 없음");
    // 작업 서버 — 여러 쪽을 다녀도(인증 값이 든 주소 포함) 작업 상태에 주소 목록이 없다
    const { FakeWeb } = await import("./agent-general-fake");
    const { FULL_VAULT } = await import("./agent-run-fake");
    const { AgentRun } = await import("../lib/agent/run/runner");
    const SHOP = "https://shop.example/", LIST = "https://shop.example/list;jsessionid=ABC123?q=1", RESET = "https://shop.example/reset/eyJhbGciOi.eyJzdWIiOi.c2ln#access_token=zzz";
    const web = new FakeWeb({ [SHOP]: { text: "가게" }, [LIST]: { text: "목록 2,510원" }, [RESET]: { text: "다시 정하기" } });
    let at = 0;
    const plan = [{ kind: "navigate", url: SHOP }, { kind: "navigate", url: LIST }, { kind: "navigate", url: RESET }, { kind: "done", summary: "목록을 봤어요" }];
    const run = new AgentRun({ id: "run-pages", task: { goal: "목록 가격 보기", start: SHOP }, vault: FULL_VAULT, brain: { wantsScreenshot: false, async next() { return plan[Math.min(at++, plan.length - 1)]; } }, driver: web, stepDelayMs: 0, sleep: async () => {} } as never);
    const state = await run.start() as unknown as Record<string, unknown>;
    assert.equal(state.status, "done");
    assert.ok(web.log.some((item) => item.what === "goto" && item.text === RESET), "그 주소들을 실제로 열었다");
    assert.ok(!("pages" in state), "작업 상태에 방문한 쪽 목록이 없다");
    assertNoSecrets([state.result, state.ended, state.title], ["jsessionid", "ABC123", "eyJ", "access_token", "zzz"], "작업 상태의 결과");
    // 닿는 길이 없음을 고정 — 작업 서버 · 상태 응답 · 카드 종류 · 저장 · 화면
    assert.ok(!/pages|visited\(|shareableUrl/.test(read("lib/agent/run/runner.ts")), "작업 서버는 방문 주소를 적지 않는다");
    assert.ok(!/\bpages\b/.test(read("lib/agent/run/types.ts")), "작업 상태 모양에 pages 가 없다");
    assert.ok(!/pages/.test(read("lib/agent/remote/service.ts")), "상태 응답(publicState)에 pages 가 없다");
    assert.ok(!/shareableUrl/.test(read("lib/agent/run/net-guard.ts")), "쓰는 곳 없는 주소 거르기는 두지 않는다");
    for (const file of ["lib/talk/result-cards.ts", "lib/talk/report.ts", "lib/talk/protocol.ts", "lib/talk/storage.ts", "lib/talk/compare.ts", "app/plan/talk/TalkCards.tsx", "app/api/talk/route.ts"]) {
      assert.ok(!/show_page|kind === "page"|kind: "page"|TalkPageCard|pageCard|cleanPages|\.pages\b/.test(read(file)), `링크 카드 · 방문한 쪽에 닿는 코드가 없다: ${file}`);
    }
    const { cleanTalkCard } = await import("../lib/talk/storage");
    const stored = cleanTalkCard({ kind: "page", id: "p", title: "쪽", line: "shop.example", url: SEARCH, host: "search.shop.example" });
    assert.ok(!stored || (stored as { kind: string }).kind !== "page", "기기에 남은 옛 링크 카드는 링크 카드로 되살아나지 않는다");
    assertNoSecrets(stored, ["https://", "shop.example"], "되읽은 옛 카드");
    assert.ok(!/fallback/.test(read("app/plan/talk/TalkLinkPreview.tsx")), "링크 미리보기 부품은 예전 그대로(작업 서버 제목으로 카드를 만드는 길 없음)");
  });

  await rule("2) 표 카드 — AI 는 줄 번호만 고른다(값을 한 글자도 쓰지 않는다) · 둘 이상 고르면 표 · 모르는 번호 · 중복 · 한 줄이면 표 없음", async () => {
    const { resultLines } = await import("../lib/talk/result-cards");
    const schema = tool("show_table").input_schema as { properties: Record<string, { type?: string; items?: { type?: string } }>; required?: string[] };
    assert.deepEqual(Object.keys(schema.properties), ["lines"], "show_table 입력칸은 lines 하나뿐(제목 · 열 · 이름 · 값 칸 없음)");
    assert.equal(schema.properties.lines.type, "array"); assert.equal(schema.properties.lines.items?.type, "integer", "줄 번호(정수)만");
    assert.ok(!JSON.stringify(schema).includes("\"string\""), "스키마 어디에도 글자 입력칸이 없다");
    assert.deepEqual(resultLines(SUMMARY), ["가격비교 검색 결과에서 무선청소기 최저가를 확인했어요", "가람 핸디 WD7201 2,510원", "나래 COMS YC913 16,000원", "다솜 CM-100W 20,680원이에요"], "결과 글을 줄로 나눈다(숫자 사이 쉼표는 줄을 가르지 않는다)");
    assert.match(done.state, /show_table/, "결과 차례 지침: 항목이 둘 이상이고 값이 있으면 표");
    for (const line of ["[2] 가람 핸디 WD7201 2,510원", "[3] 나래 COMS YC913 16,000원", "[4] 다솜 CM-100W 20,680원이에요"]) assert.ok(done.state.includes(line), `AI 자료에 번호 붙은 줄: ${line}`);
    const call = async (input: Record<string, unknown>, work = done.work) => { const made = context(work); const out = await tool("show_table").run!(made.ctx, input, "t") as { status?: string }; return { status: out.status, card: made.cards()[0] as Extract<TalkCard, { kind: "compare" }> | undefined }; };
    const full = await call({ lines: [2, 3, 4], title: "최저가 1,990원 할인중", columns: ["9,900원", "값"], rows: [{ name: "없는 상품", value: "9,990원" }], emoji: "🧹" });
    assert.equal(full.status, "shown");
    assert.equal(full.card?.kind, "compare", "표 카드는 이미 있는 비교 카드 부품");
    assert.deepEqual(full.card!.compare.rows, [{ name: "가람 핸디 WD7201", value: "2,510원" }, { name: "나래 COMS YC913", value: "16,000원" }, { name: "다솜 CM-100W", value: "20,680원" }], "이름 · 값은 코드가 그 줄에서 가른다");
    assert.deepEqual(full.card!.compare.items, [], "상품 줄(그림 · 주소)은 없다");
    assertNoSecrets(full.card, ["1,990원", "9,900원", "9,990원", "없는 상품", "할인중", "🧹"], "AI 가 덧붙인 글자는 카드에 실리지 않는다");
    assert.ok(!/\p{N}/u.test(`${full.card!.title}${full.card!.compare.columns.join("")}${full.card!.line}`), "제목 · 열 이름 · 한 줄은 코드의 고정 문구(숫자 없음)");
    assert.deepEqual((await call({ lines: [4, 2] })).card?.compare.rows.map((row) => row.value), ["20,680원", "2,510원"], "고른 순서대로");
    for (const lines of [[2], [], [2, 2], [2, 3, 3], [2, 9], [0, 2], [-1, 2], [2.5, 3], ["2", "3"], [1, 2], null, "2,3", [2, 3, 4, 2]]) {
      const out = await call({ lines });
      assert.notEqual(out.status, "shown", `거절: ${JSON.stringify(lines)}`); assert.equal(out.card, undefined, `카드 없음: ${JSON.stringify(lines)}`);
    }
    assert.notEqual((await call({ title: "x", columns: ["a", "b"], rows: [{ name: "가람 핸디 WD7201", value: "2,510원" }, { name: "나래 COMS YC913", value: "16,000원" }] })).status, "shown", "옛 모양(글자 줄)은 받지 않는다");
    const already = workReport({ status: "done", result: { summary: SUMMARY, compare: { title: "비교", columns: ["상품", "가격"], rows: [{ name: "가람", value: "2,510원" }, { name: "나래", value: "16,000원" }], items: [] } }, ended: null, goal: "x" } as never)!;
    assert.ok(already.card && already.work?.table === true, "작업 서버가 비교 카드를 줬다");
    assert.ok(!readyTools(RESULT_CARD_TOOLS, context(already.work).ctx).some((item) => item.name === "show_table"), "비교 카드가 이미 있으면 표 도구를 주지 않는다");
    assert.notEqual((await call({ lines: [2, 3] }, already.work)).status, "shown");
  });

  await rule("3) 짜임 순서 — 표 카드 → 말(맺음 글), 그 밖의 카드는 말 뒤 · 결과 차례는 AI 한 번", async () => {
    const table: TalkCard = { kind: "compare", id: "c", title: "표", line: "", compare: { title: "표", line: "", columns: ["a", "b"], rows: [{ name: "x", value: "1원" }, { name: "y", value: "2원" }], items: [] } };
    const browser: TalkCard = { kind: "browser", id: "b", title: "화면", line: "끝" };
    const split = turnCards([browser, table]);
    assert.deepEqual(split.before.map((card) => card.id), ["c"], "말 앞: 표 카드");
    assert.deepEqual(split.after.map((card) => card.id), ["b"], "그 밖의 카드는 말 뒤");
    const talk = read("app/plan/talk/Talk.tsx");
    // 2026-12-09 점검 5차 F: 나누기는 그대로 turnCards 한 곳 — 차례마다 split = turnCards(cards, bubbles) 를 한 번 만들고 split.before → 말풍선 → split.after 순서로 그린다
    const splitAt = talk.indexOf("const split = turnCards(message.cards ?? [], bubbles)"), before = talk.indexOf("{split.before.map(cardView)}", splitAt), words = talk.indexOf("{bubbles.map(", before), after = talk.indexOf("{split.after.filter(", words);
    assert.ok(before > 0 && words > before && after > words, "화면: AI 차례 안에서 표 카드가 말풍선보다 먼저, 나머지 카드는 말풍선 뒤");
    const { ctx, events } = context(done.work);
    let calls = 0;
    const CLOSING = "구매는 안 했어요. 원하시는 모델이 있으면 말씀해 주세요!";
    const model: Model = async (request) => {
      calls += 1;
      // 사장님 2026-12-12 결정 — 첫마디 · 결과 차례에도 다음 말 칩(옛 줄: 결과 차례의 도구는 표 하나뿐)
      assert.deepEqual(request.tools.map((item) => item.name), ["show_table", "suggest_next"], "결과 차례의 도구는 표 + 다음 말뿐(새 일 · 보기 칩 · 링크 카드 없음)");
      request.onText(CLOSING);
      return say(CLOSING, [{ id: "b", name: "show_table", input: { lines: [2, 3] } }]);
    };
    // 사장님 2026-12-12 결정 — 첫마디 · 결과 차례에도 다음 말 칩: 대화 API 처럼 다음 말을 켠 결과 차례(app/api/talk/route.ts nextSay: true)
    const result = await runTalkTurn({ message: TALK_REPORT_SAID, history: [], state: done.state, fallback: done.say, ensure: resultSaid(done.work!) }, { nextSay: true, model: model as never, system: "", tools: RESULT_CARD_TOOLS, context: ctx, maxSteps: 1 });
    assert.equal(calls, 1, "AI 는 한 번만 부른다(비용 그대로)");
    assert.notEqual(result.reason, "steps", "걸음 상한으로 끝나지 않는다");
    const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
    assert.equal(text, CLOSING, "표가 나갔으면 맺음 글만('잠깐 멈출게요' · 되풀이 없음)");
    assert.deepEqual(events.flatMap((event) => (event.type === "card" ? [event.card.kind] : [])), ["compare"], "표 카드 하나");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /tools: report && !otherWay \? RESULT_CARD_TOOLS : talkTools/, "결과 차례는 표 카드 도구만(다른 길 차례는 예전 그대로)");
    assert.match(route, /const talkTools = withPricedTools\(turnTools, priced\.tools\);/, "가격 비교 도구는 차례 도구 뒤에만 붙는다 — 없으면 같은 배열(지침 그대로, scripts/rule-price-compare-searched.test.ts 3)");
    assert.match(route, /const priced = report && !otherWay \? \{ pool: null, tools: \[\] \}/, "결과 차례에는 가격 비교 도구도 없다");
    assert.match(route, /report\?\.work && !otherWay \? \{ workResult: report\.work \} : \{\}/, "결과 차례에만 카드 자료(결과 글)를 도구에 준다");
    assert.match(route, /report\?\.work && !otherWay \? \{ ensure: resultSaid\(report\.work\) \} : \{\}/, "결과 차례에만 내려앉기를 건다");
  });

  await rule("4) 내려앉기 — 표가 나가지 않았고 결과 값이 AI 말에 없으면 작업 서버 결과 글이 덧붙는다 · 입력이 깨져도 '잠깐 멈출게요'가 붙지 않는다", async () => {
    const CLOSING = "구매는 안 했어요. 원하시는 모델이 있으면 말씀해 주세요!";
    const turn = async (text: string, calls: Array<{ id: string; name: string; input: Record<string, unknown>; invalid?: string }>, report = done) => {
      const { ctx, events } = context(report.work);
      let count = 0;
      const model: Model = async (request) => { count += 1; if (text) request.onText(text); return say(text, calls); };
      const result = await runTalkTurn({ message: TALK_REPORT_SAID, history: [], state: report.state, fallback: report.say, ensure: resultSaid(report.work!) }, { model: model as never, system: "", tools: RESULT_CARD_TOOLS, context: ctx, maxSteps: 1 });
      const streamed = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
      const final = events.flatMap((event) => (event.type === "assistant" ? [event.text] : [])).at(-1) ?? "";
      return { result, count, streamed, final, cards: events.flatMap((event) => (event.type === "card" ? [event.card] : [])) };
    };
    const VALUES = ["2,510원", "16,000원", "20,680원"];
    const whole = (out: { streamed: string; final: string; count: number; result: { reason: string } }, label: string) => {
      for (const value of VALUES) { assert.ok(out.streamed.includes(value), `${label}: 흐르는 글에 값이 있다(${value})`); assert.ok(out.final.includes(value), `${label}: 확정 답에 값이 있다(${value})`); }
      assert.ok(!out.streamed.includes(TALK_MESSAGES.steps) && !out.final.includes(TALK_MESSAGES.steps), `${label}: '여기까지 하고 잠깐 멈출게요'가 붙지 않는다`);
      assert.notEqual(out.result.reason, "steps", `${label}: 걸음 상한으로 끝나지 않는다`);
      assert.equal(out.count, 1, `${label}: AI 는 한 번만 부른다`);
      assert.equal(out.final.split("2,510원").length - 1, 1, `${label}: 같은 값을 두 번 말하지 않는다`);
    };
    // (가) 표 도구를 부르지 않고 맺음 한 줄만 썼다 — 결과 글이 덧붙는다
    const none = await turn(CLOSING, []);
    whole(none, "도구 안 부름");
    assert.ok(none.final.startsWith(CLOSING) && none.final.endsWith(SUMMARY), "AI 말 뒤 새 문단으로 작업 서버 결과 글");
    // (나) 표를 불렀는데 거절됐다(모르는 번호 · 옛 모양으로 지은 값) — AI 가 지은 값은 어디로도 나가지 않는다
    const wrong = await turn(CLOSING, [{ id: "t", name: "show_table", input: { lines: [2, 9], title: "최저가 1,990원", rows: [{ name: "없는 상품", value: "9,990원" }] } }]);
    assert.equal(wrong.cards.length, 0, "표는 나가지 않았다");
    whole(wrong, "거절");
    assert.ok(!/1,990원|9,990원|없는 상품/.test(wrong.final), "AI 가 지은 값은 글로도 나가지 않는다");
    // (다) 한 줄만 골라 표가 못 됐다 · 값으로 가를 수 없는 줄을 골랐다
    whole(await turn(CLOSING, [{ id: "t", name: "show_table", input: { lines: [2] } }]), "한 줄뿐");
    whole(await turn(CLOSING, [{ id: "t", name: "show_table", input: { lines: [1, 2] } }]), "가를 수 없는 줄");
    // (라) 표 입력 JSON 이 깨졌다
    const broken = await turn(CLOSING, [{ id: "t", name: "show_table", input: {}, invalid: "{\"title\": \"무선" }]);
    whole(broken, "깨진 입력");
    assert.equal(broken.cards.length, 0);
    // (마) AI 가 말 없이 깨진 표만 불렀다 — 결과 글은 한 번만
    whole(await turn("", [{ id: "t", name: "show_table", input: {}, invalid: "{" }]), "말 없음 + 깨진 입력");
    whole(await turn("", []), "말도 도구도 없음");
    // (바) AI 가 값을 제 말로 다 전했다 — 덧붙이지 않는다
    const told = "가람 핸디 WD7201 2,510원, 나래 COMS YC913 16,000원, 다솜 CM-100W 20,680원이에요. 구매는 안 했어요.";
    assert.equal((await turn(told, [])).final, told, "값이 이미 말에 있으면 그대로");
    // (사) 표가 나갔거나 작업 서버 비교 카드가 이미 있으면 덧붙이지 않는다
    const already = workReport({ status: "done", result: { summary: SUMMARY, compare: { title: "비교", columns: ["상품", "가격"], rows: [{ name: "가람", value: "2,510원" }, { name: "나래", value: "16,000원" }], items: [] } }, ended: null, goal: "x" } as never)!;
    assert.equal((await turn(CLOSING, [], already)).final, CLOSING, "비교 카드가 값을 보이면 맺음 글만");
    assert.equal(resultSaid(done.work!)(CLOSING, 1), "", "카드가 나갔으면 빈 글");
    // (아) 숫자가 없는 결과는 AI 말 그대로
    const plain = workReport({ status: "done", result: { summary: "신청서를 냈어요." }, ended: null, goal: "x" } as never)!;
    assert.equal((await turn("신청서를 냈어요!", [], plain)).final, "신청서를 냈어요!");
  });

  await rule("5) 성질 — 표 카드의 모든 이름 · 값은 결과 글 한 줄의 연속된 부분 글자다(이름이 다른 이름의 일부 · 전각 숫자 · 긴 줄 · 빼기 부호 …)", async () => {
    const { tableCard, resultLines } = await import("../lib/talk/result-cards");
    const { COMPARE_LIMITS } = await import("../lib/talk/compare");
    const CASES = [
      SUMMARY, "A마트 2,510원, B마트 3,000원", "삼성 TV 9,900원, 삼성 TV 프로 19,900원, 삼성 TV 프로 맥스 29,900원", "A마트 ２,５１０원, B마트 ３,０００원", "A마트 이천오백원, B마트 삼천원, C마트 2,000원",
      `${"가".repeat(100)} 2,510원, B마트 3,000원, C마트 1,000원`, `A마트 1,000원 ${"나".repeat(40)}, B마트 3,000원, C마트 4,200원`, `A마트 ${"9".repeat(40)}원, B마트 3,000원, C마트 4,200원`,
      "서울 -3도, 부산 −1도, 제주 +5도", "서울: 3시간 20분 · 부산: 5시간 · 대전: 1시간 50분", "환율 1,350.5원. 금리 3.5%. 물가 2.1% 올랐어요", "1위 가람 WD7201 2,510원! 2위 나래 YC913 16,000원? 3위 다솜 100W",
      "가격은 2,510원입니다. 배송비는 3,000원이에요; 합계 5,510원", "A마트 2,510원,B마트 3,000원 C마트 4,200원, D마트 5,000원", "2,510원, 3,000원, A마트", "", "   ",
    ];
    let cards = 0;
    for (const facts of CASES) {
      const lines = resultLines(facts);
      for (const line of lines) assert.ok(line && facts.includes(line), `줄은 결과 글의 연속된 부분: ${line.slice(0, 30)}`);
      const count = Math.min(lines.length, 6);
      for (let mask = 0; mask < 1 << count; mask++) {
        const picked = Array.from({ length: count }, (_, index) => index + 1).filter((n) => mask & (1 << (n - 1)));
        for (const order of [picked, [...picked].reverse()]) {
          const card = tableCard({ lines: order, title: "지은 제목 1,990원", columns: ["8,888원", "값"], rows: [{ name: "지은 이름", value: "9,990원" }], line: "지은 한 줄 7,777원" }, facts, "t");
          if (!card) continue;
          cards += 1;
          assert.ok(order.length >= 2 && card.compare.rows.length === order.length, "고른 줄 수만큼 · 둘 이상");
          card.compare.rows.forEach((row, index) => {
            const line = lines[order[index] - 1];
            assert.ok(row.name && row.value, "빈 칸 없음");
            assert.ok(line.startsWith(row.name), `이름은 그 줄의 앞부분 그대로: "${row.name}" ← "${line.slice(0, 40)}"`);
            const at = line.indexOf(row.value, row.name.length);
            assert.ok(at >= row.name.length, `값은 그 줄에서 이름 뒤 연속된 부분: "${row.value}" ← "${line.slice(0, 40)}"`);
            assert.ok(/^[-−+]?\p{Nd}/u.test(row.value), `값은 숫자로 시작한다: ${row.value}`);
            const next = line[at + row.value.length] ?? "";
            assert.ok(!/[\p{Nd},.]/u.test(next) || !/\p{Nd}$/u.test(row.value), `숫자 가운데서 잘리지 않는다: "${row.value}" 다음 "${next}"`);
            assert.ok(row.name.length <= COMPARE_LIMITS.name && row.value.length <= COMPARE_LIMITS.value, "길이 안(잘린 것이 아니라 온전한 것)");
          });
          assert.ok(!/\p{N}/u.test(`${card.title}${card.line}${card.compare.columns.join("")}`), "제목 · 한 줄 · 열 이름에 숫자 없음");
          assertNoSecrets(card, ["지은", "1,990원", "8,888원", "9,990원", "7,777원"], "AI 가 쓴 글자");
        }
      }
    }
    assert.ok(cards > 30, `표가 실제로 여럿 만들어졌다(${cards})`);
    // 본보기 몇 개 — 값이 말이 되는가
    const rowsOf = (facts: string, lines: number[]) => tableCard({ lines }, facts, "t")?.compare.rows ?? null;
    assert.deepEqual(rowsOf("삼성 TV 9,900원, 삼성 TV 프로 19,900원", [1, 2]), [{ name: "삼성 TV", value: "9,900원" }, { name: "삼성 TV 프로", value: "19,900원" }], "이름이 다른 이름의 일부여도 제 줄의 값");
    assert.deepEqual(rowsOf("A마트 ２,５１０원, B마트 ３,０００원", [1, 2]), [{ name: "A마트", value: "２,５１０원" }, { name: "B마트", value: "３,０００원" }], "전각 숫자도 그 줄 글자 그대로");
    assert.deepEqual(rowsOf("서울 -3도, 부산 −1도, 제주 +5도", [1, 2, 3])?.map((row) => row.value), ["-3도", "−1도", "+5도"], "빼기 · 더하기 부호는 값에 붙는다");
    assert.deepEqual(rowsOf("서울: 3시간 20분 · 부산: 5시간", [1, 2]), [{ name: "서울", value: "3시간 20분" }, { name: "부산", value: "5시간" }], "잇단 숫자 낱말은 한 값");
    assert.equal(rowsOf("A마트 이천오백원, B마트 삼천원, C마트 2,000원", [1, 3]), null, "가를 수 없는 줄(숫자 없음)이 하나라도 있으면 표 없음");
    assert.equal(rowsOf(`${"가".repeat(100)} 2,510원, B마트 3,000원, C마트 1,000원`, [1, 2]), null, "이름이 길이를 넘는 줄 — 자르지 않고 표를 내지 않는다");
    assert.equal(rowsOf(`A마트 ${"9".repeat(40)}원, B마트 3,000원, C마트 4,200원`, [1, 2]), null, "값이 길이를 넘는 줄 — 잘린 숫자가 나가지 않는다");
    assert.deepEqual(rowsOf(`A마트 ${"9".repeat(40)}원, B마트 3,000원, C마트 4,200원`, [2, 3])?.length, 2, "다른 줄은 그대로 표가 된다");
    for (const gone of ["pairedInFacts", "numbersInFacts", "inFacts"]) assert.ok(!read("lib/talk/result-cards.ts").includes(gone), `글자 대조는 두지 않는다: ${gone}`);
  });

  if (failures.length) { console.log(`\ntalk-result-cards: ${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk-result-cards: 일 결과 표 카드 · 방문 주소 없음 · 내려앉기 규칙 5개 통과");
}
void main();
