import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type Anthropic from "@anthropic-ai/sdk";
import { buildSystemPrompt, CLAUDE_BRAIN_MODEL, createClaudeBrain, NO_SHOT_LINE, type ClaudeCall } from "../lib/agent/run/claude-brain";
import { CallLog } from "../lib/agent/run/call-log";
import { CostMeter, memoryLedger } from "../lib/agent/run/cost-meter";
import { cleanFinishWords } from "../lib/agent/run/finish-words";
import { AgentRun } from "../lib/agent/run/runner";
import type { Brain, BrainInput, Observation, ScreenElement } from "../lib/agent/run/types";
import { blankPixels, createDeviceBridge, type DeviceBrowserPlugin, type DeviceOutgoing } from "../lib/agent/device/bridge";
import { DeviceBrowserDriver } from "../lib/agent/device/driver";
import { SHOT_BLANK } from "../lib/agent/device/protocol";
import { FakeWeb } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * 2026-12-07 운영 실행(기기 안 브라우저 · iOS 앱 · 책 한 권 담기, #778 배포 뒤)에서 본 것을 일반 규칙으로 — 실제 AI 0.
 *   호출 기록(calls.json) 여섯 줄이 모두 jpeg 375×475 · 3,765바이트 — 바이트 수까지 같은 '한 색 그림'이 매번 두뇌에 갔다.
 *   두뇌는 "화면이 제대로 보이지 않아 …확인하지 못했어요"라며 손님에게 넘겼다(끝말 그물은 '제대로'가 낀 꼴을 놓쳤다).
 *   원인: AI 차례에는 기기 화면 카드가 닫혀 앱 안 브라우저가 숨어 있다(isHidden) — iOS 의 WKWebView takeSnapshot 은 화면에 그려지지 않는 웹뷰를 빈 그림으로 찍는다.
 *   1) 빈 그림(사실상 한 색)은 두뇌에 보내지 않는다 — 웹 다리(bridge.ts)가 그림 점을 훑어 판별하고 { jpeg: "", why: "blank" } 로 답한다(새 앱 빌드 없이).
 *      기준은 보수적으로: 점 사이 색 차이가 거의 0 일 때만. 글자 한 줄 · 얇은 선 하나라도 있으면 그림 그대로. 판별에 실패하면 그림 그대로
 *   2) 호출 기록에는 그 까닭이 blank 로 남고, 두뇌에는 '그림 없음 — 요소 목록이 지금 화면이니 그것으로 일하라 · 손님에게 화면이 안 보인다고 말하지 말라'가 간다
 *   3) 끝말 그물: '화면이(을) … 보이지 않아 / 안 보여 / 못 봐' 사이에 꾸미는 말이 끼어도 까닭 마디가 빠진다(변형 표)
 *   4) 앱 부품(다음 앱 빌드): iOS shot 은 숨은 웹뷰를 찍는 동안만 맨 아래에 드러내고, 1배(CSS px) 그림을 만든다(코드 모양 검사 — 기기 실측은 빌드 뒤)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

/* ── 그림 점(RGBA) 만들기 ── */
function pixels(width: number, height: number, paint: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const [r, g, b] = paint(x, y); const at = (y * width + x) * 4; data[at] = r; data[at + 1] = g; data[at + 2] = b; data[at + 3] = 255; }
  return data;
}
/** JPEG 이 한 색 그림에 남기는 작은 흔들림(±2) */
const jitter = (x: number, y: number) => ((x * 7 + y * 13) % 5) - 2;
function jpegHead(width: number, height: number): Uint8Array {
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return Uint8Array.from([0xff, 0xd8, ...app0, ...sof0, 0xff, 0xd9]);
}
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");

