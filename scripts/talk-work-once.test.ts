import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙 — 도는 일이 있으면 같은 대화에서 새 일을 시작하지 않는다(2026-12-06 운영: 기다리다 같은 말을 한 번 더 보내자 같은 일이 하나 더 시작됐다 — 돈이 두 번 든다).
 *   실제 AI 0 · 작업 서버 0(가짜 AI 대본 · 가짜 작업 서버).
 *   1) 도는 일이 있으면 start_work 는 시작하지 않는다 — 작업 서버를 부르지 않고, 일 카드 · '맡을게요' 말을 또 내지 않고, 답 없이 차례가 끝난다(참고 앱 실측)
 *   2) 화면은 아직 도는 줄 아는데 방금 끝난 일이면 — 새로 시작하지 않는다(결과는 일 지킴이가 곧 가져온다)
 *   3) 도는 일이 없으면 지금처럼 바로 시작한다 · 막힌 뒤 다른 길로 잇는 차례는 막지 않는다
 *   4) '도는 중'은 화면이 보낸 말이 아니라 작업 서버에 물은 값이다(lib/talk/work-active.ts) · 대화 API 가 그 함수를 넘긴다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
type Model = (request: { system: string; tools: unknown[]; messages: Array<{ role: string; content: unknown }>; onText(chunk: string): void }) => Promise<unknown>;
const call = { id: "call-1", name: "start_work", input: { goal: "책 가격 알려 줘. 사지는 마", plan: "네, 맡을게요. 먼저 검색 결과를 열어 볼게요.", title: "책 가격 확인", emoji: "🔎" } };
/*
 * 1) · 2) 의 차례는 '기다리다 같은 말을 한 번 더 보냈다'이다 — 그 일을 시작시킨 말이 기록에 있다(SAME).
 * 2026-12-06 규칙이 바뀌었다(lib/talk/work-line.ts): 다른 부탁은 지켜보지 않는 일 뒤에도 줄에 서고 한 줄을 남긴다. 같은 말만 답 없이 끝 — 그래서 기록을 같은 말로 맞춘다
 */
const SAME = { history: [{ role: "user", text: call.input.goal }, { role: "assistant", text: "(서버에서 하고 있는 일: 책 가격 확인)" }], watching: "run-old" };
const step = (text: string, calls: Array<typeof call> = []) => ({ ok: true as const, calls, content: [...(text ? [{ type: "text", text }] : []), ...calls.map((item) => ({ type: "tool_use", ...item }))] });

