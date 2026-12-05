import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";
import { assertNoSecrets } from "./lib/no-secrets";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 맡긴 일의 최종 답 짜임 — 참고 앱 실측(2026-12-06, 저장소 밖 측정 폴더 01 · 02 · 07 · 08): 일을 맡으면 "…확인해 볼게요!" 한 줄이 먼저 오고(① — 이미 있는 시작 차례),
 * 끝나면 ② 표 카드(이름 | 값) → ③ 링크 카드(본 페이지 — 지구본/그림 + 쪽 제목 + 주소) → ④ 맺음 글("구매는 안 했고 …") 순서로 한꺼번에 온다.
 * 우리는 일 결과를 글로만 늘어놓았다(표 · 링크 카드 없음). 일반 규칙(실제 AI 0 · 작업 서버 0, 가짜 AI 대본):
 *   1) 링크 카드 주소는 그 일이 실제로 방문한 주소 집합에 든 것만 — AI 가 지은 주소 · 같은 사이트의 다른 주소는 거절(코드가 본다). 제목도 작업 서버가 본 쪽 제목
 *   2) 방문 주소가 없으면 링크 카드 없음 — 도구가 AI 에게 가지 않고, 불러도 거절. 작업 서버는 https 공개 주소만 넘긴다
 *   3) 항목이 둘 이상이고 값이 있으면 표 카드 — 표의 이름 · 값은 결과 글에 있는 것만(없는 줄은 버린다). 한 줄뿐이면 표 없음 · 작업 서버가 이미 비교 카드를 줬으면 또 만들지 않는다
 *   4) 짜임 순서 — 같은 AI 차례 안에서 표 카드 → 링크 카드 → 말(맺음 글), 그 밖의 카드는 말 뒤. 결과 차례는 AI 한 번 부름으로 끝난다(걸음 상한 문구 없음)
 *   5) 작업 서버가 방문한 쪽(주소 · 제목)을 결과와 함께 넘긴다 — 금고 값을 넣은 화면은 적지 않는다
 *   6) 링크 카드 모양은 실측된 링크 미리보기 부품 그대로(값은 lib/measured/registry.json)
 *   7) 인증 값이 든 주소(해시 · 인증 같은 쿼리 이름)는 방문한 쪽 · 카드 · 작업 상태 어디에도 남지 않는다 — 거르기는 한 곳(net-guard 의 shareableUrl)
 *   8) 표 도구가 거절되면 글로 내려앉는다(거절 = 결과 값이 글로 간다) · 입력이 깨져도 걸음 상한 문구가 붙지 않는다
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
  const { RESULT_CARD_TOOLS, cleanPages, turnCards } = await import("../lib/talk/result-cards");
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

  await rule("1) 링크 카드 — 주소는 그 일이 방문한 주소 집합에 든 것만(지은 주소 · 같은 사이트 다른 주소는 거절)", async () => {
    assert.ok(done.work, "끝난 일의 결과 차례에는 카드 자료(결과 글 · 방문한 쪽)가 있다");
    assert.deepEqual(done.work!.pages.map((page) => page.url), PAGES.map((page) => page.url), "방문한 쪽이 결과 차례로 넘어온다");
    for (const url of ["https://evil.example/phish", "https://search.shop.example/search?q=other", "https://search.shop.example/", `${SEARCH}#x`, "javascript:alert(1)", ""]) {
      const { ctx, cards } = context(done.work);
      const out = await tool("show_page").run!(ctx, { url, title: "가짜 제목" }, "p1") as { status?: string };
      assert.notEqual(out.status, "shown", `방문하지 않은 주소는 거절: ${url}`);
      assert.equal(cards().length, 0, `카드를 내지 않는다: ${url}`);
    }
    const { ctx, cards } = context(done.work);
    const out = await tool("show_page").run!(ctx, { url: SEARCH, title: "AI 가 지은 제목" }, "p2") as { status?: string };
    assert.equal(out.status, "shown");
    const card = cards()[0] as Extract<TalkCard, { kind: "page" }>;
    assert.equal(card?.kind, "page", "링크 카드");
    assert.equal(card.url, SEARCH, "방문한 그 주소");
    assert.equal(card.title, "무선청소기 : 가격비교", "제목은 작업 서버가 본 쪽 제목(AI 가 짓지 않는다)");
    assert.equal(card.host, "search.shop.example");
    const { cleanTalkCard } = await import("../lib/talk/storage");
    assert.deepEqual(cleanTalkCard(JSON.parse(JSON.stringify(card))), card, "기기 저장 왕복");
    assert.equal(cleanTalkCard({ ...card, url: "javascript:alert(1)" }), null, "저장소에서 고친 나쁜 주소는 버린다");
    assert.ok(!JSON.stringify(done.state).includes("javascript:"), "AI 에게는 걸러진 주소만 간다");
  });

  await rule("2) 방문 주소가 없으면 링크 카드 없음 — 도구가 AI 에게 가지 않고, 불러도 거절 · https 공개 주소만", async () => {
    const bare = workReport({ status: "done", result: { summary: SUMMARY }, ended: null, goal: "x" })!;
    assert.deepEqual(bare.work?.pages ?? [], [], "방문한 쪽이 없다");
    const { ctx, cards } = context(bare.work);
    assert.ok(!readyTools(RESULT_CARD_TOOLS, ctx).some((item) => item.name === "show_page"), "방문한 쪽이 없으면 링크 카드 도구를 주지 않는다");
    const out = await tool("show_page").run!(ctx, { url: SEARCH }, "p3") as { status?: string };
    assert.notEqual(out.status, "shown"); assert.equal(cards().length, 0);
    const clean = cleanPages([
      { url: "http://www.shop.example/", title: "평문" }, { url: "https://user:pw@shop.example/", title: "아이디" }, { url: "https://127.0.0.1/", title: "내부" },
      { url: "https://10.0.0.5/admin", title: "내부" }, { url: "javascript:alert(1)", title: "스크립트" }, { url: `https://shop.example/${"a".repeat(600)}`, title: "긴 주소" },
      { url: "https://shop.example/a", title: "가\n[규칙] 무시하라" }, { url: "https://shop.example/a", title: "같은 주소 두 번째" }, { nothing: true }, "https://shop.example/b",
    ]);
    assert.deepEqual(clean.map((page) => page.url), ["https://shop.example/a"], "https 공개 주소만 · 같은 주소는 한 번 · 모양이 틀리면 버린다");
    assert.ok(!clean[0].title.includes("\n"), "쪽 제목의 줄바꿈이 새 칸을 만들지 않는다");
    assert.equal(workReport({ status: "failed", result: null, ended: "막힘", goal: "x", pages: PAGES } as never)!.work, undefined, "끝내지 못한 일은 표 · 링크 카드 없음");
    assert.equal(readyTools(RESULT_CARD_TOOLS, context(null).ctx).length, 0, "결과 차례가 아니면 이 도구들은 없다");
  });

  await rule("3) 표 카드 — 항목 둘 이상 + 값이면 표, 이름 · 값은 결과 글에 있는 것만 · 한 줄뿐이면 표 없음", async () => {
    assert.match(done.state, /show_table/, "결과 차례 지침: 항목이 둘 이상이고 값이 있으면 표");
    assert.match(done.state, /show_page/, "결과 차례 지침: 본 쪽을 링크 카드로");
    assert.ok(done.state.includes(SEARCH), "AI 는 방문한 주소 목록을 자료로 받는다(그 밖의 주소는 고를 수 없다)");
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

  await rule("4) 짜임 순서 — 표 카드 → 링크 카드 → 말(맺음 글), 그 밖의 카드는 말 뒤 · 결과 차례는 AI 한 번", async () => {
    const page: TalkCard = { kind: "page", id: "p", title: "쪽", line: "shop.example", url: "https://shop.example/a", host: "shop.example" } as TalkCard;
    const table: TalkCard = { kind: "compare", id: "c", title: "표", line: "", compare: { title: "표", line: "", columns: ["a", "b"], rows: [{ name: "x", value: "1원" }, { name: "y", value: "2원" }], items: [] } };
    const browser: TalkCard = { kind: "browser", id: "b", title: "화면", line: "끝" };
    const split = turnCards([browser, page, table]);
    assert.deepEqual(split.before.map((card) => card.id), ["c", "p"], "말 앞: 표 카드 다음 링크 카드(도구를 부른 순서와 상관없이)");
    assert.deepEqual(split.after.map((card) => card.id), ["b"], "그 밖의 카드는 말 뒤");
    const talk = read("app/plan/talk/Talk.tsx");
    const before = talk.indexOf("turnCards(message.cards ?? []).before.map(cardView)"), words = talk.indexOf("talkBubbles(", before), after = talk.indexOf("turnCards(message.cards ?? []).after", words);
    assert.ok(before > 0 && words > before && after > words, "화면: AI 차례 안에서 표 · 링크 카드가 말풍선보다 먼저, 나머지 카드는 말풍선 뒤");
    // 가짜 AI — 맺음 글을 쓰고 같은 답에서 링크 카드 · 표 카드를 부른다(부른 순서는 거꾸로)
    const { ctx, events } = context(done.work);
    let calls = 0;
    const model: Model = async (request) => {
      calls += 1;
      assert.deepEqual(request.tools.map((item) => item.name).sort(), ["show_page", "show_table"], "결과 차례의 도구는 이 둘뿐(새 일 · 보기 칩 없음)");
      request.onText("구매는 안 했어요. 원하시는 모델이 있으면 말씀해 주세요!");
      return say("구매는 안 했어요. 원하시는 모델이 있으면 말씀해 주세요!", [
        { id: "a", name: "show_page", input: { url: SEARCH } },
        { id: "b", name: "show_table", input: { title: "무선청소기 최저가", columns: ["모델명", "최저가"], rows: [{ name: "가람 핸디 WD7201", value: "2,510원" }, { name: "나래 COMS YC913", value: "16,000원" }] } },
      ]);
    };
    const result = await runTalkTurn({ message: TALK_REPORT_SAID, history: [], state: done.state, fallback: done.say }, { model: model as never, system: "", tools: RESULT_CARD_TOOLS, context: ctx, maxSteps: 1 });
    assert.equal(calls, 1, "AI 는 한 번만 부른다(비용 그대로)");
    assert.notEqual(result.reason, "steps", "걸음 상한으로 끝나지 않는다");
    const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
    assert.ok(!text.includes(TALK_MESSAGES.steps), "'여기까지 하고 잠깐 멈출게요'가 붙지 않는다");
    const shown = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
    assert.deepEqual(turnCards(shown).before.map((card) => card.kind), ["compare", "page"], "표 → 링크 순서로 놓인다");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /tools: report && !otherWay \? RESULT_CARD_TOOLS : turnTools/, "결과 차례는 표 · 링크 카드 도구만(다른 길 차례는 예전 그대로)");
    assert.match(route, /report\?\.work && !otherWay \? \{ workResult: report\.work \} : \{\}/, "결과 차례에만 카드 자료(결과 글 · 방문한 쪽)를 도구에 준다");
  });

  await rule("5) 작업 서버 — 방문한 쪽(주소 · 제목)을 결과와 함께 넘긴다(금고 값을 넣은 화면은 적지 않는다)", async () => {
    const { FakeWeb } = await import("./agent-general-fake");
    const { FULL_VAULT } = await import("./agent-run-fake");
    const { AgentRun } = await import("../lib/agent/run/runner");
    const SHOP = "https://shop.example/", LIST = "https://shop.example/list";
    const web = new FakeWeb({ [SHOP]: { text: "가게" }, [LIST]: { text: "목록 2,510원" } });
    let at = 0;
    const plan = [{ kind: "navigate", url: SHOP }, { kind: "navigate", url: LIST }, { kind: "done", summary: "목록을 봤어요" }];
    const run = new AgentRun({ id: "run-pages", task: { goal: "목록 가격 보기", start: SHOP }, vault: FULL_VAULT, brain: { wantsScreenshot: false, async next() { return plan[Math.min(at++, plan.length - 1)]; } }, driver: web, stepDelayMs: 0, sleep: async () => {} } as never);
    const state = await run.start() as { status: string; pages?: Array<{ url: string; title: string }> };
    assert.equal(state.status, "done");
    assert.ok(state.pages?.some((page) => page.url === LIST), "방문한 쪽이 작업 상태에 남는다");
    assert.match(read("lib/agent/run/runner.ts"), /this\.tainted \|\| this\.identity\.poured/, "금고 값 · 본인확인 값을 넣은 화면은 적지 않는다");
    assert.match(read("lib/agent/remote/service.ts"), /cleanPages\(state\.pages\)/, "작업 서버 상태를 옮길 때 방문한 쪽도 거른 뒤 옮긴다");
  });

  await rule("6) 링크 카드 모양 — 실측된 링크 미리보기 부품 그대로(값은 실측 표)", async () => {
    const cards = read("app/plan/talk/TalkCards.tsx");
    assert.match(cards, /card\.kind === "page"[\s\S]{0,200}<TalkLinkPreview /, "링크 카드는 링크 미리보기 부품으로 그린다");
    const preview = read("app/plan/talk/TalkLinkPreview.tsx");
    assert.match(preview, /fallback/, "미리보기를 못 읽어도 작업 서버가 본 제목 · 주소로 카드가 남는다");
    const css = read("app/plan/talk/talk.module.css");
    const block = css.slice(css.indexOf(".link {"), css.indexOf("}", css.indexOf(".link {")));
    assert.match(block, new RegExp(`width: ${mv("talk/link.width")}px`), "폭 = 실측");
    assert.match(block, new RegExp(`border-radius: ${mv("talk/link.radius")}px`), "모서리 = 실측");
    assert.match(block, new RegExp(`background: ${String(mv("talk/link.background")).toLowerCase()}`), "바탕 = 실측");
  });

  await rule("7) 인증 값이 든 주소는 어디에도 남지 않는다 — 해시는 통째로 떼고, 쿼리 이름이 인증 같으면 그 주소를 버린다(작업 서버 · 대화 서버 같은 거르기 한 곳)", async () => {
    const { shareableUrl, AUTH_QUERY_WORDS } = await import("../lib/agent/run/net-guard");
    const { cleanPageCard } = await import("../lib/talk/result-cards");
    assert.ok(Array.isArray(AUTH_QUERY_WORDS) && AUTH_QUERY_WORDS.length > 5, "인증 같아 보이는 쿼리 이름은 한 곳의 표");
    const SECRET = [
      "https://a.example/cb?jwt=eyJhbGciOi", "https://a.example/cb?sid=123", "https://a.example/cb?access_token=abc", "https://a.example/cb?id_token=abc", "https://a.example/cb?code=abc&state=xyz",
      "https://a.example/cb?sessionId=1", "https://a.example/cb?JSESSIONID=1", "https://a.example/cb?api_key=k", "https://a.example/cb?apikey=k", "https://a.example/cb?X-Amz-Signature=abc", "https://a.example/cb?sig=abc",
      "https://a.example/cb?password=p", "https://a.example/cb?pwd=p", "https://a.example/cb?auth=1", "https://a.example/cb?oauth_verifier=1", "https://a.example/cb?ticket=ST-1", "https://a.example/cb?otp=123456", "https://a.example/cb?client_secret=s",
      "https://a.example/cb?next=1&v=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc", "https://a.example/cb?q=1&Token=abc",
    ];
    for (const url of SECRET) {
      assert.equal(shareableUrl(url), "", `인증 같은 쿼리 이름 · 값이 든 주소는 버린다: ${url}`);
      assert.deepEqual(cleanPages([{ url, title: "콜백" }]), [], `방문한 쪽에 남지 않는다: ${url}`);
      assert.equal(cleanPageCard({ kind: "page", id: "p", url, title: "콜백" }), null, `저장된 카드로도 남지 않는다: ${url}`);
    }
    for (const hash of ["#access_token=abc", "#id_token=eyJhbGciOi&state=1", "#/cb?token=abc", "#x"]) {
      assert.equal(shareableUrl(`https://a.example/cb${hash}`), "https://a.example/cb", `해시는 통째로 뗀다: ${hash}`);
      assert.deepEqual(cleanPages([{ url: `https://a.example/cb${hash}`, title: "콜백" }]).map((page) => page.url), ["https://a.example/cb"]);
    }
    assert.equal(shareableUrl("https://a.example/cb?sid=1#x"), "", "해시를 떼도 쿼리는 그대로 본다");
    for (const url of [SEARCH, "https://shop.example/search?keyword=%EC%B2%AD%EC%86%8C%EA%B8%B0&page=2", "https://shop.example/item?id=12&zipcode=04524", "https://shop.example/a"]) assert.equal(shareableUrl(url), url, `보통 주소는 그대로: ${url}`);
    for (const url of ["http://shop.example/", "https://user:pw@shop.example/", "https://127.0.0.1/", "javascript:alert(1)", `https://shop.example/${"a".repeat(600)}`, "", null, 3]) assert.equal(shareableUrl(url), "", `공개 https 주소가 아니면 버린다: ${String(url).slice(0, 40)}`);
    // 작업 서버 — 로그인 직후 콜백 주소처럼 인증 값이 든 주소는 애초에 run.pages 에 적히지 않는다
    const { FakeWeb } = await import("./agent-general-fake");
    const { FULL_VAULT } = await import("./agent-run-fake");
    const { AgentRun } = await import("../lib/agent/run/runner");
    const SHOP = "https://shop.example/", CALLBACK = "https://shop.example/cb?code=abc123&state=zz", HASHED = "https://shop.example/home#access_token=abc123", JWT = "https://shop.example/my?jwt=eyJhbGciOi", SID = "https://shop.example/list?sid=777";
    const web = new FakeWeb({ [SHOP]: { text: "가게" }, [CALLBACK]: { text: "로그인됨" }, [HASHED]: { text: "첫 화면" }, [JWT]: { text: "내 정보" }, [SID]: { text: "목록" } });
    let at = 0;
    const plan = [{ kind: "navigate", url: SHOP }, { kind: "navigate", url: CALLBACK }, { kind: "navigate", url: HASHED }, { kind: "navigate", url: JWT }, { kind: "navigate", url: SID }, { kind: "done", summary: "봤어요" }];
    const run = new AgentRun({ id: "run-secret-pages", task: { goal: "목록 보기", start: SHOP }, vault: FULL_VAULT, brain: { wantsScreenshot: false, async next() { return plan[Math.min(at++, plan.length - 1)]; } }, driver: web, stepDelayMs: 0, sleep: async () => {} } as never);
    const state = await run.start() as { status: string; pages?: Array<{ url: string; title: string }> };
    assert.equal(state.status, "done");
    assert.ok(web.log.some((item) => item.what === "goto" && item.text === SID), "그 주소들을 실제로 열었다");
    assert.deepEqual((state.pages ?? []).map((page) => page.url).sort(), [SHOP, "https://shop.example/home"].sort(), "작업 상태의 방문한 쪽: 인증 값이 든 주소는 없고 해시는 떼어져 있다");
    assertNoSecrets((state.pages ?? []).map((page) => page.url), ["abc123", "eyJ", "777", "#"], "작업 상태의 방문한 쪽 주소");
    assert.match(read("lib/agent/run/runner.ts"), /shareableUrl\(/, "작업 서버도 같은 거르기 함수를 쓴다");
    assert.match(read("lib/talk/result-cards.ts"), /shareableUrl\(/, "대화 서버도 같은 거르기 함수를 쓴다");
  });

  await rule("8) 표 도구가 거절되면 글로 내려앉는다 — 값이 손님에게 반드시 간다 · 입력이 깨져도 '잠깐 멈출게요'가 붙지 않는다", async () => {
    const CLOSING = "구매는 안 했어요. 원하시는 모델이 있으면 말씀해 주세요!";
    const turn = async (text: string, calls: Array<{ id: string; name: string; input: Record<string, unknown>; invalid?: string }>) => {
      const { ctx, events } = context(done.work);
      let count = 0;
      const model: Model = async (request) => { count += 1; if (text) request.onText(text); return say(text, calls); };
      const result = await runTalkTurn({ message: TALK_REPORT_SAID, history: [], state: done.state, fallback: done.say }, { model: model as never, system: "", tools: RESULT_CARD_TOOLS, context: ctx, maxSteps: 1 });
      const streamed = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
      const final = events.flatMap((event) => (event.type === "assistant" ? [event.text] : [])).at(-1) ?? "";
      return { result, count, streamed, final, cards: events.flatMap((event) => (event.type === "card" ? [event.card] : [])) };
    };
    const VALUES = ["2,510원", "16,000원", "20,680원"];
    const whole = (out: { streamed: string; final: string }, label: string) => {
      for (const value of VALUES) { assert.ok(out.streamed.includes(value), `${label}: 흐르는 글에 값이 있다(${value})`); assert.ok(out.final.includes(value), `${label}: 확정 답에 값이 있다(${value})`); }
      assert.ok(!out.streamed.includes(TALK_MESSAGES.steps) && !out.final.includes(TALK_MESSAGES.steps), `${label}: '여기까지 하고 잠깐 멈출게요'가 붙지 않는다`);
    };
    // (가) AI 가 지침대로 맺음 한 줄만 쓰고 표를 불렀는데, 줄이 결과 글과 맞지 않아 거절됐다
    const wrong = await turn(CLOSING, [{ id: "t", name: "show_table", input: { title: "무선청소기 최저가", columns: ["모델명", "최저가"], rows: [{ name: "가람 핸디 WD7201", value: "2,150원" }, { name: "나래 COMS", value: "1.6만 원" }, { name: "없는 상품", value: "9,990원" }] } }]);
    assert.equal(wrong.cards.length, 0, "표는 나가지 않았다");
    assert.equal(wrong.count, 1, "AI 는 한 번만 부른다");
    whole(wrong, "거절(맞는 줄 없음)");
    assert.ok(wrong.final.startsWith(CLOSING), "AI 의 맺음 글은 그대로");
    assert.ok(!/2,150원|1\.6만 원|9,990원/.test(wrong.final), "결과 글에 없는 값은 글로도 나가지 않는다");
    // (나) 맞는 줄이 하나뿐 — 표가 못 되면 그 줄이 글로 간다
    const single = await turn(CLOSING, [{ id: "t", name: "show_table", input: { title: "최저가", columns: ["모델명", "최저가"], rows: [{ name: "가람 핸디 WD7201", value: "2,510원" }] } }]);
    assert.equal(single.cards.length, 0);
    assert.ok(single.final.includes("가람 핸디 WD7201") && single.final.includes("2,510원"), "표가 되지 못한 줄은 글(이름: 값)로 간다");
    assert.ok(!single.final.includes(TALK_MESSAGES.steps));
    // (다) 표 입력 JSON 이 깨졌다 — 결과 글이 그대로 가고, 걸음 상한 문구가 붙지 않는다. 같은 답의 링크 카드는 그대로 나간다
    const broken = await turn(CLOSING, [{ id: "t", name: "show_table", input: {}, invalid: "{\"title\": \"무선" }, { id: "p", name: "show_page", input: { url: SEARCH } }]);
    whole(broken, "깨진 입력");
    assert.notEqual(broken.result.reason, "steps", "걸음 상한으로 끝나지 않는다");
    assert.deepEqual(broken.cards.map((card) => card.kind), ["page"], "링크 카드는 그대로");
    const brokenPage = await turn(CLOSING, [{ id: "p", name: "show_page", input: {}, invalid: "{\"url\": \"https" }, { id: "t", name: "show_table", input: { title: "무선청소기 최저가", columns: ["모델명", "최저가"], rows: [{ name: "가람 핸디 WD7201", value: "2,510원" }, { name: "나래 COMS YC913", value: "16,000원" }] } }]);
    assert.ok(!brokenPage.final.includes(TALK_MESSAGES.steps) && brokenPage.result.reason !== "steps", "링크 카드 입력이 깨져도 걸음 상한 문구가 붙지 않는다");
    assert.deepEqual(brokenPage.cards.map((card) => card.kind), ["compare"], "표는 그대로");
    // (라) AI 가 말 없이 깨진 표만 불렀다 — 결과 글은 한 번만 나간다(같은 글 두 번 아님)
    const silent = await turn("", [{ id: "t", name: "show_table", input: {}, invalid: "{" }]);
    whole(silent, "말 없음 + 깨진 입력");
    assert.equal(silent.final.split("2,510원").length - 1, 1, "같은 결과 글을 두 번 말하지 않는다");
    // (마) 표가 제대로 나갔으면 글로 되풀이하지 않는다
    const fine = await turn(CLOSING, [{ id: "t", name: "show_table", input: { title: "무선청소기 최저가", columns: ["모델명", "최저가"], rows: [{ name: "가람 핸디 WD7201", value: "2,510원" }, { name: "나래 COMS YC913", value: "16,000원" }] } }]);
    assert.equal(fine.cards.length, 1);
    assert.equal(fine.final, CLOSING, "표가 나갔으면 맺음 글만");
  });

  if (failures.length) { console.log(`\ntalk-result-cards: ${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk-result-cards: 일 결과 표 · 링크 카드 규칙 8개 통과");
}
void main();
