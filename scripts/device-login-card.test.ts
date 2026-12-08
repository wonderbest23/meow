import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { createDeviceBridge, type DeviceBrowserPlugin, type DeviceOutgoing } from "../lib/agent/device/bridge";
import { CARD_LOGIN_OP, cardLoginOnDevice } from "../lib/agent/device/card-login";
import { DeviceBrowserDriver } from "../lib/agent/device/driver";
import { PAGE_AGENT_SOURCE, PAGE_AGENT_VERSION } from "../lib/agent/device/page-agent";
import { cleanDeviceCardLogin, cleanDeviceCommand, DEVICE_OPS, type DeviceCommand } from "../lib/agent/device/protocol";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { AgentRun, DEVICE_CARD_MAX } from "../lib/agent/run/runner";
import type { AgentAction, Brain } from "../lib/agent/run/types";
import { saveVaultItemOnRunner } from "../lib/agent/vault-login/runner-save";
import { newTransitKeys, transitPrivateKey } from "../lib/agent/vault-login/transit";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FULL_VAULT, TEST_RECIPE, testSite } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type PublicRun } from "./agent-runner/remote/core";

/*
 * 기기 길 로그인 카드 — 서버 브라우저를 막는 사이트(예: 오늘의집)는 일이 휴대폰 안 브라우저로 넘어간다. 그 길의 로그인 화면에서도 대화 안 아이디 · 비밀번호 카드가 먼저.
 * 2026-12-08 앞: 기기 일에는 금고(sealed) · vaultLogin 이 붙지 않아 pause() 가 화면 카드([열기])를 냈다. 값은 휴대폰 밖으로 나가면 안 되므로 서버 길의 잠근 상자를 쓰지 않는다.
 * 규칙(매 PR · 실제 AI 0 · 실제 앱 0 · 네트워크 0 · 가짜 값만):
 *   1) 카드 먼저   서버 길 · 기기 길 모두 로그인 화면(비밀번호 칸 · 소셜 단추)이면 대화 안 로그인 카드가 먼저(screen:false · vault=사이트)
 *   2) [열기] 그대로  예전 앱(카드 로그인을 알리지 않음) · 보안문자 · QR(비밀번호 칸 없음) · 인증번호(2단계) 화면은 지금처럼 — 카드가 아니다
 *   3) 끝까지      카드 값은 앱 안 카드 → 앱 부품 → 휴대폰 안 화면(card_login)으로만 가고, 작업 서버에는 값 없는 [다 했어요]만. 로그인되면 일이 이어진다
 *   4) 값 없음     작업 서버 ↔ 기기 통로(작업 서버가 받는 모든 것 = 로그가 볼 수 있는 모든 것) · 작업 기록 · 두뇌 입력에 카드 아이디 · 비밀번호가 0번.
 *                 돌려준 뒤 그 주소에 있는 동안 두뇌에게 입력칸 값 · 화면 그림을 주지 않는다
 *   5) 되풀이      같은 사이트 카드가 DEVICE_CARD_MAX 번을 넘으면 화면 넘겨받기
 *   6) 작업 서버는 card_login 을 못 보냄  DEVICE_OPS 에 없고 · cleanDeviceCommand 가 버리고 · 다리가 refused · 드라이버 · 작업 서버 코드에 그 걸음이 없다. 앱 부품은 손님 차례에만 받는다
 *   7) 화면 스크립트  card_login 은 같은 사이트 묶음 · 보이는 비밀번호 칸 하나 · 같은 폼의 아이디 칸만 · 로그인 단추 한 번 · 값을 돌려주지 않는다. type 은 비밀 칸 거절 그대로
 *   8) 앱 사본     iOS · 안드로이드 화면 스크립트가 원본과 한 글자도 다르지 않다 · 3판 · 읽기 답에 cardLogin
 *   9) 카드 화면   기기 일이면 휴대폰 안에서 채우고(card-login.ts) 값 없이 [다 했어요], 저장 칸은 감춘다
 */
const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

const HOST = "shop.test";
const USER = "MARK-card-id@example.com";
const PASS = "MARK-card-pw-8812!";
const WRONG = "MARK-card-wrong-3301!";

