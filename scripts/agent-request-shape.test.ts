import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_BRAIN_MODEL, createClaudeBrain, requestShapeProblems, toolResultTurn, type ClaudeCall } from "../lib/agent/run/claude-brain";
import { CostMeter, memoryLedger } from "../lib/agent/run/cost-meter";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, BrainInput, HistoryItem, Observation } from "../lib/agent/run/types";
import { FakeWeb } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * AI 에 보내는 요청 모양 규칙 — 가짜 AI 로 돈다(0원). 2026-12-06 실물 시험: 막힘 결과(is_error)에 화면 그림을 넣어 보내 다음 호출이 400 으로 죽었다.
 *   1) 검사기(requestShapeProblems)는 어긴 요청을 실제로 잡는다(빈 검사가 아니다)
 *   2) 두뇌가 지난 걸음의 결과로 보낼 수 있는 모든 모양(막힘 · 없는 주소 · 내부 주소 · 손님 거절 · 허용 밖 이동 · 우회 · 결제 오류 · 손님에게 넘김 · 여러 tool_use · 못 하는 행동 · 화면 요청)에서
 *      모든 요청이 규칙을 지킨다 — is_error 결과에는 글만, 화면 그림은 결과 블록 밖(같은 차례)으로 옮겨져 사라지지 않는다
 *   3) 엔진째로: 승인 카드에서 손님이 [취소]한 뒤 다음 AI 요청도 규칙을 지킨다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const usage = { input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } as unknown as Anthropic.Usage;
let serial = 0;
const use = (name: string, input: Record<string, unknown>, computer = false) => ({ type: "tool_use", id: `toolu_${++serial}`, name, input, ...(computer ? { toolset_name: "computer" } : {}) }) as unknown as Anthropic.ToolUseBlock;
const reply = (blocks: Anthropic.ContentBlock[]): Anthropic.Message => ({ id: "msg", type: "message", role: "assistant", model: CLAUDE_BRAIN_MODEL, content: blocks, stop_reason: "tool_use", stop_sequence: null, usage } as unknown as Anthropic.Message);
function fakeClaude(replies: Array<() => Anthropic.Message>) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const call: ClaudeCall = async (params) => { requests.push(JSON.parse(JSON.stringify(params)) as Anthropic.MessageCreateParamsNonStreaming); return replies[Math.min(requests.length - 1, replies.length - 1)](); };
  return { call, requests };
}
const meter = () => { const item = new CostMeter({ store: memoryLedger(), model: CLAUDE_BRAIN_MODEL, limits: {} }); item.begin("run-shape", "시험"); return item; };
function png(width = 412, height = 640): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(32);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width); new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}
const screen = (): Observation => ({ url: "https://shop.example/item", title: "", text: "상품", elements: [{ label: "카트에 넣기", kind: "link", rect: { x: 0, y: 0, w: 100, h: 40 } }], focused: null, screenshot: png() });
const inputOf = (history: HistoryItem[]): BrainInput => ({ goal: "상품을 찾아 줘", vault: FULL_VAULT, sealed: [], observation: screen(), history });
const click: AgentAction = { kind: "click", x: 10, y: 10 };
const lastUser = (request: Anthropic.MessageCreateParamsNonStreaming) => request.messages[request.messages.length - 1].content as unknown as Array<Record<string, unknown>>;

/** 지난 걸음의 결과로 두뇌가 받을 수 있는 모든 모양 — 오류(is_error)가 되는 것과 되지 않는 것 */
const OUTCOMES: Array<{ name: string; error: boolean; history: (action: AgentAction) => HistoryItem[] }> = [
  { name: "안전 막힘", error: true, history: (action) => [{ by: "agent", action, outcome: "blocked", reason: "막힘" }] },
  { name: "없는 주소", error: true, history: () => [{ by: "agent", action: { kind: "navigate", url: "https://no-such.example/" }, outcome: "blocked", reason: "없는 주소예요", fail: "no_such_host" }] },
  { name: "내부 주소", error: true, history: () => [{ by: "agent", action: { kind: "navigate", url: "https://rebind.example/" }, outcome: "blocked", reason: "내부 주소는 열지 않아요", fail: "internal_address" }] },
  { name: "이름 풀이 오류", error: true, history: () => [{ by: "agent", action: { kind: "navigate", url: "https://slow.example/" }, outcome: "blocked", reason: "주소를 지금 확인하지 못했어요", fail: "host_lookup" }] },
  { name: "손님 거절(승인 카드 [취소])", error: true, history: (action) => [{ by: "agent", action, outcome: "asked" }, { by: "customer", said: "declined", label: "카트에 넣기" }] },
  { name: "허용 밖 이동", error: true, history: () => [{ by: "engine", did: "left", reason: "내부 주소는 열지 않아요" }] },
  { name: "우회", error: true, history: () => [{ by: "engine", did: "detour", site: "shop.example" }] },
  { name: "결제 오류 글", error: true, history: () => [{ by: "engine", did: "payment", state: "error", note: "오류" } as HistoryItem] },
  { name: "결제 모름", error: true, history: () => [{ by: "engine", did: "payment", state: "unknown" } as HistoryItem] },
  { name: "안전이 손님에게 넘김", error: true, history: (action) => [{ by: "agent", action, outcome: "asked", reason: "되돌릴 수 없는 버튼" }, { by: "human", reason: "submit" }] },
  { name: "됨", error: false, history: (action) => [{ by: "agent", action, outcome: "ok" }] },
  { name: "승인받고 엔진이 누름", error: false, history: (action) => [{ by: "agent", action, outcome: "asked" }, { by: "engine", did: "pressed", label: "보내기" }] },
];

