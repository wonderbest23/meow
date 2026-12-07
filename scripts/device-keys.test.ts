import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { Window } from "happy-dom";
import * as protocol from "../lib/agent/device/protocol";
import { createDeviceBridge, type DeviceBrowserPlugin, type DeviceOutgoing } from "../lib/agent/device/bridge";
import { DeviceBrowserDriver } from "../lib/agent/device/driver";
import { PAGE_AGENT_SOURCE } from "../lib/agent/device/page-agent";
import * as brainModule from "../lib/agent/run/claude-brain";
import { CLAUDE_BRAIN_MODEL, createClaudeBrain, mapKey, type ClaudeCall } from "../lib/agent/run/claude-brain";
import { CostMeter, memoryLedger } from "../lib/agent/run/cost-meter";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, Brain, BrainInput, HistoryItem } from "../lib/agent/run/types";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * 휴대폰 안 브라우저(기기 길)의 키 — 두뇌가 낼 수 있는 키 전부에 대해 일반 규칙. 실제 AI · 실제 앱 · 네트워크 0.
 *   그날(2026-12-07 앞): 두뇌가 Delete · Home · End · Space · PageUp · PageDown 을 누르면 기기 쪽 표(DEVICE_KEYS)가 그 걸음을 말없이 버려
 *   작업 서버가 20초를 기다린 뒤 걸음 실패 → 일 전체가 '화면 오류'로 끝났다.
 *   ① 끝남     두뇌 키 집합(claude-brain mapKey 가 내는 모든 이름 + 글자 하나) 각각이, 예전 앱 · 새 앱 모두에서 기다림 없이 처리되거나 즉시 '못 씀'
 *   ② 답함     기기 쪽 다리는 받은 걸음마다 답한다 — 표에서 걸러진 걸음도 말없이 버리지 않고 곧바로 refused
 *   ③ 웹만으로  예전 앱(화면 스크립트 1판)에서도 웹 걸음으로 되는 키는 한다 — PageUp/PageDown = 위아래 넘기기, Space = 글자 ' '. 못 하는 키는 기기에 보내지 않는다
 *   ④ 새 앱    화면 스크립트 2판(다음 앱 빌드)은 하는 키를 알리고(keys) Delete · Home · End · Space · PageUp · PageDown 을 실제로 한다 — 비밀 칸은 그대로 막는다
 *   ⑤ 엔진     못 쓰는 키는 일을 죽이지 않는다 — 걸음 결과 unavailable 로 두뇌에 알리고 일이 이어진다(Claude 두뇌에는 오류 결과 · code unavailable)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const ticks = async (n: number) => { for (let i = 0; i < n; i++) await tick(); };

/** 두뇌가 낼 수 있는 키 전부 — claude-brain 의 키 이름표(KEY_NAMES)를 mapKey 로 통과시킨 값 + 방향키 · F 키 + 글자 하나 몇 개 */
function brainKeys(): string[] {
  const names = (brainModule as unknown as { KEY_NAMES?: Record<string, string> }).KEY_NAMES;
  assert.ok(names && Object.keys(names).length > 0, "claude-brain 이 키 이름표(KEY_NAMES)를 내보낸다 — 시험이 같은 표를 읽는다");
  const out = new Set<string>();
  for (const raw of [...Object.keys(names), "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", ...Array.from({ length: 100 }, (_, n) => `F${n}`), "a", "Z", "7", ".", "가", " "]) {
    const key = mapKey(raw);
    if (key) out.add(key);
  }
  for (const must of ["Delete", "Home", "End", "Space", "PageUp", "PageDown", "F5"]) assert.ok(out.has(must), `두뇌 키 집합에 ${must}`);
  return [...out];
}

