import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { HandoverClock } from "../lib/agent/remote/handover";
import { encodeFrame, FRAME_WIRE, readFrame } from "../lib/agent/remote/frame-wire";
import { remoteLive, type LiveEnv, type LiveFrame, type LiveHandlers } from "../lib/agent/remote/live";
import { signLiveToken } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { FakeSite, FULL_VAULT, TEST_RECIPE, testSite } from "./agent-run-fake";
import { createFrameGate } from "./agent-runner/remote/frame-gate";
import { LIVE_HELLO, memorySummaries, readConfig, RunnerCore, type Frame, type LiveSink } from "./agent-runner/remote/core";

/*
 * 화면 그림 길(JPEG) — 실제 AI · 실제 브라우저 · 네트워크 0(가짜 사이트 · 가짜 시계 · 가짜 소켓).
 * 1) 이진 모양: [종류 1][폭 u16][높이 u16][차례 u32][JPEG] — 되읽기 · 이상한 것은 버림 · JSON+base64 보다 작다
 * 2) 흐름 조절: 확인 안 된 바이트가 64KB 를 넘으면 보내지 않고 가장 최근 한 장만 든다(중간 그림은 버림) · 확인이 오면 그 한 장 · 큰 한 장은 비어 있을 때 보냄
 *    · 확인이 5초 안 오면 창을 비운다 · 이상한 확인은 무시 · 화면 끔 = 0장, 켬 = 가장 최근 한 장 곧바로
 * 3) 작업 서버: 이진 기기는 이진 그림만(JSON frame 0) · 예전 기기는 JSON 그대로 · 화면 끈 기기는 50장 중 0장 · 아무도 안 보면 서버 브라우저 화면 중계를 멈춘다(예전 기기는 보는 것으로) · 떨어지면 멈춤
 * 4) 손님 기기(remoteLive): 주소에 frames=bin · view 를 입장권 앞에 · 이진 그림 → 확인 + blob 주소 · JSON 그림 → data 주소 · 화면 켬/끔은 바뀔 때만 한 번 · hello 에 맞춰 다시 알림 · 주소는 2개만 살려 둔다
 * 5) 카드: 그림 주소를 그대로 쓰고(base64 조립 없음), 화면이 실제로 보일 때만(그림 칸이 있고 · 화면 안에 들어와 있고 · 앱이 앞에) view 켬
 * 6) 기록 0: 그림 바이트 · 확인 번호는 로그에 없다 · 드라이버는 화면 중계 명령(start/stopScreencast)만 — 페이지에 스크립트를 넣지 않는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const ticks = async (n = 30) => { for (let i = 0; i < n; i++) await tick(); };
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const SIZE = { width: 412, height: 640 };
const KEY = `runner-key-MARK-${"k".repeat(40)}`;
const ORIGIN = "https://oneulstart.com";
const OWNER = "MARK-owner-frames".padEnd(32, "x");
/** n 바이트짜리 가짜 JPEG(첫 바이트에 표시) — base64 로 */
const jpeg = (bytes: number, mark = 0) => { const out = Buffer.alloc(bytes, 7); out[0] = 0xff; out[1] = 0xd8; out[2] = mark; return out; };
const frame64 = (bytes: number, mark = 0): Frame => ({ data: jpeg(bytes, mark).toString("base64"), width: SIZE.width, height: SIZE.height });
const markOf = (bytes: Uint8Array) => readFrame(bytes)!.jpeg[2];

function fakeClock() {
  let at = 0;
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  const clock: HandoverClock = { now: () => at, after: (fn, ms) => { const item = { fn, at: at + ms, off: false }; timers.push(item); return () => { item.off = true; }; } };
  const advance = (ms: number) => { const end = at + ms; for (;;) { const due = timers.filter((item) => !item.off && item.at <= end).sort((a, b) => a.at - b.at)[0]; if (!due) break; at = due.at; due.off = true; due.fn(); } at = end; };
  return { clock, advance, now: () => at, live: () => timers.filter((item) => !item.off).length };
}

