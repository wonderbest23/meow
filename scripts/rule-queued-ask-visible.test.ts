import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 줄에 선 부탁은 손님이 본다 — 시작한 것처럼 말하고 아무것도 안 하는 차례는 없다.
 * 2026-12-07 운영 앱(두 번 재현): 대화의 연결 카드 → 로그인 화면 [닫기] 뒤에도 그 로그인 일이 '직접 하실 차례'로 살아 있었고,
 *   손님이 전혀 다른 일을 맡기자 start_work 가 그 일 뒤에 줄 세웠다. AI 가 도구 앞에 '먼저 … 열어 볼게요'라고 이미 말해서
 *   줄 섰다는 한 줄(turn.say)은 말없는 차례에만 나가는 자리라 버려졌다 — 손님 화면에는 시작한다는 말만 남고 아무 일도 없었다.
 * 칸(실제 AI 0 · 작업 서버 0 — 가짜 AI 대본 · 가짜 작업 서버로 엔진을 실제로 돌린다):
 *   앞 일 = 화면이 지켜보지 않음 · 지켜봄 × 돌고 있음 · 손님 손을 기다림 × 이번 말 = 다른 부탁 · 같은 말 × AI 가 도구 앞에 말함 · 안 함
 *   ① 지켜보지 않는 돌고 있는 일 뒤에 선 부탁 — AI 가 먼저 말했어도 줄 섰다는 한 줄이 늘 보인다
 *   ② 지켜보지 않는 · 손님 손을 기다리는 일(아무도 그 손을 주지 않는다) — 다른 부탁이면 그 일을 거두고 새 일을 시작한다(거둔 사실 한 줄이 보인다)
 *   ③ 화면이 지켜보는 일은 거두지 않는다(그 카드에서 손님이 답한다) — 예전 그대로 줄
 *   ④ 같은 말이면 거두지도 시작하지도 않는다(#709)
 *   ⑤ 거두지 못하면(작업 서버가 답하지 않음) 새 일을 시작하지 않고 줄 + 한 줄이 보인다
 *   ⑥ 연결(로그인) 화면을 떠나면 그 로그인 일은 거둔다 — 화면 없이 손님을 기다리기만 하는 일이 남지 않는다(components/agent-connect.tsx)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
type Call = { name: string; input: Record<string, unknown> };
const step = (calls: Call[], text = "") => ({ ok: true as const, text, calls: calls.map((call, i) => ({ id: `call-${i}`, ...call })), content: [...(text ? [{ type: "text", text }] : []), ...calls.map((call, i) => ({ type: "tool_use", id: `call-${i}`, ...call }))] });
const SPOKE = "먼저 서점 검색 결과를 열어 볼게요.";
const workCall = (goal: string): Call => ({ name: "start_work", input: { goal, plan: `${goal} 할게요.`, title: "책 가격 찾기", emoji: "🔎" } });

/** 가짜 작업 서버 — 한 번에 하나. 앞 일(ahead)은 돌고 있거나(running) 손님 손을 기다린다(waiting) */
function world(ahead: { runId: string; waiting: boolean } | null, over: { reapFails?: boolean } = {}) {
  const starts: Array<{ runId: string; goal: string; replacing?: string }> = [], reaped: string[] = [];
  let running = ahead;
  const work = {
    start: async (spec: { goal: string; replacing?: string }) => { if (running && running.runId !== spec.replacing) return { ok: false as const, message: "busy" }; const runId = `run-${starts.length + 1}`; starts.push({ runId, goal: spec.goal, ...(spec.replacing ? { replacing: spec.replacing } : {}) }); running = { runId, waiting: false }; return { ok: true as const, runId }; },
    pending: async () => null, answer: async () => true,
    active: async () => (running ? { runId: running.runId, state: "running" as const, ...(running.waiting ? { waiting: true } : {}) } : null),
    reap: async (runId: string) => { if (over.reapFails) return false; reaped.push(runId); if (running?.runId === runId) running = null; return true; },
  };
  return { work, starts, reaped };
}

async function main() {
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { QUEUED_SAY, REAPED_SAY, QUEUED_WAITING_SAY } = await import("../lib/talk/work-line") as unknown as Record<string, string>;

  const turn = async (message: string, w: ReturnType<typeof world>, over: { watching?: string; history?: Array<{ role: string; text: string }>; spoke?: boolean } = {}) => {
    const events: TalkEvent[] = [];
    let calls = 0;
    const context = { ownerHash: "owner", planId: null, said: [message], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-07T01:00:00Z"), emit: (event: TalkEvent) => events.push(event),
      history: over.history ?? [], ...(over.watching ? { watching: over.watching } : {}), work: w.work } as unknown as TalkToolContext;
    const model = async (input: { onText?: (chunk: string) => void }) => { calls += 1; if (calls === 1) { if (over.spoke) input.onText?.(SPOKE); return step([workCall(message)], over.spoke ? SPOKE : ""); } return step([]); };
    await runTalkTurn({ message, history: (over.history ?? []) as never, state: "" }, { model: model as never, system: "", tools: TALK_TOOLS, context, maxSteps: 4 });
    const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("").trim();
    const queued = events.flatMap((event) => (event.type === "queued" ? [event] : []));
    const cards = events.flatMap((event) => (event.type === "card" && event.card.kind === "work" ? [event.card] : []));
    return { text, queued, cards };
  };
  const ASK = "교보문고에서 책 가격 알려 줘";

  await rule("① 지켜보지 않는 돌고 있는 일 뒤에 선 부탁 — AI 가 먼저 말했어도 줄 섰다는 한 줄이 보인다(말 함 · 안 함 두 칸)", async () => {
    for (const spoke of [false, true]) {
      const w = world({ runId: "run-a", waiting: false });
      const t = await turn(ASK, w, { spoke });
      assert.equal(w.starts.length, 0, "새 일은 시작하지 않는다");
      assert.equal(t.queued.length, 1, "줄에 선다");
      assert.ok(t.text.includes(QUEUED_SAY!), `줄 섰다는 한 줄이 보인다(AI 말 ${spoke ? "있음" : "없음"}): ${t.text}`);
    }
  });

  await rule("② 지켜보지 않는 · 손님 손을 기다리는 앞 일 + 다른 부탁 → 그 일을 거두고 새 일을 시작, 거둔 한 줄이 보인다(말 함 · 안 함)", async () => {
    for (const spoke of [false, true]) {
      const w = world({ runId: "run-login", waiting: true });
      const t = await turn(ASK, w, { spoke });
      assert.deepEqual(w.reaped, ["run-login"], "기다리기만 하는 앞 일을 거둔다");
      assert.equal(w.starts.length, 1, "새 일을 시작한다");
      assert.equal(w.starts[0]!.replacing, "run-login", "거둔 일 자리를 비우는 중이면 다시 붙지 않는다(replacing)");
      assert.equal(t.queued.length, 0, "줄에 세우지 않는다");
      assert.equal(t.cards.length, 1, "새 일 카드");
      assert.ok(REAPED_SAY && t.text.includes(REAPED_SAY), `거둔 사실 한 줄: ${t.text}`);
    }
  });

  await rule("③ 화면이 지켜보는 기다림(그 카드에서 손님이 답한다)은 거두지 않는다 — 줄", async () => {
    const w = world({ runId: "run-ask", waiting: true });
    const t = await turn(ASK, w, { watching: "run-ask" });
    assert.deepEqual(w.reaped, []); assert.equal(w.starts.length, 0); assert.equal(t.queued.length, 1);
  });

  await rule("④ 같은 말이면 거두지도 시작하지도 않는다(#709)", async () => {
    const w = world({ runId: "run-login", waiting: true });
    await turn(ASK, w, { history: [{ role: "user", text: ASK }, { role: "assistant", text: "(서버에서 하고 있는 일: 책 가격 찾기)" }] });
    assert.deepEqual(w.reaped, []); assert.equal(w.starts.length, 0);
  });

  await rule("⑤ 거두지 못하면 새 일 없이 줄 + 보이는 한 줄(말 함 · 안 함)", async () => {
    for (const spoke of [false, true]) {
      const w = world({ runId: "run-login", waiting: true }, { reapFails: true });
      const t = await turn(ASK, w, { spoke });
      assert.equal(w.starts.length, 0); assert.equal(t.queued.length, 1);
      assert.ok(QUEUED_WAITING_SAY && t.text.includes(QUEUED_WAITING_SAY), `기다리는 앞 일 뒤에 섰다는 한 줄: ${t.text}`);
    }
  });

  await rule("⑥ 연결(로그인) 화면을 떠나면 끝나지 않은 그 로그인 일을 거둔다 — 떠날 때(언마운트 · 페이지 숨김) 멈춤 요청, 끝난 일은 건드리지 않는다", () => {
    const src = read("components/agent-connect.tsx").replace(/\/\*[\s\S]*?\*\//g, "");
    const hook = src.slice(src.indexOf("export function useConnectRun"), src.indexOf("export function AgentConnectSlot"));
    assert.match(hook, /\/api\/agent\/runs\/\$\{encodeURIComponent\([^)]*\)\}\/stop/, "멈춤 길(/api/agent/runs/:id/stop)을 부른다");
    assert.match(hook, /keepalive:\s*true/, "화면이 닫히는 중에도 요청이 간다(keepalive)");
    assert.match(hook, /return \(\) =>/, "떠날 때(효과 정리) 부른다");
    assert.match(hook, /ended\.current/, "끝난 일은 멈추지 않는다");
    assert.match(hook, /pagehide/, "앱 · 탭이 닫혀도(pagehide)");
  });

  await rule("⑦ 작업 서버에 물은 앞 일의 '손님 손 기다림'이 관문까지 간다(목록 · 화면 번호 두 길)", async () => {
    const { workActive } = await import("../lib/talk/work-active");
    assert.deepEqual(await workActive({ claimed: null, status: async () => null, list: async () => [{ id: "run-b", status: "needs_human" }] }), { runId: "run-b", state: "running", waiting: true });
    assert.deepEqual(await workActive({ claimed: "run-a", status: async () => "needs_human", list: async () => [] }), { runId: "run-a", state: "running", waiting: true });
    const route = read("app/api/talk/route.ts");
    assert.match(route, /reap: async \(runId\)/, "대화 API 가 거두는 길(같은 멈춤 함수 — 남의 일은 못 멈춘다)을 준다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-queued-ask-visible: all rules passed");
}
void main();
