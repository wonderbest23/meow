import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HANDOVER_TIMING, type HandoverClock } from "../lib/agent/remote/handover";
import { keyAllowed, keyInput, LEGACY_INPUTS, LIVE_INPUT_LIMITS, LIVE_INPUTS, moveCoalescer, parseHumanInput, pasteInputs, PLAIN_KEYS } from "../lib/agent/remote/input";
import { pointInMedia } from "../lib/agent/remote/screen-fit";
import { signLiveToken } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import type { BrainInput } from "../lib/agent/run/types";
import { FakeSite, FULL_VAULT, spyBrain, TEST_RECIPE, testSite } from "./agent-run-fake";
import { BROWSER_GONE_REASON, CLOSE_RUN_ENDED, LIVE_HELLO, memorySummaries, readConfig, RunnerCore, type LiveSink, type PublicRun } from "./agent-runner/remote/core";

/*
 * 넘겨받기 입력 확장 — 실제 AI · 실제 브라우저 · 네트워크 0(가짜 사이트 · 가짜 시계).
 * 1) 입력 표: tap · down/move/up(0~1) · text ≤200 · paste ≤1000 · scroll(가리킨 자리) · key(허용 키 + Ctrl+A · Ctrl/Shift+방향키만)
 * 2) 손님 기기: 키 조합(Cmd→Ctrl) · 붙여넣기 상한(비밀 칸 128 · 보통 1000 · 예전 서버는 200자씩 text) · move 초당 60(최신만, down/up 은 순서 지킴)
 * 3) 작업 서버: hello 를 맨 먼저(v · tick 20초 · 받는 입력) · tick 은 정확히 20초마다(떨어지면 멈춤) · 입력은 차례대로(밀린 move 는 최신 하나)
 *    · 비밀 칸 붙여넣기는 128자까지 · 누른 채 끊기면 up · 서버 브라우저가 죽으면 작업을 멈추고 4410 browser_gone
 * 4) 기록 0: 붙여넣은 글 · 친 글이 로그 · 상태 · 요약 · 두뇌 입력 어디에도 없다
 * 5) 한 줄 상한 8192 바이트 안에 가장 긴 붙여넣기가 들어간다 · 드라이버는 진짜 입력(CDP)만 — 페이지에 사건을 쏘지 않는다
 * 6) 카드: 휠은 가리킨 자리 · 마우스는 누름/옮김/뗌 · 붙여넣기는 입력칸에 남지 않는다 · [붙여넣기]는 실측 자리(전체 화면 아래 왼쪽) · <video> 여백 계산(pointInMedia)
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
const OWNER = "MARK-owner-input".padEnd(32, "x");
const PASTE_MARK = "붙여넣은-글-MARK-7731";
const SECRET_MARK = "비밀-붙여넣기-MARK-4402";

function harness() {
  const read = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "sk-ant-MARK", AGENT_ALLOWED_ORIGINS: ORIGIN });
  assert.ok(read.ok);
  const logs: string[] = [];
  const clock = { at: Date.parse("2026-12-04T03:00:00Z") };
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  const summaries = memorySummaries();
  const sites: FakeSite[] = [];
  const seen: BrainInput[] = [];
  let onGone: (() => void) | null = null;
  const ledger = memoryLedger();
  const core = new RunnerCore({
    config: read.config, log: (line) => logs.push(line), summaries, stepDelayMs: 0,
    ledgerFor: () => ledger,
    now: () => clock.at,
    schedule: (fn, ms) => { const item = { fn, at: clock.at + ms, off: false }; timers.push(item); return () => { item.off = true; }; },
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async ({ onGone: gone }) => { const site = testSite(); sites.push(site); onGone = gone; return { driver: site, dispose: async () => {} }; },
    createBrain: () => spyBrain(createScriptedBrain(), seen),
  });
  const advance = async (ms: number) => {
    const end = clock.at + ms;
    for (;;) {
      const due = timers.filter((item) => !item.off && item.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      clock.at = due.at; due.off = true; due.fn(); await ticks(5);
    }
    clock.at = end; await ticks(5);
  };
  const start = async () => {
    const reply = await core.handle({ method: "POST", path: "/runs", headers: { "x-agent-key": KEY }, body: async () => ({ owner: OWNER, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: SIZE }) });
    assert.equal(reply.status, 200);
    return String((reply.body as { runId: string }).runId);
  };
  const state = async (id: string) => (await core.handle({ method: "GET", path: `/runs/${id}`, headers: { "x-agent-key": KEY }, body: async () => null })).body as PublicRun;
  const settle = async (id: string) => { for (let i = 0; i < 2000; i++) { const now = await state(id); if (now.status !== "running") return now; await tick(); } throw new Error("끝나지 않았어요"); };
  const attach = async (id: string) => {
    const auth = await core.authorizeLive({ path: `/runs/${id}/live`, token: await signLiveToken(KEY, { runId: id, owner: OWNER }, Math.floor(clock.at / 1000)), origin: ORIGIN });
    assert.ok(auth.ok);
    const got: Array<{ event: string; data: unknown }> = [], closed: Array<{ code: number; reason: string }> = [];
    const sink: LiveSink = { send: (message) => { got.push(message); }, close: (code, reason) => { closed.push({ code, reason }); } };
    return { session: core.attach(id, auth.exp, sink), got, closed };
  };
  const spot = async (site: FakeSite, label: string) => { const el = (await site.readAll()).elements.find((item) => item.label === label)!; return { x: (el.rect.x + 5) / SIZE.width, y: (el.rect.y + 5) / SIZE.height }; };
  return { core, logs, clock, summaries, sites, seen, advance, start, state, settle, attach, spot, gone: () => onGone?.() };
}

function fakeClock() {
  let at = 0;
  const timers: Array<{ fn: () => void; at: number; off: boolean }> = [];
  const clock: HandoverClock = { now: () => at, after: (fn, ms) => { const item = { fn, at: at + ms, off: false }; timers.push(item); return () => { item.off = true; }; } };
  const advance = (ms: number) => { const end = at + ms; for (;;) { const due = timers.filter((item) => !item.off && item.at <= end).sort((a, b) => a.at - b.at)[0]; if (!due) break; at = due.at; due.off = true; due.fn(); } at = end; };
  return { clock, advance, now: () => at };
}

async function main() {
  await rule("1) 입력 표 — 모양 · 범위 · 길이", () => {
    assert.deepEqual(parseHumanInput({ type: "tap", x: 0.5, y: 0.25 }, SIZE), { type: "tap", x: 206, y: 160 });
    for (const type of ["down", "move", "up"]) assert.deepEqual(parseHumanInput({ type, x: 1, y: 0 }, SIZE), { type, x: 412, y: 0 }, type);
    for (const bad of [{ type: "down", x: 1.01, y: 0 }, { type: "move", x: -0.1, y: 0 }, { type: "up", x: "0.5", y: 0.5 }, { type: "tap", x: NaN, y: 0 }, { type: "navigate", url: "https://evil.example" }, null, "tap", []]) assert.equal(parseHumanInput(bad, SIZE), null, JSON.stringify(bad));
    assert.ok(parseHumanInput({ type: "text", text: "가".repeat(200) }, SIZE)); assert.equal(parseHumanInput({ type: "text", text: "가".repeat(201) }, SIZE), null);
    assert.ok(parseHumanInput({ type: "paste", text: "a".repeat(1000) }, SIZE), "붙여넣기 1000자"); assert.equal(parseHumanInput({ type: "paste", text: "a".repeat(1001) }, SIZE), null, "1001자는 버린다"); assert.equal(parseHumanInput({ type: "paste", text: "" }, SIZE), null);
    assert.deepEqual(parseHumanInput({ type: "scroll", dy: 120, x: 0.25, y: 0.75 }, SIZE), { type: "scroll", dy: 120, dx: 0, x: 103, y: 480 }, "휠은 가리킨 자리에서");
    assert.equal(parseHumanInput({ type: "scroll", dy: 5001 }, SIZE), null);
    assert.deepEqual({ ...LIVE_INPUT_LIMITS }, { text: 200, paste: 1000, pasteSecret: 128, scroll: 5000, moveHz: 60 });
    assert.deepEqual([...LEGACY_INPUTS], ["tap", "text", "key", "scroll"]);
  });

  await rule("1) 키 — 허용 키 + Ctrl+A · Ctrl/Shift+방향키만(복사 · 붙여넣기 · 단축키 · Alt · Meta 없음)", () => {
    for (const key of PLAIN_KEYS) assert.ok(keyAllowed(key), key);
    assert.deepEqual(parseHumanInput({ type: "key", key: "a", mods: ["Control"] }, SIZE), { type: "key", key: "a", mods: ["Control"] });
    assert.deepEqual(parseHumanInput({ type: "key", key: "ArrowLeft", mods: ["Control", "Shift"] }, SIZE), { type: "key", key: "ArrowLeft", mods: ["Control", "Shift"] });
    assert.deepEqual(parseHumanInput({ type: "key", key: "Enter" }, SIZE), { type: "key", key: "Enter" });
    for (const [key, mods] of [["a", []], ["a", ["Shift"]], ["c", ["Control"]], ["v", ["Control"]], ["x", ["Control"]], ["w", ["Control"]], ["a", ["Meta"]], ["ArrowLeft", ["Alt"]], ["Enter", ["Control"]], ["F5", []], ["ArrowUp", ["Shift", "Shift"]], ["Tab", ["Control"]]] as Array<[string, string[]]>) {
      assert.equal(keyAllowed(key, mods), false, `${mods.join("+")}+${key}`);
      assert.equal(parseHumanInput({ type: "key", key, mods }, SIZE), null, `${mods.join("+")}+${key}`);
    }
    assert.equal(parseHumanInput({ type: "key", key: "a", mods: "Control" }, SIZE), null, "mods 모양이 틀림");
  });

  await rule("2) 손님 기기 — 키 조합(Cmd→Ctrl) · 예전 서버에는 조합 없음 · Backspace · 조합 중 글자는 보내지 않음", () => {
    const caps = { inputs: [...LIVE_INPUTS] }, old = { inputs: [...LEGACY_INPUTS] };
    assert.deepEqual(keyInput({ key: "a", metaKey: true }, caps), { type: "key", key: "a", mods: ["Control"] }, "Mac 의 Cmd+A → Ctrl+A");
    assert.deepEqual(keyInput({ key: "A", ctrlKey: true, shiftKey: true }, caps), null, "Ctrl+Shift+A 는 없다");
    assert.deepEqual(keyInput({ key: "ArrowRight", shiftKey: true }, caps), { type: "key", key: "ArrowRight", mods: ["Shift"] });
    assert.deepEqual(keyInput({ key: "Enter" }, caps), { type: "key", key: "Enter" });
    assert.deepEqual(keyInput({ key: "Enter" }, old), { type: "key", key: "Enter" }, "혼자 누르는 키는 예전 서버에도");
    assert.equal(keyInput({ key: "a", ctrlKey: true }, old), null, "조합을 모르는 예전 서버에는 조합을 보내지 않는다");
    assert.equal(keyInput({ key: "c", ctrlKey: true }, caps), null); assert.equal(keyInput({ key: "v", metaKey: true }, caps), null, "붙여넣기는 paste 로");
    assert.equal(keyInput({ key: "Backspace" }, caps), null, "Backspace 는 지움 알아채기로 간다(두 번 지우지 않게)");
    assert.equal(keyInput({ key: "Enter", isComposing: true }, caps), null, "한글 조합 중에는 보내지 않는다");
    assert.equal(keyInput({ key: "ㄱ" }, caps), null, "글자는 input 사건으로");
  });

  await rule("2) 붙여넣기 — 비밀 칸 128자 · 보통 1000자 · 예전 서버는 200자씩 text", () => {
    const caps = { inputs: [...LIVE_INPUTS] }, old = { inputs: [...LEGACY_INPUTS] };
    assert.deepEqual(pasteInputs("x".repeat(300), { secret: true, caps }), [{ type: "paste", text: "x".repeat(128) }], "비밀 칸은 128자까지");
    assert.deepEqual(pasteInputs("y".repeat(1500), { secret: false, caps }), [{ type: "paste", text: "y".repeat(1000) }], "보통 칸은 1000자까지");
    assert.deepEqual(pasteInputs("가".repeat(450), { secret: false, caps: old }).map((input) => [input.type, input.text.length]), [["text", 200], ["text", 200], ["text", 50]], "예전 작업 서버에는 200자씩 text");
    assert.deepEqual(pasteInputs("", { secret: false, caps }), []);
    assert.deepEqual(pasteInputs("a\r\nb", { secret: false, caps }), [{ type: "paste", text: "a\nb" }]);
  });

  await rule("2) move 합치기 — 초당 60번까지(최신만), down/up 은 남은 move 를 먼저 보내 순서를 지킨다", () => {
    const t = fakeClock();
    const sent: Array<{ type: string; x?: number }> = [];
    const mover = moveCoalescer((input) => sent.push(input as { type: string; x?: number }), t.clock);
    mover.push({ type: "down", x: 0 });
    for (let i = 1; i <= 100; i++) mover.push({ type: "move", x: i });
    assert.deepEqual(sent.map((input) => input.type), ["down", "move"], "처음 move 는 곧바로");
    t.advance(17);
    assert.deepEqual(sent.at(-1), { type: "move", x: 100 }, "그 사이 온 99개는 최신 하나로");
    // 1초 동안 1ms 마다 move — 보낸 것은 60(+1)개 이하
    sent.length = 0;
    for (let ms = 0; ms < 1000; ms++) { mover.push({ type: "move", x: ms }); t.advance(1); }
    assert.ok(sent.length <= 61 && sent.length >= 55, `초당 60번 — ${sent.length}`);
    mover.push({ type: "move", x: 5000 });
    mover.push({ type: "up", x: 5001 });
    assert.deepEqual(sent.slice(-2), [{ type: "move", x: 5000 }, { type: "up", x: 5001 }], "up 앞에 남은 move 를 먼저");
    mover.stop();
  });

  await rule("3) 작업 서버 — hello 를 맨 먼저 · tick 정확히 20초마다 · 떨어지면 멈춤", async () => {
    const h = harness();
    const id = await h.start();
    await h.settle(id);
    const a = await h.attach(id);
    assert.equal(a.got[0].event, "hello");
    assert.deepEqual(a.got[0].data, LIVE_HELLO);
    assert.deepEqual(LIVE_HELLO, { v: 3, tick: 20_000, inputs: [...LIVE_INPUTS], frames: ["bin"] }, "v3 = 이진 그림(scripts/agent-live-frames.test.ts)");
    assert.equal(HANDOVER_TIMING.heartbeatMs, 20_000);
    const ticksSeen = () => a.got.filter((message) => message.event === "tick").length;
    await h.advance(19_999);
    assert.equal(ticksSeen(), 0);
    await h.advance(1);
    assert.equal(ticksSeen(), 1, "20초에 tick");
    await h.advance(40_000);
    assert.equal(ticksSeen(), 3);
    a.session.detach();
    await h.advance(100_000);
    assert.equal(ticksSeen(), 3, "떨어진 기기에는 보내지 않는다");
  });

  await rule("3) 입력은 차례대로 — down → move(밀린 것은 최신 하나) → up, 누른 채 끊기면 up 으로 마무리", async () => {
    const h = harness();
    const id = await h.start();
    await h.settle(id);
    const site = h.sites[0];
    const a = await h.attach(id);
    a.session.onMessage({ type: "input", input: { type: "down", x: 0.1, y: 0.1 } });
    for (let i = 1; i <= 50; i++) a.session.onMessage({ type: "input", input: { type: "move", x: 0.1 + i * 0.01, y: 0.1 } });
    a.session.onMessage({ type: "input", input: { type: "up", x: 0.6, y: 0.1 } });
    await ticks(60);
    const human = site.log.filter((item) => item.by === "human");
    assert.equal(human[0].what, "down", "down 이 먼저");
    assert.equal(human.at(-1)?.what, "up", "up 이 마지막");
    const moves = human.filter((item) => item.what === "move");
    assert.ok(moves.length >= 1 && moves.length < 50, `밀린 move 는 합친다 — ${moves.length}`);
    assert.equal(moves.at(-1)?.text, `${Math.round(0.6 * 412)},64`, "마지막 move 는 최신 자리");
    // 누른 채 끊김 → up
    const b = await h.attach(id);
    b.session.onMessage({ type: "input", input: { type: "down", x: 0.2, y: 0.2 } });
    b.session.onMessage({ type: "input", input: { type: "move", x: 0.3, y: 0.3 } });
    await ticks(20);
    const before = site.log.length;
    b.session.detach();
    await ticks(20);
    assert.deepEqual(site.log.slice(before).map((item) => [item.what, item.text]), [["up", `${Math.round(0.3 * 412)},${Math.round(0.3 * 640)}`]], "떨어지면 마지막 자리에서 뗀다");
  });

  await rule("3) 붙여넣기 — 보통 칸은 그대로, 비밀 칸은 128자까지(넘으면 넣지 않음) · 4) 글은 로그 · 상태 · 요약 · 두뇌 어디에도 없다", async () => {
    const h = harness();
    const id = await h.start();
    await h.settle(id);
    const site = h.sites[0];
    const a = await h.attach(id);
    a.session.onMessage({ type: "input", input: { type: "tap", ...(await h.spot(site, "아이디")) } });
    a.session.onMessage({ type: "input", input: { type: "paste", text: PASTE_MARK } });
    await ticks(30);
    assert.ok(site.log.some((item) => item.by === "human" && item.what === "type" && item.label === "아이디" && item.text === PASTE_MARK), "보통 칸에 붙여넣었다");
    a.session.onMessage({ type: "input", input: { type: "tap", ...(await h.spot(site, "비밀번호")) } });
    const long = SECRET_MARK + "z".repeat(129 - SECRET_MARK.length);
    a.session.onMessage({ type: "input", input: { type: "paste", text: long } });
    await ticks(30);
    assert.ok(!site.log.some((item) => item.text === long), "비밀 칸에 129자는 넣지 않는다");
    a.session.onMessage({ type: "input", input: { type: "paste", text: SECRET_MARK } });
    await ticks(30);
    assert.ok(site.log.some((item) => item.label === "비밀번호" && item.text === SECRET_MARK), "비밀 칸 128자 이하는 넣는다");
    a.session.onMessage({ type: "input", input: { type: "tap", ...(await h.spot(site, "로그인")) } });
    a.session.onMessage({ type: "resume" });
    for (let i = 0; i < 200 && (await h.state(id)).status === "needs_human"; i++) await tick();
    await h.settle(id);
    const outside = JSON.stringify({ logs: h.logs, summaries: h.summaries.all(), state: await h.state(id), sent: a.got.filter((message) => message.event !== "frame") });
    for (const mark of [PASTE_MARK, SECRET_MARK]) assert.ok(!outside.includes(mark), `로그 · 상태 · 요약 · 기기로 가는 상태에 없다: ${mark}`);
    assert.ok(!JSON.stringify(h.seen).includes(SECRET_MARK), "두뇌가 받은 것에 비밀 칸 글이 없다");
  });

  await rule("3) 서버 브라우저가 죽으면 — 작업을 멈추고 기기 통로를 4410 browser_gone 으로 끊는다(로그는 한 줄)", async () => {
    const h = harness();
    const id = await h.start();
    await h.settle(id);
    const a = await h.attach(id);
    h.gone();
    await ticks(40);
    const after = await h.state(id);
    assert.equal(after.status, "stopped"); assert.equal(after.ended, BROWSER_GONE_REASON);
    assert.deepEqual(a.closed, [{ code: CLOSE_RUN_ENDED, reason: "browser_gone" }]);
    assert.ok(h.logs.includes(`browser gone run=${id}`));
    h.gone();
    await ticks(10);
    assert.equal(h.logs.filter((line) => line.startsWith("browser gone")).length, 1, "한 번만");
    // 보통으로 끝난 작업은 ended
    const n = harness();
    const id2 = await n.start();
    await n.settle(id2);
    const b = await n.attach(id2);
    await n.core.handle({ method: "POST", path: `/runs/${id2}/stop`, headers: { "x-agent-key": KEY }, body: async () => null });
    await ticks(40);
    assert.deepEqual(b.closed, [{ code: CLOSE_RUN_ENDED, reason: "ended" }]);
  });

  await rule("5) 한 줄 상한 8192 바이트 — 가장 긴 붙여넣기가 들어간다 · 드라이버는 진짜 입력만(페이지에 사건을 쏘지 않는다)", () => {
    const main = read("scripts/agent-runner/remote/main.ts");
    assert.match(main, /export const LIVE_MAX_PAYLOAD = 8192;/); assert.match(main, /maxPayload: LIVE_MAX_PAYLOAD/);
    for (const char of ["가", "\u0001", "\"", "😀"]) {
      const text = char.repeat(Math.floor(LIVE_INPUT_LIMITS.paste / char.length));
      const bytes = Buffer.byteLength(JSON.stringify({ type: "input", input: { type: "paste", text } }));
      assert.ok(bytes <= 8192, `${JSON.stringify(char)} ${bytes}바이트`);
    }
    const driver = read("scripts/agent-runner/local-chrome-driver.ts");
    const human = driver.slice(driver.indexOf("  async human(input: HumanInput)"), driver.indexOf("  async focusedSecret()"));
    assert.ok(human.length > 100 && !/evaluate|dispatchEvent|\$eval/.test(human), "넘겨받기 입력은 CDP 입력(마우스 · 키보드 · insertText)만");
    assert.match(human, /case "paste": await page\.keyboard\.sendCharacter\(input\.text\)/, "붙여넣기 = Input.insertText 한 번");
    assert.match(human, /page\.mouse\.down\(\{ button: "left" \}\)/); assert.match(human, /page\.mouse\.up\(\{ button: "left" \}\)/);
    assert.match(driver, /browser\.on\("disconnected"/, "브라우저가 죽으면 알린다");
    assert.doesNotMatch(driver, /console\./);
  });

  await rule("6) 카드 — 휠은 가리킨 자리 · 마우스는 누름/옮김/뗌 · 붙여넣기는 입력칸에 남지 않음 · [붙여넣기]는 실측 자리(전체 화면)", () => {
    const card = read("components/agent-run-card.tsx");
    assert.doesNotMatch(card, /x: 0\.5, y: 0\.5/, "휠을 화면 가운데로 보내지 않는다");
    assert.match(card, /const onWheelAt = .*const \{ x, y \} = where\(event\)/);
    assert.match(card, /event\.pointerType === "mouse" && supports\(caps\.current, "down"\)/, "마우스는 작업 서버가 받을 때만 누름/옮김/뗌");
    assert.match(card, /const onProxyPaste = [^;]*event\.preventDefault\(\); paste\(/, "붙여넣기는 입력칸에 넣지 않고 곧바로 보낸다");
    assert.match(card, /pasteInputs\(text, \{ secret: proxy\.current\?\.type === "password"/, "비밀 칸이면 128자");
    assert.match(read("components/agent-handover-screen.tsx"), /onClick=\{\(\) => props\.paste\(\)\}[^>]*data-handover="paste"/, "[붙여넣기]는 넘겨받기 전체 화면 아래 왼쪽(화면 실측 2-9 자리)");
    assert.match(card, /paste=\{\(\) => void pasteFromClipboard\(\)\}/);
    assert.doesNotMatch(card, /localStorage|sessionStorage|console\./);
  });

  await rule("6) <video> 여백 — pointInMedia(object-fit: contain · 확대 · 옮김)", () => {
    const box = { left: 10, top: 20, width: 400, height: 400 };
    // 412×640 화면을 400×400 상자에 contain → 높이 맞춤, 폭 257.5, 옆 여백 71.25
    const media = { width: 412, height: 640 };
    const mid = pointInMedia({ x: 210, y: 220 }, box, media);
    assert.ok(Math.abs(mid.x - 0.5) < 1e-9 && Math.abs(mid.y - 0.5) < 1e-9 && mid.inside, "가운데");
    const leftEdge = pointInMedia({ x: 10 + 71.25, y: 20 }, box, media);
    assert.ok(Math.abs(leftEdge.x) < 1e-9 && leftEdge.y === 0 && leftEdge.inside, "그림의 왼쪽 위");
    const margin = pointInMedia({ x: 20, y: 220 }, box, media);
    assert.equal(margin.inside, false, "옆 여백은 그림 밖"); assert.equal(margin.x, 0, "가장자리로 붙인다");
    const fill = pointInMedia({ x: 110, y: 120 }, box, media, "fill");
    assert.deepEqual(fill, { x: 0.25, y: 0.25, inside: true });
    // 2배 확대 + 옮김: 그림 왼쪽 위 기준으로 키우고 pan 만큼 옮긴다
    const zoomed = pointInMedia({ x: 10 + 71.25, y: 20 }, box, media, "contain", { x: 257.5, y: 400 }, 2);
    assert.ok(Math.abs(zoomed.x - 0.5) < 1e-9 && Math.abs(zoomed.y - 0.5) < 1e-9, "2배 · 반만큼 옮기면 왼쪽 위 = 가운데");
    assert.deepEqual(pointInMedia({ x: 0, y: 0 }, { left: 0, top: 0, width: 0, height: 10 }, media), { x: 0, y: 0, inside: false });
  });

  if (failures.length) { console.error(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("agent-live-input: 입력 표 · 키 조합 · 붙여넣기 상한 · 초당 60 · 차례 · hello · tick 20초 · browser_gone · 기록 0 · 8192 · 카드 · 여백 통과");
}

main().catch((error) => { console.error(error); process.exit(1); });
