import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";
import { RUN_WATCH, readRunOnce, watchRun, workOutcome, type RunRead, type WatchedRun } from "../lib/agent/remote/run-watch";

/*
 * 규칙 — 끝난 일의 결과는 알림 없이도 정해진 시간 안에 대화에 온다(2026-12-06 운영: 일은 64초 만에 끝났는데 결과가 대화에 오지 않았고, 진행도 보이지 않았다).
 *   실시간 통로(웹소켓) · 작업 서버의 알림(event)에 기대지 않는 두 번째 길 = 일 지킴이(lib/agent/remote/run-watch.ts). 실제 AI 0 · 작업 서버 0 · 가짜 시계.
 *   1) 끝난 일은 간격 한 번 + 조회 한 번 안에 알려진다 — 한 번만
 *   2) 잠깐의 실패(끊김 · 5xx · 403 · 429)로는 포기하지 않는다 · 없는 작업(404)이 이어질 때만 그만둔다
 *   3) 화면이 가려져 있으면 묻지 않고, 다시 보이면 곧바로 묻는다
 *   4) 도는 동안에는 상태 한 줄을 올리고, 사람 차례 · 끝에는 내린다
 *   5) 대화 화면은 끝나지 않은 일 카드 모두에 지킴이를 붙인다(마지막 카드만이 아니다) · 결과는 한 작업에 한 번
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

/** 가짜 시계 · 가짜 문서 · 대본대로 답하는 조회 */
function world(script: RunRead[]) {
  let now = 0, asked = 0;
  const timers: Array<{ at: number; fn: () => void; off: boolean }> = [];
  const listeners = new Set<() => void>();
  const doc = { visibilityState: "visible", addEventListener: (_: "visibilitychange", fn: () => void) => { listeners.add(fn); }, removeEventListener: (_: "visibilitychange", fn: () => void) => { listeners.delete(fn); } };
  const lines: Array<string | null> = [], ended: WatchedRun[] = [], states: WatchedRun[] = [];
  let gone = 0;
  const watch = watchRun({
    read: async () => { const answer = script[Math.min(asked, script.length - 1)]; asked += 1; return answer; },
    clock: { after: (fn, ms) => { const timer = { at: now + ms, fn, off: false }; timers.push(timer); return () => { timer.off = true; }; } },
    doc, onLine: (text) => lines.push(text), onState: (run) => states.push(run), onEnd: (run) => ended.push(run), onGone: () => { gone += 1; },
  });
  /** 시간을 ms 만큼 보낸다 — 그 사이 울릴 시계를 차례로 울린다 */
  const pass = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      const next = timers.filter((timer) => !timer.off && timer.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      next.off = true; now = next.at; next.fn(); await tick(); await tick();
    }
    now = until;
  };
  const show = async (state: "visible" | "hidden") => { doc.visibilityState = state; for (const fn of [...listeners]) fn(); await tick(); await tick(); };
  return { watch, pass, show, lines, ended, states, get asked() { return asked; }, get gone() { return gone; }, get listeners() { return listeners.size; } };
}
const running = (label = "웹 둘러보는 중"): RunRead => ({ kind: "state", run: { status: "running", result: null, ended: null, activity: { label } } });
const done: RunRead = { kind: "state", run: { status: "done", result: { summary: "가격을 확인했어요.", label: "가격", value: "12,600원" }, ended: null } };