/* ── 가짜 사이트(happy-dom) — 화면 배치가 없어서 자리(data-rect)와 elementFromPoint 를 붙인다(scripts/device-browser.test.ts 와 같은 방법) ── */
const LOGIN = `<main>
  <input id="q" name="q" placeholder="검색" data-rect="16,8,380,36">
  <h1 data-rect="0,50,412,30">로그인</h1>
  <form id="f">
    <label for="uid" data-rect="16,90,120,20">아이디</label><input id="uid" name="uid" data-rect="16,112,380,40">
    <label for="upw" data-rect="16,160,120,20">비밀번호</label><input id="upw" type="password" name="upw" data-rect="16,182,380,40">
    <button type="submit" data-rect="16,240,380,48">로그인</button>
  </form>
  <p id="err" data-rect="16,300,380,20"></p>
</main>`;
const SOCIAL_ONLY = `<main><h1 data-rect="0,50,412,30">로그인</h1><a href="#n" data-rect="16,100,380,44">네이버로 로그인</a></main>`;
const CAPTCHA = `<main><h1 data-rect="0,50,412,30">로그인</h1><p data-rect="16,90,380,20">보안문자를 입력하세요</p>
  <form id="f"><input id="uid" name="uid" data-rect="16,112,380,40"><input id="upw" type="password" name="upw" data-rect="16,182,380,40"><input id="cap" name="captcha" data-rect="16,230,380,40"><button type="submit" data-rect="16,280,380,48">로그인</button></form></main>`;
const QR = `<main><h1 data-rect="0,50,412,30">로그인</h1><p data-rect="16,90,380,40">QR 코드를 휴대폰 카메라로 스캔해 로그인하세요</p></main>`;
const OTP = `<main><p data-rect="16,50,380,30">휴대폰으로 받은 인증번호를 넣어 주세요</p><form id="f"><label for="otp" data-rect="16,90,120,20">인증번호</label><input id="otp" name="otp" autocomplete="one-time-code" data-rect="16,112,380,40"><button type="submit" data-rect="16,170,380,48">확인</button></form></main>`;
const SIGNUP = `<main><form id="f"><input id="uid" name="uid" data-rect="16,50,380,40"><input id="p1" type="password" name="p1" data-rect="16,100,380,40"><input id="p2" type="password" name="p2" data-rect="16,150,380,40"><button type="submit" data-rect="16,200,380,48">가입</button></form></main>`;
const HOME = `<main><h1 data-rect="0,0,412,40">내 주문 목록</h1><p data-rect="16,60,380,20">주문 3건</p></main>`;
const PAGES: Record<string, string> = { "/login": LOGIN, "/social": SOCIAL_ONLY, "/captcha": CAPTCHA, "/qr": QR, "/otp": OTP, "/signup": SIGNUP, "/home": HOME };

type Page = { window: Window; run(op: string, args?: Record<string, unknown>): Record<string, unknown>; load(url: string): void; submits: number; doc(): Document };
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
  const computed = win.getComputedStyle.bind(win);
  win.getComputedStyle = (el: Element) => { const style = computed(el); return new Proxy(style, { get: (target, name) => (name === "opacity" ? "1" : name === "cursor" ? "auto" : Reflect.get(target, name)) }); };
  const agent = win.eval(PAGE_AGENT_SOURCE) as (op: string, args?: Record<string, unknown>) => string;
  const page: Page = {
    window, submits: 0,
    doc: () => win.document,
    run: (op, args) => JSON.parse(agent(op, args ?? {})) as Record<string, unknown>,
    load(url) {
      window.happyDOM.setURL(url);
      const path = new URL(url).pathname;
      win.document.body.innerHTML = PAGES[path] ?? HOME;
      win.document.title = path === "/home" ? "내 주문" : "로그인";
      const form = win.document.getElementById("f");
      if (path === "/login") form?.addEventListener("submit", (event) => {
        event.preventDefault();
        page.submits++;
        const id = (win.document.getElementById("uid") as HTMLInputElement).value, pw = (win.document.getElementById("upw") as HTMLInputElement).value;
        if (id === USER && pw === PASS) { page.load(`https://${HOST}/home`); return; }
        // 틀림 — 같은 주소 · 같은 화면, 아이디는 남기고 비밀번호만 비운다(흔한 사이트처럼)
        (win.document.getElementById("upw") as HTMLInputElement).value = "";
        win.document.getElementById("err")!.textContent = "아이디 또는 비밀번호를 다시 확인해 주세요";
      });
      else form?.addEventListener("submit", (event) => { event.preventDefault(); page.submits++; });
    },
  };
  return page;
}