async function main() {
  const { TALK_TOOLS, WORK_ONE_AT_A_TIME } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { workActive } = await import("../lib/talk/work-active");
  const turn = async (active: (() => Promise<{ runId: string; state: "running" | "ended" } | null>) | undefined, over: Record<string, unknown> = {}) => {
    const events: TalkEvent[] = [], started: unknown[] = [];
    let modelCalls = 0;
    const context = { ownerHash: "owner", planId: null, said: [call.input.goal], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-06T01:00:00Z"), emit: (event: TalkEvent) => events.push(event),
      work: { start: async (spec: unknown) => { started.push(spec); return { ok: true, runId: "run-new-0123456789abcdef" }; }, pending: async () => null, answer: async () => true, ...(active ? { active } : {}) }, ...over } as unknown as TalkToolContext;
    const model: Model = async () => { modelCalls += 1; return modelCalls === 1 ? step("", [call]) : step("새로 시작했어요."); };
    const result = await runTalkTurn({ message: call.input.goal, history: [], state: "" }, { model: model as never, system: "", tools: TALK_TOOLS, context, maxSteps: 4 });
    const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
    return { events, started, text, cards: events.filter((event) => event.type === "card"), modelCalls, result };
  };

  await rule("1) 도는 일이 있으면 start_work 는 시작하지 않는다 — 작업 서버 0번 · 카드 0장 · 답 없이 차례 끝", async () => {
    const busy = await turn(async () => ({ runId: "run-old", state: "running" }), SAME);
    assert.equal(busy.started.length, 0, "작업 서버에 새 일을 시작하지 않는다(비용이 두 번 들지 않는다)");
    assert.equal(busy.cards.length, 0, "일 카드를 하나 더 내지 않는다");
    assert.equal(busy.text.trim(), "", `답도 하지 않는다(참고 앱 실측: '진행 중이에요' 같은 답 없음): ${busy.text}`);
    assert.equal(WORK_ONE_AT_A_TIME.running, "already_running");
    assert.equal(busy.modelCalls, 1, "그 차례는 거기서 끝난다(AI 를 한 번 더 부르지 않는다)");
  });

  await rule("2) 화면이 아직 모르는 끝 — 새로 시작하지 않고 답도 없다(결과는 일 지킴이가 가져온다)", async () => {
    const ended = await turn(async () => ({ runId: "run-old", state: "ended" }), SAME);
    assert.equal(ended.started.length, 0); assert.equal(ended.cards.length, 0);
    assert.equal(ended.text.trim(), "", ended.text);
    assert.match(read("app/plan/talk/Talk.tsx"), /current\.filter\(\(message\) => message\.id !== reply\.id \|\| message\.text\.trim\(\) \|\| message\.cards\?\.length\)/, "빈 답은 화면이 말풍선으로 남기지 않는다");
  });

  await rule("3) 도는 일이 없으면 바로 시작한다 · 묻지 못했으면 시작한다 · 막힌 뒤 다른 길 차례는 막지 않는다", async () => {
    for (const active of [async () => null, undefined, async () => { throw new Error("작업 서버가 잠깐 안 됨"); }]) {
      const free = await turn(active as never);
      assert.equal(free.started.length, 1, "시작한다"); assert.equal(free.cards.length, 1, "일 카드 하나");
      assert.ok(free.text.includes(call.input.plan), "맡는 한 줄");
    }
    let asked = 0;
    const other = await turn(async () => { asked += 1; return { runId: "run-old", state: "ended" as const }; }, { avoidSites: ["blocked.example"] });
    assert.equal(asked, 0, "다른 길로 잇는 차례(앞 일이 막혀 끝난 뒤)는 묻지 않는다"); assert.equal(other.started.length, 1);
  });

  await rule("4) '도는 중'은 작업 서버에 물은 값 — 화면이 보낸 번호는 다시 묻고, 그 손님의 진행 중 목록도 본다", async () => {
    const status = (map: Record<string, string | null>) => async (runId: string) => map[runId] ?? null;
    assert.deepEqual(await workActive({ claimed: "run-a", status: status({ "run-a": "running" }), list: async () => [] }), { runId: "run-a", state: "running" });
    assert.deepEqual(await workActive({ claimed: "run-a", status: status({ "run-a": "needs_human" }), list: async () => [] }), { runId: "run-a", state: "running", waiting: true }, "사람 차례도 도는 중 — 손님 손을 기다린다는 표시와 함께(lib/talk/work-line.ts reap)");
    for (const end of ["done", "failed", "stopped"]) assert.deepEqual(await workActive({ claimed: "run-a", status: status({ "run-a": end }), list: async () => [] }), { runId: "run-a", state: "ended" });
    assert.deepEqual(await workActive({ claimed: null, status: status({}), list: async () => [{ id: "run-b" }] }), { runId: "run-b", state: "running" }, "화면이 모르는 일(다른 기기 · 새로 연 화면)도 목록에서 잡는다");
    assert.equal(await workActive({ claimed: "run-x", status: status({}), list: async () => [] }), null, "없는 번호 · 빈 목록이면 없음");
    assert.equal(await workActive({ claimed: "run-x", status: async () => { throw new Error("x"); }, list: async () => null }), null, "묻지 못하면 없음(작업 서버가 같은 손님의 두 번째 일을 스스로 막는다)");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /active: \(\) => workActive\(\{ claimed: turn\.runId, status: async \(runId\) => \(await pendingAgentRequest\(identity, runId, agentDeps\)\)\?\.status \?\? null, list: async \(\) => \{ const result = await activeRuns\(identity, agentDeps\);/, "대화 API 가 작업 서버에 묻는 함수를 넘긴다");
    const tools = read("lib/talk/tools.ts");
    const guard = tools.indexOf("await context.work.active?.()"), first = tools.indexOf("await context.work.start(");
    assert.ok(guard > 0 && guard < first, "묻는 것이 모든 시작(서버 브라우저 · 휴대폰 안 브라우저)보다 먼저다");
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk work once: 도는 일이 있으면 새 일을 시작하지 않는다");
}
void main();
