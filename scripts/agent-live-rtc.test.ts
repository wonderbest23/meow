import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { HandoverClock } from "../lib/agent/remote/handover";
import { remoteLive, type LiveEnv, type LiveHandlers } from "../lib/agent/remote/live";
import { createRtcClient, RTC_TIMING, type PeerLike, type RtcClientMessage, type RtcState, type VideoLike } from "../lib/agent/remote/rtc";
import { signLiveToken } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { FULL_VAULT, TEST_RECIPE, testSite } from "./agent-run-fake";
import { LIVE_HELLO, memorySummaries, readConfig, RunnerCore, type Frame, type LiveSink } from "./agent-runner/remote/core";
import { createRtcFactory, ffmpegArgs, mjpegPart, noOutsideStun, readRtcConfig, RTC_LIMITS, type RtcFactory, type RtcSession } from "./agent-runner/remote/rtc";

/*
 * 실시간 영상(WebRTC) 길 — 실제 AI · 실제 브라우저 · ffmpeg · 네트워크 0(가짜 세션 · 가짜 시계 · 가짜 소켓 · 가짜 영상).
 * 1) 설정: AGENT_LIVE_WEBRTC 기본 꺼짐 · 포트 범위(1024~65535, 100개까지) · 공인 IP 는 IPv4 숫자만 — 틀리면 꺼짐(까닭 이름만)
 * 2) ffmpeg: JPEG 입력 → x264 baseline · ultrafast · zerolatency · B프레임 0 · 소리 없음 · 2초마다 키프레임 → RTP 는 127.0.0.1 로만
 * 3) 작업 서버: hello 에 rtc 는 켜졌을 때만 · 이진 기기만 시작 · 제안(offer)은 통로로 · 영상이 서면 그 기기에 JPEG 0장(영상엔 계속)
 *    · 화면 끔 = 영상에도 0장 · 멈춤/끊김/떨어짐 → JPEG 최신 한 장부터 다시 · 동시 세션 상한 · 작업 끝나면 모두 닫음 · 사람 차례일 때만
 * 4) 손님 기기 통로: {event:"rtc"} → onRtc · link.rtc → {type:"rtc", …}
 * 5) 손님 기기 영상: 제안 → 답 · 트랙 → <video> · 5초 안에 readyState ≥ 2 가 아니면 멈추고 JPEG 그대로(다시 시도 안 함) · 60초 검사에서 죽었으면 JPEG
 * 6) 카드 · 전체 화면: <video playsinline muted autoplay> 를 그림 위에 겹침(영상이 설 때만 보임, 그림은 대체 길로 남음)
 * 7) 이미지 · compose: ffmpeg 설치 · werift 는 한 파일로 묶음 · UDP 50000-50019 · 기본 꺼짐(배포 · 포트 개방은 사장님 확인 뒤)
 * 8) 기록 0: SDP · 후보 · 화면 그림 · ffmpeg 출력은 로그에 없다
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
const OWNER = "MARK-owner-rtc".padEnd(32, "x");
const SDP_MARK = "v=0 SDP-MARK-9931 a=candidate:1 1 udp 2122260223 203.0.113.7 50001 typ host";
const frame64 = (mark: number): Frame => { const out = Buffer.alloc(3000, 7); out[0] = 0xff; out[1] = 0xd8; out[2] = mark; return { data: out.toString("base64"), width: SIZE.width, height: SIZE.height }; };
const markOf = (frame: { data: string }) => Buffer.from(frame.data, "base64")[2];

function fakeClock() {
  let at = 0;
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  const clock: HandoverClock = { now: () => at, after: (fn, ms) => { const item = { fn, at: at + ms, off: false }; timers.push(item); return () => { item.off = true; }; } };
  const advance = (ms: number) => { const end = at + ms; for (;;) { const due = timers.filter((item) => !item.off && item.at <= end).sort((a, b) => a.at - b.at)[0]; if (!due) break; at = due.at; due.off = true; due.fn(); } at = end; };
  return { clock, advance, now: () => at, live: () => timers.filter((item) => !item.off).length };
}

/** 가짜 영상 세션 — 받은 그림 · 답 · 켬/끔 · 닫힘을 적는다 */
type FakeSession = RtcSession & { pushed: number[]; answers: string[]; actives: boolean[]; closed: boolean; die(): void };
function fakeFactory() {
  const made: FakeSession[] = [];
  const factory: RtcFactory = ({ onOffer, onClose }) => {
    const session: FakeSession = {
      pushed: [], answers: [], actives: [], closed: false,
      push(frame) { if (!session.closed) session.pushed.push(markOf(frame)); },
      async answer(sdp) { session.answers.push(sdp); },
      active(on) { session.actives.push(on); },
      close() { session.closed = true; },
      die() { session.closed = true; onClose(); },
    };
    made.push(session);
    queueMicrotask(() => onOffer(SDP_MARK));
    return session;
  };
  return { factory, made };
}

