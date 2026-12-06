import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { cleanDeviceCommand, cleanDeviceRead, DEVICE_BROWSER_ENV, DEVICE_MUTATING, DEVICE_OPS, deviceBrowserEnabled, type DeviceCommand } from "../lib/agent/device/protocol";
import { createDeviceBridge, type DeviceBrowserPlugin, type DeviceOutgoing } from "../lib/agent/device/bridge";
import { DeviceBrowserDriver } from "../lib/agent/device/driver";
import { PAGE_AGENT_SOURCE } from "../lib/agent/device/page-agent";
import { AGENT_KEY_HEADER, signLiveToken } from "../lib/agent/remote/token";
import { startAgentRun, type AgentDeps, type AgentIdentity } from "../lib/agent/remote/service";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { failLine } from "../lib/agent/run/fail-kinds";
import { SECRET_WORDS } from "../lib/agent/run/guard";
import { READ_SCRIPT } from "../lib/agent/run/read-script";
import { HUMAN_TOOK_MESSAGE } from "../lib/agent/run/runner";
import type { AgentAction, Brain, BrainInput, ScreenElement } from "../lib/agent/run/types";
import { memorySummaries, readConfig, RunnerCore, type LiveSink, type PublicRun } from "./agent-runner/remote/core";

/*
 * 기기 안 브라우저(lib/agent/device) 규칙 시험 — 브라우저 · 네트워크 · 실제 AI 없이 돈다(가짜 두뇌 · happy-dom 가짜 사이트).
 *   1) 프로토콜 같음   서버 브라우저와 같은 화면 읽기 글 · 같은 걸음 이름 · 같은 엔진(작업 서버 core 의 POST /runs {where:"device"})으로 승인 카드까지 같은 흐름
 *   2) 손님이 만지면 멈춤  에이전트 차례에 기기가 touched → 엔진이 곧바로 손님 차례(화면 넘겨받기 요청) · 그 뒤 기기는 화면을 바꾸는 걸음을 하지 않는다 · [다 했어요]면 이어서
 *   3) 비밀 칸 안 채움   비밀번호 · 인증번호 · 카드 · 주민번호 칸에 에이전트 글이 들어가지 않는다(안전 검사가 막고, 화면 스크립트도 거절) · 그 칸의 값은 읽지 않는다
 *   4) 기록에 값 없음    걸음 기록 · 남겨 둔 요약 · 로그에 넣은 글 · 손님이 친 비밀번호 · 인증번호가 0번. 남겨 둔 요약에 승인 카드 이름–값도 없다
 *   5) 스위치 꺼짐이면 안 보임  DEVICE_BROWSER_ENABLED 가 1 이 아니면 where:"device" 시작은 403(작업 서버를 부르지 않고 하루 횟수도 세지 않는다) · 화면은 where:"device" 작업에서만 기기 화면을 연다
 *   6) 숨기지 않음       화면 스크립트 · 앱 부품에 쿠키 · 저장소 읽기, 브라우저 이름 바꾸기, 자동화 표시 숨기기, 사람 흉내가 없다. 앱 안 파일이 이 글과 한 글자도 다르지 않다
 */
const KEY = `runner-key-DEV-${"k".repeat(40)}`;
const ORIGIN = "https://oneulstart.com";
const OWNER = "DEV-owner-a".padEnd(32, "x");
const START_URL = "https://apply.test/form";
const LOGIN_URL = "https://apply.test/login";
const SHOP = "달빛반찬 입력값 DEVMARK";
const PASSWORD = "Pw-손님비밀-DEV-5521!";
const OTP = "938271";
const CARD = "4111111111111111";
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const uncomment = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*$/gm, "$1");

/* ── 가짜 사이트(happy-dom) — 화면 배치가 없어서 자리(data-rect)와 elementFromPoint 를 붙여 준다 ── */
/** /form — 보통 신청서(비밀 칸 없음) */
const PLAIN = `<main>
  <h1 data-rect="0,0,412,40">시험 신청서</h1>
  <form id="f">
    <label for="shop" data-rect="16,60,120,20">가게 이름</label><input id="shop" name="shop" data-rect="16,84,380,40">
    <label for="area" data-rect="16,140,120,20">지역</label><select id="area" name="area" data-rect="16,164,380,40"><option>선택</option><option>서울</option><option>부산</option></select>
    <button type="submit" data-rect="16,230,380,48">보내기</button>
  </form>
</main>`;
/** 그 밖의 주소 — 비밀번호 · 인증번호 · 카드 칸이 있는 화면 */
const FORM = `<main>
  <h1 data-rect="0,0,412,40">시험 신청서</h1>
  <form id="f">
    <label for="shop" data-rect="16,60,120,20">가게 이름</label><input id="shop" name="shop" data-rect="16,84,380,40">
    <label for="pw" data-rect="16,140,120,20">비밀번호</label><input id="pw" type="password" name="pw" data-rect="16,164,380,40">
    <label for="otp" data-rect="16,220,120,20">인증번호</label><input id="otp" name="otp" data-rect="16,244,380,40">
    <label for="card" data-rect="16,300,120,20">카드 번호</label><input id="card" name="cardno" data-rect="16,324,380,40">
    <label for="area" data-rect="16,380,120,20">지역</label><select id="area" name="area" data-rect="16,404,380,40"><option>선택</option><option>서울</option><option>부산</option></select>
    <button type="submit" data-rect="16,470,380,48">보내기</button>
  </form>
</main>`;
type Page = { window: Window; run(op: string, args?: Record<string, unknown>): Record<string, unknown>; load(url: string): void };
function fakePage(): Page {
  const window = new Window({ url: "about:blank", width: 412, height: 640 });
  const win = window as unknown as { eval(code: string): unknown; Element: { prototype: { getBoundingClientRect(): unknown } }; document: Document; getComputedStyle(el: Element): CSSStyleDeclaration };
  const rectOf = (el: Element) => { const raw = el.getAttribute("data-rect"); if (!raw) return null; const [x, y, w, h] = raw.split(",").map(Number); return { x, y, w, h }; };
  win.Element.prototype.getBoundingClientRect = function (this: Element) {
    const r = rectOf(this) ?? { x: 0, y: 0, w: 0, h: 0 };
    return { x: r.x, y: r.y, width: r.w, height: r.h, left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h };
  };
  (win.document as unknown as { elementFromPoint(x: number, y: number): Element | null }).elementFromPoint = (x: number, y: number) => {
    let best: Element | null = null, area = Infinity;
    for (const el of win.document.querySelectorAll("[data-rect]")) { const r = rectOf(el)!; if (x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h && r.w * r.h < area) { best = el; area = r.w * r.h; } }
    return best;
  };
  // 배치 계산이 없어 불투명도가 빈 글로 온다 — 보이는 것으로
  const computed = win.getComputedStyle.bind(win);
  win.getComputedStyle = (el: Element) => { const style = computed(el); return new Proxy(style, { get: (target, name) => (name === "opacity" ? "1" : name === "cursor" ? "auto" : Reflect.get(target, name)) }); };
  const agent = win.eval(PAGE_AGENT_SOURCE) as (op: string, args?: Record<string, unknown>) => string;
  const page: Page = {
    window,
    run: (op, args) => JSON.parse(agent(op, args ?? {})) as Record<string, unknown>,
    load(url) {
      window.happyDOM.setURL(url);
      win.document.body.innerHTML = new URL(url).pathname === "/form" ? PLAIN : FORM;
      win.document.title = "시험 신청서";
      win.document.getElementById("f")!.addEventListener("submit", (event) => { event.preventDefault(); win.document.body.innerHTML = `<p data-rect="0,0,412,40">보냈습니다. 접수 번호: AB-1234</p>`; win.document.title = "완료"; });
    },
  };
  return page;
}