async function main() {
  await rule("1) 검사기는 어긴 요청을 잡는다 — is_error 결과 안의 그림 · 결과 앞의 다른 블록 · 짝 없는 결과 · 답 없는 tool_use", async () => {
    const image = { type: "image", source: { type: "base64", media_type: "image/png", data: "AA==" } };
    const bad = (content: unknown[], tool = "toolu_x") => ({ messages: [{ role: "user", content: "시작" }, { role: "assistant", content: [{ type: "tool_use", id: tool, name: "open_url", input: {} }] }, { role: "user", content }] }) as unknown as Anthropic.MessageCreateParamsNonStreaming;
    assert.ok(requestShapeProblems(bad([{ type: "tool_result", tool_use_id: "toolu_x", is_error: true, content: [{ type: "text", text: "막힘" }, image] }])).some((line) => line.includes("is_error")), "is_error 결과 안의 그림");
    assert.ok(requestShapeProblems(bad([{ type: "text", text: "화면" }, { type: "tool_result", tool_use_id: "toolu_x", content: "ok" }])).length > 0, "결과 앞의 글");
    assert.ok(requestShapeProblems(bad([{ type: "text", text: "화면" }])).length > 0, "답 없는 tool_use");
    assert.ok(requestShapeProblems(bad([{ type: "tool_result", tool_use_id: "toolu_x", content: "ok" }, { type: "tool_result", tool_use_id: "toolu_y", content: "ok" }])).length > 0, "짝 없는 결과");
    assert.deepEqual(requestShapeProblems(bad([{ type: "tool_result", tool_use_id: "toolu_x", is_error: true, content: [{ type: "text", text: "막힘" }] }, image])), [], "글만 든 오류 결과 + 뒤의 그림은 맞는 모양");
    // 고치는 쪽: 오류 결과 안의 그림을 결과 뒤로 옮긴다(그림은 사라지지 않는다)
    const fixed = toolResultTurn([{ type: "tool_result", tool_use_id: "toolu_x", is_error: true, content: [{ type: "text", text: "막힘" }, image] } as Anthropic.ToolResultBlockParam]);
    assert.deepEqual(fixed.map((block) => block.type), ["tool_result", "image"]);
  });

  await rule("2) 지난 걸음의 결과가 무엇이든 다음 요청은 모양 규칙을 지킨다(오류 결과에는 글만 · 그림은 결과 밖에 남는다)", async () => {
    for (const outcome of OUTCOMES) {
      const { call, requests } = fakeClaude([() => reply([use("left_click", { coordinate: [10, 10] }, true)]), () => reply([use("give_up", { reason: "끝" })])]);
      const brain = createClaudeBrain({ call, meter: meter(), allow: ["shop.example"], screen: { width: 412, height: 640 } });
      assert.deepEqual(await brain.next(inputOf([])), click, outcome.name);
      await brain.next(inputOf(outcome.history(click)));
      assert.equal(requests.length, 2, outcome.name);
      for (const request of requests) assert.deepEqual(requestShapeProblems(request), [], `${outcome.name}: ${requestShapeProblems(request).join(" / ")}`);
      const turn = lastUser(requests[1]);
      const result = turn.find((block) => block.type === "tool_result")!;
      assert.equal(result.is_error === true, outcome.error, `${outcome.name}: is_error`);
      assert.ok(JSON.stringify(turn).includes('"image"'), `${outcome.name}: 화면 그림이 같은 차례에 남는다`);
    }
  });

  await rule("2) 한 답에 tool_use 여럿 · 못 하는 행동 · 화면 요청도 모양 규칙을 지킨다", async () => {
    const { call, requests } = fakeClaude([
      () => reply([use("key", { text: "ctrl+a" }, true)]),
      () => reply([use("screenshot", {}, true)]),
      () => reply([use("left_click", { coordinate: [10, 10] }, true), use("type", { text: "책" }, true)]),
      () => reply([use("give_up", { reason: "끝" })]),
    ]);
    const brain = createClaudeBrain({ call, meter: meter(), allow: ["shop.example"] });
    assert.deepEqual(await brain.next(inputOf([])), click);
    await brain.next(inputOf([{ by: "agent", action: click, outcome: "blocked", reason: "막힘" }]));
    assert.equal(requests.length, 4);
    for (const request of requests) assert.deepEqual(requestShapeProblems(request), [], requestShapeProblems(request).join(" / "));
  });

  await rule("3) 엔진째로 — 승인 카드에서 [취소]한 뒤 다음 AI 요청도 모양 규칙을 지키고, 그 버튼은 눌리지 않는다", async () => {
    class ShotWeb extends FakeWeb { async screenshot() { return png(); } }
    const SHOP = "https://shop.example/";
    const web = new ShotWeb({ [SHOP]: { text: "상품 쪽", elements: [{ label: "카트에 넣기", kind: "link", to: `${SHOP}cart` }] }, [`${SHOP}cart`]: { text: "카트" } });
    const { call, requests } = fakeClaude([
      () => reply([use("open_url", { url: SHOP })]),
      () => { const at = web.spot("카트에 넣기"); return reply([use("left_click", { coordinate: [at.x, at.y] }, true)]); },
      () => reply([use("give_up", { reason: "담지 않고 멈췄어요" })]),
    ]);
    const run = new AgentRun({ id: "run-shape", task: { goal: "책을 카트에 담기 직전까지", start: SHOP }, vault: FULL_VAULT, brain: createClaudeBrain({ call, meter: meter(), allow: ["shop.example"] }), driver: web, stepDelayMs: 0, sleep: async () => {} });
    const state = await run.start();
    assert.equal(state.status, "needs_human", "카트에 넣기 앞에서 승인 카드");
    assert.equal(state.request?.kind, "approve");
    const calledBefore = requests.length;
    assert.equal(await run.answer(state.request!.id, { action: "decline" }), true);
    // 되돌리기 어려운 단추 카드의 [취소] = 브라우저를 닫고 끝(2026-12-06 행동 측정 2-다 · scripts/engine-reply-shape.test.ts ③) — AI 를 다시 부르지 않는다
    assert.equal(requests.length, calledBefore, "단추 카드 거절 뒤에는 AI 를 다시 부르지 않는다");
    for (const request of requests) assert.deepEqual(requestShapeProblems(request), [], requestShapeProblems(request).join(" / "));
    assert.ok(!web.agent("click").some((item) => item.label === "카트에 넣기"), "거절한 버튼은 눌리지 않았다");
    assert.equal(run.state.status, "stopped");

    // 단계 카드(다 물어보기)의 [취소] — 그 걸음만 하지 않고 이어 간다: 다음 AI 요청도 모양 규칙을 지키고 '안 했다'를 오류 결과로 받는다
    const web2 = new ShotWeb({ [SHOP]: { text: "상품 쪽", elements: [{ label: "자세히 보기", kind: "link", to: `${SHOP}more` }] }, [`${SHOP}more`]: { text: "자세히" } });
    const script = [
      () => reply([use("open_url", { url: SHOP })]),
      () => { const at = web2.spot("자세히 보기"); return reply([use("left_click", { coordinate: [at.x, at.y] }, true)]); },
      () => reply([use("give_up", { reason: "자세히 보기를 열지 않아서 멈췄어요." })]),
    ];
    const second = fakeClaude(script);
    const run2 = new AgentRun({ id: "run-shape-2", task: { goal: "상품을 찾아 줘", start: SHOP }, vault: FULL_VAULT, brain: createClaudeBrain({ call: second.call, meter: meter(), allow: ["shop.example"] }), driver: web2, stepDelayMs: 0, sleep: async () => {}, autonomy: "ask_all" });
    const asked = await run2.start();
    assert.equal(asked.request?.kind, "approve", `단계 카드 — ${asked.status}`);
    assert.equal(await run2.answer(asked.request!.id, { action: "decline" }), true);
    assert.equal(second.requests.length, script.length, "단계 카드 거절 뒤 AI 를 다시 불러 대본 끝(give_up)까지 갔다");
    for (const request of second.requests) assert.deepEqual(requestShapeProblems(request), [], requestShapeProblems(request).join(" / "));
    const result = lastUser(second.requests[script.length - 1]).find((block) => block.type === "tool_result")!;
    assert.equal(result.is_error, true); assert.match(JSON.stringify(result.content), /said no/);
    assert.equal(run2.state.status, "failed");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nagent request shape rules ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