/* ── 가짜 기기 — 작업 서버(드라이버)가 보낸 걸음을 화면 스크립트로 실행해 답한다. 손님 쪽 앱 부품(plugin)은 카드 로그인을 손님 차례에만 받는다(진짜 앱 부품 run 과 같은 규칙) ── */
function fakeDevice(page: Page, opts: { oldApp?: boolean } = {}) {
  /** 작업 서버 → 기기(걸음) · 기기 → 작업 서버(답) — 작업 서버가 받는 것은 wire 가 전부다 */
  const sent: DeviceCommand[] = [];
  const wire: string[] = [];
  let turn: "agent" | "human" = "agent";
  let shots = 0;
  const driver = new DeviceBrowserDriver({ size: { width: 412, height: 640 } });
  const strip = (result: Record<string, unknown>) => { if (opts.oldApp) { delete result.cardLogin; delete result.keys; } return result; };
  driver.link((raw) => {
    const command = cleanDeviceCommand(JSON.parse(JSON.stringify(raw)));
    if (!command) return;
    sent.push(command);
    let result: unknown = { ok: true };
    if (command.op === "open") result = { width: 412, height: 640 };
    else if (command.op === "goto") { page.load(String(command.args?.url)); result = { ok: true }; }
    else if (command.op === "turn") { turn = command.args?.who === "agent" ? "agent" : "human"; result = undefined; }
    else if (command.op === "shot") { shots++; result = { jpeg: "AAAA" }; }
    else if (command.op === "close") result = undefined;
    else result = strip(page.run(command.op, command.args ?? {}));
    const reply = { type: "device", seq: command.seq, ok: true, ...(result === undefined ? {} : { result }) };
    wire.push(JSON.stringify(reply));
    setImmediate(() => driver.receive(reply));
  });
  /** 손님 쪽 앱 부품 — 앱 안 카드가 직접 부른다(card-login.ts). 진짜 부품처럼 card_login 은 손님 차례에만 */
  const pluginCalls: Array<{ op: string; args: Record<string, unknown> }> = [];
  const plugin = {
    async run({ op, args }: { op: string; args: Record<string, unknown> }) {
      pluginCalls.push({ op, args });
      if (op === CARD_LOGIN_OP && turn === "agent") return { result: JSON.stringify({ ok: false, why: "turn" }) };
      return { result: JSON.stringify(page.run(op, args)) };
    },
  } as unknown as DeviceBrowserPlugin;
  return { driver, sent, wire, plugin, pluginCalls, get shots() { return shots; }, get turn() { return turn; } };
}

/** 두뇌 흉내 — 로그인 · QR 화면이면 손님에게(login), 보안문자면 captcha, 그 밖이면 끝. 받은 입력을 모두 적는다 */
function spy() {
  const seen: string[] = [];
  const screenshots: number[] = [];
  const brain: Brain = {
    wantsScreenshot: true,
    async next(input): Promise<AgentAction> {
      screenshots.push(input.observation.screenshot?.length ?? 0);
      seen.push(JSON.stringify({ ...input, observation: { ...input.observation, screenshot: undefined } }));
      const text = input.observation.text ?? "";
      if (input.observation.url === "about:blank") return { kind: "navigate", url: input.task?.start ?? "", note: "첫 화면을 열어요" };
      if (/보안문자/.test(text)) return { kind: "ask_human", reason: "captcha", message: "보안문자를 직접 입력해 주세요" };
      if (/로그인/.test(text)) return { kind: "ask_human", reason: "login", message: "로그인해 주세요" };
      return { kind: "done", summary: "주문 목록을 봤어요" };
    },
  };
  return { brain, seen, screenshots };
}

