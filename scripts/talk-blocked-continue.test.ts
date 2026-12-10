import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AgentAction, Brain, BrainInput, RunState } from "../lib/agent/run/types";
import type { TalkEvent } from "../lib/talk/protocol";
import { FakeWeb, type FakePage } from "./agent-general-fake";

/*
 * 범용 비서 — 목표만으로 시작 · 막혀도 끝내지 않기 · 숨긴 채 상태 한 줄 · 대처 규칙(2026-12-05 사장님 확정). 실제 AI · 실제 사이트 0.
 *   1) 목표만으로 시작   시작 주소 · 설명서가 없어도 일이 시작된다(사이트 문지기 · 작업 서버 둘 다). 처음 열 곳은 두뇌가 목표에서 정한다(그 사이트 검색 주소 · 웹 검색).
 *                       내부 주소 · https 아닌 주소는 여전히 거절(주소 규칙 그대로)
 *   2) 막히면 기기 길로  서버 브라우저가 '막힘'으로 끝낸 그 일을, 앱 손님 + 스위치 + 운영자면 손님 손 없이 하던 일(목표 · 지금까지 한 것)을 들고 휴대폰 안 브라우저로 다시 시작한다.
 *                       사이트 이름을 외우는 새 표 없이 막힌 그 사이트의 줄에서. 기기에서 또 막히면 기기로 다시 가지 않는다. 스위치가 꺼져 있으면 아무것도 달라지지 않는다
 *   3) 막혀도 끝내지 않기  기기 길이 없으면 결과 차례가 도구를 쥐고 웹 검색 · 같은 정보가 있는 다른 사이트로 먼저 알아본다(막힌 사이트는 그 차례에 다시 열지 않는다).
 *                       다른 길은 한 번만 — 또 막히면 '어디가 막혀 무엇으로 대신 알아봤는지' 한 문장. 차단을 뚫는 코드는 없다
 *   4) 숨긴 채 상태 한 줄  휴대폰 안 브라우저 화면은 처음부터 숨김 — 손님 손이 필요한 요청(화면을 만지는 요청)에만 올리고, 그 차례가 끝나면 다시 숨긴다
 *   5) 대처 규칙 일곱    대화 지침의 범용 규칙 표에 자료로 — 안전 문장은 글자 그대로
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 주석을 뺀 소스 — 설명 글이 아니라 코드를 본다 */
const code = (path: string) => read(path).replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");
const steps = (actions: Array<AgentAction | ((input: BrainInput) => AgentAction)>): Brain => {
  let at = 0;
  return { wantsScreenshot: false, async next(input) { const item = actions[Math.min(at++, actions.length - 1)]; return typeof item === "function" ? item(input) : item; } };
};
const KEY = "k".repeat(40);
const OPERATOR = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
const BLOCKED_RUN = (more: Partial<RunState> = {}) => ({
  id: "run-1", status: "failed" as const, result: null, ended: "그 사이트가 제가 대신 열지 못하게 해 두었어요", goal: "무선 청소기 최저가 찾아 줘", title: "최저가 찾기",
  blocked: { site: "shop.example", kind: "blocked" as const, signal: "HTTP 403" },
  steps: [{ n: 1, at: 1, by: "agent" as const, text: "검색창에 무선 청소기를 넣었어요" }, { n: 2, at: 2, by: "agent" as const, text: "가격순으로 정렬했어요" }, { n: 3, at: 3, by: "system" as const, text: "끝" }],
  ...more,
});

