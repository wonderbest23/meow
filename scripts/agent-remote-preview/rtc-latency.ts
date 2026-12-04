import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import puppeteer from "puppeteer-core";
import { WebSocketServer, type WebSocket } from "ws";
import { CHROME_PATH, LocalChromeDriver } from "../agent-runner/local-chrome-driver";
import { createFrameGate } from "../agent-runner/remote/frame-gate";
import { createRtcFactory, readRtcConfig, type RtcSession } from "../agent-runner/remote/rtc";

/*
 * 화면 나이 재기 — JPEG 길(그림 문 · 이진 웹소켓) 과 실시간 영상(ffmpeg → werift → <video>) 을 같은 조건에서(이 Mac · 실제 AI 0원 · 인터넷 0번).
 *   서버 크롬이 여는 시계 페이지가 매 화면마다 지금 시각(ms 24비트)을 검은/흰 칸 두 줄로 그린다 → 화면 중계 JPEG →
 *   (a) 그림 문 → 웹소켓 → 손님 크롬이 풀어서(createImageBitmap) 칸을 읽는다  (b) 영상 세션 → 손님 크롬 <video> 의 새 화면(requestVideoFrameCallback)에서 칸을 읽는다
 *   나이 = 손님 쪽에서 읽은 때 − 서버 페이지가 그린 때(같은 컴퓨터 · 같은 시계). 두 줄이 같을 때만 센다.
 *   CPU: 작업 서버 node(이 프로세스) · ffmpeg(영상일 때) — 잰 동안의 CPU 시간 / 잰 시간.
 *   node --import tsx scripts/agent-remote-preview/rtc-latency.ts      (SECONDS_RUN=15 · PORT_BASE=60451 · ffmpeg · 크롬 필요, PR 검사에는 넣지 않는다)
 */
const SECONDS = Number(process.env.SECONDS_RUN || 15);
const PORT = Number(process.env.PORT_BASE || 60451);
const W = 412, H = 640;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const CLOCK_PAGE = `<!doctype html><meta name=viewport content="width=${W}"><body style="margin:0;background:#fff;overflow:hidden"><canvas id=c width=${W} height=${H}></canvas><script>
const g = document.getElementById("c").getContext("2d");
function draw() {
  const t = Date.now() % 16777216;
  g.fillStyle = "#fff"; g.fillRect(0, 0, ${W}, ${H});
  for (let row = 0; row < 2; row++) for (let i = 0; i < 24; i++) { g.fillStyle = (t >> (23 - i)) & 1 ? "#000" : "#fff"; g.fillRect(i * 17, row * 40, 17, 40); }
  g.fillStyle = "#222"; g.font = "18px sans-serif"; for (let y = 120; y < ${H}; y += 32) g.fillText("서버 화면 " + new Date().toISOString(), 10, y);
  if (!EVERY) requestAnimationFrame(draw);
}
const EVERY = Number(new URLSearchParams(location.search).get("every") || 0);
draw(); if (EVERY) setInterval(draw, EVERY);
</script>`;

