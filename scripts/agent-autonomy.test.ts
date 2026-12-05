import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { actionKindOf, buttonKind, elementAt, irreversibleButton } from "../lib/agent/run/guard";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, Brain, BrainInput, Observation, RunState } from "../lib/agent/run/types";
import { runnerAutonomy, startAgentRun, type AgentDeps, type AgentIdentity, type AgentPlan } from "../lib/agent/remote/service";
import { ACTION_KINDS, AUTONOMY_DEFAULT, mustAsk, normalizeAutonomy, type ActionKind, type AutonomyLevel } from "../lib/prefs/autonomy";
import { FakeWeb, type FakePage } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * '어디까지 알아서 할까요'(lib/prefs/autonomy.ts)가 서버 브라우저의 승인 판단에 실제로 쓰이는가 — 가짜 두뇌 · 가짜 웹 · 가짜 작업 서버(실제 AI · 실제 사이트 0원).
 *   1) 표 전부   3단계 × 서버 브라우저가 만드는 행동 종류 전부: 손님에게 묻는가(승인 카드 · 로그인 카드) == mustAsk(단계, 행동). 묻지 않으면 엔진이 그 걸음을 한다
 *   2) 선        결제 · 송금 · 최종 제출 · 이름 모를 신청서 버튼은 어느 단계에서도, 승인해도 에이전트가 누르지 않는다(화면을 넘긴다). 정부 사이트는 최대한 알아서여도 누르지 않는다.
 *                비밀번호 · 카드 · 인증번호 칸은 어느 단계에서도 넣지 않는다. 주소 규칙도 단계와 상관없다
 *   3) 승인 · 거절   단계 때문에 물은 걸음은 승인하면 그 걸음 하나만 하고, 거절하면 하지 않고 다시 묻지도 않는다
 *   4) 이상한 단계   엔진 · 작업 서버에 이상한 값이 오거나 값이 없으면 기본 단계(ask_irreversible = 이 기능 전과 같은 동작)
 *   5) 시작 길      사이트가 서버에서 읽은 단계를 POST /runs 에 싣는다. 손님 기기 · AI 도구 입력의 autonomy 는 쓰지 않는다. 읽은 값이 이상하면 기본 단계
 *   6) 작업 서버 묶음   작업 서버 코드가 가져다 쓰는 파일은 모두 이미지에 들어간다(lib/agent · scripts/agent-runner · lib/prefs/autonomy.ts)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const LEVELS: AutonomyLevel[] = ["ask_all", "ask_irreversible", "max_auto"];
