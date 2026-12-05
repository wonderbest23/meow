import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 웹 검색 비용 · 손님에게 여는 모양 — 규칙 시험(실제 AI 호출 0번: 가짜 SSE · 가짜 AI 만).
 *   ① 검색 값은 사용량 기록에 잡힌다: 응답 usage.server_tool_use.web_search_requests → llm_usage 값 줄(새 표 · 칸 없음) → rowCostUsd · 관리자 합계 · 사업별 무료 AI 비용 상한 · 예약 실행 비용 상한
 *   ② 문: 스위치 켜짐 그리고 (운영자 또는 손님용 스위치). 둘 다 기본 꺼짐. 손님 하루 검색 수 상한(기본 30) — 남은 수만큼만 붙이고, 걸음마다 센다
 *   ③ 지침: 도구가 붙은 차례에만 '웹 검색 먼저 + 출처' 한 줄. 도구가 없으면 지침은 한 글자도 다르지 않다
 *   ④ 스위치가 꺼져 있으면 달라지는 것이 없다: 도구 없음 · 지침 같음 · 검색 줄 없음
 */
async function main() {
  const cost = await import("../lib/llm/cost");
  const { WEB_SEARCH_USAGE_MODEL, WEB_SEARCH_USAGE_KIND_SUFFIX, WEB_SEARCH_USD_PER_REQUEST, webSearchCostUsd, rowCostUsd, summarizeUsage, isWebSearchRow } = cost;
  const { freeAiCostKrw } = await import("../lib/llm/plan-cost-cap");
  const server = await import("../lib/talk/web-search-server");
  const { talkWebSearchServerTools, talkWebSearchMeter, talkWebSearchOpen, talkWebSearchDailyLimit, talkWebSearchRuleFor, meteredWebSearchModel, TALK_WEB_SEARCH_ENV, TALK_WEB_SEARCH_OPEN_ENV, TALK_WEB_SEARCH_DAILY_ENV, TALK_WEB_SEARCH_DAILY_DEFAULT, TALK_WEB_SEARCH_MAX_USES, TALK_WEB_SEARCH_TYPE } = server;
  const { talkSystemPrompt, TALK_WEB_SEARCH_RULE } = await import("../lib/talk/prompt");

  // ── ① 값 한 곳 — 1,000번에 10달러 ──
  const THOUSAND = 1000;
  assert.equal(Math.round(WEB_SEARCH_USD_PER_REQUEST * THOUSAND * 100) / 100, 10, "검색 1,000번 = 10달러");
  assert.equal(webSearchCostUsd(0), 0); assert.equal(webSearchCostUsd(-3), 0, "음수는 0"); assert.equal(webSearchCostUsd(Number.NaN), 0);
  const searchRow = (n: number, extra: Partial<Parameters<typeof rowCostUsd>[0]> = {}) => ({ kind: `talk${WEB_SEARCH_USAGE_KIND_SUFFIX}`, model: WEB_SEARCH_USAGE_MODEL, ok: true, input_tokens: 0, output_tokens: n, created_at: "2026-12-06T01:00:00Z", ...extra });
  assert.ok(isWebSearchRow(searchRow(1)));
  assert.equal(rowCostUsd(searchRow(THOUSAND)), webSearchCostUsd(THOUSAND), "검색 줄은 번 × 값");
  assert.equal(cost.priceFor(WEB_SEARCH_USAGE_MODEL), null, "검색 줄 이름은 AI 모델 요금표에 섞이지 않는다(모델 고르기에 끼지 않게)");
  // 관리자 합계 — 값은 더하고, 호출 수 · 토큰에는 넣지 않는다(그 AI 호출은 토큰 줄로 이미 셌다)
  const tokenRow = { kind: "talk", model: "claude-opus-5-5", ok: true, input_tokens: THOUSAND, output_tokens: THOUSAND, created_at: "2026-12-06T01:00:00Z", plan_id: "p1" };
  const both = summarizeUsage([tokenRow, searchRow(5, { plan_id: "p1" })], 1400);
  const onlyTokens = summarizeUsage([tokenRow], 1400);
  assert.equal(both.total.calls, onlyTokens.total.calls, "검색 줄은 호출 수에 들지 않는다");
  assert.equal(both.total.outputTokens, onlyTokens.total.outputTokens, "검색 번 수는 토큰으로 읽히지 않는다");
  assert.ok(Math.abs(both.total.usd - onlyTokens.total.usd - webSearchCostUsd(5)) < 1e-9, "합계 값에 검색 값이 더해진다");
  assert.ok(Math.abs(both.byPlan[0]!.usd - both.total.usd) < 1e-9, "사업별 합계에도");
  assert.ok(both.byKind.some((item) => item.kind === `talk${WEB_SEARCH_USAGE_KIND_SUFFIX}` && item.usd > 0), "호출 종류별로 따로 보인다");
  assert.ok(cost.USAGE_KIND_LABELS[`talk${WEB_SEARCH_USAGE_KIND_SUFFIX}`], "관리자 화면 이름");
  // 사업별 무료 AI 비용 상한 — 검색 값이 들어간다
  assert.equal(freeAiCostKrw([searchRow(THOUSAND)], 1400), Math.round(webSearchCostUsd(THOUSAND) * 1400), "무료 AI 비용 상한이 검색 값을 센다");
  assert.ok(freeAiCostKrw([tokenRow, searchRow(THOUSAND)], 1400) > freeAiCostKrw([tokenRow], 1400));
  // 예약 실행 비용 상한(걸음 하나의 비용)도 같은 값으로
  const schedule = readFileSync(new URL("../lib/schedule/server.ts", import.meta.url), "utf8");
  assert.match(schedule, /webSearchCostUsd\(usage\.webSearchRequests \?\? 0\)/, "예약 실행 비용 상한이 검색 값을 센다");

  // ── ① 응답 → 사용량 기록: 가짜 SSE 의 server_tool_use.web_search_requests 를 읽어 값 줄을 남긴다 ──
  const { streamToolTurn } = await import("../lib/llm/tool-turn");
  const { setLlmUsageListener } = await import("../lib/llm/usage");
  const seen: Array<{ kind: string; model: string | null; outputTokens: number; inputTokens: number }> = [];
  setLlmUsageListener((entry) => seen.push(entry));
  const sse = (events: Array<Record<string, unknown>>) => new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
  const answer = (searches: number | null) => sse([
    { type: "message_start", message: { usage: { input_tokens: 10, output_tokens: 0 } } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "맑아요." } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5, ...(searches === null ? {} : { server_tool_use: { web_search_requests: searches } }) } },
    { type: "message_stop" },
  ]);
  const realFetch = globalThis.fetch;
  const config = { provider: "anthropic" as const, apiKey: "synthetic-not-a-real-key", model: "claude-sonnet-5-5" };
  try {
    let next: number | null = 2;
    globalThis.fetch = (async () => answer(next)) as typeof fetch;
    const searched = await streamToolTurn(config, { system: "s", tools: [], messages: [{ role: "user", content: "날씨" }], maxOutputTokens: 100, kind: "talk" });
    assert.equal(searched.usage?.webSearchRequests, 2, "응답의 검색 번 수를 읽는다");
    assert.deepEqual(seen.map((entry) => entry.kind), ["talk", `talk${WEB_SEARCH_USAGE_KIND_SUFFIX}`], "토큰 줄 + 검색 값 줄");
    assert.equal(seen[1]!.model, WEB_SEARCH_USAGE_MODEL); assert.equal(seen[1]!.outputTokens, 2); assert.equal(seen[1]!.inputTokens, 0);
    // ④ 검색이 없으면(스위치 꺼짐 · 검색 안 함) 줄도 모양도 그대로
    seen.length = 0; next = null;
    const plain = await streamToolTurn(config, { system: "s", tools: [], messages: [{ role: "user", content: "안녕" }], maxOutputTokens: 100, kind: "talk" });
    assert.equal("webSearchRequests" in (plain.usage ?? {}), false, "검색이 없으면 사용량 모양이 지금 그대로");
    assert.deepEqual(seen.map((entry) => entry.kind), ["talk"], "검색이 없으면 값 줄이 없다");
    seen.length = 0; next = 0;
    await streamToolTurn(config, { system: "s", tools: [], messages: [{ role: "user", content: "안녕" }], maxOutputTokens: 100, kind: "talk" });
    assert.deepEqual(seen.map((entry) => entry.kind), ["talk"], "0번이면 값 줄이 없다");
  } finally { globalThis.fetch = realFetch; setLlmUsageListener(null); }
  const usageSource = readFileSync(new URL("../lib/llm/usage.ts", import.meta.url), "utf8");
  assert.match(usageSource, /model: WEB_SEARCH_USAGE_MODEL, input_tokens: 0, output_tokens: searches/, "DB 에도 같은 값 줄(기존 칸만)");
  assert.match(usageSource, /insert\(\{ \.\.\.search, \.\.\.\(owner \?\? \{\}\) \}\)/, "값 줄도 같은 사업에 붙는다(사업별 비용 상한이 센다)");

  // ── ② 문 — 두 스위치 모두 기본 꺼짐 ──
  const model = "claude-sonnet-5-5";
  const on = { [TALK_WEB_SEARCH_ENV]: "1" }, open = { [TALK_WEB_SEARCH_ENV]: "1", [TALK_WEB_SEARCH_OPEN_ENV]: "1" };
  assert.equal(TALK_WEB_SEARCH_OPEN_ENV, "TALK_WEB_SEARCH_OPEN_TO_ALL");
  assert.equal(talkWebSearchOpen(true, {}), false, "기본 꺼짐(운영자도)");
  assert.equal(talkWebSearchOpen(false, { [TALK_WEB_SEARCH_OPEN_ENV]: "1" }), false, "손님용 스위치만으로는 열리지 않는다");
  assert.equal(talkWebSearchOpen(false, on), false, "켜도 손님은 손님용 스위치가 있어야");
  assert.equal(talkWebSearchOpen(true, on), true); assert.equal(talkWebSearchOpen(false, open), true);
  assert.deepEqual(talkWebSearchServerTools({ operator: false, model, builtin: [], env: { [TALK_WEB_SEARCH_OPEN_ENV]: "1" }, remaining: 5 }), []);
  const customer = talkWebSearchServerTools({ operator: false, model, builtin: [], env: open, remaining: TALK_WEB_SEARCH_DAILY_DEFAULT });
  assert.equal(customer.length, 1, "두 스위치가 켜지면 손님에게도"); assert.equal(customer[0]!.max_uses, TALK_WEB_SEARCH_MAX_USES);
  assert.deepEqual(talkWebSearchServerTools({ operator: false, model, builtin: [], env: open, remaining: 0 }), [], "오늘 다 쓰면 붙이지 않는다");
  assert.equal(talkWebSearchServerTools({ operator: false, model, builtin: [], env: open, remaining: 1 })[0]!.max_uses, 1, "남은 수만큼만");
  assert.equal(talkWebSearchServerTools({ operator: true, model, builtin: [], env: on })[0]!.type, TALK_WEB_SEARCH_TYPE, "운영자는 지금 그대로");
  // 하루 상한 값
  assert.equal(TALK_WEB_SEARCH_DAILY_DEFAULT, 30); assert.equal(TALK_WEB_SEARCH_DAILY_ENV, "TALK_WEB_SEARCH_DAILY_PER_USER");
  assert.equal(talkWebSearchDailyLimit({}), TALK_WEB_SEARCH_DAILY_DEFAULT);
  assert.equal(talkWebSearchDailyLimit({ [TALK_WEB_SEARCH_DAILY_ENV]: "7" }), 7);
  for (const bad of ["0", "-1", "abc", "1.5", ""]) assert.equal(talkWebSearchDailyLimit({ [TALK_WEB_SEARCH_DAILY_ENV]: bad }), TALK_WEB_SEARCH_DAILY_DEFAULT, `틀린 값(${bad})은 기본`);

  // 걸음마다 남은 수로 max_uses 를 줄이고(최소 1), 쓴 번 수를 센다
  let left = 2; const counted: number[] = []; const asked: number[] = [];
  const fake = (searches: number) => (async (request: { serverTools?: Array<Record<string, unknown>> }) => { asked.push(Number(request.serverTools?.[0]?.max_uses ?? -1)); return { ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0, ...(searches ? { webSearchRequests: searches } : {}) } }; });
  const meter = { remaining: async () => left, count: async (n: number) => { counted.push(n); left = Math.max(0, left - n); } };
  const tools = talkWebSearchServerTools({ operator: false, model, builtin: [], env: open, remaining: left });
  const base = { system: "s", tools: [], messages: [], onText() {}, serverTools: tools };
  await meteredWebSearchModel(fake(2) as never, meter)(base);
  await meteredWebSearchModel(fake(1) as never, meter)(base);
  assert.deepEqual(asked, [2, 1], "남은 수로 줄이되, 이미 검색 중인 차례는 1번은 남긴다");
  assert.deepEqual(counted, [2, 1], "쓴 번 수를 센다");
  await meteredWebSearchModel(fake(0) as never, meter)(base);
  assert.deepEqual(counted, [2, 1], "검색하지 않은 걸음은 세지 않는다");

  // 하루 카운터 — 새 표 없이 공유 카운터(rate_limits). 시험은 메모리 카운터로
    const daily = talkWebSearchMeter("user-search-cap", { [TALK_WEB_SEARCH_DAILY_ENV]: "4" });
  assert.equal(await daily.remaining(), 4);
  await daily.count(3); assert.equal(await daily.remaining(), 1);
  await daily.count(2); assert.equal(await daily.remaining(), 0, "다 쓰면 0(음수 아님)");
  assert.equal(await talkWebSearchMeter("someone-else", { [TALK_WEB_SEARCH_DAILY_ENV]: "4" }).remaining(), 4, "사람마다 따로");

  // ── ③ 지침 — 도구가 붙은 차례에만 한 줄 ──
  const system = talkSystemPrompt();
  assert.equal(system + talkWebSearchRuleFor([]), system, "도구가 없으면 지침은 한 글자도 다르지 않다");
  assert.ok(!system.includes(TALK_WEB_SEARCH_RULE), "기본 지침에는 없다");
  const withSearch = system + talkWebSearchRuleFor(tools);
  assert.ok(withSearch.startsWith(system) && withSearch.endsWith(TALK_WEB_SEARCH_RULE), "기존 지침 뒤에 덧붙이기만");
  assert.match(TALK_WEB_SEARCH_RULE, /web_search first, not start_work/);
  assert.match(TALK_WEB_SEARCH_RULE, /weather/); assert.match(TALK_WEB_SEARCH_RULE, /news/); assert.match(TALK_WEB_SEARCH_RULE, /recommendation/);
  assert.match(TALK_WEB_SEARCH_RULE, /name the sources/, "출처를 붙인다");

  // ── /api/talk 연결 ──
  const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
  assert.match(route, /const searchMeter = !operator && talkWebSearchOpen\(operator\) \? talkWebSearchMeter\(identity\.userId\) : null;/, "손님만 하루 상한");
  assert.match(route, /remaining: await searchMeter\.remaining\(\)/, "남은 수로 붙인다");
  assert.match(route, /model: searchMeter && webSearch\.length \? meteredWebSearchModel\(turnModel, searchMeter\) : turnModel/, "걸음마다 센다");
  assert.match(route, /mode: "plan-first" as const \}\) \}\) \+ talkWebSearchRuleFor\(webSearch\), tools/, "도구가 붙은 차례에만 지침 끝에 한 줄");
  console.log("talk-web-search-cost: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
