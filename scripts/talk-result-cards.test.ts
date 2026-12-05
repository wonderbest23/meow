import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertNoSecrets } from "./lib/no-secrets";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 맡긴 일의 최종 답 짜임 — 참고 앱 실측(2026-12-06, 저장소 밖 측정 폴더 01 · 02 · 07 · 08): 일을 맡으면 "…확인해 볼게요!" 한 줄이 먼저 오고(① — 이미 있는 시작 차례),
 * 끝나면 ② 표 카드(이름 | 값) → ③ 링크 카드(본 페이지) → ④ 맺음 글("구매는 안 했고 …") 순서로 한꺼번에 온다.
 * 이 PR 은 ② → ④ 만 한다(표 카드 → 맺음 글). ③ 링크 카드는 뺐다 — 방문한 주소에 인증 값이 섞일 수 있어(경로 · 쿼리 · 해시) 주소를 아예 남기지 않는다(다음 PR).
 * 일반 규칙(실제 AI 0 · 작업 서버 0, 가짜 AI 대본):
 *   1) 결과 차례에 손님에게 가는 어떤 값에도 방문 주소가 없다 — 도구는 show_table 하나 · 작업 서버가 주소를 적지 않는다 · 상태 응답에 pages 없음 · AI 자료 · 카드 · 화면에 닿는 길 없음
 *   2) 항목이 둘 이상이고 값이 있으면 표 카드 — 표의 이름 · 값은 결과 글에 있는 것만(없는 줄은 버린다). 한 줄뿐이면 표 없음 · 작업 서버가 이미 비교 카드를 줬으면 또 만들지 않는다
 *   3) 짜임 순서 — 같은 AI 차례 안에서 표 카드 → 말(맺음 글), 그 밖의 카드는 말 뒤. 결과 차례는 AI 한 번 부름으로 끝난다(걸음 상한 문구 없음)
 *   5) 표 카드의 글자 값은 전부 결과 글에서 — 제목 · 열 이름의 숫자, 줄의 이름 · 값 짝(이름 뒤 가장 가까운 값)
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
    assert.deepEqual(Object.keys(done.work!).sort(), ["facts", "table"], "카드 자료에 방문한 쪽이 없다");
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

  await rule("2) 표 카드 — 항목 둘 이상 + 값이면 표, 이름 · 값은 결과 글에 있는 것만 · 한 줄뿐이면 표 없음", async () => {
    assert.match(done.state, /show_table/, "결과 차례 지침: 항목이 둘 이상이고 값이 있으면 표");
    const rows = [{ name: "가람 핸디 WD7201", value: "2,510원" }, { name: "나래 COMS YC913", value: "16,000원" }, { name: "다솜 CM-100W", value: "20,680원" }];
    const full = context(done.work);
    const shown = await tool("show_table").run!(full.ctx, { title: "무선청소기 최저가", emoji: "🧹", columns: ["모델명", "최저가"], rows: [...rows, { name: "라온 HA-9K", value: "23,830원" }] }, "t1") as { status?: string };
    assert.equal(shown.status, "shown");
    const table = full.cards()[0] as Extract<TalkCard, { kind: "compare" }>;
    assert.equal(table?.kind, "compare", "표 카드는 이미 있는 비교 카드 부품");
    assert.deepEqual(table.compare.rows, rows, "결과 글에 없는 줄(지어낸 상품 · 값)은 버린다");
    assert.deepEqual(table.compare.columns, ["모델명", "최저가"]);
    assert.deepEqual(table.compare.items, [], "상품 줄(그림 · 주소)은 AI 가 만들지 않는다");
    const priced = context(done.work);
    await tool("show_table").run!(priced.ctx, { title: "무선청소기 최저가", columns: ["모델명", "최저가"], rows: [{ name: "가람 핸디 WD7201", value: "1,000원" }, { name: "나래 COMS YC913", value: "16,000원" }, { name: "다솜 CM-100W", value: "20,680원" }] }, "t2");
    assert.deepEqual((priced.cards()[0] as Extract<TalkCard, { kind: "compare" }>).compare.rows.map((row) => row.name), ["나래 COMS YC913", "다솜 CM-100W"], "값이 결과 글과 다른 줄도 버린다");
    const one = context(done.work);
    const refused = await tool("show_table").run!(one.ctx, { title: "하나", columns: ["모델명", "최저가"], rows: [{ name: "가람 핸디 WD7201", value: "2,510원" }, { name: "없는 상품", value: "9,990원" }] }, "t3") as { status?: string };
    assert.notEqual(refused.status, "shown", "남은 줄이 하나뿐이면 표를 내지 않는다(말로 한다)");
    assert.equal(one.cards().length, 0);
    const already = workReport({ status: "done", result: { summary: SUMMARY, compare: { title: "비교", columns: ["상품", "가격"], rows: [{ name: "가람", value: "2,510원" }, { name: "나래", value: "16,000원" }], items: [] } }, ended: null, goal: "x", pages: PAGES } as never)!;
    assert.ok(already.card && already.work?.table === true, "작업 서버가 비교 카드를 줬다");
    const twice = context(already.work);
    assert.ok(!readyTools(RESULT_CARD_TOOLS, twice.ctx).some((item) => item.name === "show_table"), "비교 카드가 이미 있으면 표 도구를 주지 않는다");
    assert.notEqual((await tool("show_table").run!(twice.ctx, { title: "x", columns: ["a", "b"], rows }, "t4") as { status?: string }).status, "shown");
  });

  await rule("3) 짜임 순서 — 표 카드 → 말(맺음 글), 그 밖의 카드는 말 뒤 · 결과 차례는 AI 한 번", async () => {
    const table: TalkCard = { kind: "compare", id: "c", title: "표", line: "", compare: { title: "표", line: "", columns: ["a", "b"], rows: [{ name: "x", value: "1원" }, { name: "y", value: "2원" }], items: [] } };
    const browser: TalkCard = { kind: "browser", id: "b", title: "화면", line: "끝" };
    const split = turnCards([browser, table]);
    assert.deepEqual(split.before.map((card) => card.id), ["c"], "말 앞: 표 카드");
    assert.deepEqual(split.after.map((card) => card.id), ["b"], "그 밖의 카드는 말 뒤");
    const talk = read("app/plan/talk/Talk.tsx");
    const before = talk.indexOf("turnCards(message.cards ?? []).before.map(cardView)"), words = talk.indexOf("talkBubbles(", before), after = talk.indexOf("turnCards(message.cards ?? []).after", words);
    assert.ok(before > 0 && words > before && after > words, "화면: AI 차례 안에서 표 카드가 말풍선보다 먼저, 나머지 카드는 말풍선 뒤");
    const { ctx, events } = context(done.work);
    let calls = 0;
    const CLOSING = "구매는 안 했어요. 원하시는 모델이 있으면 말씀해 주세요!";
    const model: Model = async (request) => {
      calls += 1;
      assert.deepEqual(request.tools.map((item) => item.name), ["show_table"], "결과 차례의 도구는 표 하나뿐(새 일 · 보기 칩 · 링크 카드 없음)");
      request.onText(CLOSING);
      return say(CLOSING, [{ id: "b", name: "show_table", input: { title: "무선청소기 최저가", columns: ["모델명", "최저가"], rows: [{ name: "가람 핸디 WD7201", value: "2,510원" }, { name: "나래 COMS YC913", value: "16,000원" }] } }]);
    };
    const result = await runTalkTurn({ message: TALK_REPORT_SAID, history: [], state: done.state, fallback: done.say, ensure: resultSaid(done.work!) }, { model: model as never, system: "", tools: RESULT_CARD_TOOLS, context: ctx, maxSteps: 1 });
    assert.equal(calls, 1, "AI 는 한 번만 부른다(비용 그대로)");
    assert.notEqual(result.reason, "steps", "걸음 상한으로 끝나지 않는다");
    const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
    assert.equal(text, CLOSING, "표가 나갔으면 맺음 글만('잠깐 멈출게요' · 되풀이 없음)");
    assert.deepEqual(events.flatMap((event) => (event.type === "card" ? [event.card.kind] : [])), ["compare"], "표 카드 하나");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /tools: report && !otherWay \? RESULT_CARD_TOOLS : turnTools/, "결과 차례는 표 카드 도구만(다른 길 차례는 예전 그대로)");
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
    // (나) 표를 불렀는데 줄이 결과 글과 맞지 않아 거절됐다 — AI 가 지은 값은 글로도 나가지 않는다
    const wrong = await turn(CLOSING, [{ id: "t", name: "show_table", input: { title: "무선청소기 최저가", columns: ["모델명", "최저가"], rows: [{ name: "가람 핸디 WD7201", value: "2,150원" }, { name: "나래 COMS", value: "1.6만 원" }, { name: "없는 상품", value: "9,990원" }] } }]);
    assert.equal(wrong.cards.length, 0, "표는 나가지 않았다");
    whole(wrong, "거절");
    assert.ok(!/2,150원|1\.6만 원|9,990원/.test(wrong.final), "결과 글에 없는 값은 글로도 나가지 않는다");
    // (다) 맞는 줄이 하나뿐이라 표가 못 됐다
    whole(await turn(CLOSING, [{ id: "t", name: "show_table", input: { title: "최저가", columns: ["모델명", "최저가"], rows: [{ name: "가람 핸디 WD7201", value: "2,510원" }] } }]), "한 줄뿐");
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

  await rule("5) 표 카드의 모든 글자 값은 결과 글에서 — 제목 · 열 이름의 숫자도, 줄의 이름 · 값 짝도(A 의 값을 B 에 붙이지 못한다). 틀리면 결과 글이 손님에게 간다", async () => {
    const { tableCard } = await import("../lib/talk/result-cards");
    const FACTS = "A마트 2,510원, B마트 3,000원";
    const mart = workReport({ status: "done", result: { summary: FACTS }, ended: null, goal: "최저가" } as never)!;
    const GOOD = [{ name: "A마트", value: "2,510원" }, { name: "B마트", value: "3,000원" }], SWAPPED = [{ name: "A마트", value: "3,000원" }, { name: "B마트", value: "2,510원" }];
    const make = (input: Record<string, unknown>, facts = FACTS) => tableCard({ title: "마트 최저가", columns: ["마트", "최저가"], rows: GOOD, ...input }, facts, "t");
    assert.deepEqual(make({})?.compare.rows, GOOD, "맞는 짝은 그대로 표가 된다");
    assert.equal(make({ title: "최저가 2,510원" })?.title, "최저가 2,510원", "결과 글에 있는 숫자는 제목에 써도 된다");
    assert.equal(make({ title: "최저가 1,990원 할인중" }), null, "제목에 결과 글에 없는 숫자가 있으면 표를 내지 않는다");
    assert.equal(make({ columns: ["9,900원", "값"] }), null, "열 이름에 결과 글에 없는 숫자가 있으면 표를 내지 않는다");
    assert.equal(make({ columns: ["마트", "510원"] }), null, "더 긴 숫자의 꼬리는 결과 글의 숫자가 아니다");
    assert.equal(make({ rows: SWAPPED }), null, "짝을 바꾼 두 줄 — 표를 내지 않는다");
    assert.equal(make({ rows: [...SWAPPED, { name: "B마트", value: "3,000원" }] }), null, "짝이 틀린 줄은 빠지고, 남은 줄이 하나면 표 없음");
    const three = "A마트 2,510원, B마트 3,000원, C마트 4,200원이에요. 배송비는 3,500원이에요.";
    assert.deepEqual(make({ rows: [{ name: "A마트", value: "4,200원" }, ...GOOD.slice(1), { name: "C마트", value: "4,200원" }, { name: "C마트", value: "3,500원" }] }, three)?.compare.rows, [GOOD[1], { name: "C마트", value: "4,200원" }], "틀린 짝만 빠진다(줄에 없는 이름 너머의 값 · 다른 문장의 값도 짝이 아니다)");
    assert.deepEqual(make({ rows: [{ name: "가람 핸디 WD7201", value: "2,510원" }, { name: "나래 COMS YC913", value: "16,000원" }, { name: "다솜 CM-100W", value: "2,510원" }] }, SUMMARY)?.compare.rows.map((row) => row.name), ["가람 핸디 WD7201", "나래 COMS YC913"], "이름에 숫자가 든 줄도 짝으로 본다");
    assert.deepEqual(make({ rows: [{ name: "서울", value: "3시간" }, { name: "부산", value: "5시간" }] }, "서울: 3시간 · 부산: 5시간")?.compare.rows.length, 2, "'이름: 값' 모양도 짝");
    // 끝까지 — 틀린 표를 부르면 카드는 없고 결과 글이 손님에게 간다
    for (const input of [{ title: "최저가 1,990원 할인중", columns: ["마트", "최저가"], rows: GOOD }, { title: "마트 최저가", columns: ["9,900원", "값"], rows: GOOD }, { title: "마트 최저가", columns: ["마트", "최저가"], rows: SWAPPED }]) {
      const { ctx, events } = context(mart.work);
      const CLOSING = "구매는 안 했어요.";
      const model: Model = async (request) => { request.onText(CLOSING); return say(CLOSING, [{ id: "t", name: "show_table", input }]); };
      await runTalkTurn({ message: TALK_REPORT_SAID, history: [], state: mart.state, fallback: mart.say, ensure: resultSaid(mart.work!) }, { model: model as never, system: "", tools: RESULT_CARD_TOOLS, context: ctx, maxSteps: 1 });
      assert.equal(events.filter((event) => event.type === "card").length, 0, `카드가 나가지 않는다: ${input.title} / ${input.columns[0]}`);
      const final = events.flatMap((event) => (event.type === "assistant" ? [event.text] : [])).at(-1) ?? "";
      assert.equal(final, `${CLOSING}\n\n${FACTS}`, "작업 서버 결과 글이 그대로 간다");
      assertNoSecrets(final, ["1,990원", "9,900원"], "손님에게 간 글");
    }
  });

  if (failures.length) { console.log(`\ntalk-result-cards: ${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk-result-cards: 일 결과 표 카드 · 방문 주소 없음 · 내려앉기 규칙 5개 통과");
}
void main();