async function deviceRun(path: string, opts: { oldApp?: boolean } = {}) {
  const page = fakePage();
  const device = fakeDevice(page, opts);
  const watch = spy();
  const run = new AgentRun({ id: "run-device-card", task: { goal: "주문 목록 보기", start: `https://${HOST}${path}` }, vault: FULL_VAULT, brain: watch.brain, driver: device.driver, stepDelayMs: 0, sleep: async () => {}, autonomy: "max_auto" });
  const settle = async () => { for (let i = 0; i < 600 && run.state.status === "running"; i++) await tick(); return run.state; };
  void run.start().catch(() => {});
  // 진짜 작업 서버처럼 상태가 바뀌면 기기에 차례를 알린다(core.ts — needs_human 이면 human)
  const first = await settle();
  device.driver.setTurn(first.status === "running" ? "agent" : "human");
  for (let i = 0; i < 5; i++) await tick();
  return { page, device, watch, run, first, settle };
}
/** 손님이 카드에 넣고 [로그인] — 앱 안 카드가 부품을 직접 부르고, 작업 서버에는 값 없는 [다 했어요]만 */
async function fillCard(world: Awaited<ReturnType<typeof deviceRun>>, password: string) {
  const { run, device } = world;
  const request = run.state.request!;
  const filled = await cardLoginOnDevice(request.vault!, USER, password, device.plugin);
  assert.deepEqual(filled, { ok: true }, "휴대폰 안 화면에 넣었다");
  assert.equal(await run.answer(request.id, { action: "done" }), true, "값 없는 [다 했어요]");
  const next = await world.settle();
  device.driver.setTurn(next.status === "running" ? "agent" : "human");
  for (let i = 0; i < 5; i++) await tick();
  return next;
}

/* ── 서버 길(작업 서버 core · 금고) — 같은 로그인 화면에 카드가 먼저 ── */
const KEY = `runner-key-${"c".repeat(40)}`;
async function serverWorld() {
  const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
  assert.ok(config.ok);
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  const keys = await newTransitKeys(), privateKey = await transitPrivateKey(keys.privateKey);
  const core = new RunnerCore({
    config: config.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: () => Date.parse("2026-12-08T01:00:00Z"), schedule: () => () => {},
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async () => ({ driver: testSite({ host: "apply.test", login: true }), dispose: async () => {} }),
    createBrain: () => createScriptedBrain({ loginScreen: /로그인/ }),
    sealedFor: (who) => vault.forCustomer(who),
    saveVaultItem: (who, item) => saveVaultItemOnRunner(vault, privateKey, who, item),
    openVaultItem: (into, who, item) => saveVaultItemOnRunner(into, privateKey, who, item),
  });
  const call = async (method: string, path: string, body?: unknown) => { const reply = await core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null }); return reply.body as Record<string, unknown>; };
  const reply = await call("POST", "/runs", { owner: "device-card-server".padEnd(32, "x"), planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, allowSave: true });
  const id = String(reply.runId);
  const until = Date.now() + 10_000;
  while (Date.now() < until) { const now = await call("GET", `/runs/${id}`) as unknown as PublicRun; if (now.status !== "running") return now; await new Promise((resolve) => setTimeout(resolve, 2)); }
  throw new Error("끝나지 않았어요");
}

