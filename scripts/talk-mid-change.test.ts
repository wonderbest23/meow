import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";
import type { AgentDeps, AgentIdentity } from "../lib/agent/remote/service";

/*
 * 규칙 — 맡긴 일이 도는 중 손님이 조건을 바꾸면 앞 일을 조용히 거두고 바뀐 조건으로 하나만 다시 시작한다.
 *   근거: 참고 앱 행동 측정(2026-12-06, 저장소 밖 — 상황 5 · 규칙 12), 잰 값은 lib/measured/registry.json act/5-change/*(이 시험은 거기서 읽는다).
 *   고치기 전(main #711): 모델이 start_work 를 부르면 '이미 도는 중'으로 아무 말 없이 끝나 옛 조건의 답이 왔고,
 *   stop_work 를 부르면 '멈췄어요' 완료형만 나가고 새 일은 시작되지 않았다(멈춤이 차례를 끝낸다). 바로 멈추고 바로 시작하면 작업 서버가
 *   아직 자리를 비우는 중인 앞 일 번호를 돌려줘(409 owner_active) 새 카드가 거둔 일에 붙었다.
 *   실제 AI 0 · 작업 서버 0(가짜 AI 대본 · 가짜 작업 서버).
 *   1) 조건 바꿈 → 앞 일 멈춤 → 그 뒤 바뀐 조건으로 한 번 시작 · 새 일 카드 한 장 · 한 줄 알림 · '멈췄어요' 글 없음 · 거둔 일 카드의 'stopped' 소식이 새 카드보다 먼저
 *   2) 한 계정에 도는 일은 하나 — 멈추지 못했으면 시작하지 않는다 · 도는 일이 없으면 change_work 를 주지 않는다 · 다른 일이 돌고 있으면 시작하지 않는다
 *   3) 방금 거둔 일이 작업 서버 자리를 비우는 중(409 owner_active = 그 일) — 그 일에 붙지 않고 기다렸다 다시 부른다 · 하루 횟수는 한 번 · 끝내 비지 않으면 시작하지 않고 센 것을 돌려준다
 *   4) 거둔 일의 뒤늦은 결과 차례 — 같은 손님의 다른 일이 돌고 있으면 대화 API 가 AI 없이 끝낸다(supersededReport) · 화면은 'stopped' 소식을 받은 카드로 결과 차례를 세우지 않는다
 *   5) 같은 말(#709) · 멈춤은 그대로 — 같은 말은 AI 를 부르지 않고, 멈춤은 완료형 · 새 일 없음
 *   6) 판단은 모델 — 도는 일 상태 줄에 세 갈래가 다 있고, 조건 바꿈 코드는 손님 말을 낱말 목록으로 가르지 않는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const ASK = "지도에서 부산역 근처 스터디카페 찾아서 제일 가까운 곳 이름이랑 영업시간 알려 줘";
const CHANGE = "아니 부산역 말고 서면역으로 해 줘";
const NEW_GOAL = "지도에서 서면역 근처 스터디카페 찾아서 제일 가까운 곳 이름이랑 영업시간 알려 줘";
const LINE = "서면역 기준으로 바로 다시 알아볼게요.";
const HISTORY = [{ role: "user" as const, text: ASK }, { role: "assistant" as const, text: "(서버에서 하고 있는 일: 스터디카페 찾기 — 부산역 근처를 찾아볼게요.)" }];
type Call = { name: string; input: Record<string, unknown> };
const step = (calls: Call[]) => ({ ok: true as const, calls: calls.map((call, i) => ({ id: `call-${i}`, ...call })), content: calls.map((call, i) => ({ type: "tool_use", id: `call-${i}`, ...call })) });

/** 가짜 작업 서버 하나 — 멈춤 · 시작 · 도는 일을 차례대로 적는다 */
function fakeWork(over: { stop?: "ok" | "failed" | "not_running"; otherRunning?: boolean; withStop?: boolean } = {}) {
  const log: string[] = [], starts: Array<Record<string, unknown>> = [];
  let status = "running";
  const work = {
    start: async (spec: Record<string, unknown>) => { log.push("start"); starts.push(spec); return { ok: true as const, runId: "run-new" }; },
    pending: async () => null, answer: async () => true,
    active: async () => (over.otherRunning && status !== "running" ? { runId: "run-other", state: "running" as const } : { runId: "run-old", state: status === "running" ? "running" as const : "ended" as const }),
    ...(over.withStop === false ? {} : { stop: async () => {
      log.push("stop");
      if (over.stop === "failed") return { ok: false as const, why: "failed" as const };
      if (over.stop === "not_running") { status = "done"; return { ok: false as const, why: "not_running" as const }; }
      status = "stopped"; return { ok: true as const, runId: "run-old", closedRequest: false };
    } }),
  };
  return { work, log, starts };
}

