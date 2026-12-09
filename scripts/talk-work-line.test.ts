import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv } from "../lib/measured/index.mjs";
import type { TalkEvent, TalkMessage } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";
import { againTurns, dueAsks, type QueuedAsk } from "../lib/talk/queued-asks";
import { admitWork, queueLine, QUEUED_FULL_SAY, QUEUED_GOAL_CHARS, QUEUED_PER_TURN, QUEUED_SAY, WORK_ADMITS, type WorkGate } from "../lib/talk/work-line";
import { WORK_RUNNING_MARK } from "../lib/talk/work-active";

/*
 * 일 줄 관문 — 맡긴 사이트 일은 손님당 한 번에 하나(작업 서버 409 owner_active). 그때 들어온 부탁은 시작 · 줄 · 조용히 셋 중 하나이고 '버림'은 없다(lib/talk/work-line.ts).
 * 실제 AI 0 · 작업 서버 0(가짜 AI 대본 · 가짜 작업 서버로 엔진을 실제로 돌린다).
 *   1 관문 결과는 start · queue · quiet 셋뿐(모든 입력 조합)
 *   2 한 차례에 start_work N번 → 1개 시작 + N-1개가 순서대로 줄(목표 문장 · 순서 · 한 차례 상한)
 *   3 줄 항목은 들어온 순서대로 한 번씩만 다시 간다
 *   4 다시 보내는 차례는 목표 문장만 담고, 이미 시작한 일을 다시 시작하지 않는다
 *   5 같은 말은 줄에 서지 않는다(#709)
 *   6 change_work 는 줄을 건너뛰지 않는다
 *   7 화면이 지켜보지 않는 일 때문에 못 시작한 부탁은 빈 답으로 끝나지 않는다
 *   8 start_work · change_work 는 admitWork 만 부른다(직접 분기 금지 — 소스 검사)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const AND = " 그리고 ";
type Call = { name: string; input: Record<string, unknown> };
const step = (calls: Call[]) => ({ ok: true as const, calls: calls.map((call, i) => ({ id: `call-${i}`, ...call })), content: calls.map((call, i) => ({ type: "tool_use", id: `call-${i}`, ...call })) });
const workCall = (goal: string): Call => ({ name: "start_work", input: { goal, plan: `${goal} 할게요.`, title: "맡긴 일", emoji: "🔎" } });

/** 가짜 작업 서버 — 한 번에 하나. 시작한 목표 · 멈춘 일 · 도는 일을 적는다 */
function world(over: { busy?: string; stop?: boolean; otherAfterStop?: string } = {}) {
  const starts: Array<{ runId: string; goal: string }> = [], stops: string[] = [];
  let running: string | null = over.busy ?? null, serial = 0;
  const work = {
    start: async (spec: { goal: string }) => { serial += 1; const runId = `run-${serial}`; starts.push({ runId, goal: spec.goal }); running = runId; return { ok: true as const, runId }; },
    pending: async () => null, answer: async () => true,
    active: async () => (running ? { runId: running, state: "running" as const } : null),
    ...(over.stop ? { stop: async () => { const was = running; stops.push(was ?? "-"); running = over.otherAfterStop ?? null; return was ? { ok: true as const, runId: was, closedRequest: false } : { ok: false as const, why: "not_running" as const }; } } : {}),
  };
  return { work, starts, stops, end: () => { running = null; } };
}