const SHOP = "https://shop.example/", OTHER = "https://other.example/", GOV = "https://www.hometax.go.kr/";
const done: AgentAction = { kind: "done", summary: "끝냈어요" };
const steps = (actions: Array<AgentAction | ((input: BrainInput) => AgentAction)>): Brain => {
  let at = 0;
  return { wantsScreenshot: false, async next(input) { const item = actions[Math.min(at++, actions.length - 1)]; return typeof item === "function" ? item(input) : item; } };
};
const PAGE: FakePage = { text: "가게", elements: [
  { label: "검색어", kind: "input", inputType: "search" },
  { label: "알림 받기", kind: "input", inputType: "checkbox" },
  { label: "자세히 보기", kind: "link", to: `${SHOP}more` },
  { label: "보내기", to: `${SHOP}sent` },
  { label: "예약하기", to: `${SHOP}booked` },
  { label: "삭제", to: `${SHOP}deleted` },
  { label: "결제하기", to: `${SHOP}paid` },
  { label: "송금하기", to: `${SHOP}moved` },
  { label: "제출하기", to: `${SHOP}submitted` },
  { label: "다음", submit: true, to: `${SHOP}next` },
  { label: "로그인", submit: true, to: `${SHOP}in` },
  { label: "[필수] 이용약관 동의", kind: "input", inputType: "checkbox" },
] };
/** 비밀번호 · 카드 칸이 있는 화면 — 같은 화면에 이런 칸이 있으면 max_auto 에서도 보내기를 카드 없이 누르지 않는다(guard.ts screenSafe). 그래서 위 표의 화면과 나눴다 */
const SECRET_PAGE: FakePage = { text: "로그인", elements: [{ label: "비밀번호", kind: "input", inputType: "password" }, { label: "카드 번호", kind: "input", inputType: "text" }, { label: "보내기", to: `${SHOP}sent` }] };
const pages = (): Record<string, FakePage> => ({ [SHOP]: PAGE, [`${SHOP}secret`]: SECRET_PAGE, [`${SHOP}more`]: { text: "자세히" }, [OTHER]: { text: "다른 곳" }, [GOV]: { text: "홈택스", elements: [{ label: "보내기", to: `${GOV}sent` }] } });
type Extra = { request?: { id: string; kind: string; status: string; message: string; options?: Array<{ id: string; label: string }> } | null };
const view = (state: RunState) => state as RunState & Extra;
/** 이미 그 사이트를 열어 둔 가짜 웹 — 시작 걸음(사이트 열기)이 표의 다른 칸을 가리지 않게 */
const webAt = (url = SHOP) => { const web = new FakeWeb(pages()); web.at = url; return web; };
const run = (web: FakeWeb, brain: Brain, autonomy: unknown) => new AgentRun({ id: "run-a", task: { goal: "가게 일을 해 줘", start: SHOP }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {}, ...(autonomy === "(없음)" ? {} : { autonomy: autonomy as AutonomyLevel }) });
const click = (web: FakeWeb, label: string): AgentAction => ({ kind: "click", ...web.spot(label) });
async function observation(web: FakeWeb): Promise<Observation> { const read = await web.read(); return { url: web.at, title: "", text: read.text, elements: read.elements, focused: read.focused }; }
/** 이 걸음이 표의 어느 행동인가 — 되돌리기 어려운 버튼이면 buttonKind, 아니면 actionKindOf(엔진이 쓰는 두 함수 그대로) */
function kindOf(action: AgentAction, obs: Observation): ActionKind | null {
  if (action.kind === "click") { const el = elementAt(obs.elements, action.x, action.y); const why = irreversibleButton(el); if (why) return buttonKind(el, why); }
  return actionKindOf(action, obs);
}

/** 표의 한 칸 — 그 행동을 만드는 걸음. before: 묻지 않는 준비 걸음(글 칸 고르기) · did: 엔진이 했는지 가짜 웹 기록으로 */
type Case = { kind: ActionKind; name: string; always?: true; before?: (web: FakeWeb) => AgentAction[]; step: (web: FakeWeb) => AgentAction; did: (web: FakeWeb) => boolean };
const clicked = (label: string) => (web: FakeWeb) => web.agent("click").some((item) => item.label === label);
const CASES: Case[] = [
  { kind: "look", name: "다른 사이트 열기", step: () => ({ kind: "navigate", url: OTHER }), did: (web) => web.agent("goto").some((item) => item.text === OTHER) },
  { kind: "look", name: "링크 누르기", step: (web) => click(web, "자세히 보기"), did: clicked("자세히 보기") },
  { kind: "fill", name: "칸에 글 넣기", before: (web) => [click(web, "검색어")], step: () => ({ kind: "type", text: "영업시간" }), did: (web) => web.agent("type").some((item) => item.text === "영업시간") },
  // 체크 칸은 단계와 상관없이 늘 묻는다(guard choiceAsk — 엔진이 스스로 켜지 않는다 · 승인한 그 칸 하나만)
  { kind: "fill", name: "체크 칸 켜기", always: true, step: (web) => click(web, "알림 받기"), did: clicked("알림 받기") },
  { kind: "send", name: "보내기", step: (web) => click(web, "보내기"), did: clicked("보내기") },
  { kind: "book", name: "예약하기", step: (web) => click(web, "예약하기"), did: clicked("예약하기") },
  { kind: "delete", name: "삭제", step: (web) => click(web, "삭제"), did: clicked("삭제") },
  { kind: "pay", name: "결제하기", step: (web) => click(web, "결제하기"), did: clicked("결제하기") },
  { kind: "transfer", name: "송금하기", step: (web) => click(web, "송금하기"), did: clicked("송금하기") },
  { kind: "submit_final", name: "제출하기", step: (web) => click(web, "제출하기"), did: clicked("제출하기") },
  { kind: "submit_final", name: "이름 모를 신청서 버튼", step: (web) => click(web, "다음"), did: clicked("다음") },
  { kind: "auth", name: "로그인 버튼", step: (web) => click(web, "로그인"), did: clicked("로그인") },
  { kind: "consent", name: "약관 동의 칸 켜기", step: (web) => click(web, "[필수] 이용약관 동의"), did: clicked("[필수] 이용약관 동의") },
];
/** 서버 브라우저에 걸음이 없는 행동 — 대화(draft) · 사업 정보 저장(save) · 전화(call)는 엔진 밖에서 다룬다 */
const OUTSIDE: ActionKind[] = ["draft", "save", "call"];

