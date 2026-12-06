import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import { DEVICE_LIMITS, deviceReplyBytes, type DeviceCommand } from "../lib/agent/device/protocol";
import { fitReply, type DeviceOutgoing } from "../lib/agent/device/bridge";
import { DeviceBrowserDriver } from "../lib/agent/device/driver";
import { remoteLive, LIVE_STABLE_MS, type LiveEnv, type LiveHandlers } from "../lib/agent/remote/live";
import { AGENT_KEY_HEADER, signLiveToken } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { isFailLine } from "../lib/agent/run/fail-kinds";
import type { AgentAction, Brain } from "../lib/agent/run/types";
import { memorySummaries, readConfig, RunnerCore, type LiveSink, type PublicRun } from "./agent-runner/remote/core";
import { LIVE_MAX_PAYLOAD, liveDoor } from "./agent-runner/remote/main";

/*
 * 기기 일은 한도 안에 끝난다 — 2026-12-07 운영 버그(아이폰 앱 · 교보문고 장바구니 담기, where=device)에서 어긴 일반 규칙들. 실제 AI · 실제 사이트 · 앱 0.
 *   그날: 기기가 보낸 화면 그림 · 화면 읽기 답이 작업 서버 통로 상한(8KB)을 넘어 통로가 닫혔다(1009) → 화면이 1초 뒤 다시 붙음 → 드라이버가 같은 걸음을 다시 보내며
 *         기다림 시계를 처음부터 다시 돌림 → 한도(20초)가 영영 차지 않아 6분 넘게 running, 걸음은 '작업을 시작했어요' 하나, 분당 47번 새로 붙음.
 *   ① 끝남      붙은 기기가 걸음에 답하지 못하면(답이 통로에서 사라짐) 다시 붙기를 되풀이해도 그 걸음의 기다림 안에 실패하고 일이 끝난다 — 영영 running 없음,
 *               결과 차례는 실패 표의 한 줄(막힘 아님 · 서버로 다시 시작 안 함 — lib/agent/where.ts DEVICE_GONE)
 *   ② 통로      기기가 보낼 수 있는 가장 큰 답(화면 그림 · 화면 읽기)이 기기 작업의 기기 통로를 실제로 지난다 · 기기 아닌 통로는 8KB 그대로 ·
 *               기기는 상한보다 큰 답을 보내지 않는다(통로를 끊지 않게)
 *   ③ 연결 수    같은 일 · 같은 화면이 붙자마자 끊기는 통로를 1초마다 새로 만들지 않는다(간격을 늘려 간다) · 입장권을 새로 받아도 살아 있는 통로는 그대로
 *   ④ 맞물림 없음 기기 일 시작은 앱이 붙기를 기다리지 않고 곧바로 돌아온다(대화 차례가 먼저 끝나고, 앱은 나중에 붙어 걸음을 받는다) · 붙기 전에는 실패하지 않고 기다린다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const KEY = `runner-key-DEV-${"k".repeat(40)}`;
const ORIGIN = "https://oneulstart.com";
const OWNER = "DEV-owner-b".padEnd(32, "x");
/** 그날의 박자 — 통로가 닫히고 다시 붙기까지 약 1.2초 */
const RELINK_MS = 1_200;
/** 실제 사이트 첫 화면의 읽기 답 크기(글 6천 자 · 한글) — 8KB 를 넘는다 */
const BIG_READ = { url: "https://shop.example/", title: "가게", text: "가".repeat(6_000), elements: [] };

