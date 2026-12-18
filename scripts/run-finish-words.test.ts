import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { Window } from "happy-dom";
import { buildSystemPrompt, CHECK_AFTER_PRESS_RULE, CHECK_HINT, CLAUDE_BRAIN_MODEL, createClaudeBrain, DONE_RULE, FINISH_WORDS_RULE, PRESSED_DONE_HINT, RULES, type ClaudeCall } from "../lib/agent/run/claude-brain";
import { CostMeter, memoryLedger } from "../lib/agent/run/cost-meter";
import { cleanFinishWords, INTERNAL_TALK, KEEP_EXAMPLES } from "../lib/agent/run/finish-words";
import { imageInfo } from "../lib/agent/run/image-size";
import { AgentRun } from "../lib/agent/run/runner";
import { clickStep, NO_NAME_CLICK } from "../lib/agent/run/step-names";
import type { AgentAction, Brain, BrainInput, HistoryItem, Observation, ScreenElement } from "../lib/agent/run/types";
import { DeviceBrowserDriver, SHOT_MAX_WIDTH } from "../lib/agent/device/driver";
import { PAGE_AGENT_SOURCE } from "../lib/agent/device/page-agent";
import { FakeWeb, type FakePage } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * 2026-12-07 운영 실행(책 사이트에서 책 한 권 검색해 장바구니에 담기 · 최대한 알아서 · 기기 안 브라우저 · AI 호출 9번)에서 본 세 가지를 일반 규칙으로 — 실제 AI 0.
 *   1) 걸음 이름: 누른 걸음은 읽은 화면 요소의 이름 · 종류로('장바구니' 단추를 눌렀어요). 이름이 없을 때만 '화면을 눌렀어요'. 같은 문구는 잇따라 두 줄이 되지 않는다.
 *      손님이 넣은 글 · 내 사업 정보 값 · 번호 모양이 든 이름은 쓰지 않는다. 그림만 있는 단추도 화면 읽기가 안쪽 이름표 · 숨긴 글로 이름을 붙인다
 *   2) 끝말 거름: 두뇌 자신의 도구 · 능력 이야기('화면을 직접 볼 수 없어서' · '브라우저를 닫는 기능이 없어서')는 지시문 규칙 + 코드 그물로 빠진다. 사이트 · 손님 일의 말은 그대로. 안전 문장은 글자 그대로
 *   3) 담은 뒤 확인: 상태를 바꾸는 누르기 뒤에는 그 화면에서 됐다는 표시를 찾는다(지시문 규칙 · 누른 뒤 두뇌에 가는 말). 원인이던 '두뇌가 화면을 못 본다':
 *      기기 안 브라우저의 화면 그림은 JPEG 인데 두뇌가 PNG 만 읽어 그림을 한 번도 보내지 않았다 → 드라이버가 주는 그림(PNG · JPEG)은 모두 두뇌에 간다 ·
 *      기기 화면 크기는 그림에서 배워 그림 좌표가 화면 좌표와 맞는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