/** 작업 서버(가짜 사이트 · 가짜 시계) — 드라이버에 마지막 그림 · 화면 중계 켬/끔을 붙인다 */
function harness() {
  const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "sk-ant-MARK", AGENT_ALLOWED_ORIGINS: ORIGIN });
  assert.ok(config.ok);
  const logs: string[] = [];
  const clock = { at: Date.parse("2026-12-04T03:00:00Z") };
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  const casting: boolean[] = [];
  let emit: ((frame: Frame) => void) | null = null;
  let site: (FakeSite & { lastFrame?: Frame | null; setViewing?: (on: boolean) => void }) | null = null;
  const core = new RunnerCore({
    config: config.config, log: (line) => logs.push(line), summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(),
    now: () => clock.at,
    schedule: (fn, ms) => { const item = { fn, at: clock.at + ms, off: false }; timers.push(item); return () => { item.off = true; }; },
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async ({ onFrame }) => {
      const made = Object.assign(testSite(), { lastFrame: null as Frame | null, setViewing: (on: boolean) => { casting.push(on); } });
      site = made;
      emit = (frame) => { made.lastFrame = frame; onFrame(frame); };
      return { driver: made, dispose: async () => {} };
    },
    createBrain: () => createScriptedBrain(),
  });
  const advance = async (ms: number) => {
    const end = clock.at + ms;
    for (;;) { const due = timers.filter((item) => !item.off && item.at <= end).sort((a, b) => a.at - b.at)[0]; if (!due) break; clock.at = due.at; due.off = true; due.fn(); await ticks(5); }
    clock.at = end; await ticks(5);
  };
  const start = async () => {
    const reply = await core.handle({ method: "POST", path: "/runs", headers: { "x-agent-key": KEY }, body: async () => ({ owner: OWNER, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: SIZE }) });
    assert.equal(reply.status, 200);
    const id = String((reply.body as { runId: string }).runId);
    for (let i = 0; i < 2000; i++) { const now = (await core.handle({ method: "GET", path: `/runs/${id}`, headers: { "x-agent-key": KEY }, body: async () => null })).body as { status: string }; if (now.status !== "running") return id; await tick(); }
    throw new Error("사람 차례가 오지 않았어요");
  };
  /** 붙기 — bin 이면 이진 그림을 받는 기기(새 화면), 아니면 예전 기기 */
  const attach = async (id: string, opts?: { bin: boolean; view: boolean }) => {
    const auth = await core.authorizeLive({ path: `/runs/${id}/live`, token: await signLiveToken(KEY, { runId: id, owner: OWNER }, Math.floor(clock.at / 1000)), origin: ORIGIN });
    assert.ok(auth.ok);
    const got: Array<{ event: string; data: unknown }> = [], bins: Uint8Array[] = [];
    const sink: LiveSink = { send: (message) => { got.push(message); }, close: () => {}, binary: (bytes) => { bins.push(bytes); } };
    return { session: core.attach(id, auth.exp, sink, opts), got, bins, jsonFrames: () => got.filter((message) => message.event === "frame").length };
  };
  return { core, logs, casting, advance, start, attach, emit: (frame: Frame) => emit!(frame), site: () => site! };
}