/* ── 가짜 시계 ── */
function fakeClock(start = Date.parse("2026-12-07T03:00:00Z")) {
  const clock = { at: start };
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  const schedule = (fn: () => void, ms: number) => { const item = { fn, at: clock.at + ms, off: false }; timers.push(item); return () => { item.off = true; }; };
  const advance = async (ms: number) => {
    const until = clock.at + ms;
    for (;;) {
      const next = timers.filter((item) => !item.off && item.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      clock.at = Math.max(clock.at, next.at); next.off = true; next.fn();
      for (let i = 0; i < 5; i++) await tick();
    }
    clock.at = until;
    for (let i = 0; i < 20; i++) await tick();
  };
  return { clock, now: () => clock.at, schedule, advance };
}

/* ── 작업 서버(core) — 서버 크롬을 띄우지 않는다 ── */
function runner() {
  const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "sk-ant-DEV", AGENT_ALLOWED_ORIGINS: ORIGIN });
  assert.ok(config.ok);
  const t = fakeClock();
  let brainCalls = 0;
  const brain: Brain = { wantsScreenshot: false, async next(): Promise<AgentAction> { brainCalls++; return { kind: "scroll", dy: 300 }; } };
  const core = new RunnerCore({
    config: config.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: t.now, schedule: t.schedule,
    createDriver: async () => { throw new Error("서버 크롬을 띄우면 안 된다"); }, createBrain: () => brain, sealedFor: () => { throw new Error("기기 작업은 금고를 쓰지 않는다"); },
  });
  const call = (method: string, path: string, body?: unknown) => core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null }).then((reply) => reply as { status: number; body: Record<string, unknown> });
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).body as unknown as PublicRun;
  /**
   * 앱 하나를 붙인다 — 걸음에 답하되, 답이 통로 상한(limit)을 넘으면 그날처럼 통로가 닫히고(답은 사라짐) RELINK_MS 뒤 새로 붙는다.
   * 다시 붙은 수를 센다
   */
  const app = (runId: string, limit: number, answer: (command: DeviceCommand) => unknown) => {
    const seen = { attaches: 0, dropped: 0 };
    let stopped = false;
    const attach = async () => {
      if (stopped) return;
      const auth = await core.authorizeLive({ path: `/runs/${runId}/live`, token: await signLiveToken(KEY, { runId, owner: OWNER }, Math.floor(t.clock.at / 1000), 300), origin: ORIGIN });
      if (!auth.ok) { stopped = true; return; }
      seen.attaches++;
      let open = true;
      const holder: { session: ReturnType<typeof core.attach> | null } = { session: null };
      const drop = () => { if (!open) return; open = false; seen.dropped++; holder.session?.detach(); t.schedule(() => { void attach(); }, RELINK_MS); };
      const sink: LiveSink = {
        send: (message) => {
          if (message.event !== "device" || !open) return;
          const command = message.data as DeviceCommand;
          const reply = { seq: command.seq, ok: true as const, result: answer(command) };
          // 앱 → 작업 서버 한 줄 — 상한을 넘으면 그 통로는 닫힌다(ws 의 maxPayload · 1009)
          setImmediate(() => { if (!open) return; if (deviceReplyBytes(reply) > limit) drop(); else holder.session?.onMessage({ ...reply, type: "device" }); });
        },
        close: () => { open = false; stopped = true; },
      };
      holder.session = core.attach(runId, (auth as { exp: number }).exp, sink, { bin: true, view: true, device: true });
    };
    void attach();
    return { seen, stop: () => { stopped = true; } };
  };
  const start = () => call("POST", "/runs", { owner: OWNER, goal: "가게에서 책 한 권을 장바구니에 담아 줘", startUrl: "https://shop.example/", where: "device", viewport: { width: 412, height: 640 } });
  return { core, t, call, state, app, start, get brainCalls() { return brainCalls; } };
}

const answerWith = (read: unknown) => (command: DeviceCommand): unknown => {
  if (command.op === "open") return { width: 412, height: 640 };
  if (command.op === "where") return { url: "https://shop.example/", title: "가게" };
  if (command.op === "read") return read;
  if (command.op === "shot") return { jpeg: "" };
  return { ok: true };
};