async function main() {
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");

  /** 손님 말 하나를 엔진으로 — 가짜 AI 는 ' 그리고 '로 나뉜 부탁마다 start_work 를 한 걸음에 부른다(calls 를 주면 그 대본) */
  const turn = async (message: string, w: ReturnType<typeof world>, over: { watching?: string; history?: Array<{ role: string; text: string }>; calls?: Call[] } = {}) => {
    const events: TalkEvent[] = [];
    let modelCalls = 0;
    const history = over.history ?? [];
    const context = { ownerHash: "owner", planId: null, said: [message], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-06T01:00:00Z"), emit: (event: TalkEvent) => events.push(event),
      history, ...(over.watching ? { watching: over.watching } : {}), work: w.work } as unknown as TalkToolContext;
    const model = async () => { modelCalls += 1; return modelCalls === 1 ? step(over.calls ?? message.split(AND).map(workCall)) : step([]); };
    const result = await runTalkTurn({ message, history: history as never, state: "" }, { model: model as never, system: "", tools: TALK_TOOLS, context, maxSteps: 4 });
    const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("").trim();
    const queued = events.flatMap((event) => (event.type === "queued" ? [event] : []));
    const cards = events.flatMap((event) => (event.type === "card" && event.card.kind === "work" ? [event.card] : []));
    return { events, text, queued, cards, modelCalls, result };
  };
  /** 화면 쪽 — 카드 · 말 · 줄 항목을 이어 붙인다(Talk.tsx 의 queued 처리와 같은 모양) */
  const asksOf = (id: string, queued: Array<{ runId: string; goal?: string; order: number }>): QueuedAsk[] => queued.map((event) => ({ runId: event.runId, id, ...(event.goal ? { goal: event.goal } : {}), order: event.order }));
  const doneCard = (runId: string): TalkMessage => ({ id: `a-${runId}`, role: "assistant", text: "", at: 1, cards: [{ kind: "work", id: `w-${runId}`, title: "맡긴 일", line: "", goal: "", runId, outcome: { status: "done" as const, line: "끝" } } as never] });

  await rule("1 관문 결과는 start · queue · quiet · reap 넷뿐 — 모든 입력 조합, 버림 없음(reap = 지켜보지 않는 · 손님 손만 기다리는 앞 일을 거두고 시작 — scripts/rule-queued-ask-visible.test.ts)", () => {
    assert.deepEqual([...WORK_ADMITS].sort(), ["queue", "quiet", "reap", "start"]);
    let seen = 0;
    const busies = [null, { runId: "run-a", state: "running" as const }, { runId: "run-a", state: "running" as const, waiting: true }, { runId: "run-a", state: "ended" as const }], watches = [null, "run-a", "run-b"], startedList = [null, "run-s"], sames = [false, true];
    for (const busy of busies)
      for (const watching of watches)
        for (const startedThisTurn of startedList)
          for (const sameAsk of sames) {
            const gate: WorkGate = { busy, watching, startedThisTurn, sameAsk };
            const got = admitWork(gate), ahead = Boolean(startedThisTurn || busy);
            assert.ok(WORK_ADMITS.includes(got), `셋 밖의 결과: ${got}`);
            const reap = !startedThisTurn && busy?.state === "running" && "waiting" in busy && busy.waiting === true && busy.runId !== watching;
            assert.equal(got, !ahead ? "start" : sameAsk ? "quiet" : reap ? "reap" : "queue", JSON.stringify(gate));
            // 한 줄은 지켜보지 않는 일 뒤, 또는 손님 손을 기다리는 일 뒤에 섰을 때(지켜보는 일이어도 — 2026-12-09 점검 2차 15 무응답). 이 차례에 막 시작한 일 뒤는 화면이 그 카드를 갖고 있다
            assert.equal(queueLine(gate), ahead && !startedThisTurn && (busy?.runId !== watching || (busy !== null && "waiting" in busy && busy.waiting === true)), `한 줄: ${JSON.stringify(gate)}`);
            seen += 1;
          }
    assert.equal(seen, busies.length * watches.length * startedList.length * sames.length, "모든 조합을 돌았다");
  });

  await rule("2 한 차례에 start_work N번 → 1개 시작 + N-1개가 순서대로 줄(목표 문장 · 순서 · 알림 말풍선 없음 · 한 차례 상한)", async () => {
    assert.equal(mv("measure/06-two/second.notice"), "없음", "잰 값: 줄에 섰다는 알림 말풍선 없음");
    const w = world();
    const t = await turn(["책 가격 알아봐 줘", "내일 날씨 알아봐 줘", "환율 알아봐 줘"].join(AND), w);
    assert.deepEqual(w.starts.map((item) => item.goal), ["책 가격 알아봐 줘"], "첫째만 시작");
    assert.equal(t.cards.length, 1, "일 카드 한 장");
    assert.deepEqual(t.queued, [{ type: "queued", runId: "run-1", goal: "내일 날씨 알아봐 줘", order: 1 }, { type: "queued", runId: "run-1", goal: "환율 알아봐 줘", order: 2 }], "둘째부터 방금 시작한 일 뒤에 순서대로");
    assert.equal(t.text, "책 가격 알아봐 줘 할게요.", `보이는 말은 시작한 일의 한 줄뿐: ${t.text}`);
    assert.equal(t.modelCalls, 1, "그 차례는 거기서 끝난다");
    const long = "가".repeat(QUEUED_GOAL_CHARS + 40);
    const cut = await turn(`첫 일${AND}${long}`, world());
    assert.ok((cut.queued[0].goal ?? "").length <= QUEUED_GOAL_CHARS, "목표 문장은 120자 안팎으로 자른다");
    const many = Array.from({ length: QUEUED_PER_TURN + 2 }, (_, i) => `일 ${i + 1}`);
    const w2 = world(), full = await turn(many.join(AND), w2);
    assert.equal(w2.starts.length, 1); assert.equal(full.queued.length, QUEUED_PER_TURN, `줄은 한 차례에 ${QUEUED_PER_TURN}개까지`);
    assert.deepEqual(full.queued.map((item) => item.order), Array.from({ length: QUEUED_PER_TURN }, (_, i) => i + 1));
    assert.ok(full.text.includes(QUEUED_FULL_SAY), "넘친 부탁은 말없이 버리지 않고 다시 말해 달라는 한 줄");
  });

  await rule("3 줄 항목은 들어온 순서대로 한 번씩만 다시 간다", async () => {
    const t = await turn(["가 알아봐", "나 알아봐", "다 알아봐"].join(AND), world());
    const first: TalkMessage = { id: "m1", role: "user", text: ["가 알아봐", "나 알아봐", "다 알아봐"].join(AND), at: 0 };
    let asks = asksOf("m1", t.queued);
    const thread = [first, doneCard("run-1")];
    assert.deepEqual(dueAsks(asks, [first], []), [], "앞 일이 끝나기 전에는 가지 않는다");
    const due = dueAsks(asks, thread, [null]);
    assert.deepEqual(againTurns(due, thread, (() => { let n = 0; return () => `again-${++n}`; })(), 9).map((message) => message.text), ["나 알아봐", "다 알아봐"], "들어온 순서대로");
    asks = asks.filter((ask) => !due.includes(ask));
    assert.deepEqual(dueAsks(asks, thread, [null]), [], "한 번 보낸 항목은 다시 가지 않는다");
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /asks\.current = asks\.current\.filter\(\(ask\) => !due\.includes\(ask\)\);/, "화면은 보낸 항목을 줄에서 뺀다");
  });

  await rule("4 다시 보내는 차례는 목표 문장만 — 이미 시작한 일을 다시 시작하지 않는다(세 일이 한 번씩)", async () => {
    const said = ["가 알아봐", "나 알아봐", "다 알아봐"].join(AND), w = world();
    const t1 = await turn(said, w);
    const first: TalkMessage = { id: "m1", role: "user", text: said, at: 0 };
    w.end();
    const again = againTurns(dueAsks(asksOf("m1", t1.queued), [first, doneCard("run-1")], [null]), [first, doneCard("run-1")], (() => { let n = 0; return () => `again-${++n}`; })(), 9);
    assert.ok(again.every((message) => message.again?.of === "m1" && !message.text.includes(AND)), "원래 글 전체가 아니라 목표 문장 하나씩 · 처음 말 번호");
    // 둘째 숨은 차례 — 첫 숨은 차례가 막 시작한 일(run-2) 뒤에 다시 줄 선다(화면이 그 카드를 지켜본다)
    const t2 = await turn(again[0].text, w);
    const t3 = await turn(again[1].text, w, { watching: "run-2" });
    assert.equal(t3.queued.length, 1); assert.equal(t3.queued[0].runId, "run-2"); assert.equal(t3.text, "", "지켜보는 일 뒤에는 말 없이 줄");
    w.end();
    await turn(againTurns(asksOf(again[1].id, t3.queued), [again[1], doneCard("run-2")], () => "again-3", 10)[0].text, w);
    assert.deepEqual(w.starts.map((item) => item.goal), ["가 알아봐", "나 알아봐", "다 알아봐"], `세 일이 한 번씩: ${w.starts.map((item) => item.goal).join(" / ")}`);
    assert.equal(t2.cards.length, 1);
  });

  await rule("5 같은 말은 줄에 서지 않는다 — 새 일 · 줄 · 답 없음(#709)", async () => {
    const ask = "책 가격 알려 줘. 사지는 마";
    const history = [{ role: "user", text: ask }, { role: "assistant", text: `${WORK_RUNNING_MARK} 책 가격 확인)` }];
    for (const watching of ["run-old", undefined]) {
      const w = world({ busy: "run-old" });
      const t = await turn("책 가격 알려 줘, 사지는 마!", w, { history, ...(watching ? { watching } : {}) });
      assert.equal(t.queued.length, 0, "줄에 서지 않는다"); assert.equal(w.starts.length, 0); assert.equal(t.text, "");
    }
  });

  await rule("6 change_work 는 줄을 건너뛰지 않는다 — 이 차례에 막 시작한 일을 거두지 않고 · 다른 일이 돌면 줄에 선다", async () => {
    const w = world({ stop: true });
    const t = await turn("가 알아봐", w, { calls: [workCall("가 알아봐"), { name: "change_work", input: { goal: "가 말고 나 알아봐", plan: "다시 할게요.", title: "맡긴 일" } }] });
    assert.deepEqual(w.stops, [], "이 차례에 막 시작한 일을 거두지 않는다");
    assert.deepEqual(w.starts.map((item) => item.goal), ["가 알아봐"]);
    assert.deepEqual(t.queued.map((item) => [item.runId, item.goal]), [["run-1", "가 말고 나 알아봐"]], "바꾼 부탁은 그 일 뒤에 줄");
    const other = world({ busy: "run-old", stop: true, otherAfterStop: "run-other" });
    const o = await turn("부산역 말고 서면역으로", other, { watching: "run-old", calls: [{ name: "change_work", input: { goal: "서면역 근처 찾기", plan: "다시 할게요.", title: "맡긴 일" } }] });
    assert.equal(other.starts.length, 0, "다른 일이 돌면 시작하지 않는다");
    assert.deepEqual(o.queued.map((item) => item.runId), ["run-other"], "그 일 뒤에 줄");
  });

  await rule("7 화면이 지켜보지 않는 일 때문에 못 시작한 부탁은 빈 답으로 끝나지 않는다 — 줄 + 한 줄, 화면이 그 일을 따로 지켜본다", async () => {
    const w = world({ busy: "run-elsewhere" });
    const t = await turn("내일 날씨 알아봐 줘", w);
    assert.equal(w.starts.length, 0);
    assert.deepEqual(t.queued.map((item) => item.runId), ["run-elsewhere"], "줄에 선다");
    assert.notEqual(t.text, "", "빈 답이 아니다"); assert.equal(t.text, QUEUED_SAY);
    const watched = await turn("내일 날씨 알아봐 줘", world({ busy: "run-x" }), { watching: "run-y" });
    assert.equal(watched.text, QUEUED_SAY, "화면이 다른 일을 지켜보고 있어도 그 일 뒤가 아니면 한 줄");
    const first: TalkMessage = { id: "m1", role: "user", text: "내일 날씨 알아봐 줘", at: 0 };
    const asks = asksOf("m1", t.queued);
    assert.deepEqual(dueAsks(asks, [first], [null]), [], "카드가 없는 일은 끝난 줄 모르면 기다린다");
    assert.deepEqual(dueAsks(asks, [first], [null], new Set(["run-elsewhere"])), asks, "화면이 따로 지켜본 그 일이 끝나면 보낸다");
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /lineRuns\.map\(\(runId\) => <TalkRunWatch /, "카드 없는 앞 일을 지킴이로 지켜본다");
    assert.match(talk, /dueAsks\(asks\.current, all\.current, \[\.\.\.queue\.current, flying\.current\], endedRuns\.current\)/, "끝난 그 일을 줄 판단에 넘긴다");
  });

  await rule("8 start_work · change_work 는 admitWork 만 부른다 — 도는 일 · 지켜보는 일 · 같은 말로 직접 가르지 않는다", () => {
    const tools = read("lib/talk/tools.ts").replace(/\/\*[\s\S]*?\*\//g, "");
    const start = tools.slice(tools.indexOf('name: "start_work"'), tools.indexOf('name: "answer_request"'));
    const change = read("lib/talk/change-work.ts").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const [name, src] of [["start_work", start], ["change_work", change]] as const) {
      assert.equal((src.match(/admitWork\(/g) ?? []).length, 1, `${name}: 관문을 한 번 부른다`);
      assert.doesNotMatch(src, /busy\??\.(runId|state)|context\.watching\s*[!=]==|[!=]==\s*context\.watching|WORK_ONE_AT_A_TIME\./, `${name}: 도는 일 · 지켜보는 일로 직접 가르지 않는다`);
      assert.doesNotMatch(src, /if \([^)]*sameAsk\(/, `${name}: 같은 말로 직접 가르지 않는다`);
    }
    assert.match(start, /if \(admit !== "start"\) return waitInLine\(context, gate, admit, goal\);/, "start_work: 시작이 아니면 줄 · 조용히 한 곳으로");
    assert.match(change, /if \(gate !== "start"\) return startWork\.run\(context, input, callId\);/, "change_work: 시작이 아니면 start_work 의 같은 관문으로");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\ntalk-work-line: all rules passed");
}

void main();