/* ── 그림 만들기(머리만 — 두뇌 · 드라이버는 머리만 읽는다) ── */
function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(40);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(bytes.buffer).setUint32(16, width); new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
}
function jpeg(width: number, height: number): Uint8Array {
  // SOI · APP0(JFIF 16바이트) · SOF0(17바이트) · EOI
  const app0 = [0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  const sof0 = [0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
  return Uint8Array.from([0xff, 0xd8, ...app0, ...sof0, 0xff, 0xd9]);
}

/* ── 가짜 Claude ── */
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
const CART: ScreenElement = { label: "장바구니", kind: "button", rect: { x: 0, y: 0, w: 100, h: 40 } };
const DETAIL: ScreenElement = { label: "자세히 보기", kind: "link", rect: { x: 0, y: 100, w: 100, h: 40 } };
const obs = (screenshot?: Uint8Array): Observation => ({ url: "https://books.example/item", title: "", text: "어린 왕자", elements: [CART, DETAIL], focused: null, ...(screenshot ? { screenshot } : {}) });
const inputOf = (history: HistoryItem[], screenshot?: Uint8Array): BrainInput => ({ goal: "책 한 권 장바구니에 담아 줘", vault: FULL_VAULT, sealed: [], observation: obs(screenshot), history });
type Part = { type: string; source?: { media_type?: string }; text?: string; content?: Part[] };
const partsOf = (message: Anthropic.MessageParam | undefined): Part[] => {
  const out: Part[] = [];
  const walk = (items: Part[]) => { for (const item of items) { out.push(item); if (Array.isArray(item.content)) walk(item.content); } };
  if (message && Array.isArray(message.content)) walk(message.content as unknown as Part[]);
  return out;
};

/* ── 가짜 웹으로 엔진 한 바퀴 ── */
const ITEM = "https://books.example/item";
async function runSteps(pages: Record<string, FakePage>, plan: AgentAction[], start = ITEM) {
  const web = new FakeWeb(pages);
  const steps = [...plan];
  const brain: Brain = { wantsScreenshot: false, async next() { return steps.shift() ?? { kind: "done", summary: "끝났어요" }; } };
  const run = new AgentRun({ id: "run-s", task: { goal: "책 한 권 장바구니에 담아 줘", start }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {}, autonomy: "max_auto" });
  await web.goto(start);
  await run.start();
  for (let i = 0; i < 50 && run.state.status === "running"; i++) await new Promise((ok) => setTimeout(ok, 2));
  return { run, web };
}

async function main() {
  /* ── 3) 두뇌가 화면을 본다 ─────────────────────────────── */
  await rule("3-1) 그림 머리 읽기 — PNG · JPEG 모두 종류와 크기를 읽고, 모르는 것은 null", () => {
    assert.deepEqual(imageInfo(png(412, 640)), { width: 412, height: 640, mediaType: "image/png" });
    assert.deepEqual(imageInfo(jpeg(375, 600)), { width: 375, height: 600, mediaType: "image/jpeg" });
    assert.deepEqual(imageInfo(jpeg(480, 1100)), { width: 480, height: 1100, mediaType: "image/jpeg" });
    assert.equal(imageInfo(new Uint8Array([1, 2, 3])), null);
    assert.equal(imageInfo(new Uint8Array(40)), null);
  });

  await rule("3-2) 드라이버가 주는 그림은 모두 두뇌에 간다 — 서버 브라우저(PNG) · 기기 안 브라우저(JPEG) 둘 다 그림 블록으로, 종류 표시가 맞게", async () => {
    for (const [shot, type] of [[png(412, 640), "image/png"], [jpeg(375, 600), "image/jpeg"]] as const) {
      const fake = fakeClaude([reply([use("screenshot", {}, true)]), reply([use("left_click", { coordinate: [50, 20] }, true)])]);
      const brain = createClaudeBrain({ call: fake.call, meter: meterOf(), allow: ["books.example"], screen: { width: imageInfo(shot)!.width, height: imageInfo(shot)!.height } });
      const action = await brain.next(inputOf([], shot));
      assert.equal(action.kind, "click");
      for (const [index, request] of fake.requests.entries()) {
        const parts = partsOf(request.messages.at(-1));
        const images = parts.filter((part) => part.type === "image");
        assert.equal(images.length, 1, `${type} ${index + 1}번째 호출: 그림 ${images.length}개`);
        assert.equal(images[0].source?.media_type, type, `${type}: 종류 표시`);
        assert.ok(!parts.some((part) => part.text?.includes("No screenshot")), `${type}: '그림 없음'이 갔다`);
      }
    }
  });

  await rule("3-3) 기기 화면 크기는 그림에서 배운다 — 손님이 보낸 크기(412)와 앱 안 브라우저 자리(375)가 달라도 그림 좌표 = 화면 좌표", async () => {
    const driver = new DeviceBrowserDriver({ size: { width: 412, height: 640 }, schedule: () => () => {} });
    const sent: Array<{ seq: number; op: string }> = [];
    let shotNow = jpeg(375, 560);
    driver.link((command) => { sent.push(command); if (command.op === "shot") setImmediate(() => driver.receive({ type: "device", seq: command.seq, ok: true, result: { jpeg: Buffer.from(shotNow).toString("base64") } })); });
    const screen = driver.size;
    await driver.screenshot();
    assert.deepEqual(screen, { width: 375, height: 560 }, "작은 화면은 그림 크기 그대로(앱 부품은 줄이지 않는다)");
    shotNow = jpeg(SHOT_MAX_WIDTH, 960);
    await driver.screenshot();
    assert.deepEqual(screen, { width: 375, height: 750 }, "줄인 그림(넓은 화면)은 비율만");
    // 두뇌는 같은 물체를 들고 있다 — 그림의 (100, 20)을 누르면 화면의 (100, 20)
    const fake = fakeClaude([reply([use("left_click", { coordinate: [100, 20] }, true)])]);
    const brain = createClaudeBrain({ call: fake.call, meter: meterOf(), allow: ["books.example"], screen });
    shotNow = jpeg(375, 560); await driver.screenshot();
    const action = await brain.next(inputOf([], jpeg(375, 560)));
    assert.deepEqual(action, { kind: "click", x: 100, y: 20 });
    await driver.close();
  });

  await rule("3-4) 담은 뒤 확인 — 지시문 규칙(표시 찾기 · 기다림 한 번 · 장바구니 화면은 보기만 · 결제 쪽 금지 · 승인 단추 금지) · 스스로 누른 상태 바꾸는 단추 뒤 두뇌에 가는 말 · 승인받고 누른 뒤의 말", async () => {
    const prompt = buildSystemPrompt({ goal: "책 한 권 장바구니에 담아 줘", vault: {} });
    assert.ok(prompt.includes(CHECK_AFTER_PRESS_RULE), "확인 규칙이 지시문에");
    assert.match(CHECK_AFTER_PRESS_RULE, /look on that screen for a sign that it worked/);
    assert.match(CHECK_AFTER_PRESS_RULE, /use wait once/);
    assert.match(CHECK_AFTER_PRESS_RULE, /never go on from it toward ordering or paying/);
    assert.match(CHECK_AFTER_PRESS_RULE, /At most two checks in all/);
    assert.match(CHECK_AFTER_PRESS_RULE, /Never press another button that needs approval just to check/);
    assert.match(CHECK_AFTER_PRESS_RULE, /In finish.summary say what the screen showed/);
    assert.match(DONE_RULE, /call finish on the next turn/);
    assert.match(PRESSED_DONE_HINT, /look on the screen below for a sign that it worked/);
    // 스스로 [장바구니]를 눌렀다 → 다음 차례 말에 확인 안내. 보기 단추([자세히 보기])에는 없다
    for (const [target, hinted] of [[CART, true], [DETAIL, false]] as const) {
      const fake = fakeClaude([reply([use("left_click", { coordinate: [target.rect.x + 10, target.rect.y + 10] }, true)]), reply([use("finish", { summary: "담았어요", receipt_label: "", receipt_value: "" })])]);
      const brain = createClaudeBrain({ call: fake.call, meter: meterOf(), allow: ["books.example"] });
      const click = await brain.next(inputOf([]));
      await brain.next(inputOf([{ by: "agent", action: click, outcome: "ok" }]));
      assert.equal(JSON.stringify(fake.requests[1].messages.at(-1)).includes(CHECK_HINT), hinted, `'${target.label}' 뒤 확인 안내 ${hinted ? "없음" : "있음"}`);
    }
  });

  /* ── 2) 끝말에 도구 이야기 없음 ──────────────────────────── */
  await rule("2-1) 끝말 거름 표 — 표의 모든 예는 도구 이야기가 빠지고, 사이트 · 손님 일의 말(숫자 · 닫은 창 · 사이트의 기능 없음)은 글자 그대로", () => {
    for (const item of INTERNAL_TALK) for (const example of item.examples) {
      const out = cleanFinishWords(example, "끝");
      for (const other of INTERNAL_TALK) assert.ok(!other.pattern.test(out) || out === "끝", `${item.id}: '${example}' → '${out}'`);
      if (item.mode === "sentence") assert.equal(out, "끝", `${item.id}: 문장째 빠져야 '${example}' → '${out}'`);
    }
    for (const keep of KEEP_EXAMPLES) assert.equal(cleanFinishWords(keep, "끝"), keep, `남겨야 할 말: ${keep}`);
    assert.equal(cleanFinishWords(KEEP_EXAMPLES.join(" "), "끝"), KEEP_EXAMPLES.join(" "));
  });

  const PROD = "검색 결과 맨 위의 '어린 왕자(초판본)' 카드에서 장바구니로 보이는 버튼을 눌렀어요. 그 뒤 나온 작은 창은 닫았어요. 화면을 직접 볼 수 없어서 장바구니에 담긴 것은 확인하지 못했어요. 장바구니 보기는 누르지 않았고 결제도 하지 않았어요. 브라우저를 닫는 기능이 없어서 창은 그대로 열려 있어요.";
  await rule("2-2) 운영 끝말 그대로 — 엔진이 손님에게 보내는 결과에서 '볼 수 없어서' 까닭 마디와 브라우저 문장이 빠지고 나머지 사실은 남는다(실패 문장도 같은 거름)", async () => {
    const { run } = await runSteps({ [ITEM]: { text: "어린 왕자" } }, [{ kind: "done", summary: PROD }]);
    const said = run.state.result?.summary ?? "";
    assert.equal(run.state.status, "done");
    assert.ok(!/볼 수 없|브라우저|기능이 없/.test(said), `남은 도구 이야기: ${said}`);
    for (const fact of ["'어린 왕자(초판본)' 카드에서 장바구니로 보이는 버튼을 눌렀어요.", "그 뒤 나온 작은 창은 닫았어요.", "장바구니에 담긴 것은 확인하지 못했어요.", "결제도 하지 않았어요."]) assert.ok(said.includes(fact), `빠진 사실: ${fact} / ${said}`);
    const failed = await runSteps({ [ITEM]: { text: "어린 왕자" } }, [{ kind: "fail", reason: "그 일을 할 도구가 없어서 멈췄어요." }]);
    assert.equal(failed.run.state.ended, "더 진행하지 못해서 멈췄어요");
  });

  await rule("2-3) 지시문: 손님 글에 도구 · 능력 · 한계 이야기 금지 규칙이 있고, 안전 문장(RULES)은 글자 그대로", () => {
    const prompt = buildSystemPrompt({ goal: "책 한 권 장바구니에 담아 줘", vault: {} });
    assert.ok(prompt.includes(FINISH_WORDS_RULE));
    assert.match(FINISH_WORDS_RULE, /Never write about your own tools, abilities, or limits/);
    assert.match(FINISH_WORDS_RULE, /cannot see the screen, cannot close the browser/);
    for (const line of RULES) assert.ok(prompt.includes(`- ${line}`), `안전 문장: ${line.slice(0, 40)}`);
  });

  /* ── 1) 걸음 이름 ───────────────────────────────────────── */
  await rule("1-1) 누른 걸음은 요소 이름 · 종류로 — 단추 · 링크 · 그 밖 · 이름 없음, 같은 문구는 잇따라 두 줄이 되지 않는다", async () => {
    const pages: Record<string, FakePage> = { [ITEM]: { text: "어린 왕자", elements: [{ label: "어린 왕자(초판본)", kind: "link" }, { label: "장바구니", kind: "button" }, { label: "찜", kind: "other" }, { label: "", kind: "button" }] } };
    const at = (label: string) => ({ x: 30, y: 20 + (pages[ITEM].elements ?? []).findIndex((el) => el.label === label) * 60 + 10 });
    const { run } = await runSteps(pages, [{ kind: "scroll", dy: 300 }, { kind: "scroll", dy: 300 }, { kind: "click", ...at("어린 왕자(초판본)") }, { kind: "click", ...at("장바구니") }, { kind: "click", ...at("찜") }, { kind: "click", ...at("") }, { kind: "scroll", dy: -300 }, { kind: "done", summary: "장바구니 개수가 1로 바뀌었어요." }]);
    const texts = run.state.steps.filter((step) => step.by === "agent").map((step) => step.text);
    assert.deepEqual(texts, ["화면을 내렸어요", "'어린 왕자(초판본)' 링크를 눌렀어요", "'장바구니' 단추를 눌렀어요", "'찜'을(를) 눌렀어요", NO_NAME_CLICK, "화면을 올렸어요"], JSON.stringify(texts));
    for (let i = 1; i < run.state.steps.length; i++) assert.ok(!(run.state.steps[i].text === run.state.steps[i - 1].text && run.state.steps[i].by === run.state.steps[i - 1].by), `잇따른 같은 문구: ${run.state.steps[i].text}`);
  });

  await rule("1-2) 가림 — 이 일에서 넣은 글 · 내 사업 정보 값 · 번호 모양이 든 요소 이름은 걸음 이름에 나오지 않는다", async () => {
    const TYPED = "달빛 DEVMARK 검색어";
    const pages: Record<string, FakePage> = { [ITEM]: { text: "검색", elements: [{ label: "검색", kind: "input" }, { label: `'${TYPED}' 검색 결과 더 보기`, kind: "link" }, { label: `${FULL_VAULT.address} 배송지로`, kind: "button" }, { label: "주문 010-1234-5678 확인", kind: "link" }, { label: "card 4111 1111 1111 1111", kind: "other" }] } };
    const at = (index: number) => ({ x: 30, y: 20 + index * 60 + 10 });
    const { run } = await runSteps(pages, [{ kind: "click", ...at(0) }, { kind: "type", text: TYPED }, { kind: "click", ...at(1) }, { kind: "click", ...at(2) }, { kind: "click", ...at(3) }, { kind: "click", ...at(4) }]);
    // 걸음 이름(text)만 본다 — 걸음의 시각(at) 숫자에 우연히 "4111" 이 들어가면 떨어지던 흔들림(2026-12-18 배포 1회 실패)
    const log = JSON.stringify(run.state.steps.map((step) => step.text));
    assert.ok(run.state.steps.length > 0 && run.state.steps.every((step) => typeof step.text === "string"), "걸음 이름을 실제로 읽었다");
    for (const word of [TYPED, "DEVMARK", "마포구", "010-1234", "4111"]) assert.ok(!log.includes(word), `걸음 이름에 샜다: ${word}`);
    assert.ok(log.includes("'검색' 칸을 채웠어요"), "칸 이름은 그대로");
    for (const el of pages[ITEM].elements!.slice(1)) assert.equal(clickStep({ label: el.label, kind: el.kind ?? "button", rect: { x: 0, y: 0, w: 1, h: 1 } }, [TYPED, ...Object.values(FULL_VAULT).filter((v): v is string => typeof v === "string")]), NO_NAME_CLICK, el.label);
  });

  await rule("1-3) 화면 읽기 — 그림만 있는 단추도 안쪽 이름표(title · aria-label · svg title)나 숨긴 글로 이름이 붙는다(서버 · 기기 같은 글)", () => {
    const window = new Window({ url: "https://books.example/item", width: 412, height: 640 });
    const win = window as unknown as { eval(code: string): unknown; Element: { prototype: { getBoundingClientRect(): unknown } }; document: Document; getComputedStyle(el: Element): CSSStyleDeclaration };
    const rectOf = (el: Element) => { const raw = el.getAttribute("data-rect"); if (!raw) return null; const [x, y, w, h] = raw.split(",").map(Number); return { x, y, w, h }; };
    win.Element.prototype.getBoundingClientRect = function (this: Element) { const r = rectOf(this) ?? { x: 0, y: 0, w: 0, h: 0 }; return { x: r.x, y: r.y, width: r.w, height: r.h, left: r.x, top: r.y, right: r.x + r.w, bottom: r.y + r.h }; };
    (win.document as unknown as { elementFromPoint(x: number, y: number): Element | null }).elementFromPoint = (x: number, y: number) => { for (const el of win.document.querySelectorAll("[data-rect]")) { const r = rectOf(el)!; if (x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h) return el; } return null; };
    const computed = win.getComputedStyle.bind(win);
    win.getComputedStyle = (el: Element) => { const style = computed(el); return new Proxy(style, { get: (target, name) => (name === "opacity" ? "1" : name === "cursor" ? "auto" : Reflect.get(target, name)) }); };
    win.document.body.innerHTML = `<button data-rect="10,10,40,40"><i title="장바구니 담기"></i></button><a href="#x" data-rect="60,10,40,40"><span aria-label="찜하기"></span></a><button data-rect="110,10,40,40"><svg><title>닫기</title></svg></button>`;
    const agent = win.eval(PAGE_AGENT_SOURCE) as (op: string, args?: Record<string, unknown>) => string;
    const read = JSON.parse(agent("read", {})) as { elements: ScreenElement[] };
    const labels = read.elements.map((el) => el.label);
    for (const name of ["장바구니 담기", "찜하기", "닫기"]) assert.ok(labels.includes(name), `이름 없음: ${name} / ${JSON.stringify(labels)}`);
    void window.happyDOM.close();
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("run-finish-words: 걸음 이름 · 끝말 거름 · 담은 뒤 확인 · 두뇌가 화면을 본다 규칙 통과");
}

void main();
