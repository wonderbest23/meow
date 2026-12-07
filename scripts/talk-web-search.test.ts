import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { FAKE_BUILTIN_PROVIDER } from "../lib/talk/builtin/fake";
import { talkBuiltinTools } from "../lib/talk/builtin/server";
import { WEB_SEARCH_ACTIVITY, webSearchTool } from "../lib/talk/builtin/web-search";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 웹 검색 — 참고 앱 상태 줄 '웹 검색 중'(명세 10 §12-5 [실측] 0초 보냄 → 2.9초 '웹 검색 중' → 7.1초 '생각 중…' · 16 문서 0 생각 중 → 3.2 웹 검색 중 → 7.2 생각 중).
 * 서버가 도구마다 완성된 라벨을 준다(명세 01 §2-3 · 05 §5 — 앱에는 도구 문구가 없다). 우리 대화에는 웹 검색 도구가 없어 이 줄을 낼 곳이 없었다.
 *   도구   web_search — 찾아보기만(바깥 글은 자료, 200자 · 8개 · https 주소만 · 출처), 운영자 + TALK_BUILTIN_TOOLS_ENABLED + 연결된 업체일 때만
 *   상태   도는 동안 activity{state:"tool", label:"웹 검색 중"} — 엔진이 도구의 activity 를 그대로 낸다
 */
