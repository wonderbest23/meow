import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { CLAUDE_BRAIN_MODEL, createClaudeBrain, FINISH_WORDS_RULE, type ClaudeCall, type ClaudeTrace } from "../lib/agent/run/claude-brain";
import { blockWhy, CallLog } from "../lib/agent/run/call-log";
import { CostMeter, memoryLedger } from "../lib/agent/run/cost-meter";
import { FAIL_KIND_NAMES } from "../lib/agent/run/fail-kinds";
import { cleanFinishWords } from "../lib/agent/run/finish-words";
import { imageInfo } from "../lib/agent/run/image-size";
import { brainUrl, checkUrl } from "../lib/agent/run/net-guard";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, Brain, BrainInput, HistoryItem, Observation, ScreenElement } from "../lib/agent/run/types";
import { createDeviceBridge, shotTarget, type DeviceBrowserPlugin, type DeviceOutgoing } from "../lib/agent/device/bridge";
import { DeviceBrowserDriver } from "../lib/agent/device/driver";
import { SHOT_MAX_WIDTH } from "../lib/agent/device/protocol";
import { FakeWeb, type FakePage } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * 2026-12-07 운영 실행(기기 안 브라우저 · 최대한 알아서 · 책 한 권 담기, #776 배포 뒤)에서 본 것을 일반 규칙으로 — 실제 AI 0.
 *   1) 기기 그림은 화면 너비(CSS px)로 두뇌에 간다. iOS 앱 부품은 화면 배율(3배)로 찍는다(WKWebView takeSnapshot: 그림 너비 = snapshotWidth × 화면 배율).
 *      3배 그림은 두뇌 요청에서 API 가 다시 줄여 두뇌가 보는 좌표와 요소 목록 좌표가 어긋나고, 1.5MB 상한에 걸리면 앱 부품이 빈 그림을 보낸다.
 *      웹 다리(lib/agent/device/bridge.ts — 앱이 운영 사이트를 불러 쓰므로 새 앱 없이 바뀐다)가 화면 너비로 줄여 보낸다
 *   2) 호출 기록(calls.json) 한 줄마다 그 호출에 간 화면 그림의 유무 · 종류 · 크기 · 바이트(값은 싣지 않음). 그림이 안 갔으면 까닭(가림 · 빈 그림 · 못 읽음)
 *   3) 막힌 걸음은 기록에 까닭 이름이 남는다(값 · 주소 없이) — 운영 기록에서 open_url 이 무엇에 막혔는지 알 수 없었다
 *   4) 두뇌가 손님에게 보내는 말은 모두(끝말 · 실패 · 넘겨받기 · 고르기 질문) 같은 끝말 그물을 지난다 — 넘겨받기 글에 '화면이 보이지 않아'가 나갔다
 *   5) 두뇌가 준 주소는 지금 화면 주소를 기준으로 읽는다(상대 주소 · 스킴 없는 주소 · 공개 http → https). 장바구니 보기는 열리고 결제 단추는 그대로 손님 몫
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

/* ── 그림(머리만) ── */
function jpeg(width: number, height: number, pad = 0): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return Uint8Array.from([0xff, 0xd8, ...app0, ...sof0, ...new Array<number>(pad).fill(0), 0xff, 0xd9]);
}
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const dims = (base64: string) => { const info = imageInfo(Uint8Array.from(Buffer.from(base64, "base64"))); return info ? [info.width, info.height] : null; };