function fakePlugin(shot: () => string): DeviceBrowserPlugin {
  return {
    async open() { return { width: 375, height: 475 }; }, async navigate() { return { ok: true }; },
    async run() { return { result: "{\"ok\":true}" }; },
    async turn() {}, async pause() {}, async shot() { return { jpeg: shot() }; }, async show() {}, async hide() {}, async close() {},
    addListener() { return { remove() {} }; },
  };
}
async function shotOf(bridge: ReturnType<typeof createDeviceBridge>, sent: DeviceOutgoing[], seq: number) {
  bridge.handle({ seq, op: "shot" });
  for (let i = 0; i < 30 && !sent.some((m) => "seq" in m && m.seq === seq); i++) await new Promise((ok) => setTimeout(ok, 1));
  return (sent.find((m) => "seq" in m && m.seq === seq) as { result?: { jpeg?: string; why?: string } }).result ?? {};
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
const CART: ScreenElement = { label: "장바구니 담기", kind: "button", rect: { x: 80, y: 0, w: 40, h: 40 } };
const inputOf = (observation: Observation): BrainInput => ({ goal: "책 한 권 장바구니에 담아 줘", vault: FULL_VAULT, sealed: [], observation, history: [] });

async function main() {
  /* ── 1) 빈 그림 판별 ─────────────────────────────── */
  await rule("1-1) 빈 그림 규칙 — 한 색(흰 · 검정 · 회색, JPEG 흔들림 ±2 포함)은 빈 그림. 글자 한 줄 · 1px 선 · 옅은 띠 · 그러데이션이 있으면 빈 그림이 아니다. 점이 없으면 판단하지 않는다", () => {
    const W = 375, H = 475;
    const midX = Math.floor(W / 2), midY = Math.floor(H / 2);
    assert.equal(blankPixels(pixels(W, H, () => [255, 255, 255])), true, "흰 한 색");
    assert.equal(blankPixels(pixels(W, H, () => [0, 0, 0])), true, "검정 한 색");
    assert.equal(blankPixels(pixels(W, H, (x, y) => [128 + jitter(x, y), 128 + jitter(x, y), 128 + jitter(x, y)])), true, "회색 + JPEG 흔들림");
    assert.equal(blankPixels(pixels(W, H, (x, y) => (y >= 100 && y < 112 && x >= 20 && x < 120 && (x + y) % 3 === 0 ? [30, 30, 30] : [255, 255, 255]))), false, "흰 바탕에 글자 한 줄");
    assert.equal(blankPixels(pixels(W, H, (_x, y) => (y === midY ? [200, 200, 200] : [255, 255, 255]))), false, "흰 바탕에 1px 구분선");
    assert.equal(blankPixels(pixels(W, H, (x) => (x < 4 ? [235, 235, 235] : [255, 255, 255]))), false, "옅은 띠(왼쪽 가장자리 몇 줄)");
    assert.equal(blankPixels(pixels(W, H, (_x, y) => [255, 255, Math.round(255 - y / 20)])), false, "옅은 그러데이션");
    assert.equal(blankPixels(pixels(W, H, (x, y) => (x === midX && y === midY ? [0, 0, 0] : [255, 255, 255]))), false, "가운데 점 하나도 그림 그대로");
    assert.equal(blankPixels(new Uint8ClampedArray(0)), false, "점이 없으면 빈 그림이라 하지 않는다");
  });

  await rule("1-2) 웹 다리 — 빈 그림이면 { jpeg: '', why: 'blank' } · 아니면 그림 그대로 · 판별이 실패하면 그림 그대로 · 줄인 그림을 판별한다", async () => {
    const native = b64(jpegHead(1125, 1425));
    let verdict: boolean | Error = true;
    const checked: string[] = [];
    const blank = async (jpeg: string) => { checked.push(jpeg); if (verdict instanceof Error) throw verdict; return verdict; };
    const small = b64(jpegHead(375, 475));
    const sent: DeviceOutgoing[] = [];
    const bridge = createDeviceBridge(fakePlugin(() => native), (message) => sent.push(message), { shrink: async () => small, blank, viewportWidth: () => 375 });
    assert.deepEqual(await shotOf(bridge, sent, 1), { jpeg: "", why: SHOT_BLANK }, "빈 그림은 보내지 않는다");
    assert.equal(checked[0], small, "줄인 그림으로 판별");
    verdict = false;
    assert.deepEqual(await shotOf(bridge, sent, 2), { jpeg: small }, "보통 그림은 그대로");
    verdict = new Error("decode");
    assert.deepEqual(await shotOf(bridge, sent, 3), { jpeg: small }, "판별 실패면 그림 그대로");
    bridge.dispose();
  });

  /* ── 2) 다리 → 드라이버 → 엔진 → 두뇌 · 호출 기록 ─────────────── */
  await rule("2-1) 빈 그림 → 드라이버는 빈 바이트 + 까닭 blank → 두뇌에 그림 블록 없음 · '요소 목록으로 일하라' · 호출 기록 shot { none, blank }", async () => {
    const bridge = createDeviceBridge(fakePlugin(() => b64(jpegHead(375, 475))), (message) => driver.receive({ ...message, type: "device" }), { shrink: null, blank: async () => true, viewportWidth: () => 375 });
    const driver = new DeviceBrowserDriver({ size: { width: 375, height: 475 }, schedule: () => () => {} });
    driver.link((command) => bridge.handle(command));
    const shot = await driver.screenshot();
    assert.equal(shot.length, 0);
    assert.equal(driver.lastShotWhy, SHOT_BLANK);
    const fake = fakeClaude([reply([use("left_click", { coordinate: [100, 20] }, true)])]);
    const log = new CallLog();
    const brain = createClaudeBrain({ call: fake.call, meter: meterOf(), allow: ["books.example"], screen: driver.size, onTrace: (item) => log.add(item) });
    const action = await brain.next(inputOf({ url: ITEM, title: "", text: "책", elements: [CART], focused: null, screenshot: shot, screenshotWhy: SHOT_BLANK }));
    const sentText = JSON.stringify(fake.requests[0].messages.at(-1));
    assert.ok(!sentText.includes("\"type\":\"image\""), "빈 그림이 두뇌에 갔다");
    assert.ok(sentText.includes(JSON.stringify(NO_SHOT_LINE).slice(1, -1)), "그림 없음 안내가 없다");
    assert.deepEqual(action, { kind: "click", x: 100, y: 20 }, "그림 없이도 요소 좌표로 누른다");
    assert.deepEqual(log.lines()[0].shot, { kind: "none", why: "blank" });
    // 다음 그림이 보통이면 까닭이 지워진다
    const fresh = createDeviceBridge(fakePlugin(() => b64(jpegHead(375, 475))), (message) => driver.receive({ ...message, type: "device" }), { shrink: null, blank: async () => false, viewportWidth: () => 375 });
    driver.link((command) => fresh.handle(command));
    assert.equal((await driver.screenshot()).length > 0, true);
    assert.equal(driver.lastShotWhy, null);
    await driver.close(); bridge.dispose(); fresh.dispose();
  });

  await rule("2-2) 엔진 — 드라이버가 빈 그림이라 하면 두뇌가 보는 화면에 까닭이 실린다(그림 없음)", async () => {
    const web = new FakeWeb({ [ITEM]: { text: "책", elements: [{ label: "장바구니 담기", kind: "button" }] } });
    let shots = 0;
    Object.assign(web, { lastShotWhy: SHOT_BLANK, screenshot: async () => { shots++; return new Uint8Array(0); } });
    const seen: Observation[] = [];
    const brain: Brain = { wantsScreenshot: true, async next(input) { seen.push(input.observation); return { kind: "done", summary: "끝났어요" }; } };
    const run = new AgentRun({ id: "run-b", task: { goal: "책 한 권 장바구니에 담아 줘", start: ITEM }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {}, resolveHost: async () => ["93.184.216.34"] });
    await web.goto(ITEM);
    await run.start();
    for (let i = 0; i < 50 && run.state.status === "running"; i++) await new Promise((ok) => setTimeout(ok, 2));
    assert.ok(shots > 0 && seen.length > 0);
    assert.equal(seen[0].screenshotWhy, SHOT_BLANK);
  });

  await rule("2-3) 지시문 — 그림 없는 차례에도 요소 목록으로 일하고, 그림이 없다는 까닭으로 손님에게 넘기거나 말하지 않는다(시스템 지시 · 차례 안내 둘 다)", () => {
    assert.match(NO_SHOT_LINE, /element list/);
    assert.match(NO_SHOT_LINE, /customer/);
    const prompt = buildSystemPrompt({ goal: "책 한 권 장바구니에 담아 줘", vault: {} });
    assert.match(prompt, /without a screenshot/);
  });

  /* ── 3) 끝말 그물 — 화면이 … 안 보여 꼴 전반 ─────────────────── */
  const SEEN_VARIANTS: ReadonlyArray<readonly [string, string]> = [
    ["장바구니 버튼을 눌렀지만 화면이 제대로 보이지 않아 장바구니에 담겼는지 확인하지 못했어요.", "장바구니 버튼을 눌렀지만 장바구니에 담겼는지 확인하지 못했어요."],
    ["화면이 잘 보이지 않아서 결과를 확인하지 못했어요.", "결과를 확인하지 못했어요."],
    ["화면이 아직 제대로 안 보여서 담긴 것을 확인하지 못했어요.", "담긴 것을 확인하지 못했어요."],
    ["화면이 지금 보이지 않기 때문에 결과는 확인하지 못했어요.", "결과는 확인하지 못했어요."],
    ["화면을 제대로 보지 못해서 담겼는지 모르겠어요.", "담겼는지 모르겠어요."],
    ["화면을 잘 못 봐서 결과를 확인하지 못했어요.", "결과를 확인하지 못했어요."],
    ["화면이 전혀 보이지 않으므로 결과는 확인하지 못했어요.", "결과는 확인하지 못했어요."],
    ["화면이 제대로 표시되지 않아 담겼는지 확인하지 못했어요.", "담겼는지 확인하지 못했어요."],
    ["화면을 정확히 확인하지 못해서 담겼는지 모르겠어요.", "담겼는지 모르겠어요."],
    ["화면이 보이지 않는 바람에 결과는 확인하지 못했어요.", "결과는 확인하지 못했어요."],
  ];
  await rule(`3-1) 끝말 그물 — '화면이(을) … 보이지 않아 · 안 보여 · 못 봐 · 표시되지 않아' 사이에 꾸미는 말이 끼어도 까닭 마디만 빠진다(변형 ${SEEN_VARIANTS.length}개)`, () => {
    for (const [said, kept] of SEEN_VARIANTS) assert.equal(cleanFinishWords(said, "끝"), kept, said);
  });

  await rule("3-2) 끝말 그물 — 사이트 화면에 대한 사실은 남는다(화면에 떴다 · 화면이 바뀌었다 · 화면이 보이면 눌러 주세요)", () => {
    for (const keep of ["화면에 '장바구니에 담았습니다' 알림이 떴어요.", "상품 화면이 바뀌었어요.", "결제 화면이 보이면 결제 단추를 눌러 주세요.", "화면 아래쪽에 쿠폰 칸이 보여요.", "본인인증 화면이 열리면 휴대폰에서 승인해 주세요."]) {
      assert.equal(cleanFinishWords(keep, "끝"), keep, keep);
    }
  });

  /* ── 4) 앱 부품(다음 앱 빌드) — 숨은 웹뷰를 찍지 않는다 ─────────── */
  await rule("4-1) iOS 앱 부품 shot — 숨어 있으면 찍는 동안 맨 아래에 드러내고(isHidden=false) 찍은 뒤 되돌린다 · 화면이 갱신된 뒤 찍는다 · 크기 0 이면 화면 크기로 · 그림은 1배(너비 = CSS px)", () => {
    const source = readFileSync(new URL("../mobile/plugins/device-browser/ios/Sources/DeviceBrowserPlugin/DeviceBrowserPlugin.swift", import.meta.url), "utf8");
    const body = source.slice(source.indexOf("@objc func shot("), source.indexOf("@objc func show("));
    assert.ok(body.length > 0, "shot 을 못 찾음");
    assert.match(body, /let wasHidden = web\.isHidden/);
    assert.match(body, /insertSubview\(web, at: 0\)[\s\S]*web\.isHidden = false[\s\S]*takeSnapshot/, "찍기 전에 드러낸다");
    assert.match(body, /takeSnapshot[\s\S]*bringSubviewToFront[\s\S]*layoutWebs\(\)/, "찍은 뒤 쌓인 차례 · 숨김을 되돌린다");
    assert.match(body, /afterScreenUpdates = true/);
    assert.match(body, /web\.frame = host\.bounds/, "크기 0 이면 화면 크기");
    assert.match(body, /format\.scale = 1/, "1배 그림");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("device-blank-shot: 빈 그림 판별 · 빈 그림은 두뇌에 안 감 · 기록 까닭 blank · 그림 없을 때 지시 · 끝말 그물 변형 통과");
}

void main();