/* ── 가짜 기기 — 걸음을 받아 화면 스크립트로 실행하고 답한다(진짜 앱 부품과 같은 차례 규칙: 에이전트 차례에 손님이 만지면 멈춤) ── */
type Device = ReturnType<typeof fakeDevice>;
function fakeDevice(page: Page) {
  const got: DeviceCommand[] = [];
  const done: DeviceCommand[] = [];
  const typedIntoSecret: string[] = [];
  let turn: "agent" | "human" = "agent", paused = false, link: ((message: unknown) => void) | null = null;
  // 기기의 답은 진짜 통로처럼 한 박자 뒤에 간다
  const reply = { current: (message: unknown) => { setImmediate(() => link?.(message)); } };
  const doc = () => page.window.document as unknown as Document;
  const isSecret = (el: Element | null) => !!el && el.tagName === "INPUT" && (["pw", "otp", "card"].includes(el.id));
  let touchWhen: ((command: DeviceCommand) => boolean) | null = null;
  const handle = (raw: unknown) => {
    const command = cleanDeviceCommand(raw);
    if (!command) return;
    got.push(command);
    if (touchWhen?.(command)) { touchWhen = null; touch(); }
    const answer = (result: unknown) => reply.current({ type: "device", seq: command.seq, ok: true, result });
    if (command.op === "turn") { turn = command.args!.who as "agent" | "human"; if (turn === "agent") paused = false; answer(null); return; }
    // 앱 부품과 같다(DeviceBrowserPlugin.swift run · navigate): 만져서 멈췄거나 손님 차례면 화면을 바꾸는 걸음은 paused
    if ((paused || turn === "human") && DEVICE_MUTATING.has(command.op)) { reply.current({ type: "device", seq: command.seq, ok: false, error: "paused" }); return; }
    if (command.op === "type" && isSecret(doc().activeElement)) typedIntoSecret.push(String(command.args!.text));
    done.push(command);
    switch (command.op) {
      case "open": answer({ width: 412, height: 640 }); return;
      case "goto": page.load(String(command.args!.url)); answer({ ok: true }); return;
      case "shot": answer({ jpeg: "" }); return;
      case "close": answer(null); return;
      default: answer(page.run(command.op, command.args));
    }
  };
  /** 손님이 화면을 만진다 — 에이전트 차례면 곧바로 멈추고 알린다(앱 부품과 같다) */
  function touch() { if (turn === "agent") { paused = true; reply.current({ type: "device", event: "touched" }); } }
  return {
    got, done, typedIntoSecret, handle, touch,
    connect(send: (message: unknown) => void) { link = send; },
    /** 이 걸음이 기기에 닿는 바로 그때 손님이 만진다 */
    touchWhen(when: (command: DeviceCommand) => boolean) { touchWhen = when; },
    /** 손님이 그 칸에 직접 친다(값은 기기 화면에만) */
    customerTypes(id: string, value: string) { (doc().getElementById(id) as HTMLInputElement).value = value; },
    get turn() { return turn; },
  };
}

/* ── 가짜 두뇌 — 가게 이름 채우기 → (시험에 따라) 비밀번호 칸에 글 넣기 시도 → 지역 고르기 → [보내기] → 접수 번호 ── */
function formBrain(options: { trySecret?: boolean } = {}): Brain & { seen: BrainInput[] } {
  let triedSecret = false;
  const seen: BrainInput[] = [];
  const center = (el: ScreenElement) => ({ x: el.rect.x + Math.round(el.rect.w / 2), y: el.rect.y + Math.round(el.rect.h / 2) });
  return {
    seen,
    async next(input: BrainInput): Promise<AgentAction> {
      seen.push(input);
      const { observation } = input;
      const els = observation.elements ?? [];
      const find = (label: string) => els.find((el) => el.label === label);
      if (observation.url === "about:blank") return { kind: "navigate", url: options.trySecret ? LOGIN_URL : START_URL };
      if (/보냈습니다/.test(observation.text ?? "")) return { kind: "done", summary: "보냈어요", result: { label: "접수 번호", value: "AB-1234" } };
      const shop = find("가게 이름");
      if (shop && !shop.value) return observation.focused === els.indexOf(shop) ? { kind: "type", text: SHOP, note: `가게 이름에 ${SHOP} 를 넣어요` } : { kind: "click", ...center(shop) };
      if (options.trySecret && !triedSecret) {
        const pw = find("비밀번호")!;
        if (observation.focused !== els.indexOf(pw)) return { kind: "click", ...center(pw) };
        triedSecret = true;
        return { kind: "type", text: "agent-typed-secret" };
      }
      const area = find("지역");
      if (area && area.value !== "서울") return { kind: "select", ...center(area), option: "서울" };
      return { kind: "click", ...center(find("보내기")!) };
    },
  };
}

/* ── 작업 서버(core) — 가짜 시계 · 기기 작업은 서버 크롬을 띄우지 않는다(createDriver 가 불리면 실패) ── */
function harness(brain: () => Brain) {
  const read = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "sk-ant-DEV", AGENT_ALLOWED_ORIGINS: ORIGIN });
  assert.ok(read.ok);
  const logs: string[] = [];
  const summaries = memorySummaries();
  const clock = { at: Date.parse("2026-12-04T12:00:00Z") };
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  let chromeOpened = 0;
  const core = new RunnerCore({
    config: read.config, log: (line) => logs.push(line), summaries, stepDelayMs: 0,
    ledgerFor: () => memoryLedger(), now: () => clock.at,
    schedule: (fn, ms) => { const item = { fn, at: clock.at + ms, off: false }; timers.push(item); return () => { item.off = true; }; },
    createDriver: async () => { chromeOpened++; throw new Error("서버 크롬을 띄우면 안 된다"); },
    createBrain: () => brain(),
    sealedFor: () => { throw new Error("기기 작업은 금고를 쓰지 않는다"); },
  });
  const call = (method: string, path: string, body?: unknown) => core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null }).then((reply) => reply as { status: number; body: Record<string, unknown> });
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).body as unknown as PublicRun;
  const settle = async (id: string, want: (run: PublicRun) => boolean) => { for (let i = 0; i < 3000; i++) { const now = await state(id); if (want(now)) return now; await tick(); } throw new Error(`기다리다 멈춤: ${JSON.stringify((await state(id)).status)}`); };
  const advance = async (ms: number) => { clock.at += ms; for (const item of [...timers]) if (!item.off && item.at <= clock.at) { item.off = true; item.fn(); } for (let i = 0; i < 30; i++) await tick(); };
  /** 기기를 붙인다 — device: true 면 걸음을 받는 앱, false 면 보기만 하는 화면 */
  const attach = async (runId: string, device: Device | null, wantsDevice = true) => {
    const auth = await core.authorizeLive({ path: `/runs/${runId}/live`, token: await signLiveToken(KEY, { runId, owner: OWNER }, Math.floor(clock.at / 1000), 300), origin: ORIGIN });
    assert.ok(auth.ok, "입장권으로 붙는다");
    const events: Array<{ event: string; data: unknown }> = [];
    const sink: LiveSink = { send: (message) => { events.push(message); if (message.event === "device") device?.handle(message.data); }, close: () => {} };
    const holder: { session: ReturnType<typeof core.attach> | null } = { session: null };
    device?.connect((message) => holder.session?.onMessage(message));
    const session = core.attach(runId, (auth as { exp: number }).exp, sink, wantsDevice ? { bin: true, view: true, device: true } : { bin: true, view: true });
    holder.session = session;
    return { session, events };
  };
  const start = (more: Record<string, unknown> = {}) => call("POST", "/runs", { owner: OWNER, goal: "시험 신청서에 가게 이름을 넣고 보내 줘", startUrl: START_URL, where: "device", viewport: { width: 412, height: 640 }, ...more });
  return { core, logs, summaries, call, state, settle, advance, attach, start, get chromeOpened() { return chromeOpened; } };
}

