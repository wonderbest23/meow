import assert from "node:assert/strict";

/*
 * 규칙: 대화에서 웹 검색을 켜는 모든 길(운영자 · 손님용 스위치 · 남은 수 1 · 2 · 3 · 모든 동적 거르기 모델 · 하루 상한 감싸개 · AI 요청 본문)의 도구 정의에 한국 위치가 실린다
 *   (user_location: approximate · country KR · timezone Asia/Seoul — Anthropic 웹 검색 도구 문서의 이름 그대로), 지침의 웹 검색 줄은 '손님은 한국에 있다 · 검색어는 한국어 · 다른 나라 결과면 한국어로 다시'를 말한다.
 * 2026-12-10 점검 11차 22: '요즘 볼 만한 영화 추천해 주세요' → 프랑스 뉴스가 출처로 붙었다.
 * 칸(실제 AI 0): 켜는 길 × 모델 × 남은 수, 감싸개, 본문, 지침 줄
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const KOREA = { type: "approximate", country: "KR", timezone: "Asia/Seoul" };

async function main() {
  const server = await import("../lib/talk/web-search-server");
  const { toolTurnBody } = await import("../lib/llm/tool-turn");
  const { TALK_WEB_SEARCH_RULE } = await import("../lib/talk/prompt");
  const models = ["claude-opus-5-5", "claude-opus-4-8", "claude-sonnet-5-5", "claude-sonnet-4-6", "claude-fable-5-2"];
  const envs = [{ operator: true, env: { [server.TALK_WEB_SEARCH_ENV]: "1" } }, { operator: false, env: { [server.TALK_WEB_SEARCH_ENV]: "1", [server.TALK_WEB_SEARCH_OPEN_ENV]: "1" } }];
  const all: Array<Record<string, unknown>> = [];

  await rule("1) 켜는 길 × 모델 × 남은 수 — 붙은 웹 검색 도구는 모두 한국 위치", () => {
    let on = 0;
    for (const { operator, env } of envs) for (const model of models) for (const remaining of [undefined, 1, 2, 3, 30]) {
      const tools = server.talkWebSearchServerTools({ operator, model, builtin: [], env, ...(remaining === undefined ? {} : { remaining }) });
      for (const tool of tools) { assert.equal(tool.type, server.TALK_WEB_SEARCH_TYPE); assert.deepEqual(tool.user_location, KOREA, `${model} ${operator} ${remaining}`); all.push(tool); on++; }
    }
    assert.ok(on >= envs.length * models.length * 5, `켜진 칸 ${on}`);
  });

  await rule("2) 하루 상한 감싸개 · AI 요청 본문 — 한국 위치를 지우지 않는다", async () => {
    let seen: Array<Record<string, unknown>> = [];
    const model = server.meteredWebSearchModel(async (request) => { seen = request.serverTools ?? []; return { text: "", calls: [], stop: "end_turn" } as never; }, { remaining: async () => 1, count: async () => undefined });
    await model({ system: "s", tools: [], messages: [{ role: "user", content: "영화 추천" }], onText: () => undefined, serverTools: [all[0]!] });
    assert.equal(seen.length, 1);
    assert.deepEqual(seen[0]!.user_location, KOREA);
    const body = toolTurnBody("claude-opus-5-5", { system: "s", tools: [], messages: [{ role: "user", content: "hi" }], maxOutputTokens: 100, kind: "talk", serverTools: seen });
    assert.deepEqual((body.tools.at(-1) as Record<string, unknown>).user_location, KOREA);
  });

  await rule("3) 지침 웹 검색 줄 — 손님은 한국 · 검색어는 한국어 · 다른 나라 결과면 다시", () => {
    assert.match(TALK_WEB_SEARCH_RULE, /The founder is in Korea/);
    assert.match(TALK_WEB_SEARCH_RULE, /write every search query in Korean/);
    assert.match(TALK_WEB_SEARCH_RULE, /if the results are about another country, search again in Korean/);
    assert.equal(server.talkWebSearchRuleFor(all), `\n\n${TALK_WEB_SEARCH_RULE}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-web-search-korea: all rules passed");
}
void main();
