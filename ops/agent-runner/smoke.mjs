// 작업 서버 스모크 — 떠 있는 작업 서버(컨테이너)에 약속을 전부 쳐 본다. 실제 AI · 실제 사이트 0번(검증 전용 스위치 + 가짜 사이트).
//   node --import tsx ops/agent-runner/smoke.mjs --phase=main|restart|timeout|headed|connect|reconnect
//   headed: 화면 있는 크롬(AGENT_CHROME_HEADLESS=0 · 가상 화면)에서도 화면 프레임 · 넘겨받기 입력 · 메모리 · 좀비가 괜찮은지
//   connect → (컨테이너 다시 띄움) → reconnect: 앱 · 서비스 연결 → 금고 API 에 암호문 저장 → 다시 뜬 뒤 그 일을 로그인 없이 → 끊으면 다시 로그인
// 환경값: SMOKE_URL(기본 http://127.0.0.1:60351) · SMOKE_KEY(작업 서버 열쇠 — 값은 출력하지 않는다) · SMOKE_ORIGIN(허용된 Origin)
//         SMOKE_CONTAINER(있으면 docker stats · docker top 으로 메모리 · 프로세스도 본다) · SMOKE_STATE(단계 사이에 작업 번호를 넘기는 파일)
// verify-local.sh 가 컨테이너를 띄우고 이 파일을 단계별로 부른다. 저장소 루트에서 돌린다(ws · tsx 를 루트 node_modules 에서 쓴다).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import WebSocket from "ws";
import { AGENT_KEY_HEADER, signLiveToken } from "../../lib/agent/remote/token.ts";

const URL_BASE = (process.env.SMOKE_URL ?? "http://127.0.0.1:60351").replace(/\/+$/, "");
const KEY = process.env.SMOKE_KEY ?? "";
const ORIGIN = process.env.SMOKE_ORIGIN ?? "https://oneulstart.com";
const CONTAINER = process.env.SMOKE_CONTAINER ?? "";
const STATE_FILE = process.env.SMOKE_STATE ?? "";
// 가짜 오늘창업 금고 API(ops/agent-runner/fake-vault.mjs) — connect · reconnect 단계가 저장된 것을 직접 들여다볼 때만
const VAULT_URL = (process.env.SMOKE_VAULT_URL ?? "").replace(/\/+$/, "");
const phase = process.argv.find((item) => item.startsWith("--phase="))?.slice(8) ?? "main";
if (KEY.length < 32) { console.error("SMOKE_KEY(작업 서버 열쇠)를 주세요"); process.exit(2); }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let failed = 0;
const check = (name, ok, detail = "") => { if (!ok) failed++; console.log(`  ${ok ? "○" : "×"} ${name}${detail ? ` — ${detail}` : ""}`); return ok; };
// 지어낸 예시 사업 정보(실제 손님 정보 아님)
const VAULT = { bizName: "달빛 반찬", industry: "반찬 제조 · 온라인 판매", items: "수제 반찬 세트", address: "서울 마포구 시험로 12, 3층", premises: "home", openDate: "2027-01-15", employees: "0명(혼자)", mallName: "달빛 반찬 스토어", mallUrl: "https://example.com/dalbit" };
const TYPED = "smoke-손님-입력-7731";
// 손님 가명 — 오늘창업 서버가 만드는 것과 같은 모양(32글자)
const owner = (name) => `smoke-owner-${name}`.padEnd(32, "0");