/* ── 가짜 앱 부품 — 예전 앱(화면 스크립트 1판: keys 를 알리지 않음) · 새 앱(keys 알림) ── */
function fakePlugin(keys: readonly string[] | null) {
  const ran: Array<{ op: string; args: Record<string, unknown> }> = [];
  const plugin: DeviceBrowserPlugin = {
    async open() { return { width: 412, height: 640 }; },
    async navigate() { return { ok: true }; },
    async run({ op, args }) {
      ran.push({ op, args });
      if (op === "read") return { result: JSON.stringify({ url: "https://shop.example/", title: "가게", text: "가게 첫 화면", elements: [], focused: null, ...(keys ? { keys } : {}) }) };
      if (op === "where") return { result: JSON.stringify({ url: "https://shop.example/", title: "가게", ...(keys ? { keys } : {}) }) };
      return { result: JSON.stringify({ ok: true }) };
    },
    async turn() {}, async pause() {}, async shot() { return { jpeg: "" }; }, async show() {}, async hide() {}, async close() {},
    addListener() { return { remove() {} }; },
  };
  return { plugin, ran };
}
/** 드라이버 ↔ 다리 ↔ 가짜 앱 부품. 시계는 멈춰 있다(기다림 타이머는 절대 울리지 않는다 — 기다리는 걸음은 '매달림'으로 드러난다) */
function wire(keys: readonly string[] | null) {
  const { plugin, ran } = fakePlugin(keys);
  const sent: unknown[] = [];
  const timers: Array<{ ms: number; off: boolean }> = [];
  const driver = new DeviceBrowserDriver({ size: { width: 412, height: 640 }, schedule: (_fn, ms) => { const item = { ms, off: false }; timers.push(item); return () => { item.off = true; }; } });
  const bridge = createDeviceBridge(plugin, (message: DeviceOutgoing) => { setImmediate(() => driver.receive(message)); }, { shrink: null, blank: null });
  driver.link((command) => { sent.push(command); bridge.handle(JSON.parse(JSON.stringify(command))); });
  return { driver, bridge, ran, sent, timers };
}
const unavailable = (error: unknown) => (error as { name?: string })?.name === "KeyUnavailableError";
async function press(driver: DeviceBrowserDriver, key: string): Promise<string> {
  return Promise.race([
    driver.key(key).then(() => "done", (error: unknown) => (unavailable(error) ? "unavailable" : `error:${error instanceof Error ? error.message : String(error)}`)),
    ticks(60).then(() => "hang"),
  ]);
}

/* ── happy-dom 화면(새 화면 스크립트 그대로) ── */
function page(html: string) {
  const window = new Window({ url: "https://shop.example/", width: 412, height: 640 });
  const win = window as unknown as { eval(code: string): unknown; document: Document };
  win.document.body.innerHTML = html;
  const agent = win.eval(PAGE_AGENT_SOURCE) as (op: string, args?: Record<string, unknown>) => string;
  return { window, doc: win.document, run: (op: string, args?: Record<string, unknown>) => JSON.parse(agent(op, args ?? {})) as Record<string, unknown> };
}

/* ── 가짜 Claude ── */
let serial = 0;
const usage = { input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } as unknown as Anthropic.Usage;
const use = (name: string, input: Record<string, unknown>, computer = false): Anthropic.ToolUseBlock => ({ type: "tool_use", id: `toolu_${++serial}`, name, input, ...(computer ? { toolset_name: "computer" } : {}) } as unknown as Anthropic.ToolUseBlock);
const reply = (blocks: Anthropic.ContentBlock[]): Anthropic.Message => ({ id: "msg", type: "message", role: "assistant", model: CLAUDE_BRAIN_MODEL, content: blocks, stop_reason: "tool_use", stop_sequence: null, usage } as unknown as Anthropic.Message);