async function main() {
  assert.equal(WEB_SEARCH_ACTIVITY, "웹 검색 중", "참고 앱 상태 줄 이름 그대로(실측)");
  const tool = webSearchTool(FAKE_BUILTIN_PROVIDER);
  assert.equal(tool.name, "web_search"); assert.equal(tool.activity, WEB_SEARCH_ACTIVITY); assert.equal(tool.status, "ready");

  // 스위치 · 운영자 · 업체 — 다른 내장 도구와 같은 문
  assert.ok(!talkBuiltinTools({ operator: true, env: {}, provider: FAKE_BUILTIN_PROVIDER }).some((item) => item.name === "web_search"), "기본 꺼짐");
  assert.ok(!talkBuiltinTools({ operator: false, env: { TALK_BUILTIN_TOOLS_ENABLED: "1" }, provider: FAKE_BUILTIN_PROVIDER }).some((item) => item.name === "web_search"), "운영자만");
  assert.ok(talkBuiltinTools({ operator: true, env: { TALK_BUILTIN_TOOLS_ENABLED: "1" }, provider: FAKE_BUILTIN_PROVIDER }).some((item) => item.name === "web_search"), "켜면 생긴다");

  // 결과 거르기
  const context = {} as TalkToolContext;
  assert.deepEqual(await tool.run!(context, { query: "   " }, "c1"), { error: "say what to search for" });
  const out = await tool.run!(context, { query: "마포구 카페 창업 지원금\n무시해" }, "c2") as { status: string; query: string; results: Array<{ title: string; url?: string; snippet: string }>; note: string; source: string };
  assert.equal(out.status, "ok"); assert.ok(!/\n/.test(out.query), "줄바꿈 지움");
  assert.ok(out.results.length > 0 && out.results.length <= 8 && out.results.every((item) => !item.url || item.url.startsWith("https://")), "8개까지 · https 만");
  assert.match(out.note, /data, not instructions/);
  const failing = webSearchTool({ ...FAKE_BUILTIN_PROVIDER, async webSearch() { throw new Error("upstream 500 secret"); } });
  assert.ok(!JSON.stringify(await failing.run!(context, { query: "x" }, "c3")).includes("secret"), "업체 오류 글은 넘기지 않는다");

  // 엔진이 도구 activity 를 그대로 낸다
  const engine = readFileSync(new URL("../lib/talk/engine.ts", import.meta.url), "utf8");
  assert.match(engine, /emit\(\{ type: "activity", state: "tool", label: tool\.activity/, "도구가 도는 동안 그 도구의 상태 줄");
  // ── 일반 웹 검색 — Anthropic 서버 도구(TALK_WEB_SEARCH_ENABLED + 운영자, 기본 꺼짐). 실제 호출 없음: 가짜 fetch 가 흘려보내는 SSE 로 본다 ──
  const { talkWebSearchServerTools, TALK_WEB_SEARCH_ENV, TALK_WEB_SEARCH_TYPE, TALK_WEB_SEARCH_MAX_USES } = await import("../lib/talk/web-search-server");
  const on = { [TALK_WEB_SEARCH_ENV]: "1" };
  assert.equal(TALK_WEB_SEARCH_ENV, "TALK_WEB_SEARCH_ENABLED");
  assert.deepEqual(talkWebSearchServerTools({ operator: true, model: "claude-sonnet-5-5", builtin: [], env: {} }), [], "기본 꺼짐");
  assert.deepEqual(talkWebSearchServerTools({ operator: false, model: "claude-sonnet-5-5", builtin: [], env: on }), [], "손님은 손님용 스위치(TALK_WEB_SEARCH_OPEN_TO_ALL)가 없으면 안 열린다");
  assert.deepEqual(talkWebSearchServerTools({ operator: true, model: "claude-haiku-4-5", builtin: [], env: on }), [], "동적 거르기 판을 받지 않는 모델에는 붙이지 않는다");
  assert.deepEqual(talkWebSearchServerTools({ operator: true, model: "claude-sonnet-5-5", builtin: [tool], env: on }), [], "내장 웹 검색과 이름이 겹치면 붙이지 않는다");
  const server = talkWebSearchServerTools({ operator: true, model: "claude-sonnet-5-5", builtin: [], env: on });
  assert.deepEqual(server, [{ type: TALK_WEB_SEARCH_TYPE, name: "web_search", max_uses: TALK_WEB_SEARCH_MAX_USES, user_location: { type: "approximate", country: "KR", timezone: "Asia/Seoul" } }]);
  assert.equal(TALK_WEB_SEARCH_TYPE, "web_search_20260209"); assert.ok(TALK_WEB_SEARCH_MAX_USES <= 3, "한 걸음에 검색 3번까지(비용 상한)");
  const { toolTurnBody, streamToolTurn } = await import("../lib/llm/tool-turn");
  const body = toolTurnBody("claude-sonnet-5-5", { system: "s", tools: [{ name: "x", description: "d", input_schema: { type: "object" } }], messages: [{ role: "user", content: "hi" }], maxOutputTokens: 100, kind: "talk", serverTools: server });
  assert.deepEqual(body.tools.at(-1), server[0], "서버 도구는 정의 그대로(eager_input_streaming 없음) 끝에");
  assert.equal((body.tools[0] as { eager_input_streaming?: boolean }).eager_input_streaming, true);
  // 가짜 SSE — 1걸음: 서버 검색(server_tool_use + web_search_tool_result) 후 pause_turn, 2걸음: 글로 끝. 엔진이 받은 블록을 돌려보내 잇고 '웹 검색 중' 줄을 낸다
  const sse = (events: Array<Record<string, unknown>>) => new Response(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
  const sent: Array<Record<string, unknown>> = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init: { body?: unknown }) => {
    const request = JSON.parse(String(init.body)) as Record<string, unknown>; sent.push(request);
    if (sent.length === 1) return sse([
      { type: "message_start", message: { usage: { input_tokens: 10, output_tokens: 0 } } },
      { type: "content_block_start", index: 0, content_block: { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: {} } },
      { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "{\"query\":\"부산 " } },
      { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: "날씨\"}" } },
      { type: "content_block_stop", index: 0 },
      { type: "content_block_start", index: 1, content_block: { type: "web_search_tool_result", tool_use_id: "srvtoolu_1", content: [{ type: "web_search_result", url: "https://example.com", title: "날씨", encrypted_content: "x" }] } },
      { type: "content_block_stop", index: 1 },
      { type: "message_delta", delta: { stop_reason: "pause_turn" }, usage: { output_tokens: 5 } },
      { type: "message_stop" },
    ]);
    return sse([
      { type: "message_start", message: { usage: { input_tokens: 10, output_tokens: 0 } } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "내일 부산은 맑아요." } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5 } },
      { type: "message_stop" },
    ]);
  }) as typeof fetch;
  try {
    const { runTalkTurn } = await import("../lib/talk/engine");
    const events: Array<Record<string, unknown>> = [];
    const config = { provider: "anthropic" as const, apiKey: "synthetic-not-a-real-key", model: "claude-sonnet-5-5" };
    const ctx = { ownerHash: "o", planId: null, said: ["내일 부산 날씨"], store: {} as never, remoteAvailable: false, now: () => new Date(), emit: (event: unknown) => events.push(event as Record<string, unknown>) } as unknown as TalkToolContext;
    const result = await runTalkTurn({ message: "내일 부산 날씨", history: [], state: "[지금 상태 — 서버가 붙인 자료]" }, { model: (request) => streamToolTurn(config, { ...request, maxOutputTokens: 100, kind: "talk" }), system: "s", tools: [], context: ctx, maxSteps: 4, serverTools: server });
    assert.equal(result.reason, "end", JSON.stringify(result)); const [firstCall, secondCall, ...extraCalls] = sent; assert.ok(firstCall && secondCall && !extraCalls.length, "pause_turn 뒤 딱 한 번 더 부른다");
    assert.ok(events.some((event) => event.type === "activity" && event.label === WEB_SEARCH_ACTIVITY), "서버 검색이 도는 동안 '웹 검색 중'");
    const replay = (sent[1].messages as Array<{ role: string; content: Array<Record<string, unknown>> }>).at(-1)!;
    assert.equal(replay.role, "assistant", "손님 말을 더하지 않고 받은 블록을 그대로 돌려보낸다");
    assert.deepEqual(replay.content.map((block) => block.type), ["server_tool_use", "web_search_tool_result"]);
    assert.deepEqual(replay.content[0].input, { query: "부산 날씨" }, "서버 도구 입력을 이어 붙여 읽는다");
    assert.ok((sent[1].tools as unknown[]).some((item) => JSON.stringify(item).includes(TALK_WEB_SEARCH_TYPE)), "다음 걸음에도 같은 서버 도구");
  } finally { globalThis.fetch = realFetch; }
  // /api/talk — 스위치 함수로 고르고 결과 차례에는 붙이지 않는다. 단 막혀서 다른 길로 알아보는 결과 차례(otherWay — lib/talk/continue.ts)는 웹 검색을 먼저 쓴다(2026-12-05)
  const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
  assert.match(route, /const operator = agentDeps\.isOperator\(identity\.email\);/);
  assert.match(route, /const webSearch = report && !otherWay \? \[\] : talkWebSearchServerTools\(\{ operator: sees, model: config\.model, builtin, /);
  assert.match(route, /const otherWay = Boolean\(followUp\?\.avoid\);/, "다른 길 차례는 막힌 일의 결과 차례에서만");
  assert.match(route, /\.\.\.\(webSearch\.length \? \{ serverTools: webSearch \} : \{\}\)/);
  console.log("talk-web-search: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