const CLIENT_PAGE = `<!doctype html><body style="margin:0"><video id=v playsinline muted autoplay style="width:${W}px;height:${H}px;display:block"></video><canvas id=k width=${W} height=80 style="display:none"></canvas><script>
window.ages = []; window.bad = 0;
const HINT = new URLSearchParams(location.search).get("hint") === "1";
const k = document.getElementById("k").getContext("2d", { willReadFrequently: true });
function read(src) {
  k.drawImage(src, 0, 0);
  const px = k.getImageData(0, 0, ${W}, 80).data;
  const rows = [0, 1].map((row) => { let t = 0; for (let i = 0; i < 24; i++) { const at = ((row * 40 + 20) * ${W} + i * 17 + 8) * 4; const lum = 0.299 * px[at] + 0.587 * px[at + 1] + 0.114 * px[at + 2]; t = (t << 1) | (lum < 128 ? 1 : 0); } return t; });
  if (rows[0] !== rows[1]) { window.bad++; return; }
  if (rows[0] === window.lastT) return; // 같은 화면이 다시 온 것(영상의 반복 화면) — 처음 보인 때만 센다
  window.lastT = rows[0];
  window.ages.push(((Date.now() % 16777216) - rows[0] + 16777216) % 16777216);
}
window.startJpeg = () => {
  const ws = new WebSocket("ws://" + location.host + "/ws?mode=jpeg"); ws.binaryType = "arraybuffer";
  ws.onmessage = async (event) => {
    const view = new DataView(event.data); const seq = view.getUint32(5);
    ws.send(JSON.stringify({ type: "ack", seq }));
    window.jpegBytes = (window.jpegBytes || 0) + event.data.byteLength;
    const bitmap = await createImageBitmap(new Blob([event.data.slice(9)], { type: "image/jpeg" }));
    read(bitmap); bitmap.close();
  };
};
window.startRtc = () => new Promise((resolve) => {
  const ws = new WebSocket("ws://" + location.host + "/ws?mode=rtc");
  const video = document.getElementById("v"); const pc = new RTCPeerConnection({ iceServers: [] }); window.pc = pc;
  const started = Date.now(); const mark = (name) => { window.steps = window.steps || {}; window.steps[name] = Date.now() - started; };
  pc.onconnectionstatechange = () => mark(pc.connectionState);
  pc.ontrack = (event) => { mark("track"); if (HINT) { event.receiver.jitterBufferTarget = 0; event.receiver.playoutDelayHint = 0; } video.srcObject = event.streams[0] || new MediaStream([event.track]); video.play().catch(() => {}); };
  ws.onmessage = async (event) => {
    const message = JSON.parse(event.data);
    if (message.op !== "offer") return;
    mark("offer");
    await pc.setRemoteDescription({ type: "offer", sdp: message.sdp });
    await pc.setLocalDescription(await pc.createAnswer());
    if (pc.iceGatheringState !== "complete") await new Promise((done) => { pc.onicegatheringstatechange = () => pc.iceGatheringState === "complete" && done(); setTimeout(done, 1000); });
    window.answerBytes = pc.localDescription.sdp.length;
    ws.send(JSON.stringify({ op: "answer", sdp: pc.localDescription.sdp })); mark("answer");
  };
  const tick = () => { if (video.readyState >= 2) { window.readyMs = Date.now() - started; resolve(window.readyMs); const each = () => { read(video); video.requestVideoFrameCallback(each); }; video.requestVideoFrameCallback(each); } else setTimeout(tick, 50); };
  ws.onopen = () => { ws.send(JSON.stringify({ op: "start" })); tick(); };
});
window.rtcBytes = async () => { let total = 0; (await window.pc.getStats()).forEach((s) => { if (s.type === "inbound-rtp" && s.kind === "video") total = s.bytesReceived; }); return total; };
window.rtcStats = async () => { let out = {}; (await window.pc.getStats()).forEach((s) => { if (s.type === "inbound-rtp" && s.kind === "video") out = { keyFrames: s.keyFramesDecoded, frames: s.framesDecoded, pli: s.pliCount, lost: s.packetsLost, jitterBufferMs: s.jitterBufferEmittedCount ? Math.round((s.jitterBufferDelay / s.jitterBufferEmittedCount) * 1000) : null }; }); return out; };
</script>`;