async function main() {
  await rule("1) 끝난 일은 간격 한 번 + 조회 한 번 안에 알려진다 — 한 번만", async () => {
    const w = world([running(), running(), done]);
    await w.pass(RUN_WATCH.everyMs * 2);
    assert.equal(w.ended.length, 0, "도는 동안에는 끝을 알리지 않는다");
    await w.pass(RUN_WATCH.everyMs);
    assert.equal(w.ended.length, 1, "끝난 뒤 다음 조회에 알려진다(알림 · 실시간 통로 없이)");
    assert.equal(w.ended[0].result?.value, "12,600원");
    const asked = w.asked;
    await w.pass(RUN_WATCH.everyMs * 5);
    assert.equal(w.ended.length, 1, "한 번만"); assert.equal(w.asked, asked, "끝난 뒤에는 더 묻지 않는다"); assert.equal(w.listeners, 0, "듣개도 뗀다");
    assert.ok(RUN_WATCH.everyMs <= 5_000, "묻는 간격은 5초를 넘지 않는다(끝난 뒤 손님이 기다리는 시간)");
  });

  await rule("2) 잠깐의 실패로는 포기하지 않는다 · 없는 작업(404)이 이어질 때만 그만둔다", async () => {
    const flaky = world([{ kind: "retry" }, { kind: "retry" }, { kind: "gone" }, { kind: "retry" }, running(), { kind: "gone" }, { kind: "gone" }, done]);
    await flaky.pass(RUN_WATCH.slowestMs * 8);
    assert.equal(flaky.ended.length, 1, "실패 · 한두 번의 404 가 섞여도 끝까지 물어 결과를 받는다"); assert.equal(flaky.gone, 0);
    const missing = world([{ kind: "gone" }]);
    await missing.pass(RUN_WATCH.everyMs);
    assert.equal(missing.gone, 0, "한 번의 404 로는 그만두지 않는다");
    await missing.pass(RUN_WATCH.slowestMs * RUN_WATCH.goneAfter);
    assert.equal(missing.gone, 1, "404 가 이어지면 그만둔다"); assert.equal(missing.ended.length, 0); assert.equal(missing.asked, RUN_WATCH.goneAfter);
    // 문이 닫힌 계정의 옛 카드 — 못 읽는 조회가 이어지면 간격이 늘어난다(4초마다 끝없이 묻지 않는다)
    const shut = world([{ kind: "retry" }]);
    await shut.pass(RUN_WATCH.slowestMs * 10);
    assert.ok(shut.asked >= 10 && shut.asked <= 10 + 6, `늘어난 간격으로만 묻는다(${shut.asked}번)`);
    // 조회 한 번: 403 · 429 · 5xx · 끊김은 '다시', 404 만 '없음'
    const reply = (status: number, body?: unknown) => (async () => new Response(body === undefined ? "" : JSON.stringify(body), { status })) as unknown as typeof fetch;
    for (const status of [403, 429, 500, 502, 503]) assert.deepEqual(await readRunOnce("run-1", reply(status)), { kind: "retry" }, `${status} 는 다시 묻는다`);
    assert.deepEqual(await readRunOnce("run-1", (async () => { throw new Error("offline"); }) as unknown as typeof fetch), { kind: "retry" });
    assert.deepEqual(await readRunOnce("run-1", reply(404, {})), { kind: "gone" });
    assert.deepEqual(await readRunOnce("run-1", reply(200, { run: { status: "done", result: null, ended: null } })), { kind: "state", run: { status: "done", result: null, ended: null } });
    let asked = "";
    await readRunOnce("run-1", (async (url: string) => { asked = url; return new Response("{}", { status: 200 }); }) as unknown as typeof fetch);
    assert.equal(asked, "/api/agent/runs/run-1", "묻는 곳은 오늘창업 서버 하나(작업 서버 주소 · 열쇠 없음)");
  });

  await rule("3) 화면이 가려져 있으면 묻지 않고, 다시 보이면 곧바로 묻는다", async () => {
    const w = world([running(), done]);
    await w.pass(RUN_WATCH.everyMs);
    assert.equal(w.asked, 1);
    await w.show("hidden");
    await w.pass(RUN_WATCH.everyMs * 10);
    assert.equal(w.asked, 1, "가려진 동안에는 묻지 않는다");
    await w.show("visible");
    assert.equal(w.ended.length, 1, "다시 보이면 간격을 기다리지 않고 곧바로 물어 결과를 받는다");
  });

  await rule("4) 도는 동안에는 상태 한 줄을 올리고, 사람 차례 · 끝에는 내린다", async () => {
    const w = world([running("웹 검색 중"), running("웹 둘러보는 중"), { kind: "state", run: { status: "needs_human", result: null, ended: null, activity: { label: "웹 둘러보는 중" } } }, done]);
    await w.pass(RUN_WATCH.everyMs * 4);
    assert.deepEqual(w.lines, ["웹 검색 중", "웹 둘러보는 중", null, null], "도는 중 = 작업 서버의 상태 글 · 사람 차례 = 없음 · 끝 = 없음");
    const stopped = world([running()]);
    await stopped.pass(RUN_WATCH.everyMs);
    stopped.watch.stop();
    await stopped.pass(RUN_WATCH.everyMs * 3);
    assert.equal(stopped.asked, 1, "멈춘 뒤에는 묻지 않는다"); assert.equal(stopped.lines.at(-1), null, "멈추면 한 줄을 내린다");
  });

  await rule("5) 대화 화면은 끝나지 않은 일 카드 모두에 지킴이를 붙인다 · 결과 모양은 한 곳 · 결과 차례는 한 작업에 한 번", () => {
    assert.deepEqual(workOutcome({ status: "done", result: { summary: "확인했어요", label: "가격", value: "1원" }, ended: null }), { status: "done", line: "확인했어요", label: "가격", value: "1원" });
    assert.deepEqual(workOutcome({ status: "failed", result: null, ended: "사이트가 열리지 않았어요" }), { status: "failed", line: "사이트가 열리지 않았어요" });
    assert.equal(workOutcome({ status: "stopped", result: null, ended: null }).status, "stopped");
    const talk = read("app/plan/talk/Talk.tsx"), cards = read("app/plan/talk/TalkCards.tsx"), watch = read("app/plan/talk/TalkRunWatch.tsx");
    const list = talk.slice(talk.indexOf("const unfinished ="), talk.indexOf("\n", talk.indexOf("const unfinished =")));
    assert.match(list, /card\.kind === "work" && card\.runId && !card\.outcome/, "작업 번호가 있고 결과가 없는 일 카드 모두");
    assert.ok(!/lastWork|isLive|\.at\(-1\)/.test(list), "마지막 카드 · 살아 있는 카드만 고르지 않는다");
    assert.match(talk, /unfinished\.map\(\(run\) => <TalkRunWatch key=\{run\.cardId\} cardId=\{run\.cardId\} runId=\{run\.runId\} onWork=\{saveWork\}/, "일마다 지킴이 하나 — 끝나면 saveWork(결과 차례를 줄 세우는 그 길)");
    assert.match(talk.slice(talk.indexOf("const saveWork")), /before\.outcome \|\| !runId \|\| all\.current\.some\(\(message\) => message\.report\?\.runId === runId\)\) return;/, "이미 결과가 적힌 일 · 이미 결과 차례가 있는 일은 다시 줄 세우지 않는다");
    assert.match(watch, /readRunOnce\(runId\)/); assert.match(watch, /outcome: workOutcome\(run\)/);
    assert.match(cards, /outcome: workOutcome\(state\)/, "실시간 통로로 안 끝도 같은 모양");
    // 바꾼 까닭(2026-12-06 사장님 결정): 지킴이가 물어 온 글은 머리줄 한 줄이 아니라 일하는 중 표시에만 — 걸음은 일 카드의 덩어리로(onState)
    assert.match(talk, /watchLine && unfinished\.some\(\(run\) => run\.runId === watchLine\.runId\)/, "지킴이가 물어 온 상태도 일하는 중에(끝난 일의 것은 남지 않는다)");
    assert.match(watch, /onState: \(run\) => notify\.current\.onWork\(cardId, \{ run \}\)/, "지킴이가 읽은 걸음도 일 카드 덩어리로(실시간 통로가 끊겨도 단계가 쌓인다)");
  });

  /*
   * 바꾼 까닭(2026-12-06 사장님 결정 "우리는 채팅창에 생각하는 중에 모든 그 과정을 넣어, GPT처럼"): 일이 도는 내내 대화 맨 아래 점 셋(실측 doc10/3-2/workDots) 대신
   * '생각하는 중' 덩어리 — 최종 답이 올 때까지(실측의 '최종 답까지'는 그대로 지킨다). 걸음마다 맨 아래로 내려와 자란다.
   */
  await rule("6) 일이 도는 내내 대화 맨 아래 '생각하는 중' 덩어리 — 최종 답이 올 때까지(점 셋 대신 · 실측 doc10/3-2/workDots) · 묻는 간격은 첫 말풍선 실측보다 짧다", async () => {
    const talk = read("app/plan/talk/Talk.tsx");
    assert.ok(String(mv("doc10/3-2/workDots.until")).includes("최종 답"), "실측: 최종 답이 올 때까지");
    assert.ok(!/data-talk-working-dots|data-talk-working=""/.test(talk), "점 셋 말풍선은 없다(덩어리가 대신한다)");
    assert.match(talk, /const block = thinking\.work\.get\(card\.id\);/, "맡긴 일의 덩어리는 그 일 카드 자리");
    assert.match(talk, /const placeAt = workPlaceAt\(card\);/, "새 걸음이 오면 일 카드(와 덩어리)가 대화 맨 아래로");
    const { thinkingPlan, workPlaceAt } = await import("../lib/talk/thinking");
    type Msgs = Parameters<typeof thinkingPlan>[0];
    const card = { kind: "work", id: "w1", runId: "run-1", goal: "가격 확인", title: "가격 확인", at: 1_000, thinking: { startedAt: 1_000, lines: [{ text: "사이트 여는 중", at: 5_000 }] } };
    const asked: Msgs = [{ id: "u1", role: "user", text: "가격 알아봐 줘", at: 900 }, { id: "a1", role: "assistant", text: "맡겼어요", at: 1_000, cards: [card] }, { id: "u2", role: "user", text: "다른 이야기", at: 3_000 }] as unknown as Msgs;
    assert.equal(thinkingPlan(asked).work.get("w1")?.state, "live", "도는 중");
    assert.ok(workPlaceAt(card as never) === 5_000, "마지막 걸음 시각으로 자리를 잡는다(다른 말 뒤 맨 아래로)");
    const ended = { ...card, outcome: { status: "done", line: "확인했어요" } };
    const notice = { id: "r1", role: "user", text: "", at: 9_000, report: { runId: "run-1" } };
    const waiting: Msgs = [asked[0], { ...asked[1], cards: [ended] }, notice] as unknown as Msgs;
    assert.equal(thinkingPlan(waiting, { busy: new Set(["r1"]) }).work.get("w1")?.state, "live", "일이 끝나도 결과 차례(최종 답)를 기다리는 동안은 도는 중");
    const answer = { id: "r1-a", role: "assistant", text: "", at: 9_100, thinking: { startedAt: 9_100, lines: [] } };
    assert.equal(thinkingPlan([...waiting, answer] as unknown as Msgs, { streaming: "r1-a" }).work.get("w1")?.state, "live", "최종 답 글이 오기 전까지 도는 중");
    const said = { ...answer, text: "확인했어요", thinking: { startedAt: 9_100, endedAt: 12_000, end: "done", lines: [] } };
    assert.equal(thinkingPlan([...waiting, said] as unknown as Msgs).work.get("w1")?.state, "done", "최종 답이 오면 끝(접힘)");
    // 지킴이 — 도는 동안 읽은 상태(걸음 포함)를 그대로 넘기고, 끝난 상태는 onEnd 로만
    const w = world([{ kind: "state", run: { status: "running", result: null, ended: null, steps: [{ n: 1, at: 1, by: "agent", text: "사이트에 접속했어요" }] } }, { kind: "state", run: { status: "needs_human", result: null, ended: null } }, done]);
    await w.pass(RUN_WATCH.everyMs * 4);
    assert.deepEqual(w.states.map((run) => run.status), ["running", "needs_human"], "도는 중 · 사람 차례는 onState");
    assert.equal(w.states[0].steps?.[0]?.text, "사이트에 접속했어요", "걸음 기록을 그대로");
    assert.equal(w.ended.length, 1, "끝은 onEnd 한 번");
    assert.ok(RUN_WATCH.everyMs < Number(mv("doc10/3-1/workRun.firstBubble")) * 1000, "지킴이가 묻는 간격은 참고 앱의 첫 말풍선 시간보다 짧다");
    assert.ok(Number(mv("doc10/3-2/workDots.appearWithin")) > 0 && Number(mv("doc10/3-1/workPill.thinkingWithin")) > 0);
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\nrun watch: 알림 · 실시간 통로 없이도 진행 한 줄과 끝난 결과가 온다");
}
void main();