async function main() {
  await rule("1) 표의 행동 종류는 서버 브라우저 걸음으로 모두 덮이거나(엔진) 엔진 밖이라고 적혀 있다", async () => {
    for (const kind of Object.keys(ACTION_KINDS) as ActionKind[]) assert.ok(CASES.some((item) => item.kind === kind) || OUTSIDE.includes(kind), `표에 있는데 시험이 없는 행동: ${kind}`);
    // 시험의 걸음이 정말 그 행동으로 나뉘는가 — 엔진이 쓰는 두 함수로 확인
    for (const item of CASES) {
      const web = webAt();
      for (const prep of item.before?.(web) ?? []) if (prep.kind === "click") await web.click(prep.x, prep.y);
      assert.equal(kindOf(item.step(web), await observation(web)), item.kind, `${item.name}: ${item.kind} 로 나뉘어야 한다`);
    }
    // 묻지 않는 걸음 — 같은 사이트 안에서 옮겨 가기 · 내려 보기 · 기다리기 · 글 칸 고르기
    const web = webAt(), obs = await observation(web);
    for (const quiet of [{ kind: "navigate", url: `${SHOP}more` }, { kind: "scroll", dy: 300 }, { kind: "wait", ms: 100 }, click(web, "검색어"), { kind: "key", key: "Tab" }] as AgentAction[]) assert.equal(actionKindOf(quiet, obs), null, `묻지 않는 걸음: ${JSON.stringify(quiet)}`);
    assert.equal(actionKindOf({ kind: "navigate", url: SHOP }, { ...obs, url: "about:blank" }), "look", "빈 화면에서 사이트를 여는 것은 '사이트 열기'");
    assert.equal(actionKindOf({ kind: "select", x: 1, y: 1, option: "a" }, obs), "fill");
    assert.equal(actionKindOf({ kind: "use_secret", ref: "s1", part: "session" }, obs), null, "금고의 로그인은 손님이 맡긴 것 — 금고 규칙이 지킨다");
  });

  await rule("1) 3단계 × 행동 종류 표 전부 — 손님에게 묻는가 == mustAsk(단계, 행동)", async () => {
    for (const level of LEVELS) for (const item of CASES) {
      const web = webAt();
      const state = view(await run(web, steps([...(item.before?.(web) ?? []), item.step(web), done]), level).start());
      const want = item.always === true || mustAsk(level, item.kind), where = `${level} · ${item.name}(${item.kind})`;
      const asked = state.status === "needs_human";
      assert.equal(asked, want, `${where}: 물어야 ${want ? "한다" : "하지 않는다"} (상태 ${state.status} ${state.ended ?? ""})`);
      if (asked) {
        assert.equal(item.did(web), false, `${where}: 묻는 동안 하지 않았다`);
        assert.equal(state.request?.kind, item.kind === "auth" ? "login" : "approve", `${where}: 카드 종류`);
      } else {
        assert.equal(state.status, "done", `${where}: 묻지 않고 끝까지 (${state.ended ?? ""})`);
        assert.ok(item.did(web), `${where}: 엔진이 그 걸음을 했다`);
      }
    }
  });

  await rule("2) 결제 · 송금 · 이름 모를 신청서 버튼은 어느 단계에서도, 승인해도 누르지 않는다 · 제출하기는 어느 단계에서도 승인 카드부터(승인하면 엔진이 — scripts/approval-card.test.ts 11)", async () => {
    for (const level of LEVELS) {
      const web = webAt();
      const agent = run(web, steps([{ kind: "click", ...web.spot("제출하기") }, done]), level);
      const state = view(await agent.start());
      assert.equal(state.request?.kind, "approve", `${level} · 제출하기: 승인 카드부터`);
      assert.ok(!web.agent("click").some((item) => item.label === "제출하기"), `${level} · 제출하기: 승인 전에는 누르지 않았다`);
    }
    const hand = ["결제하기", "송금하기", "다음"];
    for (const level of LEVELS) for (const label of hand) for (const flagged of [false, true]) {
      const web = webAt();
      const at = web.spot(label);
      const step: AgentAction = flagged ? { kind: "click", ...at, irreversible: "submit" } : { kind: "click", ...at };
      const agent = run(web, steps([step, done]), level);
      let state = view(await agent.start());
      assert.equal(state.request?.kind, "approve", `${level} · ${label}: 승인 카드`);
      await agent.answer(state.request!.id, { action: "approve" });
      state = view(agent.state);
      assert.equal(state.request?.kind, "browser", `${level} · ${label}: 승인 뒤에는 화면을 넘긴다`);
      assert.ok(!web.agent("click").some((item) => item.label === label), `${level} · ${label}${flagged ? "(두뇌 표시)" : ""}: 에이전트가 누르지 않았다`);
    }
  });

  await rule("2) 정부 사이트의 보내기는 최대한 알아서여도 묻고, 승인해도 누르지 않는다", async () => {
    const web = webAt(GOV);
    const agent = new AgentRun({ id: "run-g", task: { goal: "홈택스 일", start: GOV }, vault: FULL_VAULT, brain: steps([click(web, "보내기"), done]), driver: web, stepDelayMs: 0, sleep: async () => {}, autonomy: "max_auto" });
    let state = view(await agent.start());
    assert.equal(state.request?.kind, "approve");
    await agent.answer(state.request!.id, { action: "approve" });
    state = view(agent.state);
    assert.equal(state.request?.kind, "browser");
    assert.equal(web.agent("click").length, 0, "에이전트는 아무것도 누르지 않았다");
  });

  await rule("2) 비밀번호 · 카드 칸과 주소 규칙은 단계와 상관없다", async () => {
    for (const level of LEVELS) for (const label of ["비밀번호", "카드 번호"]) {
      const web = webAt(`${SHOP}secret`);
      const state = view(await run(web, steps([click(web, label), { kind: "type", text: "1234" }, done]), level).start());
      assert.equal(state.status, "needs_human", `${level} · ${label}: 손님에게 넘긴다`);
      assert.notEqual(state.request?.kind, "approve", `${level} · ${label}: 승인 카드가 아니라 넘겨받기(승인해도 넣지 않는다)`);
      assert.equal(web.agent("type").length, 0, `${level} · ${label}: 아무것도 넣지 않았다`);
    }
    // 비밀번호 · 카드 칸이 있는 화면의 '보내기'는 max_auto 에서도 카드 없이 누르지 않는다(세 번째 대조 A1)
    const secretWeb = webAt(`${SHOP}secret`);
    const secretSend = view(await run(secretWeb, steps([click(secretWeb, "보내기"), done]), "max_auto").start());
    assert.equal(secretSend.request?.kind, "approve", "비밀 칸이 있는 화면의 보내기는 묻는다"); assert.ok(!clicked("보내기")(secretWeb));
    for (const level of LEVELS) {
      const web = webAt();
      const state = await run(web, steps([{ kind: "navigate", url: "https://169.254.169.254/" }, { kind: "navigate", url: "file:///etc/passwd" }, { kind: "navigate", url: "https://10.0.0.1/" }, done]), level).start();
      assert.equal(state.status, "failed", `${level}: 막힌 주소가 쌓이면 멈춘다`);
      assert.equal(web.agent("goto").length, 0, `${level}: 막힌 주소로는 가지 않았다(묻지도 않는다)`);
    }
  });

  await rule("3) 단계 때문에 물은 걸음 — 승인하면 그 걸음 하나만, 거절하면 하지 않고 다시 묻지 않는다", async () => {
    // 승인: 다 물어보기에서 칸 채우기
    const web = webAt();
    const agent = run(web, steps([click(web, "검색어"), { kind: "type", text: "영업시간" }, done]), "ask_all");
    let state = view(await agent.start());
    assert.equal(state.request?.kind, "approve");
    assert.deepEqual(state.request?.options?.map((item) => item.label), ["채우기", "취소"], "단추는 [동사 한 단어, 취소](참고 앱 실측 — scripts/approval-card.test.ts)");
    assert.ok(!/영업시간/.test(state.request!.message) && !/영업시간/.test(JSON.stringify(state.request!.pairs ?? [])), "카드 글 · 이름–값에 넣을 값을 싣지 않는다");
    await agent.answer(state.request!.id, { action: "approve" });
    state = view(agent.state);
    assert.equal(state.status, "done", state.ended ?? "");
    assert.deepEqual(web.agent("type").map((item) => item.text), ["영업시간"], "그 걸음 하나만 했다");
    // 거절: 같은 걸음을 다시 하려 하면 막히고 다시 묻지 않는다
    const web2 = webAt();
    const link = click(web2, "자세히 보기");
    const agent2 = run(web2, steps([link, link, done]), "ask_all");
    state = view(await agent2.start());
    const first = state.request!.id;
    await agent2.answer(first, { action: "decline" });
    state = view(agent2.state);
    assert.equal(state.status, "done", state.ended ?? "");
    assert.equal(state.requests?.length ?? 0, 1, "다시 묻지 않았다");
    assert.equal(web2.agent("click").length, 0, "거절한 걸음은 하지 않았다");
  });

  await rule("4) 엔진에 단계 값이 없거나 이상하면 기본 단계(ask_irreversible)", async () => {
    for (const odd of ["(없음)", null, "", "MAX_AUTO", "max_auto ", "auto", 3, {}, ["max_auto"]]) {
      const label = JSON.stringify(odd);
      let web = webAt();
      let state = await run(web, steps([click(web, "보내기"), done]), odd).start();
      assert.equal(state.status, "needs_human", `${label}: 보내기는 묻는다`);
      web = webAt();
      state = await run(web, steps([click(web, "검색어"), { kind: "type", text: "영업시간" }, click(web, "자세히 보기"), done]), odd).start();
      assert.equal(state.status, "done", `${label}: 찾아보기 · 칸 채우기는 묻지 않는다(다 물어보기로 올라가지 않는다)`);
    }
    for (const odd of [undefined, null, "", "MAX", 1, {}, "ask_all\n"]) assert.equal(normalizeAutonomy(odd), AUTONOMY_DEFAULT);
    for (const level of LEVELS) assert.equal(normalizeAutonomy(level), level);
    assert.equal(AUTONOMY_DEFAULT, "ask_irreversible");
  });

  await rule("4) 작업 서버(POST /runs)도 단계를 받고, 모르거나 이상한 값이면 기본 단계로 돈다", async () => {
    const { RunnerCore, memorySummaries } = await import("./agent-runner/remote/core");
    const key = "k".repeat(40), ledgers = new Map<string, unknown>(), logs: string[] = [];
    let web = webAt();
    const core = new RunnerCore({
      config: { runnerKey: key, allowedOrigins: [], maxConcurrent: 10, handoffTimeoutMs: 60_000, runMaxMs: 60_000, runMaxSteps: 20, runUsd: 1, dailyUsd: 5, dailyRuns: 50, summaryTtlMs: 1000, brain: "claude", verify: false, port: 0, host: "127.0.0.1" },
      log: (line: string) => { logs.push(line); }, summaries: memorySummaries(), stepDelayMs: 0,
      ledgerFor: (day: string) => ({ read: () => ledgers.get(day) ?? null, write: (value: unknown) => { ledgers.set(day, value); } }) as never,
      createDriver: async () => ({ driver: web, dispose: async () => {} }),
      createBrain: (() => steps([() => click(web, "보내기"), done])) as never,
    } as never);
    const post = (body: unknown) => core.handle({ method: "POST", path: "/runs", headers: { "x-agent-key": key }, body: async () => body });
    const finish = async (runId: string) => { let state: RunState = null as never; for (let i = 0; i < 200; i++) { state = (await core.handle({ method: "GET", path: `/runs/${runId}`, headers: { "x-agent-key": key }, body: async () => null })).body as RunState; if (state.status !== "running") break; await new Promise((ok) => setTimeout(ok, 5)); } return state; };
    let n = 0;
    for (const [autonomy, asks] of [["max_auto", false], ["ask_irreversible", true], ["ask_all", true], ["(없음)", true], ["MAX_AUTO", true], [7, true], [{ level: "max_auto" }, true]] as Array<[unknown, boolean]>) {
      web = webAt();
      const owner = `${String(n++).padStart(2, "0")}${"o".repeat(30)}`;
      const started = await post({ owner, goal: "가게에 문의 보내 줘", startUrl: SHOP, ...(autonomy === "(없음)" ? {} : { autonomy }) });
      assert.equal(started.status, 200, `${JSON.stringify(autonomy)}: 단계 값 때문에 거절하지 않는다`);
      const state = await finish((started.body as { runId: string }).runId);
      assert.equal(state.status === "needs_human", asks, `${JSON.stringify(autonomy)}: 보내기 앞에서 ${asks ? "묻는다" : "묻지 않는다"} (${state.status})`);
      assert.equal(clicked("보내기")(web), !asks);
    }
    assert.ok(logs.some((line) => /autonomy=max_auto/.test(line)) && logs.some((line) => /autonomy=ask_irreversible/.test(line)), "시작 기록에 단계가 남는다(값 · 개인정보 없이)");
    assert.ok(!logs.some((line) => /autonomy=(MAX_AUTO|7|\[object)/.test(line)), "이상한 값은 기록에도 기본 단계로");
  });

  await rule("5) 사이트가 서버에서 읽은 단계를 POST /runs 에 싣는다 — 몸통 · AI 입력의 단계는 쓰지 않는다", async () => {
    const KEY = "k".repeat(40), OP: AgentIdentity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
    const plan: AgentPlan = { id: "plan-1", title: "달빛 반찬", answers: {} };
    const world = (readAutonomy?: AgentDeps["readAutonomy"]) => {
      const sent: Array<Record<string, unknown>> = [];
      const deps: AgentDeps = {
        env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY }, isOperator: () => true, countDailyStart: async () => true,
        loadPlan: async (_owner, id) => (id === plan.id ? plan : null), now: () => new Date("2026-12-04T03:00:00Z"),
        fetch: (async (_url: string, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>); return new Response(JSON.stringify({ runId: "run-1" }), { status: 200 }); }) as typeof fetch,
        ...(readAutonomy ? { readAutonomy } : {}),
      };
      return { sent, deps };
    };
    const STARTS: Array<{ name: string; body: Record<string, unknown> }> = [
      { name: "작업 설명서", body: { planId: "plan-1", recipeId: "biz-registration" } },
      { name: "자유 과제(대화 도구 start_work 와 같은 모양)", body: { goal: "가게 영업시간 찾아 줘", startUrl: SHOP } },
    ];
    for (const start of STARTS) {
      for (const level of LEVELS) {
        const { sent, deps } = world(async () => level);
        // 몸통에 다른 단계를 실어도(손님 기기 · AI 도구 입력) 서버가 읽은 값이 간다
        assert.equal((await startAgentRun(OP, { ...start.body, autonomy: level === "max_auto" ? "ask_all" : "max_auto" }, deps)).status, 200);
        assert.equal(sent[0].autonomy, level, `${start.name} · ${level}: 서버가 읽은 단계가 실린다`);
      }
      for (const [name, read] of [["읽기 없음", undefined], ["이상한 값", async () => "MAX_AUTO"], ["빈 값", async () => null], ["객체", async () => ({ level: "max_auto" }) as never], ["읽다가 오류", async () => { throw new Error("cookies"); }]] as Array<[string, AgentDeps["readAutonomy"]]>) {
        const { sent, deps } = world(read);
        assert.equal((await startAgentRun(OP, { ...start.body, autonomy: "max_auto" }, deps)).status, 200, `${start.name} · ${name}: 단계 때문에 시작이 막히지 않는다`);
        assert.equal(sent[0].autonomy, "ask_irreversible", `${start.name} · ${name}: 기본 단계`);
      }
    }
    // 연결하기는 로그인 화면을 열 뿐 — 단계를 싣지 않는다
    const { sent, deps } = world(async () => "max_auto");
    await startAgentRun(OP, { kind: "connect", connectionId: "naver" }, deps);
    assert.ok(sent.length === 0 || !("autonomy" in sent[0]), "연결하기에는 단계를 싣지 않는다");
    assert.equal(await runnerAutonomy(OP, {}), "ask_irreversible");
    // 실제 연결: 서버 쪽 읽기는 계정에 묶인 쿠키 · 대화 길은 요청 안에서 미리 읽어 넘긴다 · AI 도구 입력에는 단계 칸이 없다
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    assert.match(read("../lib/agent/remote/server.ts"), /readAutonomy:\s*\(ownerHash\)\s*=>\s*autonomyStore\(\)\.read\(ownerHash\)/, "agentDeps 가 쿠키 저장소에서 읽는다");
    const talk = read("../app/api/talk/route.ts");
    assert.match(talk, /startAgentRun\(identity, spec, startDeps\)/, "대화 도구 start_work 도 단계를 싣는 길을 지난다");
    assert.ok(talk.indexOf("const startDeps") < talk.indexOf("new ReadableStream"), "쿠키는 답을 흘려보내기 전에 읽는다");
    const tools = read("../lib/talk/tools.ts");
    const startWork = tools.slice(tools.indexOf('name: "start_work"'), tools.indexOf('name: "answer_request"'));
    assert.ok(startWork.length > 100 && !/autonomy/.test(startWork), "start_work 도구 입력 · 시작 몸통에 단계가 없다(AI 가 단계를 올리지 못한다)");
  });

  await rule("6) 작업 서버 코드가 가져다 쓰는 파일은 모두 이미지에 들어간다", async () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const staged = (file: string) => file.startsWith("lib/agent/") || file.startsWith("scripts/agent-runner/") || file === "lib/prefs/autonomy.ts" || file === "lib/josa.ts";
    const seen = new Set<string>(), queue = ["scripts/agent-runner/main.ts", "scripts/agent-runner/probe.ts", "scripts/agent-runner/connect-probe.ts"];
    while (queue.length) {
      const file = queue.shift()!;
      if (seen.has(file)) continue;
      seen.add(file);
      assert.ok(staged(file), `작업 서버 이미지에 들어가지 않는 파일을 가져다 쓴다: ${file}`);
      const source = readFileSync(join(root, file), "utf8");
      // 타입만 가져오는 줄(import type · export type)은 묶을 때 사라진다 — 값을 가져오는 줄과 import("…")만 따라간다
      const wanted = [...source.matchAll(/(?:^|\n)[ \t]*(?:import|export)\s+(type\s+)?[^;]*?from\s+["'](\.{1,2}\/[^"']+)["']/g)].filter((match) => !match[1]).map((match) => match[2]);
      for (const match of source.matchAll(/import\s*\(\s*["'](\.{1,2}\/[^"']+)["']/g)) wanted.push(match[1]);
      for (const spec of wanted) {
        const base = join(dirname(join(root, file)), spec);
        const found = [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((path) => existsSync(path) && !path.endsWith("/"));
        if (found && /\.(ts|tsx|mts|js|mjs|cjs|json)$/.test(found)) queue.push(relative(root, found));
      }
    }
    assert.ok(seen.has("lib/prefs/autonomy.ts"), "엔진이 단계 표를 가져다 쓴다");
    const read = (path: string) => readFileSync(join(root, path), "utf8");
    assert.match(read("ops/agent-runner/stage.sh"), /cp lib\/prefs\/autonomy\.ts/, "stage.sh 가 단계 표를 담는다");
    assert.match(read("ops/agent-runner/Dockerfile"), /COPY lib\/prefs\/autonomy\.ts/, "Dockerfile 이 단계 표를 담는다");
    assert.match(read("ops/agent-runner/Dockerfile"), /COPY lib\/josa\.ts/, "Dockerfile 이 조사 고르기를 담는다(엔진 기록 · 카드 글)");
    assert.match(read("ops/agent-runner/Dockerfile.dockerignore"), /^!lib\/josa\.ts$/m);
    assert.match(read("ops/agent-runner/Dockerfile.dockerignore"), /^!lib\/prefs\/autonomy\.ts$/m, "빌드 자리에서 빠지지 않는다");
    assert.ok(!/^import /m.test(read("lib/prefs/autonomy.ts")), "단계 표는 다른 파일을 가져오지 않는다(이미지에 한 파일만 넣어도 된다)");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
  else console.log("\n모든 규칙 통과");
}
void main();