/* ── 가짜 앱 부품 · 가짜 Claude ── */
function fakePlugin(shot: () => string): DeviceBrowserPlugin {
  return {
    async open() { return { width: 390, height: 700 }; }, async navigate() { return { ok: true }; },
    async run(options) { return { result: options.op === "read" ? JSON.stringify({ url: "https://books.example/item", title: "", text: "책", elements: [{ label: "장바구니 담기", kind: "button", rect: { x: 80, y: 0, w: 40, h: 40 } }], focused: null }) : options.op === "where" ? JSON.stringify({ url: "https://books.example/item", title: "" }) : "{\"ok\":true}" }; },
    async turn() {}, async pause() {}, async shot() { return { jpeg: shot() }; }, async show() {}, async hide() {}, async close() {},
    addListener() { return { remove() {} }; },
  };
}
let serial = 0;
const usage = { input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } as unknown as Anthropic.Usage;
const use = (name: string, input: Record<string, unknown>, computer = false): Anthropic.ToolUseBlock => ({ type: "tool_use", id: `toolu_${++serial}`, name, input, ...(computer ? { toolset_name: "computer" } : {}) } as unknown as Anthropic.ToolUseBlock);
const reply = (blocks: Anthropic.ContentBlock[]): Anthropic.Message => ({ id: "msg", type: "message", role: "assistant", model: CLAUDE_BRAIN_MODEL, content: blocks, stop_reason: "tool_use", stop_sequence: null, usage } as unknown as Anthropic.Message);
function fakeClaude(replies: Anthropic.Message[]) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const call: ClaudeCall = async (params) => { requests.push(JSON.parse(JSON.stringify(params)) as Anthropic.MessageCreateParamsNonStreaming); return replies[Math.min(requests.length - 1, replies.length - 1)]; };
  return { call, requests };
}
const meterOf = () => { const meter = new CostMeter({ store: memoryLedger(), model: CLAUDE_BRAIN_MODEL, limits: {} }); meter.begin("run-1", "시험"); return meter; };
const ITEM = "https://books.example/item";
const CART_BUTTON: ScreenElement = { label: "장바구니 담기", kind: "button", rect: { x: 80, y: 0, w: 40, h: 40 } };
const obs = (screenshot?: Uint8Array, url = ITEM): Observation => ({ url, title: "", text: "책", elements: [CART_BUTTON], focused: null, ...(screenshot ? { screenshot } : {}) });
const inputOf = (history: HistoryItem[], observation: Observation): BrainInput => ({ goal: "책 한 권 장바구니에 담아 줘", vault: FULL_VAULT, sealed: [], observation, history });

async function runSteps(pages: Record<string, FakePage>, plan: AgentAction[], autonomy = "max_auto") {
  const web = new FakeWeb(pages);
  const steps = [...plan];
  const brain: Brain = { wantsScreenshot: false, async next() { return steps.shift() ?? { kind: "done", summary: "끝났어요" }; } };
  const run = new AgentRun({ id: "run-d", task: { goal: "책 한 권 장바구니에 담아 줘", start: ITEM }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {}, autonomy, resolveHost: async () => ["93.184.216.34"] });
  await web.goto(ITEM);
  await run.start();
  for (let i = 0; i < 50 && run.state.status === "running"; i++) await new Promise((ok) => setTimeout(ok, 2));
  return { run, web };
}