async function main() {
  await rule("1) 목표만으로 시작 — 사이트 문지기 · 작업 서버 둘 다 주소 없이 받고, 두뇌가 처음 열 곳을 정한다(주소 규칙은 그대로)", async () => {
    const { startAgentRun } = await import("../lib/agent/remote/service");
    const sent: Array<Record<string, unknown>> = [];
    const deps = {
      env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY },
      fetch: (async (_input: unknown, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body ?? "{}"))); return new Response(JSON.stringify({ runId: "run-1", saveOff: true }), { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch,
      isOperator: (email: string) => email === "op@example.com", loadPlan: async () => null, countDailyStart: async () => true,
    };
    const goalOnly = await startAgentRun(OPERATOR, { goal: "무선 청소기 최저가 찾아 줘" }, deps as never);
    assert.equal(goalOnly.status, 200, `목표만으로 시작된다 — ${JSON.stringify(goalOnly.body)}`);
    assert.equal(sent.at(-1)?.goal, "무선 청소기 최저가 찾아 줘");
    assert.equal(sent.at(-1)?.startUrl, undefined, "시작 주소를 지어내 싣지 않는다(두뇌가 정한다)");
    for (const startUrl of ["https://10.0.0.1/", "http://shop.example/", "file:///etc/passwd", "about:blank"]) assert.equal((await startAgentRun(OPERATOR, { goal: "가격 찾아 줘", startUrl }, deps as never)).status, 400, `나쁜 시작 주소는 그대로 거절: ${startUrl}`);
    assert.equal((await startAgentRun(OPERATOR, { goal: "  " }, deps as never)).status, 400, "목표가 비면 거절");
    assert.ok(!/AGENT_NO_START/.test(code("lib/agent/remote/service.ts")), "사이트 문지기에 '시작 주소 필수' 검사가 없다");
    assert.ok(!/no_start/.test(code("scripts/agent-runner/remote/core.ts")), "작업 서버에 '시작 주소 필수' 검사가 없다");

    // 작업 서버 — 주소 없이 받아 돌고, 두뇌에게 시작 주소를 주지 않는다
    const { RunnerCore, memorySummaries } = await import("./agent-runner/remote/core");
    const SHOP = "https://shop.example/";
    const pages: Record<string, FakePage> = { [`${SHOP}search?q=청소기`]: { text: "무선 청소기 3개 · 최저 129,000원" } };
    const web = new FakeWeb(pages);
    const made: Array<Record<string, unknown>> = [], ledgers = new Map<string, unknown>();
    const core = new RunnerCore({
      config: { runnerKey: KEY, allowedOrigins: [], maxConcurrent: 2, handoffTimeoutMs: 60_000, runMaxMs: 60_000, runMaxSteps: 20, runUsd: 1, dailyUsd: 5, dailyRuns: 10, summaryTtlMs: 1000, brain: "claude", verify: false, port: 0, host: "127.0.0.1" },
      log: () => {}, summaries: memorySummaries(), stepDelayMs: 0,
      ledgerFor: (day: string) => ({ read: () => ledgers.get(day) ?? null, write: (value: unknown) => { ledgers.set(day, value); } }) as never,
      createDriver: async () => ({ driver: web, dispose: async () => {} }),
      createBrain: ((input: Record<string, unknown>) => { made.push(input); return steps([{ kind: "navigate", url: `${SHOP}search?q=청소기` }, (seen: BrainInput) => ({ kind: "done", summary: seen.observation.text ?? "" })]); }) as never,
    } as never);
    const post = (body: unknown) => core.handle({ method: "POST", path: "/runs", headers: { "x-agent-key": KEY }, body: async () => body });
    const owner = "o".repeat(32);
    for (const startUrl of ["https://10.0.0.1/", "http://shop.example/", "https://localhost/"]) assert.equal((await post({ owner, goal: "청소기 최저가", startUrl })).status, 400, `작업 서버도 나쁜 주소는 거절: ${startUrl}`);
    const started = await post({ owner, goal: "청소기 최저가 찾아 줘" });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const runId = (started.body as { runId: string }).runId;
    let state = null as unknown as RunState;
    for (let i = 0; i < 200; i++) { state = (await core.handle({ method: "GET", path: `/runs/${runId}`, headers: { "x-agent-key": KEY }, body: async () => null })).body as RunState; if (state.status !== "running") break; await new Promise((resolve) => setTimeout(resolve, 5)); }
    assert.equal(state.status, "done", state.ended ?? "");
    assert.match(state.result?.summary ?? "", /129,000원/);
    assert.equal(made.length, 1);
    assert.equal(made[0].start, undefined, "두뇌에게 시작 주소를 주지 않는다");
    assert.equal((made[0].task as { start?: string }).start, undefined);

    // 두뇌 지시문 — 주소가 없으면 목표에서 정한다: 사이트 이름이 있으면 그 사이트 검색 결과 주소로 바로, 사실 질문이면 웹 검색부터. 묻지 않는다
    const { buildSystemPrompt, GOAL_ONLY_START } = await import("../lib/agent/run/claude-brain");
    const prompt = buildSystemPrompt({ goal: "청소기 최저가 찾아 줘", vault: {} });
    assert.ok(prompt.includes(GOAL_ONLY_START));
    assert.match(GOAL_ONLY_START, /own search results address/); assert.match(GOAL_ONLY_START, /public web search/); assert.match(GOAL_ONLY_START, /Never ask the customer where to start/);
    assert.ok(!/\(the start address\)/.test(prompt), "시작 주소가 없는데 '시작 주소'를 과제 사이트로 적지 않는다");
    assert.ok(buildSystemPrompt({ goal: "x", vault: {}, start: SHOP }).includes(`Start by opening ${SHOP} with open_url.`), "주소가 있으면 예전 그대로");
  });

  await rule("2a) 기기 길 조건 — 앱이 부품을 알렸고 + 스위치 + 운영자 + 서버 브라우저 계정일 때만. 꺼져 있으면 false", async () => {
    const { talkDeviceBrowser } = await import("../lib/talk/continue");
    const ON = { DEVICE_BROWSER_ENABLED: "1" };
    assert.equal(talkDeviceBrowser({ remote: true, asked: true, operator: true, env: ON }), true);
    for (const off of [{ remote: false }, { asked: false }, { operator: false }]) assert.equal(talkDeviceBrowser({ remote: true, asked: true, operator: true, env: ON, ...off }), false, JSON.stringify(off));
    assert.equal(talkDeviceBrowser({ remote: true, asked: true, operator: true, env: {} }), false, "스위치 꺼짐(기본) = 기기 길 없음");
    assert.equal(talkDeviceBrowser({ remote: true, asked: true, operator: true, env: { DEVICE_BROWSER_ENABLED: "true" } }), false);
    // 요청 — 앱이 부품을 가졌을 때만 deviceBrowser: true 를 싣고, 서버는 정확히 true 만 받는다
    const { parseTalkRequest } = await import("../lib/talk/service");
    assert.equal(parseTalkRequest({ message: "안녕", history: [], deviceBrowser: true })?.deviceBrowser, true);
    for (const bad of ["true", 1, "1", {}]) assert.equal(parseTalkRequest({ message: "안녕", history: [], deviceBrowser: bad })?.deviceBrowser, undefined, `모양이 틀리면 없음: ${JSON.stringify(bad)}`);
    assert.match(code("app/plan/talk/Talk.tsx"), /\.\.\.\(deviceBrowserPlugin\(\) !== null \? \{ deviceBrowser: true \} : \{\}\)/, "앱 부품이 있을 때만 알린다");
    const route = code("app/api/talk/route.ts");
    assert.match(route, /talkDeviceBrowser\(\{ remote: talkRemoteAvailable\(identity\), asked: turn\.deviceBrowser === true, operator: sees \}\)/, "대화 API 가 같은 함수로 정한다");
    assert.match(route, /deviceBrowser, \.\.\.\(followUp\?\.avoid/, "도구 문맥에 기기 길 여부를 넘긴다");
    assert.match(route, /reportFollowUp\(read\.body\.run, \{\s*deviceBrowser,/, "결과 차례도 같은 값");
    assert.match(read("lib/agent/device/protocol.ts"), /return source\[DEVICE_BROWSER_ENV\] === "1";/, "스위치 기본값은 꺼짐 그대로");
  });

  await rule("2b) 막히면 그 자리에서 휴대폰 안 브라우저로 — 하던 일(목표 · 지금까지 한 것)을 들고 다시 시작, 새 작업 카드", async () => {
    const { reportFollowUp, carriedGoal } = await import("../lib/talk/continue");
    const calls: Array<Record<string, unknown>> = [];
    const startDevice = async (spec: Record<string, unknown>) => { calls.push(spec); return { ok: true as const, runId: "run-dev" }; };
    const out = await reportFollowUp(BLOCKED_RUN(), { deviceBrowser: true, planId: "plan-1", startDevice: startDevice as never });
    assert.equal(calls.length, 1, "손님 손 없이 한 번 시작한다");
    assert.equal(calls[0].where, "device");
    assert.equal(calls[0].startUrl, "https://shop.example/", "막힌 그 사이트에서 다시");
    assert.equal(calls[0].planId, "plan-1");
    const goal = String(calls[0].goal);
    assert.ok(goal.startsWith("무선 청소기 최저가 찾아 줘 "), `손님 목표가 앞에 그대로 — ${goal}`);
    assert.match(goal, /검색창에 무선 청소기를 넣었어요 \/ 가격순으로 정렬했어요/, "지금까지 한 것(에이전트 걸음)을 싣는다");
    assert.ok(!goal.includes("끝"), "시스템 줄은 싣지 않는다");
    assert.ok(goal.length <= 300);
    assert.ok(carriedGoal("가".repeat(400), "shop.example", [], "device").length <= 300, "길어도 300자 안");
    assert.equal(out?.card?.kind, "work"); assert.equal((out?.card as { runId?: string }).runId, "run-dev"); assert.equal((out?.card as { goal?: string }).goal, "무선 청소기 최저가 찾아 줘", "카드에는 손님 목표만");
    assert.equal(out?.avoid, undefined, "기기 길로 간 차례는 다른 길 도구를 쥐지 않는다");
    assert.match(out!.report.state, /휴대폰 안 브라우저로 이어서 시작함/);
    assert.match(out!.report.state, /It is NOT finished/);
    assert.match(out!.report.say, /휴대폰 안 브라우저로 .* 열어 이어서 할게요/);
    // 기기에서 또 막힘 → 기기로 다시 가지 않는다(다른 길로)
    calls.length = 0;
    const again = await reportFollowUp(BLOCKED_RUN({ where: "device", goal }), { deviceBrowser: true, startDevice: startDevice as never });
    assert.equal(calls.length, 0, "기기에서 막힌 일은 기기로 다시 시작하지 않는다");
    assert.equal(again?.avoid, "shop.example", "기기에서도 막히면 다른 길로 먼저 알아본다");
    // 기기 시작 실패 → 다른 길
    const failed = await reportFollowUp(BLOCKED_RUN(), { deviceBrowser: true, startDevice: async () => ({ ok: false as const }) });
    assert.equal(failed?.card, undefined); assert.equal(failed?.avoid, "shop.example");
    assert.ok(!/휴대폰 안 브라우저로 이어서/.test(failed!.report.state), "시작 못 했으면 이어 간다고 하지 않는다");
    // 스위치 꺼짐(기기 길 없음) → 기기를 부르지 않는다
    calls.length = 0;
    const web = await reportFollowUp(BLOCKED_RUN(), { deviceBrowser: false, startDevice: startDevice as never });
    assert.equal(calls.length, 0); assert.equal(web?.card, undefined);
    // 막힘이 아닌 결과는 예전 그대로
    const plain = await reportFollowUp({ status: "done", result: { summary: "129,000원이에요" }, ended: null, goal: "x" }, { deviceBrowser: true, startDevice: startDevice as never });
    assert.equal(calls.length, 0); assert.equal(plain?.avoid, undefined); assert.equal(plain?.report.say, "129,000원이에요");
    // 사이트 이름을 외우는 새 표가 없다 — 다음 길은 막힌 그 사이트의 줄(site-routes)에서만
    const source = code("lib/talk/continue.ts");
    assert.ok(!/https:\/\/(www\.)?[a-z0-9-]+\.(com|co\.kr|kr)\b/.test(source), "continue.ts 에 사이트 주소 표가 없다");
    assert.match(source, /blockedNext\(/);
  });

  await rule("2c) 표로 아는 막힌 사이트도 기기 길이 열려 있으면 바로 휴대폰 안 브라우저로 시작한다", async () => {
    const { TALK_TOOLS } = await import("../lib/talk/tools");
    const tool = TALK_TOOLS.find((item) => item.name === "start_work")!;
    const run = async (deviceBrowser: boolean, ok = true) => {
      const started: Array<Record<string, unknown>> = [], say: string[] = [], events: TalkEvent[] = [];
      const ctx = {
        ownerHash: "o", planId: null, said: ["통신판매업 신고해 줘"], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하지 않는다"); } }, remoteAvailable: true, now: () => new Date("2026-12-05T03:00:00Z"), emit: (event: TalkEvent) => events.push(event),
        turn: { say, question: "", cards: 0 }, deviceBrowser,
        work: { start: async (spec: Record<string, unknown>) => { started.push(spec); return ok ? { ok: true as const, runId: "run-dev" } : { ok: false as const, message: "안 돼요" }; }, pending: async () => null, answer: async () => false },
      };
      const result = await tool.run!(ctx as never, { goal: "통신판매업 신고", plan: "신고 화면을 열게요.", title: "통신판매업 신고", start_url: "https://www.gov.kr/" }, "call-1") as Record<string, unknown>;
      return { result, started, say, events, ctx };
    };
    const app = await run(true);
    assert.equal(app.started.length, 1); assert.equal(app.started[0].where, "device");
    assert.equal(app.result.status, "started"); assert.equal(app.result.where, "device");
    assert.ok(app.events.some((event) => event.type === "card" && event.card.kind === "work" && (event.card as { runId?: string }).runId === "run-dev"));
    assert.match(app.say.join(" "), /휴대폰 안 브라우저로 정부24를 열어/);
    const failed = await run(true, false);
    assert.equal(failed.result.status, "site_blocks_server_browser", "기기 시작이 안 되면 시작하지 않은 답");
    assert.ok(!/휴대폰 안 브라우저로/.test(failed.say.join(" ")), "열지 못했으면 휴대폰 안에서 한다고 하지 않는다");
    const web = await run(false);
    assert.equal(web.started.length, 0, "기기 길이 없으면 서버 브라우저로도 시작하지 않는다");
    assert.deepEqual((web.ctx as { avoidSites?: string[] }).avoidSites?.includes("gov.kr"), true, "그 차례에 막힌 사이트를 다시 열지 않게 적어 둔다");
    assert.match(String(web.result.note), /first try to get what the founder asked another way/);
  });

  await rule("3) 막혀도 끝내지 않기 — 다른 길(웹 검색 · 다른 사이트)로 먼저, 막힌 사이트는 거절, 다른 길은 한 번만, 우회 코드 없음", async () => {
    const { workReport, ANOTHER_WAY_MARK } = await import("../lib/talk/report");
    const report = workReport(BLOCKED_RUN())!;
    assert.equal(report.otherWay, "shop.example", "결과 차례가 다른 길로 알아볼 차례가 된다");
    assert.match(report.state, /Do not end here with a failure/);
    assert.match(report.state, /a web search if you have one, or start_work on a different site that has the same information/);
    assert.match(report.state, /saying that .* was blocked and what you used instead/);
    assert.match(report.state, /Do not offer to try the server browser again/);
    // 대화 API — 다른 길 차례는 도구 · 웹 검색 · 여러 걸음, 그 밖의 결과 차례는 도구 없이 한 걸음
    const route = code("app/api/talk/route.ts");
    assert.match(route, /const otherWay = Boolean\(followUp\?\.avoid\);/);
    assert.match(route, /tools: report && !otherWay \? RESULT_CARD_TOOLS : talkTools, context, maxSteps: report && !otherWay \? 1 : talkMaxSteps\(\)/);
    assert.match(route, /const talkTools = withPricedTools\(turnTools, priced\.tools\);/, "가격 비교 도구는 차례 도구 뒤에만 붙는다 — 없으면 같은 배열(지침 그대로, scripts/rule-price-compare-searched.test.ts 3)");
    assert.match(route, /const priced = report && !otherWay \? \{ pool: null, tools: \[\] \}/, "결과 차례에는 가격 비교 도구도 없다");
    assert.match(route, /const webSearch = report && !otherWay \? \[\] : talkWebSearchServerTools\(/);
    // start_work — 막힌 사이트는 그 차례에 거절, 다른 사이트 · 목표만 시작은 '다른 길' 표시를 붙여 한 번만
    const { TALK_TOOLS } = await import("../lib/talk/tools");
    const tool = TALK_TOOLS.find((item) => item.name === "start_work")!;
    const started: Array<Record<string, unknown>> = [];
    const ctx = { ownerHash: "o", planId: null, said: ["청소기 최저가"], store: { loadPlan: async () => null, save: async () => null }, remoteAvailable: true, now: () => new Date(), emit: () => {}, turn: { say: [] as string[], question: "", cards: 0 }, avoidSites: ["shop.example"],
      work: { start: async (spec: Record<string, unknown>) => { started.push(spec); return { ok: true as const, runId: "run-2" }; }, pending: async () => null, answer: async () => false } };
    const refused = await tool.run!(ctx as never, { goal: "청소기 최저가", plan: "다시 볼게요.", title: "최저가 찾기", start_url: "https://m.shop.example/search?q=x" }, "c1") as Record<string, unknown>;
    assert.match(String(refused.error), /refused in this turn/); assert.equal(started.length, 0, "막힌 사이트(하위 주소 포함)는 다시 열지 않는다");
    const other = await tool.run!(ctx as never, { goal: "청소기 최저가 찾아 줘", plan: "다른 곳에서 볼게요.", title: "최저가 찾기", start_url: "https://other.example/search?q=x" }, "c2") as Record<string, unknown>;
    assert.equal(other.status, "started"); assert.ok(String(started[0].goal).startsWith("청소기 최저가 찾아 줘 "));
    assert.ok(String(started[0].goal).includes(ANOTHER_WAY_MARK), "다른 길로 시작한 일에 표시");
    // 그 다른 길도 막히면 — 또 다른 길을 열지 않고 한 문장으로 끝낸다
    const final = workReport(BLOCKED_RUN({ goal: String(started[0].goal), blocked: { site: "other.example", kind: "blocked", signal: "HTTP 403" } }))!;
    assert.equal(final.otherWay, undefined, "다른 길은 한 번만");
    assert.match(final.state, /say in the same sentence what was blocked and what you tried instead/);
    // 우회 코드 없음 — 이번에 고친 파일에 위장 · 주소 바꾸기 · 캡차 풀이가 없다
    const BYPASS = /stealth|webdriver|user-?agent|proxy|residential|captcha.?solv|2captcha|anti-?captcha|fingerprint/i;
    for (const path of ["lib/talk/continue.ts", "lib/talk/report.ts", "lib/talk/blocked.ts", "lib/talk/tools.ts"]) assert.ok(!BYPASS.test(code(path)), `${path} 에 차단 우회 말`);
  });

  await rule("4) 휴대폰 안 브라우저 화면은 처음부터 숨김 — 손님 손이 필요한 요청에도 저절로 띄우지 않고 대화 안 카드 → 손님이 열 때만(2026-12-08 · scripts/device-no-app-jump.test.ts 4)", async () => {
    const card = code("components/agent-run-card.tsx");
    assert.match(card, /const \[deviceOpen, setDeviceOpen\] = useState\(false\);/, "처음에는 숨김(대화에는 상태 한 줄)");
    assert.match(card, /const deviceTurn = deviceRun && request\?\.screen \?/, "손님 손이 필요한 요청 = 화면을 만지는 요청(로그인 · 본인확인 · 화면 승인)");
    assert.ok(!/deviceAutoOpened/.test(card), "손님 차례가 와도 저절로 올리지 않는다");
    assert.match(card, /const deviceShown = deviceRun && !gone && deviceOpen && /);
  });

  await rule("5) 대처 규칙 일곱 — 범용 규칙 표에 자료로(work 바로 뒤), 안전 문장은 글자 그대로", async () => {
    const { TALK_RULES, TALK_PLAN_FIRST_RULES, GENERAL_HANDLING, talkSystemPrompt } = await import("../lib/talk/prompt");
    const ids = GENERAL_HANDLING.map((item) => item.id);
    assert.deepEqual(ids, ["facts-search", "site-search", "said-not-done", "many-results", "vague-ask", "login-limit", "next-step"]);
    const all = TALK_RULES.map((item) => item.id), at = all.indexOf("work");
    assert.deepEqual(all.slice(at + 1, at + 8), ids, "work 줄 바로 뒤에 일곱 줄");
    const text = (id: string) => GENERAL_HANDLING.find((item) => item.id === id)!.text;
    assert.match(text("facts-search"), /look it up first - a web search/); assert.match(text("facts-search"), /naming where it came from/);
    assert.match(text("site-search"), /that site's own search results/); assert.match(text("site-search"), /never stop to ask which page to open/);
    assert.match(text("said-not-done"), /at the end of your answer say in one short line that you did not do it/);
    assert.match(text("many-results"), /cheapest first/); assert.doesNotMatch(text("many-results"), /best few/); assert.match(text("many-results"), /how many there were in total/); assert.match(text("many-results"), /one question that narrows/);
    assert.match(text("vague-ask"), /everything you need in one message/);
    assert.match(text("login-limit"), /they log in themselves/); assert.match(text("login-limit"), /what you cannot do for them/);
    assert.match(text("next-step"), /one suggested next step - only one/);
    const system = talkSystemPrompt();
    for (const item of GENERAL_HANDLING) assert.ok(system.includes(item.text), `지침에 들어간다: ${item.id}`);
    const before = new Map(TALK_PLAN_FIRST_RULES.map((item) => [item.id, item.text]));
    for (const id of ["pasted", "identity", "private", "requests", "honest", "legal", "cards", "stop"]) assert.equal(TALK_RULES.find((item) => item.id === id)?.text, before.get(id), `${id} 글자 그대로`);
    // 대처 규칙은 묻지 않는 규칙(질문표 없음)과 부딪치지 않는다 — 금액 · 숫자 범위 보기를 내라고 하지 않는다
    for (const item of GENERAL_HANDLING) assert.ok(!/offer_choices|make_plan|save_facts|budget/i.test(item.text), `${item.id}: 보기 · 계획서 · 사업 저장 · 예산 말이 없다`);
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("talk-blocked-continue: 목표만으로 시작 · 막히면 기기 길 · 다른 길 먼저 · 숨긴 채 상태 한 줄 · 대처 규칙 통과");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
