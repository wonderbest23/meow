import assert from "node:assert/strict";
import type { TalkEvent, TalkCard } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult, TurnBlock } from "../lib/llm/tool-turn";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 가격 비교는 검색에 나온 업체만, 카드는 코드가 — 2026-12-09 손님 대화 점검: '비교해 주세요'에 업체 하나(10 · 14) · 없음(13 · 18) · 출처 링크 없음 ·
 * "여러 곳을 나란히 비교하는 기능은 아직 준비하고 있어요"(10). 가짜 AI 대본만(실제 AI · 실제 검색 0원).
 *   1) 이번 차례 검색 결과에 없는 주소의 줄은 빠진다(AI 가 지어낸 업체 · 출처) — 카드의 업체 줄은 모두 검색에 나온 https 주소이고 누르면 그 출처
 *   2) 가격 글에 숫자가 없는 줄('견적 문의')은 '가격을 공개한 곳'이 아니라 빠진다 · http · 개인 식별 정보가 든 주소는 바구니에 들어가지 않는다
 *   3) 3곳보다 적으면 몇 곳을 찾았는지 그대로 말한다(0 · 1 · 2곳 모두 — 어디서는 카드 줄의 출처, 2026-12-10 6차 I) — '준비 중'이라는 말은 도구 결과 · 카드 · 덧붙는 글 · 지침 어디에도 없다
 *   4) 비교 카드 다음에 AI 를 더 부르지 않는다(차례 끝) — 덧말 · '신청할까요?' 걸음이 없다
 *   5) 순서는 원 단위 가격 순 · 1등 굵게 칸(표) 없음 · 설명 줄은 순서 말('저렴한 순') · 첫 줄이 믿을 수 있는 픽(2026-12-10 사장님 — 예전 '고른 순서가 아니에요'는 없앴다 · scripts/rule-trusted-pick.test.ts)
 *   6) 주소가 모두 어긋나면 한 번만 다시(검색에 나온 주소 목록을 준다) — 두 번째는 그대로 끝내고 정직하게 말한다
 *   7) 찾는 말은 표의 틀 · 손님이 말한 지역으로, 상한까지 · 검색할 길이 없는 차례 · 음성 대화에는 도구가 붙지 않는다(지침 그대로) · 내장 검색 도구가 있으면 직접 찾는다
 *   8) 웹 검색 자리(webSearchTurn)가 서버 검색 결과 블록 · 인용 주소를 바구니에 넣는다 — /api/talk 과 같은 문
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const SERVER_TOOLS = [{ type: "web_search_20260209", name: "web_search", max_uses: 3 }];
const ok = (content: TurnBlock[], calls: ToolTurnResult["calls"] = []): ToolTurnResult => ({ ok: true, content, text: content.filter((b) => b.type === "text").map((b) => String(b.text)).join(""), calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
const searchBlock = (results: Array<{ url: string; title: string }>): TurnBlock => ({ type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: results.map((item) => ({ type: "web_search_result", url: item.url, title: item.title, encrypted_content: "x", page_age: null })) });
const call = (id: string, name: string, input: Record<string, unknown>) => ({ id, name, input });

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { webSearchTurn } = await import("../lib/talk/web-sources");
  const { pricedProviderTurn, withPricedTools, PRICE_SAY, PRICE_FEW, priceTail, PRICE_CAUTION, checkPriceRows, FIND_PRICED, SHOW_PRICE_COMPARE } = await import("../lib/providers/tools");
  const { searchPool } = await import("../lib/providers/pool");
  const { matchService, PRICED_SERVICES, PROVIDER_QUERIES_MAX } = await import("../lib/providers/services");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { talkSystemPrompt, talkToolBrief } = await import("../lib/talk/prompt");

  /** /api/talk 과 같은 연결 — 가격 비교 자리(pricedProviderTurn) · 웹 검색 자리(webSearchTurn) · 엔진. 가짜 AI 는 걸음마다 대본 한 줄 */
  async function turn(message: string, script: Array<(seen: number) => ToolTurnResult>, options: { apply?: boolean; said?: string[]; builtin?: TalkTool[]; serverTools?: Array<Record<string, unknown>> } = {}) {
    const events: TalkEvent[] = [], toolResults: unknown[] = [];
    const serverTools = options.serverTools ?? SERVER_TOOLS;
    // /api/talk 과 같은 순서 — 웹 검색 자리가 바구니를 만들고, 가격 비교 자리가 그 바구니를 받는다(서버 검색이 없으면 스스로 하나)
    const search = webSearchTurn({ serverTools });
    const priced = pricedProviderTurn({ serverTools, builtin: options.builtin ?? [], apply: options.apply ?? true, ...(search.pool ? { pool: search.pool } : {}) });
    const context = { ownerHash: "rule-price", planId: null, said: [...(options.said ?? []), message], store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-09T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), ...(priced.pool ? { searched: priced.pool } : {}) } as TalkToolContext;
    let steps = 0;
    const fake: TalkModel = async (request) => {
      const next = script[steps];
      steps += 1;
      assert.ok(next, `AI 를 대본보다 많이 불렀다(${steps}번째)`);
      return next(steps);
    };
    if (search.pool) assert.equal(priced.pool, search.pool, "한 바구니");
    // 도구 결과는 도구에서 바로 적는다(차례를 끝내는 도구의 결과는 AI 에게 다시 가지 않는다)
    const tools = withPricedTools(TALK_TOOLS, priced.tools.map((tool): TalkTool => ({ ...tool, run: async (c, input, id) => { const out = await tool.run!(c, input, id); toolResults.push(out); return out; } })));
    const result = await runTalkTurn({ message, history: [], state: "[상태]" }, { model: search.wrap(fake), system: "s", tools, context, maxSteps: 6, serverTools });
    const final = [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
    const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : [])) as TalkCard[];
    return { events, cards, final, steps, result, toolResults, pool: priced.pool };
  }
  const findStep = (service: string, region?: string) => () => ok([{ type: "text", text: "찾아볼게요." }, { type: "tool_use", id: "t1", name: FIND_PRICED, input: { service, ...(region ? { region } : {}) } }], [call("t1", FIND_PRICED, { service, ...(region ? { region } : {}) })]);
  const showStep = (results: Array<{ url: string; title: string }>, rows: unknown[], extra: Record<string, unknown> = {}) => () => {
    const input = { service: extra.service ?? "비상주 사무실", rows, ...extra };
    return ok([{ type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "q" } }, searchBlock(results), { type: "tool_use", id: "t2", name: SHOW_PRICE_COMPARE, input }], [call("t2", SHOW_PRICE_COMPARE, input)]);
  };
  const SEARCHED = [
    { url: "https://office-a.example.kr/gangnam?branch=2", title: "A 비즈니스센터 강남" },
    { url: "https://www.office-b.example.com/price", title: "B 오피스 가격" },
    { url: "https://office-c.example.net/", title: "C 소호" },
  ];
  const FORBIDDEN = /준비\s*(?:중|하고|하는)/;

  await rule("1) 검색 결과에 없는 주소의 줄은 빠지고, 카드의 업체 줄은 모두 검색에 나온 https 주소(누르면 출처)", async () => {
    const out = await turn("강남역 근처 비상주 사무실 가격을 비교해 주세요", [findStep("비상주 사무실", "강남역"), showStep(SEARCHED, [
      { name: "A 비즈니스센터", price: "월 2만 9천 원(부가세 별도)", url: "https://office-a.example.kr/gangnam?branch=2" },
      { name: "B 오피스", price: "월 33,000원", url: "https://office-b.example.com/price/" },
      { name: "지어낸 오피스", price: "월 1만 원", url: "https://made-up.example.org/" },
      { name: "C 센터", price: "월 5만 원", url: "https://office-c.example.net" }, // 비상주를 물은 차례 — 이름에 다른 종류(소호) 표시 말이 든 줄은 빠진다(2026-12-10 점검 9차 11 · rule-price-kind-rows)
    ])], { apply: false });
    const compare = out.cards.find((card) => card.kind === "compare");
    assert.ok(compare && compare.kind === "compare", "비교 카드가 나온다");
    const urls = compare.compare.items.map((item) => item.url);
    assert.equal(urls.length, 3);
    assert.ok(!compare.compare.items.some((item) => item.name.includes("지어낸")), "지어낸 업체는 없다");
    for (const url of urls) assert.ok(url.startsWith("https://") && out.pool!.find(url), `검색에 나온 주소: ${url}`);
    assert.ok(urls.includes("https://www.office-b.example.com/price"), "주소는 검색에 나온 그대로");
    const result = out.toolResults.find((item) => (item as { status?: string }).status === "shown") as { dropped: { not_searched: number } } | undefined;
    assert.equal(result?.dropped.not_searched, 1, "빠진 줄 수를 AI 도 안다");
  });

  await rule("2) 숫자 없는 가격('견적 문의') · http · 개인 식별 정보가 든 주소는 받지 않는다", () => {
    const pool = searchPool();
    pool.add({ url: "http://plain.example.com/", title: "http" });
    pool.add({ url: "https://user:pw@login.example.com/", title: "cred" });
    pool.add({ url: "https://p.example.com/u/900101-1234567", title: "pii" });
    pool.add({ url: "https://quote.example.com/", title: "견적" });
    assert.equal(pool.list().length, 1, "https 공개 주소만 바구니에");
    const checked = checkPriceRows([{ name: "견적만", price: "견적 문의", url: "https://quote.example.com/" }, { name: "http", price: "월 1만 원", url: "http://plain.example.com/" }], pool);
    assert.equal(checked.accepted.length, 0);
    assert.equal(checked.dropped.no_price, 1);
    assert.equal(checked.dropped.not_searched, 1);
  });

  await rule("3) 3곳보다 적으면 몇 곳 · 어디서를 그대로 — 0 · 1 · 2곳 모두, '준비 중' 없음", async () => {
    const row = matchService("세무사 기장료");
    for (let count = 0; count <= PRICE_FEW + 1; count++) {
      const accepted = SEARCHED.slice(0, Math.min(count, SEARCHED.length)).map((item, index) => ({ name: `세무사 ${index + 1}`, price: `월 ${5 + index}만 원`, url: item.url }));
      const text = priceTail(row, accepted, SEARCHED.map((item) => item.url), "");
      assert.doesNotMatch(text, FORBIDDEN, text);
      // 2026-12-11 점검 29차: 찾은 수 · 기준은 카드 설명 줄에(말풍선은 되풀이하지 않는다 — scripts/rule-count-not-in-subtitle.test.ts)
      if (accepted.length >= PRICE_FEW) { const { priceCompareCard } = await import("../lib/providers/tools"); assert.ok(priceCompareCard(row, row.label, "", accepted, "c")!.compare.line.includes(`${accepted.length}곳`), text); assert.ok(!text.includes(`${accepted.length}곳을`), text); }
      // 2026-12-10 점검 6차 11 · 19: 출처 사이트는 카드 줄에 있다 — 말풍선에 '출처: 사이트'를 덧붙이지 않는다(scripts/rule-price-count-kind.test.ts)
      // 2026-12-10 점검 8차 19: 하나는 '1곳'이 아니라 '한 곳'(scripts/rule-price-count-one.test.ts)
      else if (accepted.length) { assert.ok(text.includes(accepted.length === 1 ? "한 곳" : `${accepted.length}곳`), text); assert.ok(!text.includes("office-a.example.kr"), `출처는 카드 줄에만: ${text}`); }
      // 2026-12-09 점검 5차 D: 못 찾았을 때 '찾아본 곳'은 그 서비스 표에 등록된 가격 페이지만 — 웹 검색에 나온 아무 사이트(office-a.example.kr)는 올리지 않는다(scripts/rule-price-zero-next.test.ts)
      // 2026-12-10 점검 7차: 못 찾은 말은 '가격을 올려 둔 곳이 없었어요' 한 문장(PRICE_SAY.none — scripts/rule-price-zero-clean.test.ts)
      else assert.ok(!text.includes("office-a.example.kr") && text.includes("없었어요"), text);
      // 아무 곳도 못 찾았으면 가격 주의 줄은 빠진다(보인 값이 없다 — 2026-12-10 점검 7차 11, 4차 19 의 PRESUMES_FOUND 를 PRICE_CAUTION 으로 넓힘 · scripts/rule-price-zero-clean.test.ts)
      if (accepted.length) for (const caution of row.cautions) assert.ok(text.includes(caution), `주의 줄: ${caution}`);
      else for (const caution of row.cautions) assert.equal(text.includes(caution), !PRICE_CAUTION.test(caution), `못 찾은 차례 — 가격 주의 줄은 빠지고 서비스 주의는 남는다: ${caution}`);
    }
    // 차례 전체로 — 1곳만 찾은 비교
    const out = await turn("가게 이름을 상표로 등록하고 싶어요. 변리사 비용을 비교해 주세요", [findStep("상표 변리사"), showStep(SEARCHED, [{ name: "A 특허", price: "6만 6천 원", url: SEARCHED[0].url }], { service: "상표 변리사" })]);
    // 2026-12-10 점검 7차: 비교를 물었는데 한 곳뿐이면 '몇 곳만 찾았어요'가 아니라 비교가 어렵다는 한 문장(scripts/rule-price-shortfall.test.ts)
    assert.ok(out.final.includes("값을 공개한 곳은 한 곳뿐이라 비교는 어려워요.") && !out.final.includes(PRICE_SAY.few(1)) && !out.final.includes("office-a.example.kr"), `1곳만 · 출처는 카드 줄에(말풍선에 없음): ${out.final}`);
    for (const text of [out.final, ...out.toolResults.map((item) => JSON.stringify(item)), ...out.cards.map((card) => JSON.stringify(card))]) assert.doesNotMatch(text, FORBIDDEN, "준비 중 없음");
    // 지침 — 두 도구가 열린 도구로 있고 '준비 중' 도구 줄에 비교가 없다
    const priced = pricedProviderTurn({ serverTools: SERVER_TOOLS, builtin: [], apply: true });
    const brief = talkToolBrief(withPricedTools(TALK_TOOLS, priced.tools));
    const [ready, soon] = brief.split("[준비 중인 도구");
    assert.ok(ready.includes(`- ${FIND_PRICED} |`) && ready.includes(`- ${SHOW_PRICE_COMPARE} |`), "열린 도구");
    assert.ok(!/compar|비교|가격/.test(soon.split("\n").slice(1, -1).join("\n")), `준비 중 줄에 비교 · 가격 없음: ${soon}`);
    assert.ok(talkToolBrief(TALK_TOOLS).includes("find_offices"), "가격 비교가 없는 차례의 지침은 그대로");
    assert.equal(withPricedTools(TALK_TOOLS, []), TALK_TOOLS, "가격 비교 도구가 없으면 같은 배열 — /api/talk 의 지침 · 도구가 글자 하나까지 예전 그대로");
    assert.ok(talkSystemPrompt({ tools: [...TALK_TOOLS, ...priced.tools] }).includes(SHOW_PRICE_COMPARE));
  });

  await rule("4) 비교 카드 다음에 AI 를 더 부르지 않는다 — 차례가 그 도구에서 끝난다", async () => {
    const out = await turn("대전에서 1인 소호오피스 월 가격이 나와 있는 곳으로 찾아 주세요", [findStep("소호 사무실"), showStep(SEARCHED, [{ name: "A", price: "월 19만 원", url: SEARCHED[0].url }])], { apply: false });
    assert.equal(out.steps, 2, "찾는 말 걸음 + 비교 걸음뿐");
    assert.equal(out.result.reason, "asked");
  });

  await rule("5) 원 단위 가격 순 · 표 칸(1등 굵게) 없음 · 설명 줄은 순서 말 · 첫 줄이 픽", async () => {
    const out = await turn("서울 마포구에서 카페를 하는데 근처 세무사 기장 비용을 비교해 주세요", [findStep("세무사 기장"), showStep(SEARCHED, [
      { name: "가 세무사", price: "월 11만 원", url: SEARCHED[0].url },
      { name: "나 세무사", price: "월 5만 5천 원", url: SEARCHED[1].url },
      { name: "다 세무사", price: "월 77,000원", url: SEARCHED[2].url },
    ], { service: "세무사 기장" })]);
    const compare = out.cards.find((card) => card.kind === "compare");
    assert.ok(compare && compare.kind === "compare");
    assert.deepEqual(compare.compare.items.map((item) => item.name), ["나 세무사", "다 세무사", "가 세무사"]);
    assert.equal(compare.compare.rows.length, 0, "표 칸 없음");
    assert.ok(compare.compare.line.includes("저렴한 순") && !compare.compare.line.includes("고른 순서"), compare.compare.line);
    assert.equal(compare.compare.items[0]?.pick, "가장 저렴해요", "서로 다른 세 곳 · 가장 싼 줄이 픽");
    for (const row of PRICED_SERVICES) assert.ok(!row.cautions.some((line) => line.includes("고른 순서")));
  });

  await rule("6) 주소가 모두 어긋나면 한 번만 다시 — 두 번째는 끝내고 정직하게", async () => {
    const wrong = [{ name: "지어냄", price: "월 3만 원", url: "https://invented.example.com/" }];
    const out = await turn("제주에서 사업자등록용 주소만 빌리고 싶은데 어디가 얼마예요?", [findStep("비상주 주소"), showStep(SEARCHED, wrong), showStep(SEARCHED, wrong)], { apply: false });
    assert.equal(out.steps, 3);
    const retry = out.toolResults.find((item) => (item as { status?: string }).status === "retry") as { candidates: Array<{ url: string }> } | undefined;
    assert.ok(retry && retry.candidates.length === SEARCHED.length, "다시 할 때 검색에 나온 주소 목록");
    assert.ok(!out.cards.some((card) => card.kind === "compare"));
    assert.ok(out.final.includes("가격을 공개한 곳은 없었어요"), out.final);
  });

  await rule("7) 찾는 말은 표의 틀 · 손님 지역 · 상한까지 · 검색 길이 없거나 음성이면 도구 없음 · 내장 검색 도구는 직접 찾는다", async () => {
    const out = await turn("수원에 카페 간판을 달려고 하는데 견적이 어느 정도인지 근처 업체로 알려 주세요", [findStep("카페 간판"), showStep(SEARCHED, [])], { apply: false });
    const plan = out.toolResults.find((item) => (item as { status?: string }).status === "search_now") as { queries: string[]; region: string } | undefined;
    assert.ok(plan, "찾는 말을 돌려준다");
    assert.equal(plan.region, "수원");
    assert.ok(plan.queries.length <= PROVIDER_QUERIES_MAX && plan.queries.every((query) => !query.includes("{")));
    assert.ok(plan.queries.some((query) => query.includes("수원") && query.includes("간판")));
    assert.deepEqual(pricedProviderTurn({ serverTools: [], builtin: [], apply: true }).tools, [], "검색 길이 없으면 도구 없음");
    assert.deepEqual(pricedProviderTurn({ serverTools: SERVER_TOOLS, builtin: [], apply: true, voice: true }).tools, [], "음성 대화는 도구 없음");
    const fakeSearch: TalkTool = { name: "web_search", status: "ready", activity: "웹 검색 중", when: "w", description: "d", input_schema: {}, async run(_context, input) { return { status: "ok", results: [{ title: `${String(input.query)} 결과`, url: "https://builtin.example.com/list", snippet: "월 3만 원" }] }; } };
    const direct = await turn("강남역 비상주 사무실 가격 비교", [findStep("비상주 사무실"), () => ok([{ type: "tool_use", id: "t2", name: SHOW_PRICE_COMPARE, input: { service: "비상주 사무실", rows: [{ name: "내장", price: "월 3만 원", url: "https://builtin.example.com/list" }] } }], [call("t2", SHOW_PRICE_COMPARE, { service: "비상주 사무실", rows: [{ name: "내장", price: "월 3만 원", url: "https://builtin.example.com/list" }] })])], { apply: false, builtin: [fakeSearch], serverTools: [] });
    const searched = direct.toolResults.find((item) => (item as { status?: string }).status === "searched") as { candidates: Array<{ snippet: string }> } | undefined;
    assert.ok(searched && searched.candidates.length >= 1 && searched.candidates.every((item) => item.snippet), "내장 검색 결과(제목 · 주소 · 요약)");
  });

  await rule("8) 웹 검색 자리가 서버 검색 결과 블록 · 인용 주소를 바구니에 넣는다", async () => {
    const pool = searchPool();
    const search = webSearchTurn({ serverTools: SERVER_TOOLS, pool });
    const model = search.wrap(async () => ok([searchBlock([{ url: "https://r1.example.com/a", title: "r1" }]), { type: "text", text: "월 3만 원", citations: [{ type: "web_search_result_location", url: "https://r2.example.com/b", title: "r2", cited_text: "월 3만 원" }] }, { type: "tool_use", id: "x", name: "y", input: { url: "https://not-a-result.example.com/" } }]));
    await model({ system: "", tools: [], messages: [], onText: () => undefined });
    assert.deepEqual(pool.list().map((hit) => hit.url).sort(), ["https://r1.example.com/a", "https://r2.example.com/b"], "도구 입력의 주소는 검색 결과가 아니다");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exitCode = 1; }
  else console.log("\nall price-compare rules passed");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