async function main() {
  /* ── 1) 기기 그림은 화면 너비로 ─────────────────────────── */
  await rule("1-1) 그림 너비 규칙 — 화면 너비(CSS px, 최대 SHOT_MAX_WIDTH)보다 넓은 그림만 그 너비로 줄인다(비율 그대로) · 이미 맞으면 그대로", () => {
    assert.deepEqual(shotTarget({ width: 1170, height: 2100 }, 390), { width: 390, height: 700 }, "iOS 3배");
    assert.deepEqual(shotTarget({ width: 1290, height: 1800 }, 430), { width: 430, height: 600 });
    assert.equal(shotTarget({ width: 412, height: 700 }, 412), null, "Android(이미 CSS px)");
    assert.equal(shotTarget({ width: 375, height: 600 }, 390), null, "작으면 그대로");
    assert.deepEqual(shotTarget({ width: 1440, height: 1800 }, 0), { width: SHOT_MAX_WIDTH, height: 600 }, "화면 너비를 모르면 상한까지");
    assert.deepEqual(shotTarget({ width: 1600, height: 1000 }, 800), { width: SHOT_MAX_WIDTH, height: 300 }, "넓은 화면도 상한까지");
  });

  await rule("1-2) 웹 다리 — 앱 부품이 3배로 찍어 보내면 놓인 자리 너비로 줄여 보낸다 · 맞는 그림은 줄이지 않는다 · 줄이기에 실패하면 원래 그림(빈 그림이 되지 않게)", async () => {
    let native = b64(jpeg(1170, 2100));
    const asked: Array<{ width: number; height: number }> = [];
    let shrinkFails = false;
    const shrink = async (data: string, to: { width: number; height: number }) => { asked.push(to); if (shrinkFails) throw new Error("decode"); void data; return b64(jpeg(to.width, to.height)); };
    const sent: DeviceOutgoing[] = [];
    // 놓인 적 없으면 이 화면 너비(앱 부품은 그때 화면 전체에 놓는다) · 놓이면 그 자리 너비
    (globalThis as { window?: unknown }).window = { innerWidth: 390 };
    const bridge = createDeviceBridge(fakePlugin(() => native), (message) => sent.push(message), { shrink });
    const shotOnce = async (seq: number) => { bridge.handle({ seq, op: "shot" }); for (let i = 0; i < 20 && !sent.some((m) => "seq" in m && m.seq === seq); i++) await new Promise((ok) => setTimeout(ok, 1)); const got = sent.find((m) => "seq" in m && m.seq === seq) as { result?: { jpeg?: string } }; return got.result?.jpeg ?? ""; };
    assert.deepEqual(dims(await shotOnce(1)), [390, 700], "3배 그림 → 화면 너비");
    bridge.show({ x: 0, y: 60, width: 360, height: 600 });
    assert.deepEqual(dims(await shotOnce(2)), [360, 646], "놓인 자리 너비가 기준");
    native = b64(jpeg(360, 600)); asked.length = 0;
    assert.deepEqual(dims(await shotOnce(3)), [360, 600]); assert.equal(asked.length, 0, "맞는 그림은 다시 만들지 않는다");
    native = b64(jpeg(1080, 1800)); shrinkFails = true;
    assert.deepEqual(dims(await shotOnce(4)), [1080, 1800], "실패하면 원래 그림");
    native = "";
    assert.equal(await shotOnce(5), "", "빈 그림은 빈 그림");
    bridge.dispose();
    delete (globalThis as { window?: unknown }).window;
  });

  await rule("1-3) 다리 → 드라이버 → 두뇌 — 3배로 찍힌 기기 그림도 두뇌에 그림 블록으로 가고, 요소 목록 좌표 = 그림 좌표 = 화면 좌표", async () => {
    const shrink = async (_data: string, to: { width: number; height: number }) => b64(jpeg(to.width, to.height));
    const bridge = createDeviceBridge(fakePlugin(() => b64(jpeg(1170, 2100))), (message) => driver.receive({ ...message, type: "device" }), { shrink, viewportWidth: () => 390 });
    const driver = new DeviceBrowserDriver({ size: { width: 390, height: 700 }, schedule: () => () => {} });
    driver.link((command) => bridge.handle(command));
    const shot = await driver.screenshot();
    assert.deepEqual(imageInfo(shot), { width: 390, height: 700, mediaType: "image/jpeg" });
    const fake = fakeClaude([reply([use("left_click", { coordinate: [100, 20] }, true)])]);
    const brain = createClaudeBrain({ call: fake.call, meter: meterOf(), allow: ["books.example"], screen: driver.size });
    const action = await brain.next(inputOf([], obs(shot)));
    const sentText = JSON.stringify(fake.requests[0].messages.at(-1));
    assert.ok(sentText.includes("\"media_type\":\"image/jpeg\""), "그림이 두뇌에 갔다");
    assert.ok(sentText.includes("장바구니 담기 | button | 100,20"), `요소 좌표가 그림 좌표와 같다: ${sentText.match(/장바구니 담기[^\\]*/)?.[0]}`);
    assert.deepEqual(action, { kind: "click", x: 100, y: 20 });
    await driver.close(); bridge.dispose();
  });

  /* ── 2) 호출 기록에 그림 유무 ───────────────────────────── */
  await rule("2-1) 호출 기록 한 줄마다 그 호출에 간 화면 그림 — 종류 · 크기 · 바이트, 없으면 까닭(가림 · 빈 그림 · 못 읽음). 그림 값 · 주소 · 화면 글은 싣지 않는다", async () => {
    const shots: Array<Uint8Array | undefined> = [jpeg(390, 700, 2000), new Uint8Array(0), undefined, new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25])];
    const fake = fakeClaude([reply([use("scroll", { scroll_direction: "down", scroll_amount: 3 }, true)])]);
    const log = new CallLog();
    const traces: ClaudeTrace[] = [];
    const brain = createClaudeBrain({ call: fake.call, meter: meterOf(), allow: ["books.example"], onTrace: (item) => { traces.push(item); log.add(item); } });
    const history: HistoryItem[] = [];
    for (const shot of shots) {
      const action = await brain.next(inputOf(history, obs(shot)));
      history.push({ by: "agent", action, outcome: "ok" });
    }
    const lines = log.lines();
    assert.equal(lines.length, 4);
    assert.deepEqual(lines.map((line) => line.shot), [
      { kind: "jpeg", w: 390, h: 700, bytes: jpeg(390, 700, 2000).length },
      { kind: "none", why: "empty" },
      { kind: "none", why: "withheld" },
      { kind: "none", why: "unreadable" },
    ]);
    const text = JSON.stringify(lines);
    assert.ok(!/books\.example|책|base64|\/9j/.test(text), `기록에 값이 샜다: ${text}`);
  });

  /* ── 3) 막힌 걸음의 까닭 이름 ─────────────────────────────── */
  await rule("3-1) 막힌 걸음은 기록에 까닭 이름이 남는다 — 주소 규칙의 모든 거절 · 실패 종류는 이름이 있고(other 아님), 이름은 짧은 영문뿐", async () => {
    for (const url of ["not a url", "https://user:pw@books.example/", "http://books.example/cart", "https://books.example:8443/", "https://printer.local/", "https://oneulstart.com/x"]) {
      const verdict = checkUrl(url);
      assert.equal(verdict.ok, false, url);
      if (!verdict.ok) assert.notEqual(blockWhy(verdict.why), "other", `${url}: ${verdict.why}`);
    }
    for (const kind of FAIL_KIND_NAMES) assert.equal(blockWhy("", kind), kind);
    assert.equal(blockWhy("뭔가 새 까닭"), "other");
    const fake = fakeClaude([reply([use("open_url", { url: "https://printer.local/cart" })]), reply([use("finish", { summary: "끝", receipt_label: "", receipt_value: "" })])]);
    const log = new CallLog();
    const brain = createClaudeBrain({ call: fake.call, meter: meterOf(), allow: ["books.example"], onTrace: (item) => log.add(item) });
    const go = await brain.next(inputOf([], obs()));
    await brain.next(inputOf([{ by: "agent", action: go, outcome: "blocked", reason: "내부 주소는 열지 않아요" }], obs()));
    assert.deepEqual({ result: log.lines()[0].result, why: log.lines()[0].why }, { result: "blocked", why: "internal" });
  });

  /* ── 4) 손님에게 가는 두뇌의 말은 모두 같은 그물 ──────────────── */
  const ASKED = "'(더스토리 초판본 시리즈 102)' 장바구니 버튼을 눌렀지만 화면이 보이지 않아 담긴 것을 확인하지 못했어요. 장바구니에 담겼는지 화면에서 확인해 주세요.";
  await rule("4-1) 끝말 그물 — '화면이 보이지 않아(서)' 까닭 마디도 빠지고 나머지 사실 · 부탁은 남는다", () => {
    const out = cleanFinishWords(ASKED, "끝");
    assert.ok(!/보이지 않/.test(out), out);
    assert.ok(out.includes("장바구니 버튼을 눌렀지만 담긴 것을 확인하지 못했어요.") && out.includes("장바구니에 담겼는지 화면에서 확인해 주세요."), out);
    assert.equal(cleanFinishWords("화면이 안 보여서 결과를 확인하지 못했어요.", "끝"), "결과를 확인하지 못했어요.");
    assert.equal(cleanFinishWords("상품 화면이 바뀌었어요.", "끝"), "상품 화면이 바뀌었어요.");
  });

  await rule("4-2) 넘겨받기 글 · 고르기 질문도 그물을 지난다 — 손님 카드에 도구 이야기가 나가지 않는다(다 빠지면 그 까닭의 기본 글) · 지시문도 네 곳을 말한다", async () => {
    const page = { [ITEM]: { text: "책", elements: [{ label: "장바구니 담기", kind: "button" as const }] } };
    const asked = await runSteps(page, [{ kind: "ask_human", reason: "confirm", message: ASKED }]);
    const message = asked.run.state.request?.message ?? "";
    assert.ok(message && !/보이지 않/.test(message), `넘겨받기 글: ${message}`);
    const bare = await runSteps(page, [{ kind: "ask_human", reason: "confirm", message: "저는 화면을 직접 볼 수 없어요." }]);
    assert.ok((bare.run.state.request?.message ?? "").length > 0 && !/볼 수 없/.test(bare.run.state.request?.message ?? ""), `다 빠졌을 때: ${bare.run.state.request?.message}`);
    const chose = await runSteps(page, [{ kind: "ask_choice", question: "화면을 볼 수 없어서 여쭤요. 어느 판으로 담을까요?", options: ["초판본", "개정판"] }]);
    const question = chose.run.state.request?.message ?? "";
    assert.ok(!/볼 수 없/.test(question) && question.endsWith("어느 판으로 담을까요?"), `고르기 질문: ${question}`);
    assert.match(FINISH_WORDS_RULE, /ask_human\.message/);
    assert.match(FINISH_WORDS_RULE, /ask_choice\.question/);
  });

  /* ── 5) 두뇌가 준 주소 · 장바구니 보기 ───────────────────────── */
  await rule("5-1) 두뇌가 준 주소는 화면 주소 기준으로 — 상대 주소 · 스킴 없는 주소 · //주소 · 공개 http 는 https 전체 주소로. 내 컴퓨터 시험 주소 · 그 밖은 그대로", () => {
    assert.equal(brainUrl("/cart?x=1", ITEM), "https://books.example/cart?x=1");
    assert.equal(brainUrl("books.example/cart", ITEM), "https://books.example/cart");
    assert.equal(brainUrl("www.books.example", ITEM), "https://www.books.example/");
    assert.equal(brainUrl("//order.books.example/cart", ITEM), "https://order.books.example/cart");
    assert.equal(brainUrl("http://books.example/cart", ITEM), "https://books.example/cart");
    assert.equal(brainUrl("https://books.example/cart", ITEM), "https://books.example/cart");
    assert.equal(brainUrl("http://127.0.0.1:60312/cart", "http://127.0.0.1:60312/item"), "http://127.0.0.1:60312/cart");
    assert.equal(brainUrl("about:blank", ITEM), "about:blank");
    assert.equal(brainUrl("javascript:alert(1)", ITEM), "javascript:alert(1)", "모르는 것은 그대로 두고 주소 규칙이 막는다");
    assert.equal(checkUrl(brainUrl("http://user:pw@books.example/", ITEM)).ok, false, "아이디 든 주소는 여전히 막힌다");
  });

  await rule("5-2) 장바구니 보기는 열리고(최대한 알아서 · 보통 단계) 결제 단추는 그대로 손님 몫 — 두뇌의 open_url 이 상대 · http 주소여도 막히지 않는다", async () => {
    const CART = "https://books.example/cart";
    const pages: Record<string, FakePage> = { [ITEM]: { text: "책", elements: [{ label: "장바구니 담기", kind: "button" }] }, [CART]: { text: "장바구니 1개", elements: [{ label: "결제하기", kind: "button" }] } };
    for (const autonomy of ["max_auto", "ask_irreversible"]) {
      for (const raw of ["/cart", "http://books.example/cart", CART]) {
        const fake = fakeClaude([reply([use("open_url", { url: raw })])]);
        const brain = createClaudeBrain({ call: fake.call, meter: meterOf(), allow: ["books.example"] });
        const go = await brain.next(inputOf([], obs()));
        const plan: AgentAction[] = [go, { kind: "click", x: 30, y: 30 }];
        const { run, web } = await runSteps(pages, plan, autonomy);
        assert.ok(web.log.some((item) => item.what === "goto" && item.text === CART), `${autonomy} ${raw}: 장바구니가 열리지 않았다 ${JSON.stringify(go)}`);
        assert.ok(!web.log.some((item) => item.what === "click" && item.label === "결제하기"), `${autonomy} ${raw}: 결제 단추를 엔진이 눌렀다`);
        assert.notEqual(run.state.status, "done", `${autonomy} ${raw}: 결제 단추 앞에서 손님에게 넘어가야`);
      }
    }
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("device-screen-brain: 기기 그림 화면 너비 · 호출 기록 그림 유무 · 막힌 까닭 · 손님 말 그물 · 두뇌 주소 규칙 통과");
}

void main();