function harness(createRtc: RtcFactory | null) {
  const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "sk-ant-MARK", AGENT_ALLOWED_ORIGINS: ORIGIN });
  assert.ok(config.ok);
  const logs: string[] = [];
  const clock = { at: Date.parse("2026-12-04T03:00:00Z") };
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  let emit: ((frame: Frame) => void) | null = null;
  const core = new RunnerCore({
    config: config.config, log: (line) => logs.push(line), summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(),
    now: () => clock.at,
    schedule: (fn, ms) => { const item = { fn, at: clock.at + ms, off: false }; timers.push(item); return () => { item.off = true; }; },
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async ({ onFrame }) => {
      const made = Object.assign(testSite(), { lastFrame: null as Frame | null, setViewing: () => {} });
      emit = (frame) => { made.lastFrame = frame; onFrame(frame); };
      return { driver: made, dispose: async () => {} };
    },
    createBrain: () => createScriptedBrain(),
    ...(createRtc ? { createRtc } : {}),
  });
  const start = async () => {
    const reply = await core.handle({ method: "POST", path: "/runs", headers: { "x-agent-key": KEY }, body: async () => ({ owner: OWNER, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: SIZE }) });
    assert.equal(reply.status, 200);
    const id = String((reply.body as { runId: string }).runId);
    for (let i = 0; i < 2000; i++) { const now = (await core.handle({ method: "GET", path: `/runs/${id}`, headers: { "x-agent-key": KEY }, body: async () => null })).body as { status: string }; if (now.status !== "running") return id; await tick(); }
    throw new Error("사람 차례가 오지 않았어요");
  };
  const attach = async (id: string, opts?: { bin: boolean; view: boolean }) => {
    const auth = await core.authorizeLive({ path: `/runs/${id}/live`, token: await signLiveToken(KEY, { runId: id, owner: OWNER }, Math.floor(clock.at / 1000)), origin: ORIGIN });
    assert.ok(auth.ok);
    const got: Array<{ event: string; data: unknown }> = [], bins: Uint8Array[] = [];
    const sink: LiveSink = { send: (message) => { got.push(message); }, close: () => {}, binary: (bytes) => { bins.push(bytes); } };
    const session = core.attach(id, auth.exp, sink, opts);
    const ack = () => { const last = bins.at(-1); if (last) session.onMessage({ type: "ack", seq: new DataView(last.buffer, last.byteOffset).getUint32(5) }); };
    return { session, got, bins, ack, rtc: () => got.filter((message) => message.event === "rtc").map((message) => message.data as { op: string; sdp?: string }) };
  };
  return { core, logs, start, attach, emit: (frame: Frame) => emit!(frame) };
}