async function main() {
  // ── 1) 프로토콜 같음 ──────────────────────────────────────────────
  {
    // 화면 읽기 글은 하나 — 서버 브라우저 드라이버와 기기 화면 스크립트가 같은 글을 쓴다
    assert.ok(PAGE_AGENT_SOURCE.includes(READ_SCRIPT("visible")), "기기 화면 스크립트가 서버 브라우저와 같은 화면 읽기 글을 품는다");
    const chrome = uncomment(read("./agent-runner/local-chrome-driver.ts"));
    assert.match(chrome, /import \{ READ_SCRIPT \} from "\.\.\/\.\.\/lib\/agent\/run\/read-script";/, "서버 브라우저도 같은 읽기 글을 가져온다");
    assert.doesNotMatch(chrome, /const READ_SCRIPT\s*=/, "서버 브라우저 드라이버에 읽기 글 사본이 없다");
    // 엔진이 하는 걸음(runner.execute) → 기기 걸음 이름. 새 행동 종류가 없다
    const runner = uncomment(read("../lib/agent/run/runner.ts"));
    const executed = [...runner.matchAll(/case "(\w+)": await driver\.(\w+)\(/g)].map((match) => [match[1], match[2]]);
    assert.ok(executed.length >= 5, "엔진의 걸음 표를 읽었다");
    const toOp: Record<string, string> = { goto: "goto", click: "click", type: "type", key: "key", scroll: "scroll" };
    for (const [, method] of executed) assert.ok(DEVICE_OPS.includes((toOp[method] ?? method) as never), `엔진이 부르는 드라이버 걸음 ${method} 이(가) 기기 약속에 있다`);
    for (const method of ["open", "goto", "screenshot", "click", "type", "key", "scroll", "select", "url", "title", "read", "human", "exportSession", "restoreSession", "close"]) assert.equal(typeof (DeviceBrowserDriver.prototype as unknown as Record<string, unknown>)[method], "function", `기기 드라이버에 ${method}`);
    // 기기가 보낸 화면은 서버 브라우저의 ScreenRead 모양으로만 들어온다(모르는 칸 · 긴 글은 버린다)
    const cleaned = cleanDeviceRead({ url: "https://apply.test/", title: "t", text: "가".repeat(9000), elements: [{ label: "x".repeat(300), kind: "weird", rect: { x: -5, y: 3.4, w: 10, h: 10 }, extra: "버림", value: "v" }], focused: 7, cookies: "버림" });
    assert.deepEqual(Object.keys(cleaned).sort(), ["elements", "focused", "text", "title", "url"]);
    assert.equal(cleaned.text.length, 8000); assert.equal(cleaned.elements[0].label.length, 80); assert.equal(cleaned.elements[0].kind, "other"); assert.equal(cleaned.elements[0].value, undefined, "누르는 것의 값은 받지 않는다"); assert.equal(cleaned.focused, null);
    assert.deepEqual(cleaned.elements[0].rect, { x: 0, y: 3, w: 10, h: 10 });
    assert.equal(cleanDeviceRead({ url: "javascript:alert(1)" }).url, "", "주소는 http(s) · about:blank 만");
    // 기기로 가는 걸음도 같은 표로 거른다
    assert.equal(cleanDeviceCommand({ seq: 1, op: "eval", args: { code: "x" } }), null, "표에 없는 걸음은 없다");
    assert.equal(cleanDeviceCommand({ seq: 1, op: "goto", args: { url: "file:///etc/passwd" } }), null);
    assert.equal(cleanDeviceCommand({ seq: 1, op: "key", args: { key: "F12" } }), null);
    assert.deepEqual(cleanDeviceCommand({ seq: 2, op: "click", args: { x: 10.4, y: 20.6, extra: 1 } }), { seq: 2, op: "click", args: { x: 10, y: 21 } });
  }

  // ── 3) 화면 스크립트 — 비밀 칸의 값은 읽지 않고, 비밀 칸에는 넣지 않는다 ─────────
  {
    const page = fakePage();
    page.load(LOGIN_URL);
    const doc = page.window.document as unknown as Document;
    (doc.getElementById("pw") as HTMLInputElement).value = PASSWORD;
    (doc.getElementById("otp") as HTMLInputElement).value = OTP;
    (doc.getElementById("card") as HTMLInputElement).value = CARD;
    const screen = page.run("read");
    assert.equal(screen.url, LOGIN_URL); assert.equal(screen.title, "시험 신청서");
    const labels = (screen.elements as ScreenElement[]).map((el) => el.label);
    for (const want of ["가게 이름", "비밀번호", "인증번호", "카드 번호", "지역", "보내기"]) assert.ok(labels.includes(want), `읽은 화면에 ${want}`);
    const text = JSON.stringify(screen);
    for (const secret of [PASSWORD, OTP, CARD]) assert.ok(!text.includes(secret), `기기가 비밀 칸 값(${secret.slice(0, 3)}…)을 읽어 보내지 않는다`);
    // 누르기 → 입력 자리 → 넣기
    const shop = (screen.elements as ScreenElement[]).find((el) => el.label === "가게 이름")!;
    assert.deepEqual(page.run("click", { x: shop.rect.x + 5, y: shop.rect.y + 5 }), { ok: true });
    let inputs = 0; doc.getElementById("shop")!.addEventListener("input", () => { inputs++; });
    assert.deepEqual(page.run("type", { text: "달빛" }), { ok: true });
    assert.equal((doc.getElementById("shop") as HTMLInputElement).value, "달빛"); assert.equal(inputs, 1, "사이트가 알아차리는 input 사건");
    assert.equal((page.run("read").focused as number), (page.run("read").elements as ScreenElement[]).findIndex((el) => el.label === "가게 이름"), "입력 자리가 읽힌다");
    // 비밀 칸 — 눌러 자리를 잡아도 글은 넣지 않는다(지우기도)
    for (const id of ["pw", "otp", "card"]) {
      (doc.getElementById(id) as HTMLInputElement).focus();
      const before = (doc.getElementById(id) as HTMLInputElement).value;
      assert.deepEqual(page.run("type", { text: "agent" }), { ok: false, why: "secret" }, `${id} 칸에는 넣지 않는다`);
      assert.deepEqual(page.run("key", { key: "Backspace" }), { ok: false, why: "secret" }, `${id} 칸은 지우지도 않는다`);
      assert.deepEqual(page.run("key", { key: "1" }), { ok: false, why: "secret" }, `${id} 칸에 글자 하나도`);
      assert.equal((doc.getElementById(id) as HTMLInputElement).value, before);
    }
    // 주민등록번호 · 자동 완성 표시(one-time-code · cc-number)도 같은 규칙(guard 의 글 그대로)
    doc.body.insertAdjacentHTML("beforeend", `<input id="rrn" placeholder="주민등록번호 앞자리" data-rect="0,600,100,30"><input id="code" autocomplete="one-time-code" data-rect="0,560,100,30"><input id="cc" autocomplete="cc-number" data-rect="0,520,100,30">`);
    for (const id of ["rrn", "code", "cc"]) { (doc.getElementById(id) as HTMLInputElement).focus(); assert.deepEqual(page.run("type", { text: "1" }), { ok: false, why: "secret" }, `${id}`); }
    // 고르기 · 내려 보기 · 모르는 걸음
    const area = (page.run("read").elements as ScreenElement[]).find((el) => el.label === "지역")!;
    assert.deepEqual(page.run("select", { x: area.rect.x + 5, y: area.rect.y + 5, option: "부산" }), { ok: true }); assert.equal((doc.getElementById("area") as HTMLSelectElement).value, "부산");
    assert.deepEqual(page.run("select", { x: area.rect.x + 5, y: area.rect.y + 5, option: "제주" }), { ok: false, why: "nooption" });
    assert.deepEqual(page.run("scroll", { dy: 300 }), { ok: true });
    assert.deepEqual(page.run("cookies"), { ok: false, why: "op" }, "표에 없는 걸음은 하지 않는다");
    await page.window.happyDOM.close();
  }

  // ── 1 · 4) 같은 엔진으로 한 바퀴 — 채우기 → 고르기 → [보내기]는 승인 카드 → 승인 → 끝. 기록에 값 없음 ─────
  {
    const brain = formBrain();
    const h = harness(() => brain);
    const started = await h.start();
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const runId = String(started.body.runId);
    await h.advance(10);
    assert.equal((await h.state(runId)).where, "device", "상태가 어디서 열렸는지 싣는다(손님 화면이 기기 화면을 연다)");
    assert.equal((await h.state(runId)).status, "running", "기기가 붙기 전에는 기다린다(실패하지 않는다)");
    // 보기만 하는 화면(device=1 없음)에는 걸음이 가지 않는다
    const viewer = await h.attach(runId, null, false);
    await h.advance(10);
    assert.equal(viewer.events.filter((item) => item.event === "device").length, 0, "기기 아닌 화면에는 걸음이 가지 않는다");
    const page = fakePage();
    const device = fakeDevice(page);
    await h.attach(runId, device);
    const asked = await h.settle(runId, (run) => run.status !== "running");
    assert.equal(h.chromeOpened, 0, "서버 크롬을 띄우지 않았다");
    assert.equal(asked.status, "needs_human"); assert.equal(asked.request?.kind, "approve", `[보내기]는 승인 카드(서버 브라우저와 같은 안전 검사): ${JSON.stringify(asked.request)}`);
    assert.equal(asked.request?.verb, "보내기");
    assert.ok(asked.request?.pairs?.some((pair) => pair.name === "가게 이름"), "카드에는 채운 칸이 보인다(실시간 상태)");
    const sendButton = (page.run("read").elements as ScreenElement[]).find((el) => el.label === "보내기")!;
    const onSend = (command: DeviceCommand) => command.op === "click" && Number(command.args!.y) >= sendButton.rect.y && Number(command.args!.y) <= sendButton.rect.y + sendButton.rect.h;
    assert.equal(device.done.filter(onSend).length, 0, "승인 전에는 기기가 [보내기]를 누르지 않았다");
    assert.ok(device.done.some((command) => command.op === "type"), "기기가 채우기를 했다");
    assert.ok(device.done.some((command) => command.op === "select"), "기기가 고르기를 했다");
    assert.equal(device.turn, "human", "손님 차례를 기기에 알렸다");
    const answered = await h.call("POST", `/runs/${runId}/answer`, { requestId: asked.request!.id, answer: { action: "approve" } });
    assert.deepEqual(answered.body, { ok: true });
    const ended = await h.settle(runId, (run) => run.status === "done");
    assert.equal(device.done.filter(onSend).length, 1, "승인 뒤 그 버튼 하나만 눌렀다");
    assert.equal(ended.result?.value, "AB-1234");
    assert.ok(device.got.some((command) => command.op === "close"), "끝나면 기기 화면을 닫는다");
    // 4) 기록에 값 없음 — 걸음 기록 · 남겨 둔 요약 · 로그
    const stored = h.summaries.all().find((run) => run.id === runId)!;
    for (const [name, text] of [["걸음 기록", JSON.stringify(ended.steps)], ["남겨 둔 요약", JSON.stringify(stored)], ["로그", h.logs.join("\n")]] as const) {
      assert.ok(!text.includes(SHOP), `${name}에 넣은 글이 없다`);
      assert.ok(!text.includes(PASSWORD) && !text.includes(OTP), `${name}에 비밀 값이 없다`);
    }
    assert.ok(ended.steps.some((step) => step.text === "'가게 이름' 칸을 채웠어요"), "채우기는 칸 이름만 남는다(두뇌의 말에 값이 있어도)");
    assert.ok(!JSON.stringify(stored.requests).includes("\"pairs\""), "남겨 둔 요약에는 승인 카드의 이름–값이 없다");
    assert.ok(h.logs.some((line) => /run start run=\S+ task=free autonomy=\S+ where=device/.test(line)), "로그는 정해진 모양 한 줄");
    for (const line of h.logs) assert.match(line, /^(POST \/runs 200|GET \/runs\/:id 200|POST \/runs\/:id\/answer 200|WS \/runs\/:id\/live 101|run (start|end) run=run-[0-9a-f]{20}) /, `로그 모양: ${line}`);
    await page.window.happyDOM.close();
  }

  // ── 1-1) 승인 직후 누르는 그 순간에 손님이 만지면 — 누르지 않고, '눌렀어요'라고 적지도 않는다(시뮬레이터 한 바퀴에서 찾은 것) ──
  {
    const brain = formBrain();
    const h = harness(() => brain);
    const runId = String((await h.start()).body.runId);
    const page = fakePage();
    const device = fakeDevice(page);
    await h.attach(runId, device);
    const asked = await h.settle(runId, (run) => run.status !== "running");
    assert.equal(asked.request?.kind, "approve");
    const sendButton = (page.run("read").elements as ScreenElement[]).find((el) => el.label === "보내기")!;
    device.touchWhen((command) => command.op === "click" && Number(command.args!.y) >= sendButton.rect.y && Number(command.args!.y) <= sendButton.rect.y + sendButton.rect.h);
    await h.call("POST", `/runs/${runId}/answer`, { requestId: asked.request!.id, answer: { action: "approve" } });
    const held = await h.settle(runId, (run) => run.status === "needs_human" && run.request?.id !== asked.request!.id);
    assert.equal(held.request?.message, HUMAN_TOOK_MESSAGE, "손님 차례 — 넘겨받기 요청 하나");
    assert.ok(!held.steps.some((step) => /눌렀어요/.test(step.text) && /보내기/.test(step.text)), `누르지 않은 것을 '눌렀어요'라고 적지 않는다: ${JSON.stringify(held.steps.map((step) => step.text))}`);
    assert.ok(!String(page.run("read").text).includes("보냈습니다"), "보내지 않았다");
    await h.call("POST", `/runs/${runId}/stop`);
    await page.window.happyDOM.close();
  }

  // ── 2) 손님이 만지면 멈춤 · 3) 비밀 칸은 안전 검사가 먼저 막는다 ─────────────────
  {
    const brain = formBrain({ trySecret: true });
    const h = harness(() => brain);
    const runId = String((await h.start()).body.runId);
    const page = fakePage();
    const device = fakeDevice(page);
    // 첫 걸음(주소 열기)이 끝나기 전에 손님이 만진다 — 열기만 하고 아무것도 채우지 않은 채 멈춰야 한다
    await h.attach(runId, device);
    for (let i = 0; i < 400 && !device.done.some((command) => command.op === "goto"); i++) await tick();
    device.touch();
    const held = await h.settle(runId, (run) => run.status === "needs_human");
    assert.equal(held.request?.kind, "browser", "손님 차례 — 화면 넘겨받기 요청 하나");
    assert.equal(held.request?.message, HUMAN_TOOK_MESSAGE);
    assert.equal(device.turn, "human");
    const before = device.done.filter((command) => DEVICE_MUTATING.has(command.op)).length;
    for (let i = 0; i < 50; i++) await tick();
    assert.equal(device.done.filter((command) => DEVICE_MUTATING.has(command.op)).length, before, "손님 차례에는 화면을 바꾸는 걸음이 없다");
    assert.ok(!device.done.some((command) => command.op === "type"), "만진 뒤 아무것도 채우지 않았다");
    // 손님이 비밀번호 · 인증번호를 직접 친다 → [다 했어요]
    device.customerTypes("pw", PASSWORD);
    device.customerTypes("otp", OTP);
    await h.call("POST", `/runs/${runId}/answer`, { requestId: held.request!.id, answer: { action: "done" } });
    const next = await h.settle(runId, (run) => run.status !== "running" && run.request?.id !== held.request!.id);
    assert.equal(device.typedIntoSecret.length, 0, "비밀번호 칸에 에이전트 글이 가지 않았다(안전 검사가 먼저 막는다)");
    assert.ok(["login", "browser", "approve"].includes(String(next.request?.kind)), `비밀 칸에 넣으려 하면 손님에게 넘기거나 막는다: ${next.request?.kind}`);
    for (const input of brain.seen) assert.ok(!JSON.stringify(input.observation).includes(PASSWORD) && !JSON.stringify(input.observation).includes(OTP), "두뇌가 본 화면에 손님이 친 비밀 값이 없다");
    const all = JSON.stringify(await h.state(runId)) + JSON.stringify(h.summaries.all()) + h.logs.join("\n");
    assert.ok(!all.includes(PASSWORD) && !all.includes(OTP) && !all.includes("agent-typed-secret"), "기록 어디에도 비밀 값이 없다");
    await h.call("POST", `/runs/${runId}/stop`);
    await h.settle(runId, (run) => run.status === "stopped");
    await page.window.happyDOM.close();
  }

  // ── 끊김 · 다시 붙기 · 기기가 끝내 안 붙음 ───────────────────────────────
  {
    // 기기가 붙지 않으면 기다리다(1분) 멈춘다 — 서버 크롬으로 바꿔 열지 않는다
    const h = harness(() => formBrain());
    const runId = String((await h.start()).body.runId);
    await h.advance(59_000);
    assert.equal((await h.state(runId)).status, "running");
    await h.advance(2_000);
    const failed = await h.settle(runId, (run) => run.status === "failed");
    assert.equal(failed.ended, failLine("browser_open")); assert.equal(h.chromeOpened, 0);
    // 드라이버: 끊긴 동안의 읽기는 다시 보내고, 화면을 바꾸는 걸음은 다시 보내지 않는다
    const sent: DeviceCommand[] = [];
    const driver = new DeviceBrowserDriver({ schedule: () => () => {} });
    driver.link((command) => sent.push(command));
    const reading = driver.url(), clicking = driver.click(5, 5);
    driver.link(null);
    driver.link((command) => sent.push(command));
    const ops = sent.map((command) => command.op);
    assert.deepEqual(ops.filter((op) => op === "where").length, 2, "읽기는 다시 보냈다"); assert.equal(ops.filter((op) => op === "click").length, 1, "누르기는 다시 보내지 않았다");
    await clicking;
    driver.receive({ type: "device", seq: sent.filter((command) => command.op === "where").at(-1)!.seq, ok: true, result: { url: "https://apply.test/x", title: "t" } });
    assert.equal(await reading, "https://apply.test/x");
    // 만져서 멈춘 동안의 걸음은 실패가 아니다(엔진이 손님 차례로 멈춘다) · 거절은 실패
    const typing = driver.type("가"); const typeSeq = sent.at(-1)!.seq;
    driver.receive({ type: "device", seq: typeSeq, ok: false, error: "paused" });
    await typing;
    const refused = driver.type("나"); const refusedSeq = sent.at(-1)!.seq;
    driver.receive({ type: "device", seq: refusedSeq, ok: true, result: { ok: false, why: "secret" } });
    await assert.rejects(refused, /secret/, "화면 스크립트가 거절하면 엔진이 멈춘다");
    // 로그인 상태는 휴대폰에 남는다 — 내보내기 · 되돌리기 없음
    await assert.rejects(driver.exportSession(), /device_browser_keeps_session_on_phone/);
    // 손님 차례에 온 touched 는 무시한다
    let touched = 0; driver.onTouched = () => { touched++; };
    driver.setTurn("human"); driver.receive({ type: "device", event: "touched" }); driver.setTurn("agent"); driver.receive({ type: "device", event: "touched" });
    assert.equal(touched, 1);
    await driver.close();
  }

  // ── 5) 스위치 꺼짐이면 안 보임 ─────────────────────────────────────────
  {
    assert.equal(deviceBrowserEnabled({}), false); assert.equal(deviceBrowserEnabled({ [DEVICE_BROWSER_ENV]: "true" }), false); assert.equal(deviceBrowserEnabled({ [DEVICE_BROWSER_ENV]: "1" }), true);
    const OPERATOR: AgentIdentity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
    const CUSTOMER: AgentIdentity = { userId: "user-c", email: "c@example.com", ownerHash: "hash-c" };
    const world = (env: Record<string, string | undefined>) => {
      const sent: Array<Record<string, unknown>> = [];
      let counted = 0;
      const deps: AgentDeps = {
        env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, ...env },
        fetch: (async (_input: unknown, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body ?? "{}"))); return new Response(JSON.stringify({ runId: "run-1" }), { status: 200, headers: { "content-type": "application/json" } }); }) as typeof fetch,
        isOperator: (email) => email === "op@example.com", loadPlan: async () => null, countDailyStart: async () => { counted++; return true; },
      };
      return { deps, sent, get counted() { return counted; } };
    };
    const body = { goal: "정부24 에서 서류 발급 화면 열어 줘", startUrl: "https://www.gov.kr/", where: "device" };
    const off = world({});
    const refused = await startAgentRun(OPERATOR, body, off.deps);
    assert.equal(refused.status, 403, "스위치가 꺼져 있으면 기기 안 브라우저로 시작하지 않는다"); assert.equal(off.sent.length, 0, "작업 서버를 부르지 않는다"); assert.equal(off.counted, 0, "하루 횟수도 세지 않는다");
    const on = world({ [DEVICE_BROWSER_ENV]: "1" });
    assert.equal((await startAgentRun(CUSTOMER, body, world({ [DEVICE_BROWSER_ENV]: "1", OPEN_ALL_TO_SIGNED_IN: "0" }).deps)).status, 403, "켜져 있어도 모두에게 열기를 닫으면(값 0) 운영자만 — 기본(켜짐)에서는 손님도 같은 문(scripts/open-to-all.test.ts)");
    assert.equal((await startAgentRun(CUSTOMER, body, world({ [DEVICE_BROWSER_ENV]: "1" }).deps)).status, 200, "기본(모두에게 열기)에서는 손님도 기기 안 브라우저로 시작한다");
    assert.equal((await startAgentRun(OPERATOR, body, on.deps)).status, 200);
    assert.equal(on.sent.at(-1)?.where, "device", "작업 서버에 where:\"device\" 를 싣는다");
    assert.equal((await startAgentRun(OPERATOR, { ...body, where: "server-side?" }, on.deps)).status, 400, "모르는 where");
    assert.equal((await startAgentRun(OPERATOR, { kind: "connect", connectionId: "naver", where: "device" }, on.deps)).status, 400, "연결하기는 기기 안 브라우저로 하지 않는다");
    assert.equal(on.sent.filter((item) => item.where === "device").length, 1);
    const plain = await startAgentRun(OPERATOR, { goal: body.goal, startUrl: body.startUrl }, on.deps);
    assert.equal(plain.status, 200); assert.equal(on.sent.at(-1)?.where, undefined, "where 를 말하지 않으면 지금처럼 서버 브라우저");
    // 작업 서버도 모르는 where · 연결하기의 where 는 거절한다
    const h = harness(() => formBrain());
    assert.equal((await h.start({ where: "phone" })).status, 400);
    assert.equal((await h.call("POST", "/runs", { owner: OWNER, kind: "connect", connectionId: "naver", where: "device" })).status, 400);
  }

  // ── 6) 숨기지 않음 — 화면 스크립트 · 앱 부품 ────────────────────────────
  {
    const code = PAGE_AGENT_SOURCE.replace(JSON.stringify(SECRET_WORDS.source), "\"\"");
    for (const [pattern, why] of [[/document\.cookie/, "쿠키 읽기"], [/localStorage|sessionStorage|indexedDB/, "저장소 읽기"], [/navigator\.(webdriver|userAgent|plugins|languages)/, "브라우저 정보 건드리기"], [/defineProperty\s*\(\s*navigator/, "자동화 표시 숨기기"], [/Math\.random/, "사람 흉내(무작위)"], [/captcha|recaptcha|hcaptcha/i, "보안문자 풀기"], [/fetch\(|XMLHttpRequest|sendBeacon|WebSocket/, "화면 밖으로 보내기"]] as const) {
      assert.doesNotMatch(code, pattern, `화면 스크립트에 ${why}가 없다`);
    }
    const pluginRoot = new URL("../mobile/plugins/device-browser/", import.meta.url);
    const copies = ["ios/Sources/DeviceBrowserPlugin/page-agent.js", "android/src/main/assets/page-agent.js"];
    for (const copy of copies) {
      const url = new URL(copy, pluginRoot);
      assert.ok(existsSync(url), `앱 안 화면 스크립트 ${copy}`);
      assert.equal(readFileSync(url, "utf8"), `${PAGE_AGENT_SOURCE}\n`, `${copy} 가 lib/agent/device/page-agent.ts 와 한 글자도 다르지 않다(node --import tsx scripts/device-browser-page.mts)`);
    }
    const swift = uncomment(readFileSync(new URL("ios/Sources/DeviceBrowserPlugin/DeviceBrowserPlugin.swift", pluginRoot), "utf8"));
    const java = uncomment(readFileSync(new URL("android/src/main/java/com/oneulstart/devicebrowser/DeviceBrowserPlugin.java", pluginRoot), "utf8"));
    for (const [name, source] of [["iOS", swift], ["안드로이드", java]] as const) {
      assert.doesNotMatch(source, /customUserAgent|applicationNameForUserAgent|userAgentString|setUserAgentString/, `${name}: 브라우저 이름을 바꾸지 않는다`);
      assert.doesNotMatch(source, /getAllCookies|httpCookieStore|CookieManager\.getInstance\(\)\.getCookie|websiteDataStore\.fetchDataRecords/, `${name}: 쿠키를 읽지 않는다`);
      assert.doesNotMatch(source, /webdriver|stealth|fingerprint/i, `${name}: 자동화 표시를 숨기지 않는다`);
      assert.match(source, /"touched"/, `${name}: 손님이 만지면 알린다`);
      assert.match(source, /"paused"/, `${name}: 손님이 만진 뒤에는 화면을 바꾸는 걸음을 거절한다`);
      assert.match(source, /page-agent/, `${name}: 앱 안에 든 화면 스크립트만 돌린다`);
    }
    assert.equal((swift.match(/callAsyncJavaScript\(/g) ?? []).length, 1, "iOS: 사이트 화면에서 도는 코드는 화면 스크립트 하나(웹이 보낸 코드를 돌리지 않는다)");
    assert.equal((java.match(/evaluateJavascript\(/g) ?? []).length, 1, "안드로이드: 같은 규칙");
    assert.doesNotMatch(swift, /evaluateJavaScript\(/, "iOS: 다른 실행 길이 없다");
  }

  // ── 7) 손님 기기 쪽 다리(lib/agent/device/bridge.ts) · 화면 연결 — 같은 표로 거르고 · 온 차례대로 · 만짐은 그대로 전한다 ─────
  {
    const calls: string[] = [];
    let touched: (() => void) | null = null, removed = 0;
    const plugin: DeviceBrowserPlugin = {
      open: async () => { calls.push("open"); return { width: 390, height: 600 }; },
      navigate: async ({ url }) => { calls.push(`goto ${url}`); return url.includes("blocked") ? { ok: false, why: "blocked" } : { ok: true }; },
      run: async ({ op }) => { calls.push(`run ${op}`); await tick(); return op === "type" ? { paused: true } : op === "read" ? { result: JSON.stringify({ text: "화면", elements: [] }) } : { result: JSON.stringify({ ok: true }) }; },
      turn: async ({ who }) => { calls.push(`turn ${who}`); },
      pause: async () => { calls.push("pause"); touched?.(); },
      shot: async () => ({ jpeg: "AAAA" }),
      show: async (rect) => { calls.push(`show ${rect.width}x${rect.height}`); },
      hide: async () => { calls.push("hide"); },
      close: async () => { calls.push("close"); },
      addListener: (_event, listener) => { touched = listener; return { remove: () => { removed++; } }; },
    };
    const sent: DeviceOutgoing[] = [];
    const bridge = createDeviceBridge(plugin, (message) => sent.push(message));
    for (const command of [{ seq: 1, op: "open" }, { seq: 2, op: "turn", args: { who: "agent" } }, { seq: 3, op: "goto", args: { url: "https://apply.test/" } }, { seq: 4, op: "read" }, { seq: 5, op: "type", args: { text: "가" } }, { seq: 6, op: "eval", args: { code: "alert(1)" } }, { seq: 7, op: "goto", args: { url: "javascript:alert(1)" } }, { seq: 8, op: "goto", args: { url: "https://blocked.test/" } }, { seq: 9, op: "shot" }]) bridge.handle(command);
    for (let i = 0; i < 40; i++) await tick();
    assert.deepEqual(calls, ["open", "turn agent", "goto https://apply.test/", "run read", "run type", "goto https://blocked.test/"], "온 차례대로 하나씩 · 표에 없는 걸음 · 막힌 주소는 앱 부품에 닿지 않는다");
    assert.deepEqual(sent.map((item) => ("seq" in item ? item.seq : "touched")), [1, 2, 3, 4, 5, 8, 9]);
    assert.deepEqual(sent.find((item) => "seq" in item && item.seq === 5), { seq: 5, ok: false, error: "paused" }, "만져서 멈춘 동안의 걸음은 paused");
    assert.deepEqual(sent.find((item) => "seq" in item && item.seq === 4), { seq: 4, ok: true, result: { text: "화면", elements: [] } });
    assert.deepEqual(sent.find((item) => "seq" in item && item.seq === 8), { seq: 8, ok: true, result: { ok: false, why: "blocked" } });
    bridge.pause();
    for (let i = 0; i < 5; i++) await tick();
    assert.deepEqual(sent.at(-1), { event: "touched" }, "[멈추기]는 손님이 만진 것과 같은 길");
    bridge.show({ x: 0, y: 72.4, width: 375.2, height: 600 });
    bridge.dispose();
    for (let i = 0; i < 5; i++) await tick();
    assert.equal(removed, 1); assert.ok(calls.includes("show 375x600") && calls.at(-1) === "hide", "닫히면 숨긴다");
    bridge.handle({ seq: 10, op: "read" });
    for (let i = 0; i < 5; i++) await tick();
    assert.ok(!calls.includes("run read") || calls.filter((call) => call === "run read").length === 1, "닫힌 다리는 걸음을 하지 않는다");

    // 예전 앱 — 부품에 navigate 가 없고 goto 만 있으면(UNIMPLEMENTED) goto 로 한 번만 다시. 다른 실패는 다시 하지 않는다(2026-12-05 검토)
    {
      const old: string[] = [];
      const unimplemented = Object.assign(new Error("DeviceBrowser.navigate() is not implemented on android"), { code: "UNIMPLEMENTED" });
      const legacy = { ...plugin, navigate: async () => { old.push("navigate"); throw unimplemented; }, goto: async ({ url }: { url: string }) => { old.push(`goto ${url}`); return { ok: true }; }, addListener: () => ({ remove: () => {} }) } as unknown as DeviceBrowserPlugin;
      const out: DeviceOutgoing[] = [];
      const oldBridge = createDeviceBridge(legacy, (message) => out.push(message));
      oldBridge.handle({ seq: 1, op: "goto", args: { url: "https://apply.test/" } });
      for (let i = 0; i < 10; i++) await tick();
      assert.deepEqual(old, ["navigate", "goto https://apply.test/"], "예전 앱은 goto 로 한 번 더");
      assert.deepEqual(out.at(-1), { seq: 1, ok: true, result: { ok: true } });
      oldBridge.handle({ seq: 2, op: "goto", args: { url: "https://apply.test/next" } });
      for (let i = 0; i < 10; i++) await tick();
      assert.deepEqual(old, ["navigate", "goto https://apply.test/", "goto https://apply.test/next"], "한 번 알았으면 이 앱에서는 곧바로 goto(navigate 를 매번 실패시키지 않는다)");
      const broken = { ...legacy, navigate: async () => { old.push("navigate2"); throw new Error("closed"); } } as unknown as DeviceBrowserPlugin;
      const out2: DeviceOutgoing[] = [];
      createDeviceBridge(broken, (message) => out2.push(message)).handle({ seq: 2, op: "goto", args: { url: "https://apply.test/" } });
      for (let i = 0; i < 10; i++) await tick();
      assert.equal(old.filter((item) => item.startsWith("goto")).length, 2, "다른 실패(closed)는 goto 로 다시 하지 않는다");
      assert.deepEqual(out2.at(-1), { seq: 2, ok: false, error: "failed" });
      oldBridge.dispose();
    }

    // 화면 — 기기 안 브라우저 화면은 where:"device" 작업에서만, 승인 · 선택 카드 차례에는 숨는다. 서버 화면 팝업은 기기 작업에서 열리지 않는다
    const card = uncomment(readFileSync(new URL("../components/agent-run-card.tsx", import.meta.url), "utf8"));
    assert.match(card, /const deviceRun = state\?\.where === "device";/);
    assert.match(card, /const deviceShown = deviceRun && !gone && deviceOpen && \(status === "running" \|\| Boolean\(deviceTurn\)\);/, "AI 차례 · 화면을 만지는 손님 차례에만");
    assert.match(card, /const deviceScreen = deviceShown \? <AgentDeviceScreen /);
    assert.match(card, /const shown = open && !gone && state\?\.where !== "device";/, "기기 작업은 서버 화면 팝업을 열지 않는다");
    assert.match(card, /const expanded = inline && [^;\n]* && !deviceRun;/, "기기 작업은 서버 화면 창 · 넘겨받기 전체 화면을 펼치지 않는다");
    assert.match(card, /useEffect\(\(\) => \{ if \(deviceRun && opened\) setDeviceOpen\(true\); \}, \[deviceRun, opened\]\);/, "브라우저 카드 [열기]는 기기 작업이면 기기 화면을 연다");
    assert.match(card, /const bridge = plugin \? createDeviceBridge\(plugin, /, "앱 부품이 있을 때만 다리를 놓는다");
    const remote = uncomment(readFileSync(new URL("../components/agent-remote.tsx", import.meta.url), "utf8"));
    assert.equal((remote.match(/remoteLive\(runId, ticket, \{ device: deviceBrowserPlugin\(\) !== null \}\)/g) ?? []).length, 2, "앱 부품이 있는 앱만 device=1 로 붙는다");
    const screen = uncomment(readFileSync(new URL("../components/agent-device-screen.tsx", import.meta.url), "utf8"));
    assert.match(screen, /import handover from "\.\/agent-handover-screen\.module\.css";/, "생김새는 넘겨받기 화면(명세 10 §2-9) 그대로");
    assert.match(screen, /canAct \? <span className=\{styles\.roundSpace\}[\s\S]{0,80}: <button[\s\S]{0,200}data-agent-device="stop"/, "[멈추기]는 AI 차례에만");
    assert.match(screen, /\{canAct \? <button type="button" className=\{handover\.done\}/, "[다 했어요]는 손님 차례에만");
    // 작업 서버 — 기기 작업은 device=1 로 붙은 통로에만 걸음을 보내고, 그 통로의 답만 받는다
    const core = uncomment(readFileSync(new URL("./agent-runner/remote/core.ts", import.meta.url), "utf8"));
    assert.match(core, /if \(wants\?\.device && live\.device\)/);
    assert.match(core, /if \(raw\.type === "device"\) \{ if \(live\.device\?\.sink === sink\) live\.device\.driver\.receive\(raw\); return; \}/);
    // 금고 한 벌을 먼저 만들고(기기 · 저장 금지면 없음), 시험 로그인 자리(lib/agent/vault-login/trial.ts)는 그 금고가 있을 때만 그 위에 — 기기 · 저장 금지면 실행에 아무것도
    assert.match(core, /const sealed = device \|\| saveOff \? undefined : this\.deps\.sealedFor\?\.\(owner, id\);/, "기기 작업은 금고를 쓰지 않는다(손님 저장 금지 실행도 — scripts/agent-guest-nosave.test.ts)");
    assert.match(core, /live\.trial = sealed && vaultLogin && /, "시험 로그인 자리는 금고가 있을 때만");
    assert.match(core, /\.\.\.\(device \|\| saveOff \? \{\} : \{ sealed: live\.trial \?\? sealed \}\)/, "기기 작업은 금고를 쓰지 않는다(손님 저장 금지 실행도)");
    assert.equal((core.match(/this\.deps\.sealedFor\?\.\(/g) ?? []).length, 1, "실행에 금고를 주는 곳은 한 곳");
  }
  // ── 8) 시뮬레이터 실물에서 찾은 것(2026-12-06) — 앱이 다시 열려 페이지를 잃었을 때 · 사이트가 http 주소로 보낼 때 ─────────────
  //   규칙 ㉠ 기기가 다시 붙으면 마지막으로 연 주소를 'open{url}' 로 다시 알린다 — 앱 부품은 페이지가 없을 때만 그 주소를 연다(있으면 그대로 · 손님이 친 글을 지우지 않는다)
  //          (실물: 손님 차례에 앱이 다시 켜지자 기기 화면이 '여는 중…' 그대로 멈췄다 — 손님이 인증번호를 넣을 화면이 없었다)
  //   규칙 ㉡ 사이트가 http 주소로 보내면 같은 주소의 https 로 연다(브라우저의 'HTTPS 우선'과 같다) · http 그대로는 열지 않는다 · 되돌이는 상한까지
  //          (실물: 쇼핑몰 첫 화면이 http 모바일 주소로 보내자 막혀서 빈 흰 화면 — 글 0자)
  {
    // ㉠ 드라이버
    const sent: DeviceCommand[] = [];
    const driver = new DeviceBrowserDriver({ schedule: () => () => {} });
    driver.link((command) => sent.push(command));
    assert.ok(!sent.some((command) => command.op === "open"), "처음 붙을 때는 아무 주소도 다시 열지 않는다(엔진이 연다)");
    const going = driver.goto("https://apply.test/form");
    driver.receive({ type: "device", seq: sent.at(-1)!.seq, ok: true, result: { ok: true } });
    await going;
    const reading = driver.read();
    driver.receive({ type: "device", seq: sent.at(-1)!.seq, ok: true, result: { url: "https://apply.test/form/2", title: "t", text: "화면", elements: [] } });
    await reading;
    driver.setTurn("human");
    driver.link(null);
    const again: DeviceCommand[] = [];
    driver.link((command) => again.push(command));
    assert.deepEqual(again.map((command) => [command.op, command.args]), [["turn", { who: "human" }], ["open", { url: "https://apply.test/form/2" }]], "다시 붙으면 차례 → 마지막 주소로 open{url}");
    await driver.close();
    // ㉠ 약속 · 다리
    assert.deepEqual(cleanDeviceCommand({ seq: 1, op: "open", args: { url: "https://apply.test/x" } }), { seq: 1, op: "open", args: { url: "https://apply.test/x" } });
    assert.deepEqual(cleanDeviceCommand({ seq: 1, op: "open", args: { url: "javascript:alert(1)" } }), { seq: 1, op: "open" }, "열 수 없는 주소는 버리고 열기만");
    assert.deepEqual(cleanDeviceCommand({ seq: 1, op: "open", args: { url: "about:blank" } }), { seq: 1, op: "open" });
    const opened: unknown[] = [];
    const plugin = { open: async (options: unknown) => { opened.push(options); return { width: 1, height: 1 }; }, hide: async () => {}, addListener: () => ({ remove() {} }) } as unknown as DeviceBrowserPlugin;
    const bridge = createDeviceBridge(plugin, () => {});
    bridge.handle({ seq: 1, op: "open" }); bridge.handle({ seq: 2, op: "open", args: { url: "https://apply.test/x" } });
    for (let i = 0; i < 10; i++) await tick();
    assert.deepEqual(opened, [{}, { url: "https://apply.test/x" }], "다리는 주소를 앱 부품에 그대로 넘긴다");
    bridge.dispose();
    // ㉠ · ㉡ 앱 부품(두 앱 같은 규칙)
    const pluginRoot = new URL("../mobile/plugins/device-browser/", import.meta.url);
    const swift = uncomment(readFileSync(new URL("ios/Sources/DeviceBrowserPlugin/DeviceBrowserPlugin.swift", pluginRoot), "utf8"));
    const java = uncomment(readFileSync(new URL("android/src/main/java/com/oneulstart/devicebrowser/DeviceBrowserPlugin.java", pluginRoot), "utf8"));
    const openOf = (source: string, start: RegExp) => { const at = source.search(start); assert.ok(at >= 0, "open 이 있다"); return source.slice(at, at + 1200); };
    assert.match(openOf(swift, /@objc func open\(/), /let fresh = self\.webs\.isEmpty[\s\S]*if fresh, let raw = call\.getString\("url"\)/, "iOS: 주소는 페이지가 없을 때(새로 만든 화면)만 연다");
    assert.match(openOf(java, /public void open\(PluginCall call\)/), /boolean fresh = web == null;[\s\S]*if \(fresh && raw != null\)/, "안드로이드: 같은 규칙");
    for (const [name, source, define, maxName] of [["iOS", swift, /static func upgraded\(_ url: URL\) -> URL\?/, /static let maxUpgrades = \d+/], ["안드로이드", java, /private Uri upgraded\(Uri url\)/, /static final int MAX_UPGRADES = \d+/]] as const) {
      assert.match(source, define, `${name}: http → https 바꾸기가 한 곳`);
      assert.match(source, maxName, `${name}: 되돌이 상한`);
      assert.ok((source.match(/upgraded\(/g) ?? []).length >= 3, `${name}: 주소 열기(navigate) · 사이트가 보낸 이동 두 곳 모두 같은 바꾸기를 쓴다`);
      assert.doesNotMatch(source, /"http:\/\/" \+|scheme = "http"/, `${name}: https 를 http 로 낮추지 않는다`);
    }
  }
  console.log("device-browser: 프로토콜 같음 · 만지면 멈춤 · 비밀 칸 안 채움 · 기록에 값 없음 · 스위치 · 숨기지 않음 · 다시 붙으면 페이지 되살림 · http→https — 통과");
}

main().catch((error) => { console.error(error); process.exit(1); });
