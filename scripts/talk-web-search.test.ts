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
  console.log("talk-web-search: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