(async () => {
  await rule("1) 카드 먼저 — 서버 길 · 기기 길 모두 로그인 화면이면 대화 안 로그인 카드(screen:false · vault=사이트)", async () => {
    const server = await serverWorld();
    assert.equal(server.status, "needs_human");
    assert.equal(server.request?.vault, "apply.test", `서버 길: 금고 카드 — ${JSON.stringify(server.request)}`);
    assert.equal(server.request?.screen, false);
    const device = await deviceRun("/login");
    assert.equal(device.first.status, "needs_human");
    assert.equal(device.first.where, undefined, "엔진은 where 로 갈래를 타지 않는다(드라이버의 cardLogin 표시만 본다)");
    assert.equal(device.first.request?.vault, HOST, `기기 길: 같은 카드 — ${JSON.stringify(device.first.request)}`);
    assert.equal(device.first.request?.screen, false, "기기 길: [열기] 화면 카드가 아니다");
    assert.equal(device.first.request?.offerSave, undefined, "기기 길: 저장을 묻지 않는다(금고가 없다)");
    assert.equal(device.device.driver.cardLogin, true, "드라이버가 읽기 답의 cardLogin 을 배웠다");
    const social = await deviceRun("/social");
    assert.equal(social.first.request?.vault, HOST, "소셜 단추만 있는 화면도 카드(단추 카드)");
    assert.equal(social.first.request?.socialOnly, true, "칸 없는 단추 카드");
    assert.deepEqual((social.first.request?.options ?? []).map((option) => option.label), ["네이버로 로그인"]);
  });

  await rule("2) [열기] 그대로 — 예전 앱 · 보안문자 · QR · 인증번호 화면은 카드가 아니다", async () => {
    const old = await deviceRun("/login", { oldApp: true });
    assert.equal(old.device.driver.cardLogin, false, "예전 앱은 알리지 않는다");
    assert.equal(old.first.request?.vault, undefined, `예전 앱: 카드 없음 — ${JSON.stringify(old.first.request)}`);
    assert.equal(old.first.request?.screen, true, "예전 앱: 지금처럼 화면 넘겨받기([열기])");
    const captcha = await deviceRun("/captcha");
    assert.equal(captcha.first.request?.vault, undefined, "보안문자: 카드 없음");
    assert.equal(captcha.first.request?.screen, true, "보안문자: 화면 넘겨받기");
    const qr = await deviceRun("/qr");
    assert.equal(qr.first.request?.vault, undefined, `QR: 카드 없음 — ${JSON.stringify(qr.first.request)}`);
    assert.equal(qr.first.request?.screen, true, "QR: 화면 넘겨받기");
    const otp = await deviceRun("/otp");
    assert.equal(otp.first.request?.vault, undefined, "인증번호: 카드 없음");
    assert.equal(otp.first.request?.kind, "otp", "인증번호: 표(human-demands.json)의 인증번호 카드 그대로");
  });

  await rule("3) 끝까지 — 휴대폰 안에서 넣고 값 없는 [다 했어요] → 로그인되어 일이 이어진다", async () => {
    const world = await deviceRun("/login");
    assert.equal(world.device.turn, "human", "카드가 떠 있는 동안 기기는 손님 차례");
    const done = await fillCard(world, PASS);
    assert.equal(done.status, "done", `로그인 뒤 일이 끝까지 — ${done.status} ${done.ended ?? ""}`);
    assert.equal(world.page.submits, 1, "로그인 단추는 한 번");
    assert.equal(world.device.pluginCalls.filter((item) => item.op === CARD_LOGIN_OP).length, 1, "카드 값은 앱 부품에 한 번 — 앱 안 카드가 직접");
    // 에이전트 차례에는 앱 부품이 받지 않는다
    const early = fakeDevice(fakePage());
    assert.deepEqual(await cardLoginOnDevice(HOST, USER, PASS, early.plugin), { ok: false, why: "turn" }, "에이전트 차례면 card_login 을 하지 않는다");
  });

  await rule("4) 값 없음 — 작업 서버가 받는 통로 · 작업 기록 · 두뇌 입력에 카드 값 0번 · 돌려준 뒤 그 주소에서는 입력칸 값 · 화면 그림을 두뇌에게 주지 않는다", async () => {
    const world = await deviceRun("/login");
    const shotsBefore = world.device.shots, seenBefore = world.watch.seen.length;
    const again = await fillCard(world, WRONG);
    assert.equal(again.status, "needs_human", "틀려서 다시 카드");
    assert.equal(again.request?.vault, HOST);
    assert.equal(again.request?.retry, true, "'아직 안 됐어요' 다시 카드");
    // 사이트는 아이디를 칸에 남겨 두었다 — 그래도 작업 서버로 가지 않는다(화면 스크립트가 지우고, 엔진이 한 번 더 지운다)
    assert.equal((world.page.doc().getElementById("uid") as HTMLInputElement).value, USER, "(사이트가 아이디를 칸에 남겨 둔 화면)");
    const afterSeen = world.watch.seen.slice(seenBefore);
    assert.ok(afterSeen.length >= 1, "돌려준 뒤 두뇌가 화면을 봤다");
    assert.equal(world.device.shots, shotsBefore, "돌려준 뒤 그 주소에서는 화면 그림을 찍지 않는다");
    assert.ok(world.watch.screenshots.slice(seenBefore).every((size) => size === 0), "두뇌 입력에 그림 없음");
    // 검색 칸(폼 밖)에 사람이 친 글이 있어도 같은 주소 동안은 입력칸 값을 주지 않는다
    for (const [what, text] of [["작업 서버가 받은 통로", world.device.wire.join("\n")], ["작업 서버가 보낸 걸음", JSON.stringify(world.device.sent)], ["작업 기록 · 상태", JSON.stringify(world.run.state)], ["두뇌 입력", world.watch.seen.join("\n")]] as const) {
      for (const secret of [USER, WRONG, PASS]) assert.ok(!text.includes(secret), `${what}에 카드 값이 없다`);
      assert.ok(!/MARK-card/.test(text), `${what}에 카드 값 조각이 없다`);
    }
    assert.ok(!world.device.sent.some((command) => (command.op as string) === CARD_LOGIN_OP), "작업 서버는 card_login 을 보내지 않았다");
  });

  await rule(`5) 되풀이 — 같은 사이트 카드가 ${DEVICE_CARD_MAX}번을 넘으면 화면 넘겨받기`, async () => {
    const world = await deviceRun("/login");
    let state = world.first;
    const kinds: string[] = [state.request?.vault ? "card" : "screen"];
    for (let i = 0; i < DEVICE_CARD_MAX; i++) { state = await fillCard(world, WRONG); kinds.push(state.request?.vault ? "card" : state.request?.screen ? "screen" : String(state.status)); }
    assert.deepEqual(kinds, [...Array(DEVICE_CARD_MAX).fill("card"), "screen"], `카드 ${DEVICE_CARD_MAX}번 뒤 화면 — ${kinds.join(",")}`);
  });

  await rule("6) 작업 서버는 card_login 을 못 보냄 — 표 · 거름 · 다리 · 코드 · 앱 부품(손님 차례에만)", async () => {
    assert.ok(!(DEVICE_OPS as readonly string[]).includes(CARD_LOGIN_OP), "DEVICE_OPS 에 없다");
    assert.equal(cleanDeviceCommand({ seq: 1, op: CARD_LOGIN_OP, args: { site: HOST, username: USER, password: PASS } }), null, "cleanDeviceCommand 가 버린다");
    const ran: string[] = [], out: DeviceOutgoing[] = [];
    const plugin: DeviceBrowserPlugin = {
      async open() { return {}; }, async navigate() { return { ok: true }; }, async run({ op }) { ran.push(op); return { result: "{\"ok\":true}" }; },
      async turn() {}, async pause() {}, async shot() { return { jpeg: "" }; }, async show() {}, async hide() {}, async close() {}, addListener() { return { remove() {} }; },
    };
    const bridge = createDeviceBridge(plugin, (message) => out.push(message), { shrink: null, blank: null });
    bridge.handle({ seq: 7, op: CARD_LOGIN_OP, args: { site: HOST, username: USER, password: PASS } });
    for (let i = 0; i < 5; i++) await tick();
    assert.deepEqual(ran, [], "다리는 앱 부품에 넘기지 않는다");
    assert.deepEqual(out, [{ seq: 7, ok: false, error: "refused" }], "곧바로 refused");
    for (const path of ["lib/agent/device/driver.ts", "lib/agent/device/bridge.ts", "lib/agent/device/protocol.ts", "scripts/agent-runner/remote/core.ts", "lib/agent/run/runner.ts"]) assert.doesNotMatch(code(path), /card_login|CARD_LOGIN_OP/, `${path} 는 그 걸음을 보내지 않는다`);
    const swift = code("mobile/plugins/device-browser/ios/Sources/DeviceBrowserPlugin/DeviceBrowserPlugin.swift");
    const java = code("mobile/plugins/device-browser/android/src/main/java/com/oneulstart/devicebrowser/DeviceBrowserPlugin.java");
    const listOf = (source: string, name: RegExp) => { const m = source.match(name); assert.ok(m, `목록 ${name}`); return [...m![1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]).sort(); };
    for (const [name, source, page, human, guard] of [
      ["iOS", swift, /static let pageOps: Set<String> = \[([^\]]*)\]/, /static let humanOps: Set<String> = \[([^\]]*)\]/, /if human && self\.agentTurn \{[^}]*"turn/],
      ["안드로이드", java, /PAGE_OPS = new HashSet<>\(Arrays\.asList\(([^)]*)\)\)/, /HUMAN_OPS = new HashSet<>\(Arrays\.asList\(([^)]*)\)\)/, /if \(human && agentTurn\) \{[^}]*"turn/],
    ] as const) {
      assert.ok(!listOf(source, page).includes(CARD_LOGIN_OP), `${name}: 작업 서버 걸음 목록(pageOps)에는 없다`);
      assert.deepEqual(listOf(source, human), [CARD_LOGIN_OP], `${name}: 손님 차례 걸음 목록에 card_login 하나`);
      assert.match(source, guard, `${name}: 에이전트 차례면 card_login 을 하지 않는다(turn)`);
    }
  });

  await rule("7) 화면 스크립트 — 같은 사이트 묶음 · 비밀번호 칸 하나 · 같은 폼의 아이디 칸만 · 단추 한 번 · 값을 돌려주지 않음 · type 은 비밀 칸 거절 그대로", () => {
    const page = fakePage();
    page.load(`https://${HOST}/login`);
    const doc = page.doc();
    (doc.getElementById("q") as HTMLInputElement).value = "";
    assert.deepEqual(page.run(CARD_LOGIN_OP, { site: "other.test", username: USER, password: PASS }), { ok: false, why: "site" }, "다른 사이트면 넣지 않는다");
    assert.equal((doc.getElementById("upw") as HTMLInputElement).value, "", "다른 사이트면 칸이 그대로");
    assert.deepEqual(page.run(CARD_LOGIN_OP, { site: HOST, username: USER }), { ok: false, why: "args" }, "비밀번호가 없으면 하지 않는다");
    const reply = page.run(CARD_LOGIN_OP, { site: `www.${HOST}`, username: USER, password: WRONG });
    assert.deepEqual(reply, { ok: true }, "답은 ok 하나 — 값을 돌려주지 않는다");
    assert.equal(page.submits, 1, "로그인 단추 한 번");
    assert.equal((doc.getElementById("uid") as HTMLInputElement).value, USER, "같은 폼의 아이디 칸만 채운다");
    assert.equal((doc.getElementById("q") as HTMLInputElement).value, "", "폼 밖 검색 칸은 건드리지 않는다");
    const screen = page.run("read");
    assert.equal(screen.cardLogin, true, "읽기 답에 cardLogin");
    assert.ok(!JSON.stringify(screen).includes(USER), "카드가 채운 아이디 값은 읽기 답에 싣지 않는다");
    assert.equal(page.run("where").cardLogin, true, "where 답에도");
    // 하위 주소 · 같은 서비스 묶음은 받는다(scope.ts fillAllowed 와 같은 규칙)
    const naver = fakePage(); naver.load("https://nid.naver.com/login");
    assert.deepEqual(naver.run(CARD_LOGIN_OP, { site: "naver.com", username: USER, password: PASS }), { ok: true }, "하위 주소(nid.naver.com ← naver.com)");
    const up = fakePage(); up.load(`https://${HOST}/login`);
    assert.deepEqual(up.run(CARD_LOGIN_OP, { site: `login.${HOST}`, username: USER, password: PASS }), { ok: false, why: "site" }, "위로는 가지 않는다(묶음 표에 없는 사이트)");
    const look = fakePage(); look.load("https://shop.test.evil.test/login");
    assert.deepEqual(look.run(CARD_LOGIN_OP, { site: HOST, username: USER, password: PASS }), { ok: false, why: "site" }, "이름이 비슷한 다른 사이트는 아니다");
    const signup = fakePage(); signup.load(`https://${HOST}/signup`);
    assert.deepEqual(signup.run(CARD_LOGIN_OP, { site: HOST, username: USER, password: PASS }), { ok: false, why: "many" }, "비밀번호 칸이 둘(가입 화면)이면 넣지 않는다");
    assert.equal(signup.submits, 0);
    const qr = fakePage(); qr.load(`https://${HOST}/qr`);
    assert.deepEqual(qr.run(CARD_LOGIN_OP, { site: HOST, username: USER, password: PASS }), { ok: false, why: "nopassword" });
    // 기존 type 은 그대로 — 비밀번호 칸에는 에이전트 글을 넣지 않는다
    const typing = fakePage(); typing.load(`https://${HOST}/login`);
    (typing.doc().getElementById("upw") as HTMLInputElement).focus();
    assert.deepEqual(typing.run("type", { text: PASS }), { ok: false, why: "secret" }, "type 은 비밀 칸 거절 그대로");
    assert.equal((typing.doc().getElementById("upw") as HTMLInputElement).value, "");
  });

  await rule("8) 앱 사본 — iOS · 안드로이드 화면 스크립트가 원본과 한 글자도 다르지 않다 · 3판 · 표시 읽기", () => {
    for (const copy of ["mobile/plugins/device-browser/ios/Sources/DeviceBrowserPlugin/page-agent.js", "mobile/plugins/device-browser/android/src/main/assets/page-agent.js"]) {
      assert.equal(read(copy), `${PAGE_AGENT_SOURCE}\n`, `${copy} 가 원본과 같다(node --import tsx scripts/device-browser-page.mts)`);
    }
    assert.ok(PAGE_AGENT_VERSION >= 3, "카드 로그인은 화면 스크립트 3판부터");
    assert.equal(cleanDeviceCardLogin({ cardLogin: true }), true);
    for (const raw of [{}, { cardLogin: "true" }, null, { cardLogin: 1 }]) assert.equal(cleanDeviceCardLogin(raw), false, JSON.stringify(raw));
  });

  await rule("9) 카드 화면 — 기기 일이면 휴대폰 안에서 채우고 값 없이 [다 했어요] · 저장 칸 감춤 · card-login.ts 는 ok · why 만", async () => {
    const card = code("components/agent-run-card.tsx");
    assert.match(card, /deviceRun \? cardLoginOnDevice\(site, username, password\)/, "기기 일이면 card-login.ts 로(작업 서버 · 금고로 보내지 않는다)");
    assert.match(card, /remember=\{!deviceRun\}/, "기기 일이면 저장 칸을 감춘다");
    assert.match(card, /onSaved=\{\(\) => \{ setHanded\(vaultLogin\.id\); void answerRequest\(\{ action: "done" \}\)/, "넣은 뒤에는 값 없는 [다 했어요]만");
    const vaultCard = code("components/agent-vault-login-card.tsx");
    assert.match(vaultCard, /\{remember && <label className=\{styles\.remember\}/, "저장 칸은 remember 일 때만");
    const helper = code("lib/agent/device/card-login.ts");
    assert.doesNotMatch(helper, /fetch\(|console\.|localStorage|sessionStorage|indexedDB|sendBeacon|XMLHttpRequest|WebSocket/, "card-login.ts 는 값을 어디에도 보내거나 남기지 않는다");
    const calls: Array<Record<string, unknown>> = [];
    const plugin = { async run({ op, args }: { op: string; args: Record<string, unknown> }) { calls.push({ op, ...args }); return { result: JSON.stringify({ ok: false, why: "noid", echo: args.password }) }; } } as unknown as DeviceBrowserPlugin;
    const result = await cardLoginOnDevice(HOST, USER, PASS, plugin);
    assert.deepEqual(result, { ok: false, why: "noid" }, "까닭만 — 답에 무엇이 섞여 와도 값은 돌려주지 않는다");
    assert.deepEqual(calls, [{ op: CARD_LOGIN_OP, site: HOST, username: USER, password: PASS }], "앱 부품에 card_login 한 번");
    const weird = { async run() { return { result: JSON.stringify({ ok: false, why: "<script>" }) }; } } as unknown as DeviceBrowserPlugin;
    assert.deepEqual(await cardLoginOnDevice(HOST, USER, PASS, weird), { ok: false, why: "failed" }, "표에 없는 까닭은 failed");
    assert.deepEqual(await cardLoginOnDevice(HOST, USER, PASS, null), { ok: false, why: "failed" }, "웹 · 예전 앱(부품 없음)");
  });

  if (failures.length) { console.log(`\n기기 길 로그인 카드: ${failures.length}개 실패`); process.exit(1); }
  console.log("\n기기 길 로그인 카드: 모든 규칙 통과");
})().catch((error) => { console.error(error); process.exit(1); });