async function main() {
  await rule("① 기기 일 — 답이 통로에서 사라지고 1.2초마다 다시 붙어도 그 걸음의 기다림 안에 끝난다(다시 붙기가 기다림 시계를 처음부터 다시 돌리지 않는다)", async () => {
    const h = runner();
    const started = await h.start();
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const runId = String(started.body.runId);
    // 그날처럼 — 화면 읽기 답이 8KB 통로를 넘는다(통로가 닫히고 다시 붙기를 되풀이)
    const device = h.app(runId, LIVE_MAX_PAYLOAD, answerWith(BIG_READ));
    let endedAt: number | null = null;
    const startAt = h.t.clock.at;
    for (let spent = 0; spent < 10 * 60_000 && endedAt === null; spent += 500) {
      await h.t.advance(500);
      if ((await h.state(runId)).status !== "running") endedAt = h.t.clock.at;
    }
    device.stop();
    assert.ok(device.seen.dropped >= 3, `그날처럼 통로가 여러 번 닫히고 다시 붙었다(${device.seen.dropped}번)`);
    assert.ok(endedAt !== null, "10분이 지나도 running — 다시 붙을 때마다 기다림이 처음부터 돈다");
    const took = endedAt - startAt;
    assert.ok(took <= DEVICE_LIMITS.stepMs + 2 * RELINK_MS, `걸음 하나의 기다림(${DEVICE_LIMITS.stepMs}ms) 안에 끝나야 한다 — ${took}ms 걸림`);
    const end = await h.state(runId);
    assert.equal(end.status, "failed"); assert.ok(!end.blocked, "막힘(blocked)이 아니다 — 다른 길 · 서버로 다시 시작하지 않는다");
    assert.equal(h.brainCalls, 0, "화면을 못 읽었으니 AI 는 부르지 않았다");
    // 결과 차례 — 실패 표의 한 줄, 다시 시작 없음
    const { reportFollowUp } = await import("../lib/talk/continue");
    const restarted: unknown[] = [];
    const out = await reportFollowUp(end as never, { deviceBrowser: true, startDevice: async (spec) => { restarted.push(spec); return { ok: true as const, runId: "run-x" }; } });
    assert.equal(restarted.length, 0, "다시 시작하지 않는다");
    assert.ok(out && isFailLine(out.report.say) && !/\n/.test(out.report.say), `손님에게는 실패 표의 한 줄: ${out?.report.say}`);
  });

  await rule("① 드라이버 — 보낸 걸음은 다시 붙어 다시 보내도 처음 보낸 때부터 잰 기다림 안에 끝난다(읽기 · 위치 · 그림은 실패, 화면을 바꾸는 걸음은 다시 하지 않고 '모름'으로)", async () => {
    for (const op of ["read", "where", "shot", "goto"] as const) {
      const t = fakeClock();
      const driver = new DeviceBrowserDriver({ schedule: t.schedule, now: t.now });
      let sent = 0;
      driver.link(() => { sent++; });
      let failedAt: number | null = null;
      const startAt = t.clock.at;
      const step: Promise<unknown> = op === "read" ? driver.read() : op === "where" ? driver.url() : op === "shot" ? driver.screenshot() : driver.goto("https://shop.example/");
      step.then(() => { if (op === "goto") failedAt = t.clock.at; }, () => { failedAt = t.clock.at; });
      for (let spent = 0; spent < 5 * 60_000 && failedAt === null; spent += RELINK_MS) {
        await t.advance(RELINK_MS);
        driver.link(null); driver.link(() => { sent++; });
      }
      const limit = op === "goto" ? DEVICE_LIMITS.gotoMs : DEVICE_LIMITS.stepMs;
      assert.ok(failedAt !== null, `${op}: 5분이 지나도 기다림 — 다시 붙을 때마다 시계가 처음부터`);
      assert.ok(failedAt! - startAt <= limit + RELINK_MS, `${op}: ${limit}ms 안에 실패해야 한다 — ${failedAt! - startAt}ms`);
      assert.ok(sent >= 2, `${op}: 다시 붙은 기기에 걸음을 보냈다`);
    }
  });

  await rule("② 통로 — 기기가 보낼 수 있는 가장 큰 답(화면 그림 · 화면 읽기)이 기기 작업의 기기 통로를 실제로 지나고, 기기 아닌 통로는 8KB 그대로", async () => {
    // 고르는 곳 — 기기 작업 + 기기 앱일 때만 큰 통로
    assert.equal(liveDoor(true, true), "device");
    for (const [wants, run] of [[false, true], [true, false], [false, false]] as const) assert.equal(liveDoor(wants, run), "plain", `기기 앱 ${wants} · 기기 작업 ${run} → 8KB 통로`);
    const main = source("scripts/agent-runner/remote/main.ts");
    assert.match(main, /new WebSocketServer\(\{ noServer: true, maxPayload: LIVE_MAX_PAYLOAD, perMessageDeflate: false \}\)/, "기기 아닌 통로는 8KB 그대로");
    assert.match(main, /const deviceSockets = new WebSocketServer\(\{ noServer: true, maxPayload: DEVICE_LIMITS\.replyBytes, perMessageDeflate: false \}\)/, "기기 통로는 기기 답 상한");
    assert.match(main, /const door = liveDoor\(url\.searchParams\.get\("device"\) === "1", core\.deviceRun\(auth\.runId\)\) === "device" \? deviceSockets : sockets;\s*door\.handleUpgrade\(/, "붙을 때 liveDoor 로 고른 통로에 올린다");
    // 진짜 ws 통로 — 같은 상한으로 열고 가장 큰 답을 보낸다
    const shot: DeviceOutgoing = { seq: 7, ok: true, result: { jpeg: "A".repeat(DEVICE_LIMITS.shot) } };
    const read: DeviceOutgoing = { seq: 8, ok: true, result: BIG_READ };
    assert.ok(deviceReplyBytes(read) > LIVE_MAX_PAYLOAD, "실제 사이트 읽기 답은 8KB 를 넘는다(그날 통로가 닫힌 까닭)");
    const server = createServer();
    const plain = new WebSocketServer({ noServer: true, maxPayload: LIVE_MAX_PAYLOAD, perMessageDeflate: false });
    const device = new WebSocketServer({ noServer: true, maxPayload: DEVICE_LIMITS.replyBytes, perMessageDeflate: false });
    const got: number[] = [];
    server.on("upgrade", (req, socket, head) => {
      const url = new URL(req.url ?? "/", "http://runner");
      const door = liveDoor(url.searchParams.get("device") === "1", url.searchParams.get("run") === "device") === "device" ? device : plain;
      door.handleUpgrade(req, socket, head, (ws) => { ws.on("message", (data) => { got.push(String(data).length); }); ws.on("error", () => {}); });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const send = (query: string, message: DeviceOutgoing) => new Promise<{ closed: number | null }>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/?${query}`);
      let closed: number | null = null;
      ws.on("open", () => { ws.send(JSON.stringify({ ...message, type: "device" })); setTimeout(() => { ws.close(); }, 300); });
      ws.on("close", (code) => { closed = closed ?? code; resolve({ closed: code === 1005 || code === 1000 ? null : closed }); });
      ws.on("error", () => {});
    });
    try {
      got.length = 0;
      assert.equal((await send("device=1&run=device", shot)).closed, null, "화면 그림 답이 기기 통로를 지난다");
      assert.equal((await send("device=1&run=device", read)).closed, null, "화면 읽기 답이 기기 통로를 지난다");
      assert.equal(got.length, 2, "두 답을 모두 받았다");
      assert.equal((await send("run=device", read)).closed, 1009, "보기만 하는 화면(device=1 없음)은 8KB 그대로 — 넘으면 닫힌다");
      assert.equal((await send("device=1&run=server", read)).closed, 1009, "서버 브라우저 작업은 8KB 그대로");
    } finally {
      for (const ws of [...plain.clients, ...device.clients]) ws.terminate();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    // 기기는 상한보다 큰 답을 보내지 않는다 — 그림은 빈 그림, 나머지는 failed(통로를 끊지 않는다)
    const huge = { url: "https://shop.example/", title: "t", text: "", elements: Array.from({ length: 400 }, () => ({ label: "가".repeat(80), kind: "select", options: Array.from({ length: 40 }, () => "나".repeat(80)), rect: { x: 0, y: 0, w: 1, h: 1 } })) };
    const tooBigRead = fitReply({ seq: 9, op: "read" }, { seq: 9, ok: true, result: huge });
    assert.deepEqual(tooBigRead, { seq: 9, ok: false, error: "failed" });
    const tooBigShot = fitReply({ seq: 10, op: "shot" }, { seq: 10, ok: true, result: { jpeg: "A".repeat(DEVICE_LIMITS.replyBytes) } });
    assert.deepEqual(tooBigShot, { seq: 10, ok: true, result: { jpeg: "" } });
    assert.deepEqual(fitReply({ seq: 7, op: "shot" }, shot), shot, "상한 안의 답은 그대로");
    for (const reply of [tooBigRead, tooBigShot, fitReply({ seq: 8, op: "read" }, read)]) assert.ok(deviceReplyBytes(reply) <= DEVICE_LIMITS.replyBytes);
    assert.match(source("lib/agent/device/bridge.ts"), /send\(fitReply\(command, reply\)\)/, "기기 다리는 보내기 전에 fitReply 를 거친다");
  });

  await rule("③ 연결 수 — 붙자마자 끊기는 통로를 1초마다 새로 만들지 않는다 · 한동안 살아 있던 통로가 끊기면 1초 뒤 · 입장권을 새로 받아도 살아 있는 통로는 그대로", async () => {
    type FakeSocket = { url: string; readyState: number; onmessage: ((event: { data: unknown }) => void) | null; onclose: ((event: { code: number; reason: string }) => void) | null; onerror: (() => void) | null; send(data: string): void; close(): void };
    const make = () => {
      const t = fakeClock();
      const sockets: FakeSocket[] = [];
      let tokens = 0;
      const env: LiveEnv = {
        clock: { now: t.now, after: (fn, ms) => t.schedule(fn, ms) },
        socket: (url) => { const socket: FakeSocket = { url, readyState: 1, onmessage: null, onclose: null, onerror: null, send() {}, close() { this.readyState = 3; } }; sockets.push(socket); return socket; },
        fetch: (async () => { tokens++; return { status: 200, ok: true, json: async () => ({ live: { url: "wss://runner.test/runs/run-1/live", token: `t${tokens}` } }) }; }) as unknown as typeof fetch,
        document: { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} } as unknown as LiveEnv["document"],
        device: true,
      };
      const handlers: LiveHandlers = { onState() {}, onFrame() {}, onFields() {}, onLost() {}, onGone() {} };
      const link = remoteLive("run-1", { url: "wss://runner.test/runs/run-1/live", token: "first" }, env)(handlers);
      const greet = (socket: FakeSocket) => { socket.onmessage?.({ data: JSON.stringify({ event: "hello", data: { v: 2, tick: 20_000 } }) }); socket.onmessage?.({ data: JSON.stringify({ event: "state", data: { status: "running" } }) }); };
      const drop = (socket: FakeSocket, code: number) => { socket.readyState = 3; socket.onclose?.({ code, reason: "" }); };
      return { t, sockets, link, greet, drop };
    };
    // 그날 — 붙으면 hello · state 를 받고 곧 1009 로 닫힌다. 1분 동안 몇 번 새로 붙나
    const flap = make();
    await flap.t.advance(0);
    let handled = 0;
    for (let spent = 0; spent < 60_000; spent += 100) {
      while (handled < flap.sockets.length) { const socket = flap.sockets[handled++]; flap.greet(socket); await flap.t.advance(50); flap.drop(socket, 1009); }
      await flap.t.advance(100);
    }
    flap.link.close();
    assert.ok(flap.sockets.length <= 8, `붙자마자 끊기는 통로를 1분에 ${flap.sockets.length}번 새로 만들었다(그날 47번) — 간격을 늘려 가야 한다`);
    // 한동안(LIVE_STABLE_MS) 살아 있던 통로가 끊기면 1초 뒤 곧바로
    const steady = make();
    await steady.t.advance(0);
    steady.greet(steady.sockets[0]);
    for (let i = 0; i < 3; i++) { await steady.t.advance(LIVE_STABLE_MS); steady.sockets[0].onmessage?.({ data: JSON.stringify({ event: "tick" }) }); }
    const before = steady.sockets.length;
    assert.equal(before, 1, "입장권을 새로 받는 바퀴가 돌아도(5초 · 60초) 살아 있는 통로는 새로 만들지 않는다");
    steady.drop(steady.sockets[0], 1006);
    await steady.t.advance(1_000);
    assert.equal(steady.sockets.length, 2, "오래 살아 있던 통로가 끊기면 1초 뒤 다시 붙는다");
    steady.link.close();
  });

  await rule("④ 맞물림 없음 — 기기 일 시작은 앱이 붙기를 기다리지 않고 곧바로 돌아오고, 붙기 전에는 실패하지 않고 기다렸다가 나중에 붙은 앱이 걸음을 받는다", async () => {
    const h = runner();
    const started = await h.start();
    assert.equal(started.status, 200, "시작 요청은 앱이 붙기 전에 200 으로 돌아온다(대화 차례는 '맡겼어요'로 먼저 끝난다)");
    const runId = String(started.body.runId);
    await h.t.advance(DEVICE_LIMITS.connectMs / 2);
    assert.equal((await h.state(runId)).status, "running", "앱이 아직 붙지 않았어도(대화 차례가 흐르는 중) 실패하지 않고 기다린다");
    // 나중에 붙은 앱이 걸음을 받는다 — 작은 답은 8KB 통로로도 지난다
    const answered: string[] = [];
    const device = h.app(runId, DEVICE_LIMITS.replyBytes, (command) => { answered.push(command.op); return answerWith({ url: "https://shop.example/", title: "가게", text: "책 목록", elements: [] })(command); });
    for (let i = 0; i < 40 && h.brainCalls === 0; i++) await h.t.advance(100);
    device.stop();
    assert.ok(answered.includes("open") && answered.includes("read"), `나중에 붙은 앱이 걸음(열기 · 읽기)을 받았다: ${answered.join(",")}`);
    assert.ok(h.brainCalls >= 1, "화면을 읽어 두뇌까지 갔다");
    // start_work 는 일을 맡기면(started) 차례를 끝낸다 — 서버가 앱을 기다리며 차례를 붙잡지 않는다
    assert.match(source("lib/talk/tools.ts"), /ends: \(result\) => \["started",/, "start_work 가 started 면 차례가 끝난다");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("device-run-bounded: 기기 일은 한도 안에 끝남 · 기기 답이 통로를 지남 · 연결을 1초마다 새로 만들지 않음 · 앱과 대화가 서로 기다리지 않음 통과");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