const pct = (sorted: number[], p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : NaN;
/** ffmpeg 이 지금까지 쓴 CPU 시간(초) — 이 하네스가 띄운 것(127.0.0.1 RTP)만 */
function ffmpegCpuSeconds(): number {
  const out = execFileSync("ps", ["-A", "-o", "time=,command="], { encoding: "utf8" });
  let total = 0;
  for (const line of out.split("\n")) {
    if (!/ffmpeg .*rtp:\/\/127\.0\.0\.1/.test(line)) continue;
    const time = line.trim().split(/\s+/)[0];
    const parts = time.split(":").map(Number);
    total += parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
  }
  return total;
}

async function main() {
  let onFrame: ((frame: { data: string; width: number; height: number }) => void) | null = null;
  const http = createServer((req, res) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(req.url?.startsWith("/client") ? CLIENT_PAGE : CLOCK_PAGE); });
  const wss = new WebSocketServer({ server: http });
  const rtcConfig = readRtcConfig({ AGENT_LIVE_WEBRTC: "1", AGENT_RTC_PORTS: `${PORT + 10}-${PORT + 29}` });
  const createRtc = createRtcFactory(rtcConfig)!;
  wss.on("connection", (ws: WebSocket, req) => {
    const mode = new URL(req.url ?? "/", "http://x").searchParams.get("mode");
    if (mode === "jpeg") {
      const gate = createFrameGate({ send: (bytes) => ws.send(bytes, { binary: true }), clock: { now: Date.now, after: (fn, ms) => { const timer = setTimeout(fn, ms); return () => clearTimeout(timer); } }, viewing: true });
      onFrame = (frame) => gate.offer(frame);
      ws.on("message", (data) => { const message = JSON.parse(String(data)) as { seq?: number }; gate.ack(message.seq); });
      ws.on("close", () => { gate.dispose(); onFrame = null; });
      return;
    }
    let session: RtcSession | null = null;
    ws.on("message", (data) => {
      const message = JSON.parse(String(data)) as { op: string; sdp?: string };
      if (message.op === "start") { session = createRtc({ onOffer: (sdp) => ws.send(JSON.stringify({ op: "offer", sdp })), onClose: () => {} }); onFrame = (frame) => session?.push(frame); }
      if (message.op === "answer" && message.sdp) void session?.answer(message.sdp);
    });
    ws.on("close", () => { session?.close(); onFrame = null; });
  });
  await new Promise<void>((resolve) => http.listen(PORT, "127.0.0.1", resolve));

  const profile = mkdtempSync(`${tmpdir()}/oneul-rtc-latency-`);
  const driver = new LocalChromeDriver({ profileDir: profile, viewport: { width: W, height: H }, onFrame: (frame) => onFrame?.(frame) });
  const client = await puppeteer.launch({ executablePath: CHROME_PATH, headless: true, pipe: true });
  const results: Record<string, unknown>[] = [];
  try {
    await driver.open();
    // anim: 매 화면 바뀜(스크롤 · 움직임)   500ms: 가끔 바뀜(글자 입력처럼 — 크롬은 바뀔 때만 그림을 준다)
    for (const [scene, mode] of [["anim", "jpeg"], ["anim", "rtc"], ["500ms", "jpeg"], ["500ms", "rtc"]] as const) {
      await driver.goto(`http://127.0.0.1:${PORT}/clock${scene === "500ms" ? "?every=500" : ""}`);
      const page = await client.newPage();
      await page.setViewport({ width: W, height: H });
      await page.goto(`http://127.0.0.1:${PORT}/client${process.env.HINT === "1" ? "?hint=1" : ""}`);
      let readyMs: number | null = null;
      if (mode === "jpeg") await page.evaluate("window.startJpeg()");
      else readyMs = await page.evaluate("window.startRtc()") as number;
      await sleep(2000); // 처음 2초는 버린다(연결 · 첫 키프레임)
      await page.evaluate("window.ages = []; window.bad = 0;");
      const bytes0 = mode === "jpeg" ? await page.evaluate("window.jpegBytes || 0") as number : await page.evaluate("window.rtcBytes()") as number;
      const cpu0 = process.cpuUsage(), ff0 = mode === "rtc" ? ffmpegCpuSeconds() : 0, t0 = Date.now();
      await sleep(SECONDS * 1000);
      const cpu = process.cpuUsage(cpu0), ff = mode === "rtc" ? ffmpegCpuSeconds() - ff0 : 0, took = (Date.now() - t0) / 1000;
      const bytes1 = mode === "jpeg" ? await page.evaluate("window.jpegBytes || 0") as number : await page.evaluate("window.rtcBytes()") as number;
      const ages = (await page.evaluate("window.ages") as number[]).sort((a, b) => a - b);
      const bad = await page.evaluate("window.bad") as number;
      results.push({
        scene, mode, frames: ages.length, fps: Math.round((ages.length / took) * 10) / 10, unreadable: bad,
        ageP50ms: pct(ages, 50), ageP95ms: pct(ages, 95), ageMaxMs: ages.at(-1),
        nodeCpuPct: Math.round(((cpu.user + cpu.system) / 1e6 / took) * 1000) / 10,
        ...(mode === "rtc" ? { ffmpegCpuPct: Math.round((ff / took) * 1000) / 10, readyMs, steps: await page.evaluate("window.steps"), stats: await page.evaluate("window.rtcStats()"), answerBytes: await page.evaluate("window.answerBytes") } : {}),
        kbps: Math.round(((bytes1 - bytes0) * 8) / 1000 / took),
      });
      await page.close();
      await sleep(500);
    }
    for (const row of results) console.log(JSON.stringify(row));
  } finally {
    await client.close().catch(() => undefined);
    await driver.close().catch(() => undefined);
    wss.close(); http.close();
    rmSync(profile, { recursive: true, force: true });
  }
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
