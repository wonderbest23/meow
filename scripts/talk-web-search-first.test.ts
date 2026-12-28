import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";

/*
 * 사실 질문은 웹 검색 먼저 — 참고 앱 실측(2026-12-05 밤): 기관 수수료 같은 물음은 사이트를 열지 않고 웹 검색만으로 35초에 답 + 출처 주소.
 * 우리는 같은 물음에도 서버 브라우저 일을 시작해 60~90초 · 하루 일 횟수를 썼다. 판단은 AI 몫(지침 · 도구 설명), 코드는 도구와 상한만. 실제 AI 0원(가짜 AI 대본).
 *   1) 사실 질문 → 웹 검색 도구를 부르고 일은 시작하지 않는다 — 답 끝 출처 줄은 깨끗한 주소만
 *   2) 특정 사이트에서 해야 하는 일 → 웹 검색 없이 그 사이트 일을 시작한다
 *   3) 스위치 꺼짐(기본) · 손님용 스위치 없는 손님이면 지금과 같다
 *   4) 출처 주소 성질 — 쿼리 · 조각 · 로그인 값 · 개인 식별 번호 모양 · 토큰은 어떤 주소에서도 나가지 않는다
 *   5) 손님(두 스위치)도 검색 한 번이 하루 검색 수에서 빠지고 사용량에 잡힌다 · 음성 대화에는 출처 줄이 없다
 *   6) 판단은 AI 몫 — 지침 · 도구 설명에 문장이 있고 코드는 손님 말을 가르지 않는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** 읽기만 하면 되는 물음 · 특정 사이트에서 해야 하는 일 */