async function api(method, path, { key = KEY, body } = {}) {
  const res = await fetch(`${URL_BASE}${path}`, { method, headers: { ...(key === null ? {} : { [AGENT_KEY_HEADER]: key }), ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let json = null;
  try { json = await res.json(); } catch { /* 본문 없음 */ }
  return { status: res.status, json, headers: res.headers };
}
const startConnect = (owner, connectionId) => api("POST", "/runs", { body: { owner, kind: "connect", connectionId, viewport: { width: 412, height: 640 } } });
const startRun = (owner) => api("POST", "/runs", { body: { owner, planId: "smoke-plan", recipeId: "biz-registration", vault: VAULT, viewport: { width: 412, height: 640 } } });
const stateOf = async (id) => (await api("GET", `/runs/${id}`)).json;
async function waitFor(id, test, ms = 60_000) {
  const end = Date.now() + ms;
  let last = null;
  while (Date.now() < end) { last = await stateOf(id); if (last && test(last)) return last; await sleep(250); }
  return last;
}

/** 손님 기기처럼 붙는다 — 붙으면 {ws, events, closed}, 거절되면 {status}. bin: 새 화면처럼 이진 그림을 받는다(frames=bin · 받은 그림은 {event:"bin", data:Buffer}) */
function connect(runId, token, origin = ORIGIN, bin = false) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${URL_BASE.replace(/^http/, "ws")}/runs/${runId}/live${token === null ? "" : `?${bin ? "frames=bin&view=1&" : ""}token=${encodeURIComponent(token)}`}`, { headers: origin ? { origin } : {} });
    const events = [];
    let close;
    const closed = new Promise((done) => { close = done; });
    ws.on("message", (data, isBinary) => { if (isBinary) { events.push({ event: "bin", data: Buffer.from(data) }); return; } try { events.push(JSON.parse(String(data))); } catch { /* 버림 */ } });
    ws.on("close", (code, reason) => close({ code, reason: String(reason) }));
    ws.on("unexpected-response", (_req, res) => { resolve({ status: res.statusCode }); res.resume(); });
    ws.on("open", () => resolve({ ws, events, closed }));
    ws.on("error", () => resolve({ status: 0 }));
  });
}
const send = (ws, message) => ws.send(JSON.stringify(message));
const lastOf = (events, name) => { for (let i = events.length - 1; i >= 0; i--) if (events[i].event === name) return events[i].data; return null; };
async function waitEvent(events, test, ms = 30_000) { const end = Date.now() + ms; while (Date.now() < end) { if (test()) return true; await sleep(100); } return false; }

function docker(...args) { try { return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); } catch { return ""; } }
const memory = () => (CONTAINER ? docker("stats", "--no-stream", "--format", "{{.MemUsage}}", CONTAINER).split("/")[0].trim() : "");
/** 컨테이너 안의 크롬 프로세스 수 · 좀비(defunct) 수 */
function processes() {
  if (!CONTAINER) return null;
  const lines = docker("top", CONTAINER, "-eo", "pid,stat,args").split("\n").slice(1);
  return { xvfb: lines.filter((line) => /Xvfb/.test(line)).length, headless: lines.filter((line) => /--headless/.test(line)).length, chrome: lines.filter((line) => /chromium|chrome/.test(line)).length, zombies: lines.filter((line) => /^\s*\d+\s+Z/.test(line) || /defunct/.test(line)).length, noSandbox: lines.filter((line) => /--no-sandbox/.test(line)).length, total: lines.length };
}
const saved = () => (STATE_FILE && existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {});
const save = (data) => { if (STATE_FILE) writeFileSync(STATE_FILE, JSON.stringify({ ...saved(), ...data })); };

async function main() {
  console.log("[1] 잠금 — 열쇠");
  const health = await api("GET", "/healthz", { key: null });
  check("healthz 는 열쇠 없이 {ok, draining, active} 만(숫자 · 참거짓)", health.status === 200 && /^\{"ok":true,"draining":false,"active":\d+\}$/.test(JSON.stringify(health.json)), JSON.stringify(health.json));
  check("응답 머리글에 버전 · 서버 종류가 없다", !health.headers.get("x-powered-by") && !health.headers.get("server"));
  for (const [method, path] of [["GET", "/runs/run-00000000000000000000"], ["POST", "/runs"], ["POST", "/runs/run-00000000000000000000/stop"], ["GET", "/"], ["GET", "/vault"], ["GET", "/health"]]) {
    const none = await api(method, path, { key: null, body: method === "POST" ? { owner: owner("x"), planId: "p", recipeId: "biz-registration", vault: VAULT } : undefined });
    const wrong = await api(method, path, { key: `${KEY.slice(0, -1)}${KEY.endsWith("0") ? "1" : "0"}` });
    check(`${method} ${path} — 열쇠 없이 401 · 틀린 열쇠 401`, none.status === 401 && wrong.status === 401, `${none.status} · ${wrong.status}`);
  }
  check("맞는 열쇠 · 없는 작업은 404", (await api("GET", "/runs/run-00000000000000000000")).status === 404);
  check("준비되지 않은 일은 400", (await api("POST", "/runs", { body: { owner: owner("x"), planId: "p", recipeId: "trademark-search", vault: VAULT } })).status === 400);
  const mem0 = memory();
  const proc0 = processes();
  if (proc0) check("작업이 없을 때 크롬 프로세스 0개", proc0.chrome === 0, `${proc0.chrome}개`);

  console.log("[2] 작업 시작 · 손님 기기 입장권");
  const first = await startRun(owner("a"));
  const r1 = first.json?.runId;
  if (!check("POST /runs → {runId}", first.status === 200 && /^run-[0-9a-f]{20}$/.test(r1 ?? ""), String(first.status))) return;
  const token = await signLiveToken(KEY, { runId: r1, owner: owner("a") });
  const now = Math.floor(Date.now() / 1000);
  const refusals = [
    ["틀린 입장권(한 글자 바뀜)", await connect(r1, `${token.slice(0, -2)}AA`), 401], ["입장권 없음", await connect(r1, null), 401],
    ["만료된 입장권", await connect(r1, await signLiveToken(KEY, { runId: r1, owner: owner("a") }, now - 600)), 401],
    ["남의 입장권(다른 손님)", await connect(r1, await signLiveToken(KEY, { runId: r1, owner: owner("b") })), 401],
    ["다른 작업의 입장권", await connect(r1, await signLiveToken(KEY, { runId: "run-11111111111111111111", owner: owner("a") })), 401],
    ["다른 열쇠로 만든 입장권", await connect(r1, await signLiveToken("z".repeat(48), { runId: r1, owner: owner("a") })), 401],
    ["서버 열쇠를 입장권 자리에", await connect(r1, KEY), 401],
    ["허용되지 않은 Origin", await connect(r1, token, "https://evil.example"), 403], ["Origin 없음", await connect(r1, token, ""), 403],
  ];
  for (const [name, got, status] of refusals) { check(`${name} → ${status}`, got.status === status, String(got.status ?? "붙어 버림")); got.ws?.close(); }
  const a = await connect(r1, token);
  if (!check("맞는 입장권 · 허용된 Origin → 붙는다", Boolean(a.ws))) return;
  const waiting1 = await waitFor(r1, (state) => state.status === "needs_human");
  check("접속 → 로그인 화면에서 손님에게 넘긴다", waiting1?.handoff?.reason === "login", `${waiting1?.status} · ${waiting1?.handoff?.reason}`);
  check("GET /runs/:id 에 owner 가 있다", waiting1?.owner === owner("a") && waiting1?.planId === "smoke-plan");
  await waitEvent(a.events, () => lastOf(a.events, "frame") && (lastOf(a.events, "fields")?.length ?? 0) >= 2);
  const frame = lastOf(a.events, "frame");
  check("화면 프레임(JPEG)이 온다", Boolean(frame?.data) && frame.width === 412 && Buffer.from(frame.data, "base64").subarray(0, 2).toString("hex") === "ffd8", frame ? `${Math.round(frame.data.length * 0.75 / 1024)}KB` : "없음");
  // 새 화면(frames=bin) — 이진 그림 [종류 1][폭][높이][차례][JPEG](lib/agent/remote/frame-wire.ts)
  const b = await connect(r1, await signLiveToken(KEY, { runId: r1, owner: owner("a") }), ORIGIN, true);
  if (b.ws) {
    await waitEvent(b.events, () => lastOf(b.events, "bin"), 10_000);
    const bin = lastOf(b.events, "bin");
    check("이진 화면 그림(frames=bin)이 온다 — 종류 1 · 412×640 · JPEG", Boolean(bin) && bin[0] === 1 && bin.readUInt16BE(1) === 412 && bin.readUInt16BE(3) === 640 && bin.subarray(9, 11).toString("hex") === "ffd8", bin ? `${Math.round(bin.length / 1024)}KB` : "없음");
    check("이진 기기에는 JSON 그림이 없다", !lastOf(b.events, "frame"));
    b.ws.close();
  } else check("이진 화면 그림(frames=bin)이 온다", false, `${b.status}`);
  const mem1 = memory();

  console.log("[3] 상한 — 손님당 1개 · 동시 2개");
  const dup = await startRun(owner("a"));
  check("같은 손님의 두 번째 작업 → 409 owner_active(돌고 있는 작업 번호)", dup.status === 409 && dup.json?.reason === "owner_active" && dup.json?.runId === r1, `${dup.status} ${dup.json?.reason}`);
  const second = await startRun(owner("b"));
  const r2 = second.json?.runId;
  check("다른 손님의 작업 → 시작", second.status === 200);
  await waitFor(r2, (state) => state.status === "needs_human");
  await sleep(1500);
  const mem2 = memory();
  const proc2 = processes();
  const busy = await startRun(owner("c"));
  check("세 번째 동시 작업 → 429 busy", busy.status === 429 && busy.json?.reason === "busy", `${busy.status} ${busy.json?.reason}`);
  if (proc2) check("크롬이 샌드박스를 켠 채 돈다(--no-sandbox 없음)", proc2.chrome > 0 && proc2.noSandbox === 0, `크롬 프로세스 ${proc2.chrome}개`);

  console.log("[4] 입장권 만료 → 끊김");
  const brief = await connect(r2, await signLiveToken(KEY, { runId: r2, owner: owner("b") }, Math.floor(Date.now() / 1000), 4));
  const cut = brief.ws ? await Promise.race([brief.closed, sleep(9000).then(() => null)]) : null;
  check("만료되면 4401 로 끊는다", cut?.code === 4401 && cut.reason === "token_expired", cut ? `${cut.code} ${cut.reason}` : "끊기지 않음");
  const again = await connect(r2, await signLiveToken(KEY, { runId: r2, owner: owner("b") }));
  check("새 입장권으로 다시 붙는다", Boolean(again.ws) && await waitEvent(again.events, () => lastOf(again.events, "state")?.status === "needs_human", 5000));
  again.ws?.close();

  console.log("[5] 넘겨받기 → 채움 → 제출 넘겨받기 → 완료");
  const fields = lastOf(a.events, "fields") ?? [];
  const user = fields.find((field) => !field.secret), pass = fields.find((field) => field.secret);
  // 손님 → 서버는 웹 쪽(lib/agent/remote/live.ts)과 같은 모양: {type:"input", input} · {type:"resume", saveLogin}
  const input = (value) => send(a.ws, { type: "input", input: value });
  const tap = (field) => input({ type: "tap", x: field.x + field.w / 2, y: field.y + field.h / 2 });
  if (check("입력칸 자리가 온다(아이디 · 비밀번호)", Boolean(user && pass))) {
    tap(user); await sleep(300); input({ type: "text", text: TYPED }); await sleep(300);
    tap(pass); await sleep(300); input({ type: "text", text: `${TYPED}-pw` }); await sleep(300);
    input({ type: "key", key: "Enter" }); await sleep(1500);
  }
  send(a.ws, { type: "resume", saveLogin: true });
  const waiting2 = await waitFor(r1, (state) => state.status !== "running" && state.handoff?.reason !== "login", 90_000);
  check("신청서를 채우고 제출 앞에서 손님에게 넘긴다", waiting2?.status === "needs_human" && waiting2?.handoff?.reason === "submit", `${waiting2?.status} · ${waiting2?.handoff?.reason ?? waiting2?.ended}`);
  check("채운 걸음이 기록에 있다", (waiting2?.steps ?? []).filter((step) => step.by === "agent" && /칸을 채웠어요/.test(step.text)).length >= 5, `${(waiting2?.steps ?? []).length}걸음`);
  check("가짜 사이트(일반 사이트)는 로그인 저장을 물었고, 동의해서 금고에 저장됐다", waiting1?.handoff?.offerSave === true && (waiting2?.steps ?? []).some((step) => /자동으로 로그인하도록 저장했어요/.test(step.text)));
  const mem3 = memory();
  await waitEvent(a.events, () => (lastOf(a.events, "fields")?.length ?? 0) >= 1, 5000);
  const formField = (lastOf(a.events, "fields") ?? [])[0];
  if (check("제출 화면의 입력칸 자리가 온다", Boolean(formField))) { tap(formField); await sleep(300); input({ type: "key", key: "Enter" }); await sleep(1500); }
  send(a.ws, { type: "resume" });
  const done = await waitFor(r1, (state) => ["done", "failed", "stopped"].includes(state.status), 60_000);
  check("완료 — 접수 번호를 읽었다", done?.status === "done" && /^OS-2026-\d+$/.test(done?.result?.value ?? ""), `${done?.status} · ${done?.result?.value ?? done?.ended}`);
  const end = await Promise.race([a.closed, sleep(5000).then(() => null)]);
  check("끝나면 통로를 4410 으로 닫는다", end?.code === 4410, String(end?.code));
  check("상태 · 통로로 온 상태에 손님이 친 글이 없다", !JSON.stringify([done, a.events.filter((item) => item.event !== "frame")]).includes(TYPED));
  check("상태에 화면 그림이 없다", !/"(data|frame|screenshot)"/.test(JSON.stringify(done)));

  console.log("[6] 중지 · 하루 횟수 상한");
  check("POST /runs/:id/stop", (await api("POST", `/runs/${r2}/stop`)).status === 200);
  const stopped = await waitFor(r2, (state) => state.status === "stopped", 10_000);
  check("중지된 작업은 stopped", stopped?.status === "stopped", stopped?.status);
  await sleep(1500);
  const procIdle = processes();
  if (procIdle) check("작업이 끝나면 크롬 프로세스 0개 · 좀비 0개", procIdle.chrome === 0 && procIdle.zombies === 0, `크롬 ${procIdle.chrome} · 좀비 ${procIdle.zombies}`);
  const third = await startRun(owner("c"));
  const r3 = third.json?.runId;
  check("오늘 세 번째 작업 → 시작", third.status === 200, String(third.status));
  await waitFor(r3, (state) => state.status === "needs_human");
  const over = await startRun(owner("d"));
  check("서버 전체 하루 횟수 상한(3번)을 넘으면 429 server_limit", over.status === 429 && over.json?.reason === "server_limit", `${over.status} ${over.json?.reason}`);
  save({ r1, r3, receipt: done?.result?.value ?? null });
  if (CONTAINER) console.log(`\n  메모리(docker stats): 브라우저 0개 ${mem0} · 1개 ${mem1} · 2개 ${mem2} · 1개가 신청서를 채운 뒤 ${mem3}`);
}

/** 컨테이너를 다시 띄운 뒤 — 끝난 작업의 결과가 남아 있고, 돌던 작업은 멈춘 것으로 보인다 */
async function restart() {
  console.log("[7] 다시 뜬 뒤");
  const { r1, r3, receipt } = saved();
  const done = await stateOf(r1);
  check("끝난 작업의 결과가 다시 떠도 조회된다", done?.status === "done" && done?.result?.value === receipt && done?.owner === owner("a"), `${done?.status} · ${done?.result?.value}`);
  const cutOff = await stateOf(r3);
  check("돌던 작업은 '서버가 다시 시작돼 멈췄어요'", cutOff?.status === "stopped" && cutOff?.ended === "서버가 다시 시작돼 멈췄어요", `${cutOff?.status} · ${cutOff?.ended}`);
  const over = await startRun(owner("e"));
  check("하루 횟수는 다시 떠도 이어서 센다(429 server_limit)", over.status === 429 && over.json?.reason === "server_limit", `${over.status} ${over.json?.reason}`);
  const proc = processes();
  if (proc) check("크롬 프로세스 0개 · 좀비 0개", proc.chrome === 0 && proc.zombies === 0, `크롬 ${proc.chrome} · 좀비 ${proc.zombies}`);
  const late = await connect(r1, await signLiveToken(KEY, { runId: r1, owner: owner("a") }));
  const ok = late.ws ? await waitEvent(late.events, () => lastOf(late.events, "state")?.status === "done", 4000) : false;
  check("끝난 작업에 붙으면 마지막 상태를 받는다", ok);
  late.ws?.close();
}

/** 넘겨받기 대기 상한(이 단계의 컨테이너는 0.1분) — 손님이 오지 않으면 작업을 닫고 브라우저 · 프로필을 지운다 */
async function timeout() {
  console.log("[8] 넘겨받기 대기 상한");
  const made = await startRun(owner("t"));
  const id = made.json?.runId;
  if (!check("작업 시작", made.status === 200)) return;
  const waiting = await waitFor(id, (state) => state.status === "needs_human");
  check("손님을 기다린다", waiting?.status === "needs_human");
  const closed = await waitFor(id, (state) => state.status === "stopped", 20_000);
  check("대기 상한이 지나면 닫는다", closed?.status === "stopped" && /기다리는 시간이 지나서/.test(closed?.ended ?? ""), `${closed?.status} · ${closed?.ended}`);
  await sleep(1500);
  const proc = processes();
  if (proc) check("크롬 프로세스 0개 · 좀비 0개", proc.chrome === 0 && proc.zombies === 0, `크롬 ${proc.chrome} · 좀비 ${proc.zombies}`);
  if (CONTAINER) check("브라우저 프로필 폴더가 비었다", docker("exec", CONTAINER, "sh", "-c", "find /work -mindepth 1 | wc -l") === "0");
}

/** JPEG 그림의 실제 크기(SOF 머리글) — 화면 있는 크롬에서도 손님 화면 크기 그대로 오는지 본다 */
function jpegSize(base64) {
  const bytes = Buffer.from(base64, "base64");
  for (let i = 2; i + 9 < bytes.length;) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1], length = bytes.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    i += 2 + length;
  }
  return null;
}
/** 가짜 사이트의 로그인 화면에서 손님처럼 아이디 · 비밀번호를 넣고 로그인한다 */
async function loginByHand(live) {
  await waitEvent(live.events, () => (lastOf(live.events, "fields")?.length ?? 0) >= 2);
  const fields = lastOf(live.events, "fields") ?? [];
  const user = fields.find((field) => !field.secret), pass = fields.find((field) => field.secret);
  if (!user || !pass) return false;
  const input = (value) => send(live.ws, { type: "input", input: value });
  const tap = (field) => input({ type: "tap", x: field.x + field.w / 2, y: field.y + field.h / 2 });
  tap(user); await sleep(300); input({ type: "text", text: TYPED }); await sleep(300);
  tap(pass); await sleep(300); input({ type: "text", text: `${TYPED}-pw` }); await sleep(300);
  input({ type: "key", key: "Enter" }); await sleep(1500);
  return true;
}
const vaultCall = async (path, method = "GET") => { const res = await fetch(`${VAULT_URL}${path}`, { method, headers: { [AGENT_KEY_HEADER]: KEY } }); return { status: res.status, json: await res.json().catch(() => null) }; };

/** 화면 있는 보통 크롬(가상 화면) — 창 없는 크롬과 같은 약속이 그대로 통하는지 */
async function headed() {
  console.log("[H] 화면 있는 크롬(가상 화면 Xvfb)");
  const idle = processes(), mem0 = memory();
  if (idle) check("작업이 없을 때: 가상 화면 1개 · 크롬 0개 · 좀비 0개", idle.xvfb === 1 && idle.chrome === 0 && idle.zombies === 0, `Xvfb ${idle.xvfb} · 크롬 ${idle.chrome} · 좀비 ${idle.zombies}`);
  const first = await startRun(owner("h1"));
  const r1 = first.json?.runId;
  if (!check("작업 시작", first.status === 200, String(first.status))) return;
  const a = await connect(r1, await signLiveToken(KEY, { runId: r1, owner: owner("h1") }));
  if (!check("손님 기기가 붙는다", Boolean(a.ws))) return;
  const waiting = await waitFor(r1, (state) => state.status === "needs_human");
  check("접속 → 로그인 화면에서 손님에게 넘긴다", waiting?.handoff?.reason === "login", `${waiting?.status} · ${waiting?.handoff?.reason ?? waiting?.ended}`);
  await waitEvent(a.events, () => lastOf(a.events, "frame") && (lastOf(a.events, "fields")?.length ?? 0) >= 2);
  const frame = lastOf(a.events, "frame"), size = frame ? jpegSize(frame.data) : null;
  check("화면 프레임(JPEG)이 손님 화면 크기 그대로 온다", size?.width === 412 && size?.height === 640, size ? `${size.width}×${size.height} · ${Math.round(frame.data.length * 0.75 / 1024)}KB` : "없음");
  const running = processes(), mem1 = memory();
  if (running) {
    check("크롬이 화면 있는 모드로 돈다(--headless 없음)", running.chrome > 0 && running.headless === 0, `크롬 프로세스 ${running.chrome}개 · --headless ${running.headless}개`);
    check("샌드박스를 켠 채 돈다(--no-sandbox 없음)", running.noSandbox === 0);
  }
  const lang = CONTAINER ? docker("exec", CONTAINER, "node", "-e", "fetch('http://127.0.0.1:60312/__lang').then(r=>r.text()).then(t=>console.log(t))") : "";
  if (CONTAINER) check("크롬이 한국어로 알린다(Accept-Language)", /^ko/.test(lang), lang || "없음");
  const second = await startRun(owner("h2"));
  const r2 = second.json?.runId;
  await waitFor(r2, (state) => state.status === "needs_human");
  await sleep(1500);
  const mem2 = memory();
  check("넘겨받기 입력(누르기 · 글자 · 엔터)이 서버 브라우저에 닿는다", await loginByHand(a));
  send(a.ws, { type: "resume", saveLogin: false });
  const filled = await waitFor(r1, (state) => state.status !== "running" && state.handoff?.reason !== "login", 90_000);
  check("로그인된 뒤 신청서를 채우고 제출 앞에서 넘긴다", filled?.status === "needs_human" && filled?.handoff?.reason === "submit", `${filled?.status} · ${filled?.handoff?.reason ?? filled?.ended}`);
  check("상태에 손님이 친 글이 없다", !JSON.stringify([filled, a.events.filter((item) => item.event !== "frame")]).includes(TYPED));
  a.ws.close();
  await api("POST", `/runs/${r1}/stop`); await api("POST", `/runs/${r2}/stop`);
  await waitFor(r1, (state) => state.status === "stopped", 10_000); await waitFor(r2, (state) => state.status === "stopped", 10_000);
  await sleep(1500);
  const after = processes();
  if (after) check("작업이 끝나면 크롬 0개 · 좀비 0개(가상 화면은 그대로 1개)", after.chrome === 0 && after.zombies === 0 && after.xvfb === 1, `크롬 ${after.chrome} · 좀비 ${after.zombies} · Xvfb ${after.xvfb}`);
  if (CONTAINER) check("브라우저 프로필 폴더가 비었다", docker("exec", CONTAINER, "sh", "-c", "find /work -mindepth 1 | wc -l") === "0");
  if (CONTAINER) console.log(`\n  메모리(docker stats · 화면 있는 크롬): 브라우저 0개 ${mem0} · 1개 ${mem1} · 2개 ${mem2}`);
}

/** 앱 · 서비스 연결 → 금고 API(가짜 오늘창업 금고)에 암호문으로 저장 */
async function connectPhase() {
  console.log("[C] 앱 · 서비스 연결");
  const who = owner("conn");
  for (const id of ["hometax", "gov24", "google", "없는-서비스"]) check(`${id}: 시작할 수 없는 서비스 → 400`, (await startConnect(who, id)).status === 400);
  const made = await startConnect(who, "naver");
  const id = made.json?.runId;
  if (!check("POST /runs {kind:connect, connectionId:naver} → {runId}", made.status === 200, `${made.status} ${JSON.stringify(made.json)}`)) return;
  const live = await connect(id, await signLiveToken(KEY, { runId: id, owner: who }));
  const waiting = await waitFor(id, (state) => state.status === "needs_human");
  check("로그인 화면을 열고 곧바로 손님에게 넘긴다", waiting?.handoff?.reason === "login" && waiting?.recipeId === "connect:naver", `${waiting?.status} · ${waiting?.handoff?.reason ?? waiting?.ended}`);
  check("저장을 따로 묻지 않는다(연결이 곧 동의)", waiting?.handoff?.offerSave === false);
  send(live.ws, { type: "resume" });
  const again = await waitFor(id, (state) => state.status === "needs_human" && state.handoff?.retry === true, 15_000);
  check("로그인하지 않고 [다 했어요] → '아직 로그인되지 않은 것 같아요' 하고 다시 넘긴다", again?.handoff?.retry === true && /아직 로그인되지 않은/.test(again?.handoff?.message ?? ""), again?.handoff?.message ?? again?.status);
  if (VAULT_URL) check("로그인 전에는 금고에 아무것도 없다", ((await vaultCall(`/items?owner=${who}`)).json?.items ?? []).length === 0);
  check("손님이 직접 로그인한다", await loginByHand(live));
  send(live.ws, { type: "resume" });
  const done = await waitFor(id, (state) => ["done", "failed", "stopped"].includes(state.status), 30_000);
  check("끝 — '네이버를 연결했어요'", done?.status === "done" && done?.result?.summary === "네이버를 연결했어요", `${done?.status} · ${done?.result?.summary ?? done?.ended}`);
  check("상태 · 통로에 손님이 친 글이 없다", !JSON.stringify([done, live.events.filter((item) => item.event !== "frame")]).includes(TYPED));
  live.ws?.close();
  if (VAULT_URL) {
    const list = await vaultCall(`/items?owner=${who}`);
    const item = list.json?.items?.[0];
    check("금고 API 에 로그인 상태 한 줄(자리 naver.com · 종류 session)", list.status === 200 && list.json.items.length === 1 && item.site === "naver.com" && item.kind === "session", JSON.stringify(list.json?.items?.map((row) => [row.site, row.kind])));
    const dump = await vaultCall("/__dump");
    const text = JSON.stringify(dump.json);
    check("금고에 든 것은 암호문뿐(쿠키 이름 · 값 · 손님이 친 글이 없다)", dump.status === 200 && dump.json.rows.length === 1 && !/sid|fk[a-z0-9]{12}|HttpOnly/.test(dump.json.rows[0].ciphertext) && !text.includes(TYPED) && !text.includes("httpOnly"), `${dump.json?.rows?.[0]?.ciphertext?.length ?? 0}글자`);
    check("목록에는 겉모습만(암호문 칸이 없다)", item && !("ciphertext" in item) && !("wrappedKey" in item));
  }
  if (CONTAINER) {
    const ledger = docker("exec", CONTAINER, "sh", "-c", "cat /data/ledger/*.json");
    let run = null;
    try { run = JSON.parse(ledger).runs.find((row) => row.id === id); } catch { /* 아래에서 실패로 */ }
    check("비용 장부에 0원 한 줄(AI 호출 0번)", run?.label === "connect:naver" && run.calls === 0 && run.usd === 0, run ? `${run.label} · 호출 ${run.calls} · ${run.usd}달러` : "없음");
  }
  save({ connectOwner: who });
}

/** 컨테이너를 다시 띄운 뒤 — 금고 API 에 남아 있으므로 그 일을 로그인 없이 시작한다. 끊으면 다시 로그인 */
async function reconnect() {
  console.log("[R] 다시 뜬 뒤 — 저장해 둔 로그인으로");
  const who = saved().connectOwner;
  if (!check("앞 단계의 손님", Boolean(who))) return;
  const made = await startRun(who);
  const id = made.json?.runId;
  if (!check("그 손님의 일(사업자등록 — 검증에서는 가짜 사이트) 시작", made.status === 200, String(made.status))) return;
  const state = await waitFor(id, (item) => item.status !== "running", 90_000);
  check("로그인 없이 신청서를 채우고 제출 앞에서 넘긴다", state?.status === "needs_human" && state?.handoff?.reason === "submit", `${state?.status} · ${state?.handoff?.reason ?? state?.ended}`);
  check("시작하자마자 '저장해 둔 네이버 로그인을(를) 불러왔어요'", state?.steps?.[1]?.text === "저장해 둔 네이버 로그인을(를) 불러왔어요", state?.steps?.[1]?.text);
  check("로그인을 요구한 걸음이 없다", !(state?.steps ?? []).some((step) => /로그인해 주세요/.test(step.text)));
  await api("POST", `/runs/${id}/stop`); await waitFor(id, (item) => item.status === "stopped", 10_000);
  if (VAULT_URL) {
    const list = await vaultCall(`/items?owner=${who}`);
    check("마지막으로 쓴 때가 적혔다", Boolean(list.json?.items?.[0]?.lastUsedAt), String(list.json?.items?.[0]?.lastUsedAt));
    const other = await startRun(owner("stranger"));
    const otherState = await waitFor(other.json?.runId, (item) => item.status !== "running", 60_000);
    check("다른 손님은 로그인부터(남의 로그인 상태를 쓰지 않는다)", otherState?.handoff?.reason === "login", `${otherState?.status} · ${otherState?.handoff?.reason}`);
    await api("POST", `/runs/${other.json?.runId}/stop`); await waitFor(other.json?.runId, (item) => item.status === "stopped", 10_000);
    const cut = await vaultCall(`/items?owner=${who}&id=${list.json.items[0].id}`, "DELETE");
    check("연결 끊기 — 암호문 줄을 지운다", cut.status === 200 && cut.json.removed === 1 && (await vaultCall("/__dump")).json.rows.length === 0);
    const next = await startRun(who);
    const asked = await waitFor(next.json?.runId, (item) => item.status !== "running", 60_000);
    check("끊은 뒤에는 다시 로그인을 요구한다", asked?.handoff?.reason === "login", `${asked?.status} · ${asked?.handoff?.reason}`);
    await api("POST", `/runs/${next.json?.runId}/stop`); await waitFor(next.json?.runId, (item) => item.status === "stopped", 10_000);
  }
  await sleep(1500);
  const proc = processes();
  if (proc) check("크롬 0개 · 좀비 0개", proc.chrome === 0 && proc.zombies === 0, `크롬 ${proc.chrome} · 좀비 ${proc.zombies}`);
}

const phases = { main, restart, timeout, headed, connect: connectPhase, reconnect };
if (!phases[phase]) { console.error("--phase 는 main · restart · timeout · headed · connect · reconnect"); process.exit(2); }
phases[phase]().then(() => { console.log(failed ? `\n실패 ${failed}건` : "\n모두 통과"); process.exit(failed ? 1 : 0); }, (error) => { console.error("스모크가 멈췄어요:", error?.message ?? error); process.exit(1); });