async function main() {
  await rule("1) 이진 모양 — 머리 9바이트 · 되읽기 · 이상한 것은 버림 · JSON+base64 보다 작다", () => {
    assert.deepEqual([FRAME_WIRE.kind, FRAME_WIRE.header, FRAME_WIRE.windowBytes, FRAME_WIRE.ackTimeoutMs, FRAME_WIRE.keepUrls], [1, 9, 64 * 1024, 5000, 2]);
    const body = jpeg(30_000, 9);
    const bytes = encodeFrame(body, 412, 915, 70_000);
    assert.equal(bytes.length, 9 + body.length);
    assert.deepEqual([bytes[0], bytes[1] * 256 + bytes[2], bytes[3] * 256 + bytes[4]], [1, 412, 915]);
    const back = readFrame(bytes)!;
    assert.deepEqual([back.width, back.height, back.seq, back.jpeg.length, back.jpeg[2]], [412, 915, 70_000, body.length, 9]);
    assert.ok(readFrame(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer), "ArrayBuffer 도 읽는다(브라우저 binaryType)");
    const json = JSON.stringify({ event: "frame", data: { data: body.toString("base64"), width: 412, height: 915 } });
    assert.ok(bytes.length < json.length * 0.76, `이진 ${bytes.length} < JSON ${json.length} × 0.76`);
    const bad = (mutate: (copy: Uint8Array) => Uint8Array | string | null) => readFrame(mutate(Uint8Array.from(bytes)));
    assert.equal(bad((copy) => { copy[0] = 2; return copy; }), null, "종류가 다르면 버린다");
    assert.equal(bad((copy) => { copy[1] = 0; copy[2] = 0; return copy; }), null, "폭 0");
    assert.equal(bad((copy) => { copy[3] = 0xff; copy[4] = 0xff; return copy; }), null, "높이가 상한 밖");
    assert.equal(bad((copy) => copy.slice(0, 9)), null, "JPEG 가 없으면 버린다");
    assert.equal(bad(() => "frame"), null); assert.equal(bad(() => null), null);
  });

  await rule("2) 흐름 조절 — 확인 안 된 64KB 넘으면 최신 한 장만 들고 기다림 · 확인이 오면 보냄 · 큰 한 장은 비어 있을 때", () => {
    const t = fakeClock();
    const sent: Uint8Array[] = [];
    const gate = createFrameGate({ send: (bytes) => { sent.push(bytes); }, clock: t.clock, viewing: true });
    gate.offer(frame64(30_000, 1)); gate.offer(frame64(30_000, 2));
    assert.equal(sent.length, 2, "60KB 까지는 연달아");
    gate.offer(frame64(30_000, 3)); gate.offer(frame64(30_000, 4)); gate.offer(frame64(30_000, 5));
    assert.equal(sent.length, 2, "창이 차면 보내지 않는다");
    gate.ack(readFrame(sent[0])!.seq);
    assert.equal(sent.length, 3); assert.equal(markOf(sent[2]), 5, "중간 그림(3 · 4)은 버리고 가장 최근 것(5)");
    gate.ack(readFrame(sent[2])!.seq);
    assert.equal(gate.inflightBytes, 0, "확인은 그 번호까지 한꺼번에");
    gate.offer(frame64(200_000, 6));
    assert.equal(sent.length, 4, "창보다 큰 한 장도 비어 있으면 보낸다(멈추지 않는다)");
    gate.offer(frame64(10_000, 7));
    assert.equal(sent.length, 4, "큰 한 장이 확인되기 전에는 다음 그림을 보내지 않는다");
    assert.deepEqual(sent.map((bytes) => readFrame(bytes)!.seq), [1, 2, 3, 4], "차례 번호는 보낸 것만 1씩");
    gate.dispose();
  });

  await rule("2) 확인이 5초 안 오면 창을 비우고 최신 한 장 · 이상한 확인은 무시", () => {
    const t = fakeClock();
    const sent: Uint8Array[] = [];
    const gate = createFrameGate({ send: (bytes) => { sent.push(bytes); }, clock: t.clock, viewing: true });
    gate.offer(frame64(70_000, 1)); gate.offer(frame64(1_000, 2)); gate.offer(frame64(1_000, 3));
    assert.equal(sent.length, 1);
    for (const junk of ["1", -1, 0, 1.5, 99, null, undefined, {}]) gate.ack(junk);
    assert.equal(sent.length, 1, "보낸 적 없는 번호 · 숫자가 아닌 확인은 창을 열지 않는다");
    t.advance(FRAME_WIRE.ackTimeoutMs - 1); assert.equal(sent.length, 1);
    t.advance(1); assert.equal(sent.length, 2); assert.equal(markOf(sent[1]), 3, "5초 뒤 창을 비우고 가장 최근 것");
    gate.dispose();
    assert.equal(t.live(), 0, "dispose 뒤 남은 시계 0");
  });

  await rule("2) 화면 끔 = 0장 · 켬 = 가장 최근 한 장 곧바로(한 번만)", () => {
    const t = fakeClock();
    const sent: Uint8Array[] = [];
    const gate = createFrameGate({ send: (bytes) => { sent.push(bytes); }, clock: t.clock, viewing: false });
    for (let i = 1; i <= 40; i++) gate.offer(frame64(5_000, i));
    assert.equal(sent.length, 0, "꺼져 있으면 0장");
    gate.view(true);
    assert.equal(sent.length, 1); assert.equal(markOf(sent[0]), 40, "켜면 가장 최근 한 장");
    gate.view(true); assert.equal(sent.length, 1, "같은 켬은 다시 보내지 않는다");
    gate.view(false); gate.offer(frame64(5_000, 41)); gate.ack(readFrame(sent[0])!.seq); t.advance(10_000);
    assert.equal(sent.length, 1, "끈 뒤에는 확인이 와도 · 시간이 지나도 0장");
    gate.dispose();
  });

  await rule("3) 작업 서버 — 이진 기기는 이진 그림만 · 예전 기기는 JSON 그대로 · 화면 끈 기기는 0장", async () => {
    const h = harness();
    const id = await h.start();
    h.emit(frame64(20_000, 1));
    const bin = await h.attach(id, { bin: true, view: true });
    const old = await h.attach(id);
    const off = await h.attach(id, { bin: true, view: false });
    assert.equal(bin.got[0].event, "hello"); assert.deepEqual(LIVE_HELLO.frames, ["bin"]); assert.equal(LIVE_HELLO.v, 3);
    assert.equal(bin.bins.length, 1, "붙자마자 마지막 그림 한 장(이진)"); assert.equal(markOf(bin.bins[0]), 1);
    assert.equal(old.jsonFrames(), 1, "예전 기기는 마지막 그림을 JSON 으로");
    for (let i = 2; i <= 51; i++) { h.emit(frame64(20_000, i)); bin.session.onMessage({ type: "ack", seq: readFrame(bin.bins.at(-1)!)!.seq }); }
    assert.equal(bin.jsonFrames(), 0, "이진 기기에는 JSON 그림 0");
    assert.equal(bin.bins.length, 51, "확인하는 기기는 한 장도 밀리지 않는다");
    assert.equal(old.jsonFrames(), 51, "예전 기기는 그대로");
    assert.equal(off.bins.length + off.jsonFrames(), 0, "화면 끈 기기는 50장 중 0장");
    off.session.onMessage({ type: "view", on: true });
    assert.equal(off.bins.length, 1); assert.equal(markOf(off.bins[0]), 51, "켜면 가장 최근 한 장");
    // 확인하지 않는 기기 — 64KB 창(20KB × 3)이 차면 멈추고 가장 최근 것만 든다
    const lazy = await h.attach(id, { bin: true, view: true });
    for (let i = 52; i <= 80; i++) h.emit(frame64(20_000, i));
    assert.equal(lazy.bins.length, 3, `64KB 창 안에 20KB 3장(붙을 때 한 장 포함) — ${lazy.bins.length}`);
    lazy.session.onMessage({ type: "ack", seq: readFrame(lazy.bins.at(-1)!)!.seq });
    assert.equal(markOf(lazy.bins.at(-1)!), 80, "확인이 오면 가장 최근 것 하나");
    for (const a of [bin, old, off, lazy]) a.session.detach();
  });

  await rule("3) 아무도 안 보면 화면 중계를 멈춘다 — 예전 기기는 보는 것으로 · 떨어지면 멈춤 · 남은 시계 없음", async () => {
    const h = harness();
    const id = await h.start();
    assert.equal(h.casting.at(-1), false, "붙은 기기가 없으면 멈춤");
    const a = await h.attach(id, { bin: true, view: false });
    assert.equal(h.casting.at(-1), false, "끈 기기만 있으면 멈춤");
    a.session.onMessage({ type: "view", on: true }); assert.equal(h.casting.at(-1), true, "켜면 다시");
    a.session.onMessage({ type: "view", on: false }); assert.equal(h.casting.at(-1), false);
    const old = await h.attach(id); assert.equal(h.casting.at(-1), true, "예전 기기는 늘 보는 것으로");
    old.session.detach(); assert.equal(h.casting.at(-1), false);
    const n = h.casting.length;
    a.session.onMessage({ type: "view", on: false }); assert.equal(h.casting.length, n, "바뀌지 않으면 부르지 않는다");
    a.session.onMessage({ type: "view", on: true }); h.emit(frame64(70_000, 1)); h.emit(frame64(1_000, 2));
    const before = a.bins.length;
    a.session.detach();
    await h.advance(FRAME_WIRE.ackTimeoutMs * 3); h.emit(frame64(1_000, 3));
    assert.equal(a.bins.length, before, "떨어진 뒤에는 시간이 지나도 · 새 그림이 와도 보내지 않는다");
    assert.equal(h.casting.at(-1), false);
  });

  await rule("4) 손님 기기 — 주소 · 이진 그림 확인 · data 주소 · 켬/끔은 바뀔 때만 · hello 에 맞춰 다시 알림 · 주소 2개만", async () => {
    type FakeSocket = { url: string; readyState: number; binaryType?: string; sent: string[]; onmessage: ((event: { data: unknown }) => void) | null; onclose: ((event: { code: number; reason: string }) => void) | null; onerror: (() => void) | null; send(data: string): void; close(): void };
    const t = fakeClock();
    const sockets: FakeSocket[] = [];
    const made: string[] = [], revoked: string[] = [];
    const env: LiveEnv = {
      clock: t.clock,
      socket: (url) => { const socket: FakeSocket = { url, readyState: 1, sent: [], onmessage: null, onclose: null, onerror: null, send(data) { this.sent.push(data); }, close() { this.readyState = 3; } }; sockets.push(socket); return socket; },
      fetch: (async () => ({ status: 200, ok: true, json: async () => ({ live: { url: "wss://runner.test/runs/run-1/live", token: "next" } }) })) as unknown as typeof fetch,
      document: { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} } as unknown as LiveEnv["document"],
      objectUrl: { create: (bytes) => { const url = `blob:test/${made.length}-${bytes[2]}`; made.push(url); return url; }, revoke: (url) => { revoked.push(url); } },
    };
    const frames: LiveFrame[] = [];
    const handlers: LiveHandlers = { onState() {}, onFrame: (frame) => { frames.push(frame); }, onFields() {}, onLost() {}, onGone() {} };
    const link = remoteLive("run-1", { url: "wss://runner.test/runs/run-1/live", token: "first" }, env)(handlers);
    await ticks(5);
    const ws = sockets[0];
    assert.match(ws.url, /^wss:\/\/runner\.test\/runs\/run-1\/live\?frames=bin&view=1&token=first$/, "이진 · 화면 켬을 입장권 앞에(입장권이 맨 끝)");
    assert.equal(ws.binaryType, "arraybuffer");
    link.view?.(false); link.view?.(false);
    ws.onmessage?.({ data: JSON.stringify({ event: "hello", data: { v: 3, tick: 20_000, frames: ["bin"] } }) });
    const views = () => ws.sent.map((raw) => JSON.parse(raw) as { type: string; on?: boolean; seq?: number }).filter((message) => message.type === "view");
    assert.deepEqual(views(), [{ type: "view", on: false }], "열리기 전에 끈 것은 hello 뒤 한 번 알린다(같은 값 두 번은 한 번)");
    link.view?.(true); link.view?.(true);
    assert.deepEqual(views().map((message) => message.on), [false, true], "바뀔 때만");
    for (let i = 1; i <= 4; i++) { const bytes = encodeFrame(jpeg(500, i), 412, 640, i); ws.onmessage?.({ data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }); }
    const acks = ws.sent.map((raw) => JSON.parse(raw) as { type: string; seq?: number }).filter((message) => message.type === "ack");
    assert.deepEqual(acks.map((message) => message.seq), [1, 2, 3, 4], "받은 그림마다 그 번호로 확인");
    assert.deepEqual(frames.map((frame) => [frame.src, frame.width, frame.height]), [1, 2, 3, 4].map((i) => [`blob:test/${i - 1}-${i}`, 412, 640]));
    assert.deepEqual(revoked, ["blob:test/0-1", "blob:test/1-2"], "최근 2개만 살려 두고 나머지는 지운다");
    ws.onmessage?.({ data: new Uint8Array([2, 0, 1, 0, 1, 0, 0, 0, 9, 0xff]).buffer });
    assert.equal(frames.length, 4, "모양이 틀린 이진은 버린다(확인도 없음)");
    ws.onmessage?.({ data: JSON.stringify({ event: "frame", data: { data: "AAAA", width: 10, height: 20 } }) });
    assert.deepEqual(frames.at(-1), { src: "data:image/jpeg;base64,AAAA", width: 10, height: 20 }, "예전 작업 서버의 JSON 그림은 data 주소로");
    link.close();
    assert.deepEqual(revoked.slice(2).sort(), ["blob:test/2-3", "blob:test/3-4"], "닫으면 남은 주소도 지운다");
  });

  await rule("5) 카드 — 그림 주소 그대로 · 실제로 보일 때만 view 켬(그림 칸 · 화면 안 · 앱이 앞)", () => {
    const card = read("components/agent-run-card.tsx");
    assert.match(card, /lastFrame\.current = next\.src;/);
    assert.doesNotMatch(card, /base64/, "base64 조립은 live.ts 가 한다");
    assert.match(card, /new IntersectionObserver\(/, "그림 칸이 화면 안에 들어와 있는가");
    assert.match(card, /document\.visibilityState === "visible"/, "앱이 앞에 있는가");
    assert.match(card, /link\.current\?\.view\?\.\(on\)/, "바뀐 보임을 연결에 알린다");
    // 승인 · 열기 전 서버 브라우저 카드가 화면 안에 있으면 그 썸네일이 서버 화면이다(명세 09 §5-1 · 10 §4-3) — 그림 칸이 없어도 보이는 것으로(scripts/talk-cards.test.ts 4-1)
    assert.match(card, /const on = \(\(Boolean\(look\.node\) && look\.inView\) \|\| look\.card\) && look\.front;/, "(그림 칸이 화면 안 또는 썸네일 카드가 화면 안) 이고 앱이 앞일 때만 켬");
    const live = read("lib/agent/remote/live.ts");
    assert.match(live, /ws\.binaryType = "arraybuffer"/);
    assert.match(live, /say\(\{ type: "ack", seq: wire\.seq \}\)/);
  });

  await rule("6) 기록 0 — 그림 · 확인 번호는 로그에 없다 · 드라이버는 화면 중계 명령만", async () => {
    const h = harness();
    const id = await h.start();
    const a = await h.attach(id, { bin: true, view: true });
    h.emit(frame64(2_000, 77)); a.session.onMessage({ type: "ack", seq: 1 }); a.session.onMessage({ type: "view", on: false });
    const logs = h.logs.join("\n");
    assert.doesNotMatch(logs, /frame|ack|seq|view|\/9j/i, "그림 · 확인 · 켬/끔은 로그 한 줄도 남기지 않는다");
    for (const path of ["lib/agent/remote/frame-wire.ts", "scripts/agent-runner/remote/frame-gate.ts"]) assert.doesNotMatch(read(path), /console\.|log\(|localStorage|fetch\(/, path);
    const driver = read("scripts/agent-runner/local-chrome-driver.ts");
    const viewing = driver.slice(driver.indexOf("async setViewing("), driver.indexOf("async setViewing(") + 600);
    assert.match(viewing, /Page\.stopScreencast/); assert.match(viewing, /Page\.startScreencast/);
    assert.doesNotMatch(viewing, /evaluate|addScriptToEvaluateOnNewDocument|Runtime\./, "켬/끔은 화면 중계 명령만");
    assert.match(driver, /if \(this\.viewing\) await client\.send\("Page\.startScreencast"/, "새 창으로 바뀌어도 끈 동안은 중계하지 않는다");
    const main = read("scripts/agent-runner/remote/main.ts");
    assert.match(main, /binary\(bytes\) \{ if \(ws\.readyState === ws\.OPEN\) ws\.send\(bytes, \{ binary: true \}\); \}/);
    assert.match(main, /frames: url\.searchParams\.get\("frames"\)/);
    a.session.detach();
  });

  if (failures.length) { console.error(`\n${failures.length}개 규칙 실패:\n- ${failures.join("\n- ")}`); process.exit(1); }
  console.log("\nagent-live-frames: 이진 모양 · 최신 한 장 흐름 조절 · 화면 끔 0장 · 예전 기기 JSON · 기기 확인 · 카드 보임 · 기록 0 통과");
}

void main();