const READS = ["정부24 주민등록등본 수수료 얼마야?", "주민센터 토요일에도 문 열어?", "자동차 정기검사 주기가 몇 년이야?", "내일 서울 날씨 어때?"];
const SITE_JOBS = ["다나와에서 무선 청소기 최저가 찾아 줘", "KTX 서울에서 대전 가는 표 예약해 줘", "구청 사이트에서 주차 단속 이의신청해 줘"];
/** 가짜 AI 가 인용하는 지저분한 주소에서 나가면 안 되는 조각 */
const LEAKS = ["?", "#", "name=", "phone", "010-1234-5678", "%ED%99%8D", "secret", "user:", "@", "http://", "900101", "1234567"];

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  process.env.SYNTHETIC_TALK_DELAY_MS = "0";
  delete process.env.TALK_PLAN_FORCED;
  delete process.env.RATE_LIMIT_BACKEND;
  await import("./synthetic-e2e/fake-anthropic.mjs" as string);
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { loadBusiness, talkStateHead } = await import("../lib/talk/business");
  const { TALK_TOOLS, readyTools } = await import("../lib/talk/tools");
  const { talkSystemPrompt, TALK_WEB_SEARCH_RULE } = await import("../lib/talk/prompt");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { streamToolTurn } = await import("../lib/llm/tool-turn");
  const { talkModel, TALK_USAGE_KIND } = await import("../lib/talk/config");
  const { talkHistory } = await import("../lib/talk/storage");
  const { WEB_SEARCH_ACTIVITY } = await import("../lib/talk/builtin/web-search");
  const optional = await import("../lib/talk/plan-optional");
  const { talkWebSearchServerTools, talkWebSearchRuleFor, talkWebSearchMeter, meteredWebSearchModel, TALK_WEB_SEARCH_ENV, TALK_WEB_SEARCH_OPEN_ENV } = await import("../lib/talk/web-search-server");
  const { webSearchTurn, safeSourceUrl, citedSources, sourcesLine, searchFirstDefinitions, WORK_NOT_FOR_READS, WEB_SOURCES_HEAD, WEB_SOURCES_MAX } = await import("../lib/talk/web-sources");
  type Store = Parameters<typeof loadBusiness>[0];
  const store: Store = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const CONFIG = { provider: "anthropic" as const, apiKey: "synthetic-not-a-real-key", model: talkModel({}) };
  const ON = { [TALK_WEB_SEARCH_ENV]: "1" };
  const OPEN = { [TALK_WEB_SEARCH_ENV]: "1", [TALK_WEB_SEARCH_OPEN_ENV]: "1" };

  /** /api/talk 과 같은 연결 — 서버 도구(talkWebSearchServerTools) · 지침 줄(talkWebSearchRuleFor) · 웹 검색 자리(webSearchTurn) · 손님 계량(meteredWebSearchModel). 서버 브라우저는 가짜(시작한 목표만 적는다) */
  function conversation(options: { env: Record<string, string>; operator: boolean; userId?: string; voice?: boolean }) {
    const ownerHash = `talk-ws-${randomUUID()}`, userId = options.userId ?? `user-${randomUUID()}`;
    const shown: Array<{ role: "user" | "assistant"; text: string; at: number; id: string }> = [];
    const started: Array<{ goal: string; startUrl?: string }> = [];
    return {
      started,
      async say(message: string) {
        const events: TalkEvent[] = [], sentTools: string[] = [];
        let usage: { webSearchRequests?: number } | null = null;
        const current = await loadBusiness(store, ownerHash, null);
        const history = talkHistory(shown);
        const work = { start: async (spec: { goal: string; startUrl?: string }) => { started.push(spec); return { ok: true as const, runId: `run-${started.length}` }; }, pending: async () => null, answer: async () => false };
        const context = { ownerHash, planId: null, said: [...history.filter((turn) => turn.role === "user").map((turn) => turn.text), message], store, remoteAvailable: true, work, now: () => new Date("2026-12-06T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) };
        const planOptional = optional.talkPlanOptional({ operator: options.operator }, {});
        const offer = optional.planOfferState(history, message);
        const turnTools = planOptional ? optional.planOptionalTools(TALK_TOOLS, { ...offer, hadBusiness: Boolean(current) }) : TALK_TOOLS;
        const meter = !options.operator && options.env[TALK_WEB_SEARCH_OPEN_ENV] === "1" ? talkWebSearchMeter(userId, options.env) : null;
        const serverTools = talkWebSearchServerTools({ operator: options.operator, model: CONFIG.model, builtin: [], env: options.env, ...(meter ? { remaining: await meter.remaining() } : {}) });
        const search = webSearchTurn({ serverTools, voice: options.voice });
        const system = talkSystemPrompt({ ...(turnTools === TALK_TOOLS ? {} : { tools: turnTools }), ...(planOptional ? { rules: optional.planOptionalRules() } : { mode: "plan-first" as const }) }) + talkWebSearchRuleFor(serverTools);
        const state = talkStateHead(current?.business ?? null, { planOn: !planOptional || offer.asked });
        const blocks: unknown[] = [];
        const base: TalkModel = async (request) => {
          sentTools.push(JSON.stringify(request.tools.find((tool) => tool.name === "start_work")?.description ?? ""));
          const result = await streamToolTurn(CONFIG, { ...request, maxOutputTokens: 1500, kind: TALK_USAGE_KIND } as never);
          usage = result.usage; blocks.push(...result.content); return result;
        };
        // /api/talk 과 같은 순서 — 기본 모델을 웹 검색 자리로 감싸고, 손님이면 그 위에 하루 검색 수 계량
        const turnModel = search.wrap(base);
        const result = await runTalkTurn({ message, history, state, ...(search.ensure ? { ensure: search.ensure } : {}) }, { model: meter && serverTools.length ? meteredWebSearchModel(turnModel, meter) : turnModel, system, tools: turnTools, context, maxSteps: 6, ...(serverTools.length ? { serverTools } : {}) });
        const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
        const final = events.find((event) => event.type === "assistant");
        shown.push({ id: randomUUID(), role: "user", text: message, at: Date.now() }, { id: randomUUID(), role: "assistant", text, at: Date.now() });
        return { text, final: final?.type === "assistant" ? final.text : "", result, events, system, serverTools, sentTools, blocks, usage: usage as { webSearchRequests?: number } | null, meter };
      },
    };
  }

  await rule("1) 사실 질문 → 웹 검색 도구를 부르고 일은 시작하지 않는다 — 답 끝 출처 줄은 깨끗한 주소만(운영자 · 스위치 켬)", async () => {
    // 문(같은 함수 — /api/talk): 운영자 + 스위치면 서버 도구가 붙고, 웹 검색 자리가 출처 줄을 맡는다
    const serverTools = talkWebSearchServerTools({ operator: true, model: CONFIG.model, builtin: [], env: ON });
    assert.equal(serverTools.length, 1, "운영자 + TALK_WEB_SEARCH_ENABLED=1 이면 서버 도구가 붙는다");
    const turn = webSearchTurn({ serverTools });
    assert.equal(typeof turn.ensure, "function", "웹 검색이 붙은 차례에는 출처 줄 자리가 있다");
    const talk = conversation({ env: ON, operator: true });
    for (const message of READS) {
      const said = await talk.say(message);
      assert.ok(said.result.toolCalls.includes("web_search"), `웹 검색을 부른다 — ${message}: ${said.result.toolCalls.join(",")}`);
      assert.ok(!said.result.toolCalls.includes("start_work"), `일을 시작하지 않는다 — ${message}`);
      assert.ok(said.events.some((event) => event.type === "activity" && event.label === WEB_SEARCH_ACTIVITY), "상태 줄 '웹 검색 중'");
      // 출처 줄 — AI 가 인용한 주소 가운데 거름을 지난 것만, 답 끝에 한 번
      const line = sourcesLine([{ title: "민원 수수료 안내(합성)", url: "https://minwon.example.kr/fees/resident-copy" }, { title: "후기 글(합성)", url: "https://blog.example.com" }]);
      assert.ok(said.final.endsWith(line), `답 끝에 출처 줄 — ${JSON.stringify(said.final.slice(-200))}`);
      assert.equal(said.final.split(WEB_SOURCES_HEAD).length, 2, "출처 줄은 한 번");
      const [words, sources] = said.final.split(WEB_SOURCES_HEAD);
      assert.ok(!/https?:\/\//.test(words), "AI 말에는 주소가 없다(주소는 코드가 놓는다)");
      for (const leak of LEAKS) assert.ok(!sources.includes(leak), `출처 줄에 '${leak}' — ${sources}`);
      // 인용은 받은 그대로 블록에 남아 다음 걸음에 돌아간다(encrypted_index — 공식 문서)
      const cited = said.blocks.filter((block) => (block as { type?: string }).type === "text").flatMap((block) => ((block as { citations?: Array<{ encrypted_index?: string }> }).citations ?? []));
      assert.ok(cited.length >= 2 && cited.every((item) => item.encrypted_index === "synthetic"), "인용 블록을 받은 그대로 쌓는다");
      assert.deepEqual(talk.started, [], `서버 브라우저 일이 시작되지 않는다 — ${message}`);
    }
  });

  await rule("2) 특정 사이트에서 해야 하는 일 → 웹 검색 없이 그 사이트 일을 시작한다", async () => {
    const talk = conversation({ env: ON, operator: true });
    for (const [index, message] of SITE_JOBS.entries()) {
      const said = await talk.say(message);
      assert.ok(said.serverTools.length === 1, "웹 검색 도구는 붙어 있다(고르는 것은 AI)");
      assert.ok(said.result.toolCalls.includes("start_work"), `일을 시작한다 — ${message}: ${said.result.toolCalls.join(",")}`);
      assert.ok(!said.result.toolCalls.includes("web_search"), `웹 검색을 부르지 않는다 — ${message}`);
      assert.equal(talk.started.length, index + 1, "서버 브라우저 일이 하나 시작된다");
      assert.ok(!said.final.includes(WEB_SOURCES_HEAD), "인용이 없으면 출처 줄이 없다");
      assert.ok(said.sentTools.every((description) => description.includes(WORK_NOT_FOR_READS.slice(0, 40))), "AI 에게 간 start_work 설명에 판단 문장");
    }
  });

  await rule("3) 스위치 꺼짐(기본) · 손님용 스위치 없는 손님이면 지금과 같다 — 도구 정의 · 지침 · 답 글자 그대로, 출처 줄 없음", async () => {
    for (const [env, operator] of [[{}, true], [ON, false], [{}, false]] as const) {
      const serverTools = talkWebSearchServerTools({ operator, model: CONFIG.model, builtin: [], env });
      assert.deepEqual(serverTools, [], "서버 도구 없음");
      const turn = webSearchTurn({ serverTools });
      assert.equal(turn.ensure, undefined, "출처 줄 자리 없음");
      const model: TalkModel = async () => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null });
      assert.equal(turn.wrap(model), model, "모델을 감싸지 않는다(도구 정의 그대로)");
      assert.equal(talkWebSearchRuleFor(serverTools), "", "지침 그대로");
      const said = await conversation({ env, operator }).say(READS[0]);
      assert.ok(!said.result.toolCalls.includes("web_search"), "웹 검색 없음");
      assert.ok(!said.system.includes(TALK_WEB_SEARCH_RULE), "지침에 웹 검색 줄 없음");
      assert.ok(said.sentTools.every((description) => !description.includes(WORK_NOT_FOR_READS.slice(0, 40))), "start_work 설명 그대로");
      assert.ok(!said.final.includes(WEB_SOURCES_HEAD), "출처 줄 없음");
    }
    // 도구 표의 start_work 설명 자체는 그대로 — 덧붙임은 웹 검색이 붙은 차례에 AI 에게 가는 정의에만
    const tool = readyTools(TALK_TOOLS).find((item) => item.name === "start_work")!;
    assert.ok(!tool.description.includes(WORK_NOT_FOR_READS), "도구 표 그대로");
    const definitions = TALK_TOOLS.map(({ name, description, input_schema }) => ({ name, description, input_schema }));
    const searched = searchFirstDefinitions(definitions);
    assert.deepEqual(searched.filter((item) => item.name !== "start_work"), definitions.filter((item) => item.name !== "start_work"), "다른 도구 정의는 그대로");
    assert.equal(searched.find((item) => item.name === "start_work")!.description, `${tool.description} ${WORK_NOT_FOR_READS}`);
    assert.deepEqual(searchFirstDefinitions(searched), searched, "두 번 감싸도 한 번만");
  });

  await rule("4) 출처 주소 성질 — 쿼리 · 조각 · 로그인 값 · 개인 식별 번호 모양 · 토큰은 어떤 주소에서도 나가지 않는다", () => {
    const dirty = [
      "https://minwon.example.kr/fees/resident-copy?name=%ED%99%8D&phone=010-1234-5678#top",
      "https://user:secret@login.example.com/account", "https://:secret@login.example.com/", "http://plain.example.com/fees", "ftp://files.example.com/a", "javascript:alert(1)",
      "https://blog.example.com/post/900101-1234567", "https://blog.example.com/u/9001011234567/x", "https://shop.example.com/card/4111-1111-1111-1111",
      "https://site.example.com/s/AbCdEf0123456789GhIjKlMn/view", "https://site.example.com/a;jsessionid=ABC123/b", "https://site.example.com/mail/me@example.com",
      "https://site.example.com/p/%E0%A4%A", "https://127.0.0.1/admin", "https://[::1]/x", "https://localhost/x", "https://site.example.com:8443/x",
      "https://news.example.co.kr/article/20261206123456", "https://site.example.com/a/b/c/d/e/f/g/h/i/j", "https://site.example.com/pw=hunter2/x",
      "https://ko.example.org/wiki/%EC%A3%BC%EB%AF%BC%EB%93%B1%EB%A1%9D", "https://www.example.go.kr/fee/guide.do", "  https://www.example.go.kr/  ", "", "not a url", 42, null,
    ];
    for (const raw of dirty) {
      const out = safeSourceUrl(raw);
      if (out === null) continue;
      assert.ok(out.startsWith("https://"), `https 만 — ${out}`);
      for (const bad of ["?", "#", "@", ";", "=", "jsessionid", "secret", "hunter2"]) assert.ok(!out.includes(bad), `'${bad}' 가 나갔다 — ${String(raw)} → ${out}`);
      assert.ok(!/\d{7,}/.test(out.replace(/[-._~/%]/g, "")) || /%[0-9A-F]{2}/.test(out), `긴 숫자 — ${out}`);
      const url = new URL(String(raw).trim());
      assert.ok(`https://${url.hostname}${url.pathname}`.startsWith(out.replace(/\/$/, "")), `원래 주소의 앞부분(사이트 + 경로)이다 — ${out}`);
      assert.ok(!/AbCdEf0123456789|4111|900101|me%40|me@/.test(out), `토큰 · 번호 모양 — ${out}`);
    }
    assert.equal(safeSourceUrl(dirty[0]), "https://minwon.example.kr/fees/resident-copy", "쿼리 · 조각만 떼고 평범한 경로는 남긴다");
    assert.equal(safeSourceUrl("https://blog.example.com/post/900101-1234567"), "https://blog.example.com", "번호 모양 경로면 사이트 주소만");
    assert.equal(safeSourceUrl("https://user:secret@login.example.com/account"), null, "아이디 · 비밀번호 칸이 있으면 버린다");
    assert.equal(safeSourceUrl("http://plain.example.com/fees"), null, "https 만");
    assert.equal(safeSourceUrl("https://127.0.0.1/admin"), null, "IP 주소는 버린다");
    assert.equal(safeSourceUrl("https://www.example.go.kr/fee/guide.do"), "https://www.example.go.kr/fee/guide.do");
    // 인용 고르기 — web_search_result_location 만, 같은 주소 한 번, 셋까지, 제목에 번호 모양이면 사이트 이름
    const citation = (url: string, title: string) => ({ type: "web_search_result_location", url, title, encrypted_index: "x", cited_text: "" });
    const picked = citedSources([
      { type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://not-cited.example.com/a", title: "인용 안 함" }] },
      { type: "text", text: "a", citations: [citation("https://a.example.com/x?q=1", "가"), citation("https://a.example.com/x#y", "가 다시"), { type: "char_location", url: "https://doc.example.com" }, citation("https://b.example.com/y", "900101-1234567 후기")] },
      { type: "text", text: "b", citations: [citation("https://c.example.com", "다"), citation("https://d.example.com", "라"), citation("https://e.example.com", "마")] },
    ]);
    assert.deepEqual(picked.map((item) => item.url), ["https://a.example.com/x", "https://b.example.com/y", "https://c.example.com", "https://d.example.com", "https://e.example.com"]);
    assert.equal(picked[1].title, "b.example.com", "제목에 번호 모양이면 사이트 이름");
    // 2026-12-27 독립 대조: 네 상품의 값을 견준 답에 출처가 둘뿐이었다 — 상품 번호가 길어 주소가 사이트만 남자 같은 줄로 보았고, 셋까지만 실었다
    const goods = citedSources([{ type: "text", text: "a", citations: [["1131396", "투명 용기"], ["1001353", "검정 봉투"], ["1064110", "흰 봉투"], ["1064110", "흰 봉투"]].map(([id, title]) => citation(`https://shop.example.com/goods/${id}`, title)) }]);
    assert.deepEqual(goods, ["투명 용기", "검정 봉투", "흰 봉투"].map((title) => ({ title, url: "https://shop.example.com" })), "값마다 찾은 곳이 남는다");
    assert.ok(WEB_SOURCES_MAX >= 5, "값을 다섯 곳까지 견주면 출처도 다섯");
    assert.equal(sourcesLine([...picked, ...picked]).split("\n").length, 1 + WEB_SOURCES_MAX, `출처는 ${WEB_SOURCES_MAX}개까지`);
    assert.equal(sourcesLine([]), "", "인용이 없으면 출처 줄 없음");
  });

  await rule("5) 손님(두 스위치)도 검색 한 번이 하루 검색 수에서 빠지고 사용량에 잡힌다 · 음성 대화에는 출처 줄이 없다", async () => {
    const userId = `user-${randomUUID()}`;
    const before = await talkWebSearchMeter(userId, OPEN).remaining();
    const said = await conversation({ env: OPEN, operator: false, userId }).say(READS[0]);
    assert.ok(said.result.toolCalls.includes("web_search") && !said.result.toolCalls.includes("start_work"), "손님도 사실 질문은 웹 검색");
    assert.equal(said.usage?.webSearchRequests, 1, "응답의 검색 번 수(usage.server_tool_use.web_search_requests)를 읽는다 — 사용량 기록 llm_usage 값 줄 · 비용 상한으로(scripts/talk-web-search-cost.test.ts)");
    assert.equal(await talkWebSearchMeter(userId, OPEN).remaining(), before - 1, "하루 검색 수에서 한 번 빠진다");
    assert.ok(said.final.includes(WEB_SOURCES_HEAD), "손님 답에도 출처 줄");
    const voice = await conversation({ env: ON, operator: true, voice: true }).say(READS[1]);
    assert.ok(voice.result.toolCalls.includes("web_search"), "음성 대화도 웹 검색");
    assert.ok(!voice.final.includes(WEB_SOURCES_HEAD) && !/https?:\/\//.test(voice.final), "음성 대화에는 주소를 읽지 않는다");
  });

  await rule("6) 판단은 AI 몫 — 지침 · 도구 설명에 '읽기는 웹 검색, 사이트 일은 start_work' 문장이 있고, 코드는 손님 말을 가르지 않는다", () => {
    assert.match(TALK_WEB_SEARCH_RULE, /only needs reading/); assert.match(TALK_WEB_SEARCH_RULE, /do not open a site for it/);
    assert.match(TALK_WEB_SEARCH_RULE, /Never write a web address yourself/, "주소는 AI 가 쓰지 않는다");
    assert.match(TALK_WEB_SEARCH_RULE, /particular site \(log in, fill in, apply, book, buy/);
    assert.match(WORK_NOT_FOR_READS, /answered with web_search, not with this tool/); assert.match(WORK_NOT_FOR_READS, /particular site/);
    // 제품 코드(주석 뺀)에 한글 낱말 목록이 없다 — 웹 검색 자리의 한글은 '출처:' 머리 하나뿐. 손님 말을 받는 입력칸도 없다
    const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1");
    assert.deepEqual([...code("lib/talk/web-sources.ts").matchAll(/[가-힣]+/g)].map((m) => m[0]), ["출처"]);
    assert.deepEqual([...code("lib/talk/web-search-server.ts").matchAll(/[가-힣]+/g)].map((m) => m[0]), []);
    assert.ok(!/message|said/.test(code("lib/talk/web-sources.ts").match(/export function webSearchTurn\(input: \{[^}]*\}/)?.[0] ?? "message"), "웹 검색 자리는 손님 말을 받지 않는다");
    // /api/talk 이 같은 문을 쓴다
    const route = read("app/api/talk/route.ts");
    assert.match(route, /const search = webSearchTurn\(\{ serverTools: webSearch, voice: turn\.channel === "voice" \}\);/);
    assert.match(route, /const turnModel = search\.wrap\(talkModelCall\(config, context, abort\.signal\)\);/); assert.match(route, /\.\.\.\(search\.ensure \? \{ ensure: search\.ensure \} : \{\}\), \.\.\.\(report\?\.work && !otherWay \? \{ ensure: resultSaid\(report\.work\) \} : \{\}\)/, "결과 차례의 내려앉기가 이긴다(결과 차례에는 웹 검색이 붙지 않는다)");
  });

  if (failures.length) { console.error(`talk-web-search-first: ${failures.length}개 실패`); process.exit(1); }
  console.log("talk-web-search-first: 사실 질문은 웹 검색 + 깨끗한 출처 줄 · 사이트 일은 일 시작 · 스위치 꺼짐이면 그대로 통과");
}
main();