async function main() {
  await rule("1) 설정 — 기본 꺼짐 · 포트 범위 · 공인 IP 는 IPv4 숫자만 · 틀리면 꺼짐", () => {
    assert.deepEqual(readRtcConfig({}), { enabled: false, publicIp: null, ports: [50000, 50019] });
    assert.deepEqual(readRtcConfig({ AGENT_LIVE_WEBRTC: "1" }), { enabled: true, publicIp: null, ports: [50000, 50019] });
    assert.deepEqual(readRtcConfig({ AGENT_LIVE_WEBRTC: "1", AGENT_RTC_PUBLIC_IP: "203.0.113.7", AGENT_RTC_PORTS: "51000-51009" }), { enabled: true, publicIp: "203.0.113.7", ports: [51000, 51009] });
    for (const [name, env] of [
      ["AGENT_RTC_PUBLIC_IP", { AGENT_RTC_PUBLIC_IP: "runner.example.com" }], ["AGENT_RTC_PUBLIC_IP", { AGENT_RTC_PUBLIC_IP: "300.1.1.1" }],
      ["AGENT_RTC_PORTS", { AGENT_RTC_PORTS: "1000-1010" }], ["AGENT_RTC_PORTS", { AGENT_RTC_PORTS: "50019-50000" }], ["AGENT_RTC_PORTS", { AGENT_RTC_PORTS: "50000-50200" }], ["AGENT_RTC_PORTS", { AGENT_RTC_PORTS: "abc" }],
    ] as const) {
      const got = readRtcConfig({ AGENT_LIVE_WEBRTC: "1", ...env });
      assert.equal(got.enabled, false, JSON.stringify(env)); assert.equal(got.why, name, "까닭은 칸 이름만(값을 싣지 않는다)");
    }
    assert.equal(readRtcConfig({ AGENT_LIVE_WEBRTC: "true" }).enabled, false, "켜는 값은 1 하나");
    assert.equal(createRtcFactory(readRtcConfig({})), null, "꺼져 있으면 영상 세션을 만들 수 없다");
    assert.deepEqual([RTC_LIMITS.maxFps, RTC_LIMITS.keyframeSec, RTC_LIMITS.idleRefeedMs, RTC_LIMITS.answerMax], [30, 2, 1000, 7_000]);
    const payload = Number(/LIVE_MAX_PAYLOAD = (\d+)/.exec(read("scripts/agent-runner/remote/main.ts"))?.[1]);
    assert.ok(RTC_LIMITS.answerMax * 1 + 200 <= payload, "답(SDP)은 통로 한 줄 상한(8KB) 안에 — 넘으면 통로가 끊긴다");
  });

  await rule("2) ffmpeg — JPEG → x264 baseline · ultrafast · zerolatency · B 0 · 소리 없음 · 2초 키프레임 → RTP 127.0.0.1 만", () => {
    const args = ffmpegArgs(41000);
    const pair = (flag: string) => args[args.indexOf(flag) + 1];
    assert.deepEqual([pair("-f"), pair("-c:v"), pair("-i")], ["mpjpeg", "mjpeg", "-"], "입력은 표준 입력의 여러 장 MIME(장마다 길이)");
    const part = mjpegPart(Buffer.from([0xff, 0xd8, 1, 2, 0xff, 0xd9]));
    assert.equal(part.toString("latin1"), "--frame\r\nContent-Type: image/jpeg\r\nContent-Length: 6\r\n\r\n\xff\xd8\x01\x02\xff\xd9\r\n", "한 칸 = 경계 · 길이 · JPEG");
    assert.equal(pair("-use_wallclock_as_timestamps"), "1", "시각은 들어온 때(그림은 바뀔 때만 온다)");
    for (const [flag, value] of [["-profile:v", "baseline"], ["-preset", "ultrafast"], ["-tune", "zerolatency"], ["-bf", "0"], ["-pix_fmt", "yuv420p"], ["-loglevel", "error"], ["-fps_mode", "passthrough"]]) assert.equal(pair(flag), value, flag);
    assert.ok(args.includes("libx264")); assert.ok(args.includes("-an"), "소리 없음");
    assert.equal(pair("-force_key_frames"), "expr:gte(t,n_forced*2)", "2초마다 키프레임(늦게 붙은 기기 · 잃은 조각을 메운다)");
    assert.equal(pair("-vf"), "scale=trunc(iw/2)*2:trunc(ih/2)*2", "x264 는 짝수 크기");
    // 2026-12-04 이 Mac 실측으로 정한 값 — 빼면 첫 화면이 4초 늦거나(재기) · 첫 키프레임을 못 풀거나(SPS/PPS) · 그림이 2~3장 밀린다(길이 없는 JPEG 묶음)
    assert.deepEqual([pair("-fflags"), pair("-analyzeduration"), pair("-probesize")], ["nobuffer", "0", "32"], "입력을 미리 재지 않는다");
    assert.equal(pair("-bsf:v"), "dump_extra=freq=keyframe", "키프레임마다 SPS · PPS");
    assert.equal(pair("-threads"), "1", "JPEG 풀기는 한 줄기(장 단위 지연 없음)");
    assert.equal(args.at(-1), "rtp://127.0.0.1:41000?pkt_size=1200", "RTP 는 이 컨테이너 안(127.0.0.1)으로만");
    assert.equal(args.filter((item) => /:\/\//.test(item)).length, 1, "주소는 하나뿐");
  });

  await rule("3) 작업 서버 — hello · 이진 기기만 시작 · 제안은 통로로 · 영상이 서면 그 기기에 JPEG 0장", async () => {
    assert.equal("rtc" in LIVE_HELLO, false, "기본 hello 에는 rtc 가 없다");
    const off = harness(null);
    const offId = await off.start();
    const plain = await off.attach(offId, { bin: true, view: true });
    assert.equal((plain.got[0].data as { rtc?: boolean }).rtc, undefined, "꺼져 있으면 hello 에 rtc 없음");
    plain.session.onMessage({ type: "rtc", op: "start" }); await ticks(5);
    assert.deepEqual(plain.rtc(), [{ op: "closed" }], "꺼져 있으면 곧바로 closed — 기기는 JPEG 그대로");
    plain.session.detach();

    const { factory, made } = fakeFactory();
    const h = harness(factory);
    const id = await h.start();
    h.emit(frame64(1));
    const old = await h.attach(id);
    old.session.onMessage({ type: "rtc", op: "start" }); await ticks(5);
    assert.equal(made.length, 0, "예전 기기(JSON)는 영상을 시작하지 않는다");
    const a = await h.attach(id, { bin: true, view: true });
    assert.equal((a.got[0].data as { rtc?: boolean }).rtc, true, "켜져 있으면 hello.rtc");
    a.ack();
    a.session.onMessage({ type: "rtc", op: "start" }); await ticks(5);
    assert.equal(made.length, 1); assert.deepEqual(made[0].pushed, [1], "시작하자마자 마지막 그림부터");
    assert.deepEqual(a.rtc(), [{ op: "offer", sdp: SDP_MARK }], "제안은 같은 통로로");
    a.session.onMessage({ type: "rtc", op: "answer", sdp: "v=0 answer" });
    a.session.onMessage({ type: "rtc", op: "answer", sdp: "x".repeat(RTC_LIMITS.answerMax + 1) });
    a.session.onMessage({ type: "rtc", op: "answer", sdp: 42 });
    await ticks(5);
    assert.deepEqual(made[0].answers, ["v=0 answer"], "답은 글이고 7,000자 이하만");
    a.session.onMessage({ type: "rtc", op: "start" }); await ticks(5);
    assert.equal(made.length, 1, "한 기기에 세션 하나");
    const before = a.bins.length;
    h.emit(frame64(2)); a.ack();
    assert.equal(a.bins.length, before + 1, "영상이 서기 전에는 JPEG 도 그대로");
    a.session.onMessage({ type: "rtc", op: "playing" });
    for (let i = 3; i <= 12; i++) { h.emit(frame64(i)); a.ack(); }
    assert.equal(a.bins.length, before + 1, "영상이 서면 그 기기에는 JPEG 0장");
    assert.deepEqual(made[0].pushed, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], "영상에는 모두");
    assert.ok(old.got.filter((message) => message.event === "frame").length >= 12, "다른(예전) 기기는 그대로");
    for (const b of [a, old]) b.session.detach();
  });

  await rule("3) 화면 끔 = 영상에도 0장 · 멈춤/세션 죽음/떨어짐 → JPEG 최신 한 장부터 · 상한 · 작업 끝나면 닫음", async () => {
    const { factory, made } = fakeFactory();
    const h = harness(factory);
    const id = await h.start();
    h.emit(frame64(1));
    const a = await h.attach(id, { bin: true, view: true }); a.ack();
    a.session.onMessage({ type: "rtc", op: "start" }); await ticks(5);
    a.session.onMessage({ type: "rtc", op: "playing" });
    a.session.onMessage({ type: "view", on: false });
    for (let i = 2; i <= 6; i++) h.emit(frame64(i));
    assert.deepEqual(made[0].pushed, [1], "화면을 끄면 영상에도 0장"); assert.equal(made[0].actives.at(-1), false, "세션도 쉰다(빈 화면 다시 넣기 멈춤)");
    a.session.onMessage({ type: "view", on: true });
    assert.equal(made[0].actives.at(-1), true);
    h.emit(frame64(7));
    assert.deepEqual(made[0].pushed, [1, 7]);
    const bins = a.bins.length;
    a.session.onMessage({ type: "rtc", op: "stop" });
    assert.equal(made[0].closed, true, "멈춤 → 세션 닫음");
    assert.equal(a.bins.length, bins + 1, "JPEG 가 최신 한 장부터 다시"); a.ack();
    h.emit(frame64(8)); assert.equal(a.bins.length, bins + 2, "그 뒤로 JPEG 계속");
    // 세션이 스스로 죽음(ffmpeg 끝남 등) → 기기에 closed · JPEG 다시
    a.session.onMessage({ type: "rtc", op: "start" }); await ticks(5);
    a.session.onMessage({ type: "rtc", op: "playing" }); a.ack();
    const bins2 = a.bins.length;
    made[1].die();
    assert.deepEqual(a.rtc().at(-1), { op: "closed" }, "세션이 죽으면 기기에 알린다");
    assert.equal(a.bins.length, bins2 + 1, "그리고 JPEG 최신 한 장부터");
    // 상한 — 동시 세션은 작업 서버 동시 작업 수(2)까지
    const b = await h.attach(id, { bin: true, view: true }), c = await h.attach(id, { bin: true, view: true });
    a.session.onMessage({ type: "rtc", op: "start" }); b.session.onMessage({ type: "rtc", op: "start" }); c.session.onMessage({ type: "rtc", op: "start" }); await ticks(5);
    assert.equal(made.filter((item) => !item.closed).length, 2, "동시에 2개까지");
    assert.deepEqual(c.rtc(), [{ op: "closed" }], "넘으면 곧바로 closed(JPEG 그대로)");
    b.session.detach();
    assert.equal(made[3].closed, true, "떨어지면 그 기기의 세션을 닫는다");
    await h.core.handle({ method: "POST", path: `/runs/${id}/stop`, headers: { "x-agent-key": KEY }, body: async () => null }); await ticks(50);
    assert.ok(made.every((item) => item.closed), "작업이 끝나면 모두 닫는다");
  });

  await rule("3) 영상은 사람 차례일 때만 — 차례가 끝나면 서버가 닫고 turn:true · 차례가 아니면 시작 안 함", async () => {
    // 규칙 표: handover-screen-only-on-request
    const { factory, made } = fakeFactory();
    const h = harness(factory);
    const id = await h.start();
    h.emit(frame64(1));
    const a = await h.attach(id, { bin: true, view: true }); a.ack();
    a.session.onMessage({ type: "rtc", op: "start" }); await ticks(5);
    a.session.onMessage({ type: "rtc", op: "playing" });
    const bins = a.bins.length;
    a.session.onMessage({ type: "resume" });
    for (let i = 0; i < 200 && !made[0].closed; i++) await tick();
    assert.equal(made[0].closed, true, "차례가 끝나면(손님이 이어서 하기) 서버가 닫는다 — 기기가 멈추지 않아도");
    assert.deepEqual(a.rtc().at(-1), { op: "closed", turn: true }, "기기에는 turn:true(다음 차례에 다시 시작할 수 있다)");
    assert.equal(a.bins.length, bins + 1, "화면은 JPEG 최신 한 장부터");
    const t = fakeClock(); const sent: RtcClientMessage[] = [];
    const client = createRtcClient({ send: (message) => { sent.push(message); }, onState: () => {}, env: { clock: t.clock, peer: () => ({ ontrack: null, onicegatheringstatechange: null, iceGatheringState: "complete", localDescription: null, async setRemoteDescription() {}, async createAnswer() { return { type: "answer", sdp: "a" }; }, async setLocalDescription() {}, close() {} }), stream: (track) => track } });
    client.attach({ srcObject: null, readyState: 0, paused: true, play() {} }); client.start(); client.closed(true);
    assert.equal(client.state, "idle"); assert.equal(client.start(), true, "turn:true 로 닫히면 다음 차례에 다시 시작한다");
    client.dispose();
    a.session.detach();
  });

  await rule("4) 손님 기기 통로 — {event:\"rtc\"} → onRtc · link.rtc → {type:\"rtc\", …}", async () => {
    type FakeSocket = { url: string; readyState: number; binaryType?: string; sent: string[]; onmessage: ((event: { data: unknown }) => void) | null; onclose: ((event: { code: number; reason: string }) => void) | null; onerror: (() => void) | null; send(data: string): void; close(): void };
    const t = fakeClock();
    const sockets: FakeSocket[] = [];
    const env: LiveEnv = {
      clock: t.clock,
      socket: (url) => { const socket: FakeSocket = { url, readyState: 1, sent: [], onmessage: null, onclose: null, onerror: null, send(data) { this.sent.push(data); }, close() { this.readyState = 3; } }; sockets.push(socket); return socket; },
      fetch: (async () => ({ status: 200, ok: true, json: async () => ({ live: { url: "wss://runner.test/runs/run-1/live", token: "next" } }) })) as unknown as typeof fetch,
      document: { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} } as unknown as LiveEnv["document"],
    };
    const seen: unknown[] = [];
    const handlers: LiveHandlers = { onState() {}, onFrame() {}, onFields() {}, onLost() {}, onGone() {}, onRtc: (data) => { seen.push(data); } };
    const link = remoteLive("run-1", { url: "wss://runner.test/runs/run-1/live", token: "first" }, env)(handlers);
    await ticks(5);
    sockets[0].onmessage?.({ data: JSON.stringify({ event: "rtc", data: { op: "offer", sdp: "v=0" } }) });
    assert.deepEqual(seen, [{ op: "offer", sdp: "v=0" }]);
    link.rtc?.({ op: "answer", sdp: "v=0 a" });
    assert.deepEqual(JSON.parse(sockets[0].sent.at(-1)!), { type: "rtc", op: "answer", sdp: "v=0 a" });
    link.close();
  });

  await rule("5) 손님 기기 영상 — 제안 → 답 · 트랙 → <video> · 5초 안에 서면 playing · 아니면 멈추고 JPEG(다시 시도 안 함)", async () => {
    const t = fakeClock();
    const sent: RtcClientMessage[] = [], states: RtcState[] = [];
    const peers: Array<PeerLike & { closed: boolean; remote?: string }> = [];
    const makePeer = () => {
      const peer: PeerLike & { closed: boolean; remote?: string } = {
        closed: false, ontrack: null, onicegatheringstatechange: null, iceGatheringState: "new", localDescription: null,
        async setRemoteDescription(desc) { peer.remote = desc.sdp; },
        async createAnswer() { return { type: "answer", sdp: "v=0 answer-MARK" }; },
        async setLocalDescription(desc) { peer.localDescription = { sdp: (desc as { sdp: string }).sdp }; peer.iceGatheringState = "complete"; },
        close() { peer.closed = true; },
      };
      peers.push(peer);
      return peer;
    };
    const video: VideoLike & { plays: number } = { srcObject: null, readyState: 0, paused: true, plays: 0, play() { video.plays++; video.paused = false; } };
    const rtc = createRtcClient({ send: (message) => { sent.push(message); }, onState: (state) => { states.push(state); }, env: { clock: t.clock, peer: makePeer, stream: (track) => ({ track }) } });
    assert.equal(rtc.start(), false, "그림 칸(<video>)이 없으면 시작하지 않는다");
    rtc.attach(video);
    assert.equal(rtc.start(), true); assert.equal(rtc.start(), false, "한 번만");
    assert.deepEqual(sent, [{ op: "start" }]);
    await rtc.offer("v=0 offer"); await ticks(5);
    assert.equal(peers[0].remote, "v=0 offer"); assert.deepEqual(sent.at(-1), { op: "answer", sdp: "v=0 answer-MARK" }, "답은 같은 통로로");
    peers[0].ontrack?.({ streams: [], track: "track-1" });
    assert.deepEqual(video.srcObject, { track: "track-1" }); assert.equal(video.plays, 1, "트랙이 오면 <video> 에 붙이고 재생");
    video.readyState = 2; t.advance(RTC_TIMING.pollMs);
    assert.deepEqual(sent.at(-1), { op: "playing" }); assert.equal(rtc.state, "playing");
    // 그림 칸이 바뀌어도(펼친 카드 ↔ 전체 화면) 같은 영상을 붙인다
    const next: VideoLike = { srcObject: null, readyState: 4, paused: true, play() { next.paused = false; } };
    rtc.attach(null); rtc.attach(next);
    assert.deepEqual(next.srcObject, { track: "track-1" });
    // 60초 검사 — 멈춰 있으면 JPEG 로
    next.paused = true; t.advance(RTC_TIMING.aliveCheckMs);
    assert.deepEqual(sent.at(-1), { op: "stop" }); assert.equal(rtc.state, "off"); assert.equal(peers[0].closed, true);
    assert.equal(rtc.start(), false, "죽은 뒤에는 이 연결에서 다시 시도하지 않는다(JPEG 그대로)");
    rtc.dispose();

    // 5초 안에 영상이 안 서면 멈추고 JPEG
    const t2 = fakeClock(); const sent2: RtcClientMessage[] = [];
    const slow: VideoLike = { srcObject: null, readyState: 0, paused: true, play() {} };
    const rtc2 = createRtcClient({ send: (message) => { sent2.push(message); }, onState: () => {}, env: { clock: t2.clock, peer: makePeer, stream: (track) => ({ track }) } });
    rtc2.attach(slow); rtc2.start(); await rtc2.offer("v=0"); await ticks(5);
    t2.advance(RTC_TIMING.playWithinMs - 1); assert.equal(rtc2.state, "connecting");
    t2.advance(1); assert.deepEqual(sent2.at(-1), { op: "stop" }); assert.equal(rtc2.state, "off");
    // 작업 서버가 닫음(상한 · 꺼짐) → off, 다시 시도 안 함
    const t3 = fakeClock();
    const rtc3 = createRtcClient({ send: () => {}, onState: () => {}, env: { clock: t3.clock, peer: makePeer, stream: (track) => ({ track }) } });
    rtc3.attach(slow); rtc3.start(); rtc3.closed();
    assert.equal(rtc3.state, "off"); assert.equal(rtc3.start(), false);
    // 다시 붙음(새 통로) — 세션은 서버가 이미 닫았다: 잊고 다시 시작할 수 있다(죽은 적이 없으면)
    const rtc4 = createRtcClient({ send: () => {}, onState: () => {}, env: { clock: fakeClock().clock, peer: makePeer, stream: (track) => ({ track }) } });
    rtc4.attach(slow); rtc4.start(); rtc4.reset();
    assert.equal(rtc4.state, "idle"); assert.equal(rtc4.start(), true);
    for (const item of [rtc2, rtc3, rtc4]) item.dispose();
    assert.equal(t2.live() + t3.live(), 0, "dispose 뒤 남은 시계 0");
  });

  await rule("6) 카드 · 전체 화면 — <video playsinline muted autoplay> 를 그림 위에(영상이 설 때만 보임) · 그림은 대체 길", () => {
    const screen = read("components/agent-handover-screen.tsx");
    assert.match(screen, /<video ref=\{props\.attachVideo\} className=\{styles\.media\} playsInline muted autoPlay/);
    assert.match(screen, /data-on=\{props\.videoOn \? "" : undefined\}/);
    assert.match(screen, /<img ref=\{props\.attachImage\}/, "그림은 그대로 남는다");
    assert.doesNotMatch(screen, /controls/);
    const css = read("components/agent-handover-screen.module.css");
    assert.match(css, /video\.media:not\(\[data-on\]\) \{ visibility: hidden; \}/);
    assert.doesNotMatch(css, /^\.media:not\(\[src\]\)/m, "영상은 src 가 없다(srcObject) — 'src 없으면 숨김' 은 그림(img)에만");
    const card = read("components/agent-run-card.tsx");
    assert.match(card, /<video ref=\{attachVideo\} playsInline muted autoPlay/);
    assert.match(card, /createRtcClient\(/);
    assert.match(card, /if \(!caps\.current\?\.rtc \|\| !waitingNow\.current \|\| !look\.front\) return;/, "영상은 hello.rtc · 사람 차례 · 앱이 앞일 때만 시작");
    assert.match(card, /if \(!videoNode\.current\) \{ rtc\.end\(\); return; \}/, "영상 칸이 없으면(썸네일만) 영상을 멈춘다 — JPEG 가 다시 와 썸네일이 산다");
    assert.match(card, /lastFrame\.current = canvas\.toDataURL\("image\/jpeg", 0\.8\);/, "영상이 서 있는 동안 썸네일 · 남기는 카드는 영상에서 뜬 화면");
    const cardCss = read("components/agent-run-card.module.css");
    assert.match(cardCss, /\.screen video:not\(\[data-on\]\) \{ visibility: hidden; \}/);
  });

  await rule("7) 이미지 · compose — ffmpeg 설치 · werift 는 한 파일로 · UDP 50000-50019 · 기본 꺼짐", () => {
    const docker = read("ops/agent-runner/Dockerfile");
    assert.match(docker, /apt-get install -y --no-install-recommends [^\n]*\bffmpeg\b/);
    assert.doesNotMatch(docker, /--external:werift/, "werift 는 순수 JS — 작업 서버 한 파일에 묶는다");
    const compose = read("ops/agent-runner/compose.yml");
    assert.match(compose, /- "50000-50019:50000-50019\/udp"/);
    const pkg = JSON.parse(read("ops/agent-runner/package.json")) as { dependencies: Record<string, string> };
    const root = JSON.parse(read("package.json")) as { devDependencies: Record<string, string> };
    assert.ok(pkg.dependencies.werift && root.devDependencies.werift.endsWith(pkg.dependencies.werift), "루트와 같은 판");
    const readme = read("ops/agent-runner/README.md");
    assert.match(readme, /AGENT_LIVE_WEBRTC=1/); assert.match(readme, /50000-50019\/udp/);
    const main = read("scripts/agent-runner/remote/main.ts");
    assert.match(main, /createRtcFactory\(rtcConfig\)/);
  });

  await rule("8) 기록 0 — SDP · 후보 · 그림 · ffmpeg 출력은 로그에 없다", async () => {
    const { factory } = fakeFactory();
    const h = harness(factory);
    const id = await h.start();
    const a = await h.attach(id, { bin: true, view: true });
    a.session.onMessage({ type: "rtc", op: "start" }); await ticks(5);
    a.session.onMessage({ type: "rtc", op: "answer", sdp: "v=0 ANSWER-MARK-5521" });
    a.session.onMessage({ type: "rtc", op: "playing" }); a.session.onMessage({ type: "rtc", op: "stop" });
    assert.doesNotMatch(h.logs.join("\n"), /SDP-MARK|ANSWER-MARK|candidate|offer|answer|rtc/i);
    const source = read("scripts/agent-runner/remote/rtc.ts");
    assert.doesNotMatch(source, /console\.|log\(/, "영상 세션은 로그를 쓰지 않는다");
    assert.match(source, /stdio: \["pipe", "ignore", "ignore"\]/, "ffmpeg 출력은 버린다");
    assert.match(source, /iceServers: \[\]/, "바깥 STUN 서버에 묻지 않는다");
    assert.match(source, /peer\.addTransceiver\(track, \{ direction: "sendonly" \}\);\n\s*noOutsideStun\(peer\);\n\s*socket\.on/, "후보를 모으기 전에 werift 의 구글 STUN 대체값을 지운다");
    const fakePeer = { iceTransports: [{ connection: { stunServer: ["stun.l.google.com", 19302] as unknown } }] };
    assert.equal(noOutsideStun(fakePeer), 1); assert.equal(fakePeer.iceTransports[0].connection.stunServer, undefined);
    assert.doesNotMatch(read("lib/agent/remote/rtc.ts"), /console\.|localStorage|fetch\(/);
    a.session.detach();
  });

  if (failures.length) { console.error(`\n${failures.length}개 규칙 실패:\n- ${failures.join("\n- ")}`); process.exit(1); }
  console.log("\nagent-live-rtc: 설정 · ffmpeg · 서버 세션 · 기기 통로 · 기기 영상 · 카드 · 이미지 · 기록 0 통과");
}

void main();