async function main() {
  const { TALK_TOOLS, readyTools } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { changeWorkTool, supersededReport, WITHDRAWN_LINE, CHANGE_WORK_STATE } = await import("../lib/talk/change-work");
  const { STOPPED_LINE, stopLines, runningWorkState } = await import("../lib/talk/stop");
  const { quietRepeat } = await import("../lib/talk/work-active");
  const { startAgentRun } = await import("../lib/agent/remote/service");
  const startTool = () => TALK_TOOLS.find((tool) => tool.name === "start_work");
  // 대화 표에 든 change_work 는 이 함수로 만든 것이다(시작하는 길 = 같은 표의 start_work)
  const tools: TalkTool[] = TALK_TOOLS.map((tool) => (tool.name === "change_work" ? changeWorkTool(startTool) : tool));
  const turn = async (calls: Call[][], world = fakeWork(), message = CHANGE) => {
    const events: TalkEvent[] = [];
    let modelCalls = 0;
    const context = { ownerHash: "owner", planId: null, said: [ASK, message], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-06T01:00:00Z"), emit: (event: TalkEvent) => events.push(event), work: world.work } as unknown as TalkToolContext;
    const model = async () => { modelCalls += 1; return step(calls[modelCalls - 1] ?? []); };
    const result = await runTalkTurn({ message, history: HISTORY, state: runningWorkState(true) }, { model: model as never, system: "", tools, context, maxSteps: 4 });
    const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
    const order = events.flatMap((event) => (event.type === "stopped" ? [`stopped:${event.runId}`] : event.type === "card" && event.card.kind === "work" ? [`card:${event.card.runId ?? "-"}`] : []));
    return { ...world, events, text, order, modelCalls, result, cards: events.filter((event) => event.type === "card") };
  };
  const change = { name: "change_work", input: { goal: NEW_GOAL, plan: LINE, title: "스터디카페 찾기", emoji: "🔎" } };
  const once = mv("act/5-change/answers.afterChange") as number;
  const noStopNotice = mv("act/5-change/stopNotice") === "없음";

  await rule("1) 조건 바꿈 — 앞 일을 멈춘 뒤 바뀐 조건으로 한 번 시작 · 새 카드 한 장 · 한 줄 알림 · '멈췄어요' 없음 · 거둔 일 소식이 새 카드보다 먼저", async () => {
    assert.ok(TALK_TOOLS.some((tool) => tool.name === "change_work"), "대화 도구 표에 change_work 가 있다");
    const t = await turn([[change]]);
    assert.deepEqual(t.log, ["stop", "start"], "멈춘 뒤에 시작한다(한 계정에 도는 일은 하나)");
    assert.equal(t.starts.length, once, "바뀐 조건으로 한 번만 시작(답은 한 번)");
    assert.equal(t.starts[0].goal, NEW_GOAL, "바뀐 조건의 목표");
    assert.equal(t.starts[0].replacing, "run-old", "작업 서버가 거둔 일에 다시 붙이지 않게 그 번호를 함께 보낸다");
    assert.equal(t.cards.length, once, "새 일 카드 한 장");
    assert.deepEqual(t.order, ["stopped:run-old", "card:run-new"], "거둔 일 소식이 먼저 — 화면이 거둔 일의 결과 차례를 세우지 않는다");
    const withdrawn = t.events.find((event) => event.type === "stopped");
    assert.equal(withdrawn?.type === "stopped" ? withdrawn.line : "", WITHDRAWN_LINE, "거둔 일 카드의 줄(기록에만)");
    assert.equal(t.text.trim(), LINE, "보이는 것은 다시 한다는 한 줄뿐");
    if (noStopNotice) {
      assert.ok(!t.text.includes(STOPPED_LINE) && !stopLines({ ok: true, runId: "run-old", closedRequest: true }).some((line) => t.text.includes(line)), "'멈췄어요' 완료형이 나가지 않는다");
      assert.doesNotMatch(t.text, /멈췄|멈추고|취소했/, "멈춤 알림 없음");
    }
    assert.equal(t.result.reason, "asked", "그 차례는 거기서 끝난다");
    assert.equal(t.modelCalls, 1, "AI 를 한 번 더 부르지 않는다");
  });

  await rule("2) 한 계정에 도는 일은 하나 — 멈추지 못하면 시작 안 함 · 도는 일이 없으면 도구 없음 · 다른 일이 돌면 시작 안 함", async () => {
    const failed = await turn([[change], []], fakeWork({ stop: "failed" }));
    assert.deepEqual(failed.log, ["stop"], "멈추지 못했으면 시작하지 않는다");
    assert.equal(failed.cards.length, 0); assert.equal(failed.order.length, 0, "거둔 일 소식도 없다(앞 일은 그대로 돈다)");
    const ctx = (withStop: boolean) => ({ work: fakeWork({ withStop }).work, remoteAvailable: true } as unknown as TalkToolContext);
    assert.ok(!readyTools(tools, ctx(false)).some((tool) => tool.name === "change_work"), "도는 일이 없는 차례에는 change_work 를 주지 않는다");
    assert.ok(readyTools(tools, ctx(true)).some((tool) => tool.name === "change_work"), "도는 일이 있으면 준다");
    const other = await turn([[change]], fakeWork({ otherRunning: true }));
    assert.equal(other.starts.length, 0, "다른 일이 돌고 있으면 새 일을 시작하지 않는다");
    // 앞 일이 막 끝났어도(결과가 오는 중) 그 결과는 말하지 않고 바뀐 조건으로 한다
    const ended = await turn([[change]], fakeWork({ stop: "not_running" }));
    assert.deepEqual(ended.order, ["stopped:run-old", "card:run-new"], "끝난 앞 일의 결과 차례도 세우지 않고 새 일 한 번");
  });

  await rule("3) 방금 거둔 일이 자리를 비우는 중이면 그 일에 붙지 않고 기다렸다 다시 — 하루 횟수는 한 번 · 끝내 안 비면 시작 안 함", async () => {
    const OP: AgentIdentity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
    const world = (busyPosts: number) => {
      let posts = 0, counted = 0, refunded = 0, slept = 0;
      const fetcher = (async (url: unknown, init?: RequestInit) => {
        const path = String(url);
        if (path.endsWith("/runs") && init?.method === "POST") {
          posts += 1;
          const body = JSON.parse(String(init.body ?? "{}")) as Record<string, unknown>;
          assert.ok(!("replacing" in body), "작업 서버로 가는 요청에는 싣지 않는다");
          return posts <= busyPosts ? new Response(JSON.stringify({ reason: "owner_active", runId: "run-old" }), { status: 409, headers: { "content-type": "application/json" } }) : new Response(JSON.stringify({ runId: "run-fresh" }), { status: 200, headers: { "content-type": "application/json" } });
        }
        return new Response("{}", { status: 404 });
      }) as unknown as typeof fetch;
      const deps: AgentDeps = { env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: "k".repeat(40) }, fetch: fetcher, isOperator: (email) => email === "op@example.com", loadPlan: async () => null, countDailyStart: async () => { counted += 1; return true; }, refundDailyStart: async () => { refunded += 1; }, sleep: async () => { slept += 1; }, now: () => new Date("2026-12-06T03:00:00Z") };
      return { deps, stats: () => ({ posts, counted, refunded, slept }) };
    };
    const freed = world(1);
    const ok = await startAgentRun(OP, { goal: NEW_GOAL, replacing: "run-old" }, freed.deps);
    assert.equal("runId" in ok.body ? ok.body.runId : null, "run-fresh", "거둔 일(run-old)이 아니라 새 일 번호");
    assert.ok(freed.stats().posts > 1 && freed.stats().slept >= 1, "기다렸다 다시 불렀다");
    assert.equal(freed.stats().counted, 1, "하루 횟수는 한 번만 센다"); assert.equal(freed.stats().refunded, 0, "시작한 일은 돌려주지 않는다(지금 정책)");
    const stuck = world(1000);
    const no = await startAgentRun(OP, { goal: NEW_GOAL, replacing: "run-old" }, stuck.deps);
    assert.ok(!("runId" in no.body), "끝내 자리가 안 비면 거둔 일에 붙지 않는다");
    assert.equal(stuck.stats().refunded, 1, "시작하지 못한 시도는 센 것을 돌려준다");
    // 바꾸는 길이 아니면(replacing 없음) 예전대로 — 돌고 있는 그 일에 다시 붙는다
    const plain = world(1);
    const attach = await startAgentRun(OP, { goal: NEW_GOAL }, plain.deps);
    assert.equal("runId" in attach.body ? attach.body.runId : null, "run-old", "보통 시작의 409 owner_active 는 그대로 그 일에 붙는다");
    assert.equal(plain.stats().posts, 1);
  });

  await rule("4) 거둔 일의 뒤늦은 결과 차례 — 다른 일이 돌면 AI 없이 끝 · 대화 API 가 AI 를 부르기 전에 본다 · 화면은 거둔 카드의 결과 차례를 세우지 않는다", async () => {
    assert.equal(supersededReport("run-old", [{ id: "run-new" }]), true, "새 일이 돌고 있으면 앞 일 결과는 말하지 않는다");
    assert.equal(supersededReport("run-old", []), false); assert.equal(supersededReport("run-old", null), false, "묻지 못했으면 보통 결과 차례");
    assert.equal(supersededReport("run-new", [{ id: "run-new" }]), false, "그 일 자신이면 보통 결과 차례");
    const route = read("app/api/talk/route.ts");
    const post = route.slice(route.indexOf("export async function POST"), route.indexOf("export async function GET"));
    assert.ok(post.includes("supersededReport(") && post.indexOf("supersededReport(") < post.indexOf("readAgentRun("), "결과를 읽기 전에 본다");
    assert.match(post, /const quiet = superseded \|\|/, "거둔 일의 결과 차례는 조용한 차례(AI 를 부르지 않고 done 하나)");
    assert.ok(post.indexOf("if (quiet)") < post.indexOf("runTalkTurn("), "AI 를 부르기 전");
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /event\.type === "stopped"\) update\(/, "화면은 'stopped' 소식으로 그 카드에 결과를 바로 적는다(결과 차례를 세우지 않는 길)");
    assert.match(talk, /if \(!change\.outcome \|\| before\?\.kind !== "work" \|\| before\.outcome/, "결과가 이미 적힌 카드는 결과 차례를 다시 세우지 않는다");
    assert.match(talk, /if \(event\.type === "stopped"\) \{ const holder = [^\n]*pushServerTalk\(plan\.current, \{ messages: \[holder\] \}\)/, "거둔 카드의 결과 줄을 서버 기록에도 — 다시 연 화면 · 다른 기기도 결과 차례를 세우지 않는다");
  });

  await rule("5) 같은 말 · 멈춤은 그대로 — 같은 말은 AI 를 부르지 않고, 멈춤은 완료형 · 새 일 없음", async () => {
    assert.equal(await quietRepeat({ message: ASK, history: HISTORY, runId: "run-old" }, { status: async () => "running" }), true, "같은 말은 조용한 차례(#709)");
    assert.equal(await quietRepeat({ message: CHANGE, history: HISTORY, runId: "run-old" }, { status: async () => "running" }), false, "조건 바꾸는 말은 AI 가 가른다");
    const stop = await turn([[{ name: "stop_work", input: {} }]], fakeWork(), "그만해 줘");
    assert.deepEqual(stop.log, ["stop"], "멈추기만 한다"); assert.equal(stop.starts.length, 0);
    assert.ok(stop.text.includes(stopLines({ ok: true, runId: "run-old", closedRequest: false })[0]), "멈춤은 완료형");
  });

  await rule("6) 판단은 모델 — 상태 줄에 세 갈래가 다 있고, 조건 바꿈 코드는 손님 말을 낱말로 가르지 않는다", () => {
    const route = read("app/api/talk/route.ts");
    assert.match(route, /\$\{running \? `\\n\$\{runningWorkState\(true, workPlace\(waiting\)\)\}` : ""\}\$\{running \? ` \$\{CHANGE_WORK_STATE\}` : ""\}/, "도는 일 상태 줄 = 같은 말 · 멈춤(runningWorkState) + 조건 바꿈");
    assert.match(runningWorkState(true), /stop_work/); assert.match(runningWorkState(true), /repeats/);
    assert.match(CHANGE_WORK_STATE, /change_work/);
    const src = read("lib/talk/change-work.ts").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(src, /context\.said|turn\?\.message|\.test\(|\.match\(/, "손님 말을 낱말 목록 · 정규식으로 가르지 않는다");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\ntalk-mid-change: all rules passed");
}
void main();