async function main() {
  const keys = brainKeys();
  const allDeviceKeys = (protocol as unknown as { DEVICE_KEYS: readonly string[] }).DEVICE_KEYS;

  await rule("① 두뇌 키 전부 — 예전 앱 · 새 앱 모두 기다림 없이 처리되거나 즉시 '못 씀'(어느 키도 매달려 일을 죽이지 않는다)", async () => {
    for (const [name, announce] of [["예전 앱", null], ["새 앱", allDeviceKeys]] as const) {
      const { driver } = wire(announce);
      await driver.read();
      const bad: string[] = [];
      for (const key of keys) { const got = await press(driver, key); if (got !== "done" && got !== "unavailable") bad.push(`${JSON.stringify(key)}=${got}`); }
      assert.deepEqual(bad, [], `${name}: ${bad.join(", ")}`);
      await driver.close();
    }
  });

  await rule("① 기기에 보내는 키 걸음은 모두 기기 쪽 표(cleanDeviceCommand)를 지난다 — 드라이버와 다리의 표가 하나", async () => {
    for (const announce of [null, allDeviceKeys]) {
      const { driver, sent } = wire(announce);
      await driver.read();
      for (const key of keys) await press(driver, key);
      const rejected = sent.filter((command) => !protocol.cleanDeviceCommand(command)).map((command) => JSON.stringify(command));
      assert.deepEqual(rejected, [], "다리가 거르는 걸음을 보내지 않는다");
      await driver.close();
    }
  });

  await rule("② 다리는 받은 걸음마다 답한다 — 표에서 걸러진 걸음(모르는 키 · 너무 긴 글)도 곧바로 refused", async () => {
    const { plugin } = fakePlugin(null);
    const out: DeviceOutgoing[] = [];
    const bridge = createDeviceBridge(plugin, (message) => out.push(message), { shrink: null, blank: null });
    bridge.handle({ seq: 5, op: "key", args: { key: "F5" } });
    bridge.handle({ seq: 6, op: "type", args: { text: "가".repeat(protocol.DEVICE_LIMITS.typeText + 1) } });
    bridge.handle({ seq: 7, op: "key", args: { key: "Enter" } });
    bridge.handle({ op: "key", args: { key: "F5" } });
    await ticks(20);
    assert.deepEqual(out.filter((message) => "seq" in message && message.seq !== 7), [{ seq: 5, ok: false, error: "refused" }, { seq: 6, ok: false, error: "refused" }]);
    assert.ok(out.some((message) => "seq" in message && message.seq === 7 && message.ok), "되는 걸음은 그대로 한다");
    assert.equal(out.length, 3, "번호가 없는 말에는 답할 곳이 없다(그대로 버린다)");
    bridge.dispose();
  });

  await rule("③ 예전 앱 — PageDown/PageUp 은 위아래 넘기기, Space 는 글자 ' ', Delete · Home · End · F 키는 기기에 보내지 않고 즉시 '못 씀'", async () => {
    const { driver, sent } = wire(null);
    await driver.read();
    const before = sent.length;
    assert.equal(await press(driver, "PageDown"), "done");
    assert.equal(await press(driver, "PageUp"), "done");
    assert.equal(await press(driver, "Space"), "done");
    const steps = sent.slice(before) as Array<{ seq: number; op: string; args?: Record<string, unknown> }>;
    assert.equal(steps[0].op, "scroll"); assert.ok(Number(steps[0].args!.dy) >= 300, `PageDown 은 아래로 거의 한 화면: ${JSON.stringify(steps[0])}`);
    assert.equal(steps[1].op, "scroll"); assert.ok(Number(steps[1].args!.dy) <= -300, "PageUp 은 위로");
    assert.deepEqual(steps[2], { seq: steps[2].seq, op: "key", args: { key: " " } });
    const mark = sent.length;
    for (const key of ["Delete", "Home", "End", "F5", "F12"]) assert.equal(await press(driver, key), "unavailable", key);
    assert.equal(sent.length, mark, "못 쓰는 키는 기기에 보내지 않는다");
    await driver.close();
  });

  await rule("④ 새 화면 스크립트 — 하는 키를 알리고(keys), 드라이버가 읽기에서 배워 그 키를 그대로 보낸다", async () => {
    const view = page(`<input id="q" value="abcd">`);
    const announced = view.run("where").keys as string[];
    assert.ok(Array.isArray(announced), "where 답에 keys");
    for (const key of ["Delete", "Home", "End", "Space", "PageUp", "PageDown", "Enter", "Tab", "Backspace", "Escape"]) assert.ok(announced.includes(key), `알린 키에 ${key}`);
    assert.deepEqual([...announced].sort(), [...allDeviceKeys].sort(), "알리는 키 = 기기 쪽 표(DEVICE_KEYS)");
    await view.window.happyDOM.close();
    const { driver, sent } = wire(allDeviceKeys);
    await driver.read();
    const mark = sent.length;
    for (const key of ["Delete", "Home", "End"]) assert.equal(await press(driver, key), "done", key);
    assert.deepEqual((sent.slice(mark) as Array<{ op: string; args?: { key?: string } }>).map((command) => `${command.op}:${command.args?.key}`), ["key:Delete", "key:Home", "key:End"]);
    await driver.close();
  });

  await rule("④ 새 화면 스크립트 — Delete 는 커서 뒤 글자를, Home/End 는 커서를 맨 앞/끝으로, Space 는 칸에 빈칸 · 비밀 칸의 Delete 는 막는다", async () => {
    const view = page(`<input id="q" value="abcd"><input id="pw" type="password" value="xy"><div style="height:3000px"></div>`);
    const q = view.doc.getElementById("q") as HTMLInputElement;
    q.focus(); q.setSelectionRange(1, 1);
    assert.equal(view.run("key", { key: "Delete" }).ok, true); assert.equal(q.value, "acd", "커서 뒤 한 글자");
    view.run("key", { key: "Home" }); view.run("type", { text: "X" }); assert.equal(q.value, "Xacd", "Home 뒤 넣으면 맨 앞");
    view.run("key", { key: "End" }); view.run("type", { text: "Y" }); assert.equal(q.value, "XacdY", "End 뒤 넣으면 맨 끝");
    view.run("key", { key: "Space" }); assert.equal(q.value, "XacdY ", "Space 는 빈칸 하나");
    const pw = view.doc.getElementById("pw") as HTMLInputElement;
    pw.focus(); pw.setSelectionRange(0, 0);
    assert.deepEqual(view.run("key", { key: "Delete" }), { ok: false, why: "secret" }); assert.equal(pw.value, "xy", "비밀 칸은 그대로");
    await view.window.happyDOM.close();
  });

  await rule("⑤ 엔진 — 기기에서 못 쓰는 키는 일을 죽이지 않는다: 걸음 결과 unavailable 로 두뇌에 알리고 다음 걸음으로 이어 '끝남'", async () => {
    const { driver } = wire(null);
    const seen: BrainInput[] = [];
    const plan: AgentAction[] = [{ kind: "key", key: "Delete" }, { kind: "key", key: "F5" }, { kind: "key", key: "PageDown" }, { kind: "done", summary: "끝났어요" }];
    const brain: Brain = { wantsScreenshot: false, async next(input) { seen.push(structuredClone(input)); return plan.shift() ?? { kind: "done", summary: "끝났어요" }; } };
    const run = new AgentRun({ id: "run-keys", task: { goal: "가게 화면 살펴보기", start: "https://shop.example/" }, vault: FULL_VAULT, brain, driver, stepDelayMs: 0, sleep: async () => {}, autonomy: "max_auto" });
    void run.start().catch(() => {});
    for (let i = 0; i < 400 && run.state.status === "running"; i++) await tick();
    assert.equal(run.state.status, "done", `일이 끝까지 간다(지금 ${run.state.status})`);
    const after = (n: number) => seen[n]?.history.at(-1) as Extract<HistoryItem, { by: "agent" }> | undefined;
    assert.equal(after(1)?.outcome, "unavailable", "Delete 뒤 두뇌가 본 결과 = unavailable");
    assert.match(String(after(1)?.reason), /Delete/, "까닭에 키 이름");
    assert.equal(after(2)?.outcome, "unavailable", "F5 도");
    assert.equal(after(3)?.outcome, "ok", "PageDown 은 넘기기로 했다");
  });

  await rule("⑤ Claude 두뇌 — unavailable 걸음의 결과는 오류(is_error) · code unavailable · 키를 못 썼다는 말", async () => {
    const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
    const replies = [reply([use("key", { text: "Delete" }, true)]), reply([use("finish", { summary: "끝" })])];
    const call: ClaudeCall = async (params) => { requests.push(JSON.parse(JSON.stringify(params)) as Anthropic.MessageCreateParamsNonStreaming); return replies[Math.min(requests.length - 1, replies.length - 1)]; };
    const meter = new CostMeter({ store: memoryLedger(), model: CLAUDE_BRAIN_MODEL, limits: {} }); meter.begin("run-1", "시험");
    const traces: Array<{ type: string; code?: string }> = [];
    const brain = createClaudeBrain({ call, meter, allow: ["shop.example"], onTrace: (item) => traces.push(item as { type: string; code?: string }) });
    const input = (history: HistoryItem[]): BrainInput => ({ goal: "가게 화면 살펴보기", vault: FULL_VAULT, sealed: [], observation: { url: "https://shop.example/", title: "", text: "가게", elements: [], focused: null }, history });
    const first = await brain.next(input([]));
    assert.deepEqual(first, { kind: "key", key: "Delete" });
    const history = [{ by: "agent", action: first, outcome: "unavailable", reason: "the Delete key is not available in this browser" }] as unknown as HistoryItem[];
    await brain.next(input(history));
    const last = requests[1].messages.at(-1)!;
    const result = (last.content as Array<{ type: string; is_error?: boolean; content?: Array<{ type: string; text?: string }> }>).find((part) => part.type === "tool_result")!;
    assert.equal(result.is_error, true, "오류 결과");
    assert.match(String(result.content?.[0]?.text), /Delete/, "키 이름이 든 말");
    assert.ok(traces.some((item) => item.type === "result" && item.code === "unavailable"), "호출 기록의 결과 종류 = unavailable");
  });

  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\ndevice-keys 모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); });
