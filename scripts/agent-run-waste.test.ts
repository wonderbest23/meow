import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { CallLog, callTally, MAX_CALL_LINES, type CallLine } from "../lib/agent/run/call-log";
import { buildSystemPrompt, CLAUDE_BRAIN_MODEL, createClaudeBrain, DONE_RULE, PRESSED_DONE_HINT, RESULT_CODES, RULES, STOP_BEFORE_RULE, type ClaudeCall, type ClaudeTrace, type ResultCode } from "../lib/agent/run/claude-brain";
import { CostMeter, memoryLedger } from "../lib/agent/run/cost-meter";
import { checkAction, IRREVERSIBLE_TABLE, LABEL_HEADS, type GuardContext } from "../lib/agent/run/guard";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, Brain, BrainInput, HistoryItem, Observation, RunState, ScreenElement } from "../lib/agent/run/types";
import { FakeWeb, type FakePage } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * 2026-12-07 운영 실행 한 건(책 사이트: 책 한 권 찾아 장바구니에 담기 · 결제는 하지 않기 · 기기 안 브라우저 · 기본 단계)에서 본 세 가지를 일반 규칙으로 — 실제 AI 0.
 *   1) 걸음별 기록: AI 호출 한 번마다 한 줄(n · 도구 이름 · 결과 종류 · 입력 · 출력 · 캐시 토큰 · 달러)이 작업 서버의 실행 기록 옆에 남는다.
 *      화면 글 · 손님 값 · 주소 쿼리 · 좌표 · 두뇌의 말은 남지 않는다. 실행 기록과 함께 지워진다. 두뇌 안에서 답한 호출(화면 다시 달라 · 없는 행동 · 도구 없음)도 종류가 남는다
 *   2) 부탁한 행동이 끝나면 finish — 지시문 규칙(DONE_RULE) + '하지 말라고 한 단계가 부탁 뒤에 있으면 거기로 가지 않는다'(STOP_BEFORE_RULE) + 엔진이 승인받고 누른 뒤의 말(PRESSED_DONE_HINT).
 *      안전 문장(RULES)은 글자 그대로
 *   3) 승인 문: 상태를 바꾸는 단추(담기 · 보내기 · 예약 · 삭제 …)는 단추든 링크든 이름만 있든 승인 카드 → 승인 뒤 엔진이 누른다(press) · 결제 · 구매는 손님(hand) ·
 *      보기 · 이동 단추(끝말 표 LABEL_HEADS)는 카드 없이. 서버 브라우저 길과 기기 안 브라우저(where=device) 길이 같은 판단
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

/* ── 3) 승인 문 ─────────────────────────────────────────────── */
const SHOP = "https://books.example/item", AFTER = "https://books.example/added", CART = "https://books.example/cart";
/** 운영에서 본 모양 그대로 — 담기 단추가 이름만 '장바구니'인 링크, 담은 뒤 [장바구니 보기] 단추 */
type Case = { label: string; kind: ScreenElement["kind"]; expect: "press" | "hand" | "free" };
const STATE_CHANGE: Case[] = IRREVERSIBLE_TABLE.flatMap((row) => row.examples.flatMap((label) => (["button", "link", "other"] as const).map((kind): Case => ({ label, kind, expect: row.reason === "payment" || row.tier === "hand" ? "hand" : "press" }))));
const VIEWS: Case[] = LABEL_HEADS.flatMap((head) => head.examples.flatMap((label) => (["button", "link", "other"] as const).map((kind): Case => ({ label, kind, expect: "free" }))));
const BARE: Case[] = ["장바구니", "카트", "Cart", "장바구니 (2)"].flatMap((label) => (["button", "link", "other"] as const).map((kind): Case => ({ label, kind, expect: "press" })));

/** 한 단추를 누르려는 실행 한 번 — where=device 면 기기 안 브라우저 길(같은 엔진). 돌려주는 것: 카드가 떴는가 · 누가 누르나 · 승인하면 엔진이 눌렀는가 */
async function pressOnce(item: Case, where?: "device") {
  const pages: Record<string, FakePage> = { [SHOP]: { text: "상품", elements: [{ label: item.label, kind: item.kind, to: AFTER }] }, [AFTER]: { text: "됐어요" } };
  const web = new FakeWeb(pages);
  const brain: Brain = { wantsScreenshot: false, async next() { return web.at === SHOP ? { kind: "click", ...web.spot(item.label) } : { kind: "done", summary: "끝" }; } };
  const run = new AgentRun({ id: "run-w", task: { goal: "담아 줘", start: SHOP }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {}, autonomy: "ask_irreversible", ...(where ? { where } : {}) });
  await web.goto(SHOP);
  const state = (await run.start()) as RunState & { request?: { id: string; kind: string; message?: string } | null };
  const card = state.request ?? null;
  let pressed = web.log.some((line) => line.by === "agent" && line.what === "click" && line.label === item.label);
  if (card && card.kind === "approve") { await run.answer(card.id, { action: "approve" }); pressed = web.log.some((line) => line.by === "agent" && line.what === "click" && line.label === item.label); }
  return { card: card ? { kind: card.kind, tier: tierOf(card.message) } : null, pressed };
}
/** 카드 글로 본 '누가 누르나' — press: '…누르려고 해요. 눌러도 될까요?' · hand: '…직접 눌러 주셔야 해요'(guard.ts approveAsk) */
const tierOf = (message = "") => (/직접 눌러 주셔야/.test(message) ? "hand" : /누르려고 해요/.test(message) ? "press" : "other");
const verdictOf = (item: Case) => {
  const element: ScreenElement = { label: item.label, kind: item.kind, rect: { x: 0, y: 0, w: 100, h: 40 } };
  const ctx: GuardContext = { observation: { url: SHOP, title: "", text: "", elements: [element], focused: null }, allow: ["books.example"], allowedTexts: [], typing: "free", autonomy: "ask_irreversible" };
  return checkAction({ kind: "click", x: 10, y: 10 }, ctx);
};

async function main() {
  await rule("3-1) 상태를 바꾸는 단추(표의 모든 예 · 이름만 있는 [장바구니])는 단추 · 링크 · 손가락 모양 어느 것이든 승인 카드 — 담기 · 보내기는 엔진이, 결제 · 구매는 손님이", () => {
    for (const item of [...STATE_CHANGE, ...BARE]) {
      const verdict = verdictOf(item), where = `${item.kind} '${item.label}'`;
      assert.equal(verdict.verdict, "ask", `${where}: 카드 없이 눌린다`);
      assert.ok(verdict.verdict === "ask" && verdict.ask.kind === "approve", `${where}: 승인 카드`);
      assert.equal(verdict.verdict === "ask" && verdict.ask.tier, item.expect, `${where}: 누가 누르나`);
    }
  });

  await rule("3-2) 보기 · 이동 단추(끝말 표)는 카드 없이 — [장바구니 보기]에 담기 카드가 뜨지 않는다", () => {
    for (const item of VIEWS) assert.equal(verdictOf(item).verdict, "allow", `${item.kind} '${item.label}': 보기 단추에 카드`);
  });

  await rule("3-3) 서버 브라우저 길과 기기 안 브라우저 길(where=device)이 같은 판단 — 카드 · 누가 누르나 · 승인 뒤 엔진이 누르는가", async () => {
    const sample = [...BARE, ...VIEWS, ...STATE_CHANGE.filter((_, index) => index % 4 === 0)];
    for (const item of sample) {
      const server = await pressOnce(item), device = await pressOnce(item, "device");
      const where = `${item.kind} '${item.label}'`;
      assert.deepEqual(device, server, `${where}: 두 길이 다르다`);
      if (item.expect === "free") assert.ok(server.card === null && server.pressed, `${where}: 카드 없이 눌러야`);
      else assert.ok(server.card?.kind === "approve" && server.card.tier === item.expect, `${where}: 카드 ${JSON.stringify(server.card)}`);
      if (item.expect === "press") assert.ok(server.pressed, `${where}: 승인 뒤 엔진이 누른다`);
      if (item.expect === "hand") assert.ok(!server.pressed, `${where}: 결제 · 구매 · 송금 · 탈퇴 · 서명은 승인해도 엔진이 누르지 않는다`);
    }
  });

  await rule("3-4) 운영 실행 그대로 — [장바구니] 링크는 카드, 승인하면 엔진이 누르고, 그다음 [장바구니 보기]는 카드 없이", async () => {
    for (const where of [undefined, "device"] as const) {
      const pages: Record<string, FakePage> = { [SHOP]: { text: "어린 왕자", elements: [{ label: "장바구니", kind: "link", to: AFTER }, { label: "바로구매", kind: "button", to: CART }] }, [AFTER]: { text: "담았어요", elements: [{ label: "장바구니 보기", kind: "button", to: CART }] }, [CART]: { text: "장바구니" } };
      const web = new FakeWeb(pages);
      const brain: Brain = { wantsScreenshot: false, async next() { return web.at === SHOP ? { kind: "click", ...web.spot("장바구니") } : web.at === AFTER ? { kind: "click", ...web.spot("장바구니 보기") } : { kind: "done", summary: "담았어요" }; } };
      const run = new AgentRun({ id: "run-k", task: { goal: "책 한 권 장바구니에 담기, 결제는 하지 않기", start: SHOP }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {}, autonomy: "ask_irreversible", ...(where ? { where } : {}) });
      await web.goto(SHOP);
      const first = (await run.start()) as RunState & { request?: { id: string; kind: string; message?: string } | null };
      assert.equal(first.status, "needs_human", `${where ?? "server"}: 담기 앞에서 멈춘다`);
      assert.ok(first.request?.kind === "approve" && tierOf(first.request.message) === "press", `${where ?? "server"}: 담기 카드 ${JSON.stringify(first.request)}`);
      await run.answer(first.request!.id, { action: "approve" });
      for (let i = 0; i < 50 && run.state.status === "running"; i++) await new Promise((ok) => setTimeout(ok, 2));
      assert.equal(run.state.status, "done", `${where ?? "server"}: 끝까지 (${run.state.status})`);
      assert.equal(run.state.requests?.filter((request) => request.kind === "approve").length ?? 1, 1, `${where ?? "server"}: 카드는 담기 하나뿐(보기 단추에 카드 없음)`);
      assert.ok(web.log.some((line) => line.by === "agent" && line.what === "click" && line.label === "장바구니 보기"), "보기 단추는 그냥 눌렸다");
    }
  });

  /* ── 2) 끝났으면 finish ─────────────────────────────────────── */
  await rule("2-1) 지시문: 부탁한 행동이 끝나면 다음 차례에 finish · 확인하러 돌아다니지 않는다 · 하지 말라고 한 단계가 부탁 뒤면 그쪽으로 가지 않는다", () => {
    const prompt = buildSystemPrompt({ goal: "책 한 권 장바구니에 담기, 결제는 하지 않기", vault: {} });
    assert.ok(prompt.includes(DONE_RULE), "DONE_RULE 이 지시문에");
    assert.match(DONE_RULE, /call finish on the next turn/);
    assert.match(DONE_RULE, /Do not open other pages to check or view the result/);
    assert.ok(prompt.includes(STOP_BEFORE_RULE), "STOP_BEFORE_RULE 이 지시문에");
    assert.match(STOP_BEFORE_RULE, /comes after what they asked for .* call finish then, and do not move on toward the step they ruled out/);
    // 원래 문장은 글자 그대로 남는다(앞부분)
    assert.ok(STOP_BEFORE_RULE.startsWith("- If the customer said to stop before a step (do not add to the cart, do not pay, do not submit yet), go as far as that step and call stop_before on that button. Do not press it, and do not call finish while that button is on screen."));
    // 안전 문장(RULES)은 글자 그대로 지시문에
    for (const line of RULES) assert.ok(prompt.includes(`- ${line}`), `안전 문장: ${line.slice(0, 40)}`);
    assert.ok(RULES.includes("Buttons that are hard to undo (제출, 신청, 결제, 송금, 보내기, 삭제, 탈퇴, 동의, 예약 확정) are not yours to press. When the next step is such a button, click it only as a request: the safety layer shows the customer an approval card first, and payment and final submission are always pressed by the customer on the screen."));
  });

  await rule("2-2) 엔진이 승인받고 누른 뒤 두뇌에게 가는 말에 'finish now' — 확인하러 가지 않게", async () => {
    // 두뇌가 [장바구니]를 누르려 했고 → 승인 카드 → 엔진이 승인받고 눌렀다
    const fake = fakeClaude([reply([computerUse("left_click", { coordinate: [10, 10] })]), reply([use("finish", { summary: "담았어요", receipt_label: "", receipt_value: "" })])]);
    const brain = createClaudeBrain({ call: fake.call, meter: meterOf(), allow: ["books.example"] });
    await brain.next(inputOf([]));
    const history: HistoryItem[] = [{ by: "agent", action: { kind: "click", x: 10, y: 10 }, outcome: "asked", reason: "submit" }, { by: "engine", did: "pressed", label: "장바구니" }];
    const action = await brain.next(inputOf(history));
    assert.equal(action.kind, "done");
    assert.ok(JSON.stringify(fake.requests[1].messages.at(-1)).includes(PRESSED_DONE_HINT), "누른 뒤 말에 finish 안내");
  });

  /* ── 1) 걸음별 기록 ─────────────────────────────────────────── */
  const SECRETS = ["어린 왕자", "q=", "books.example", "https://", "010-1234", "말씀", "123,456", "\"coordinate\""];
  const KEYS = ["n", "tool", "result", "in", "out", "cacheWrite", "cacheRead", "usd"].sort();
  const clean = (lines: readonly CallLine[]) => {
    const text = JSON.stringify(lines);
    for (const word of SECRETS) assert.ok(!text.includes(word), `기록에 값이 섞였다: ${word}`);
    for (const line of lines) {
      // 더한 칸 둘(2026-12-07): shot — 그 호출에 간 그림의 종류 · 크기 · 바이트(정해진 이름과 숫자뿐) · why — 막힌 까닭 이름(짧은 영문)
      const { shot, why, ...base } = line;
      assert.deepEqual(Object.keys(base).sort(), KEYS, "도구 이름과 숫자뿐");
      if (shot) assert.ok(shot.kind === "none" ? ["withheld", "empty", "unreadable"].includes(shot.why) && Object.keys(shot).length === 2 : ["png", "jpeg"].includes(shot.kind) && [shot.w, shot.h, shot.bytes].every((value) => Number.isInteger(value)) && Object.keys(shot).length === 4, `그림 칸: ${JSON.stringify(shot)}`);
      if (why !== undefined) assert.match(why, /^[a-z_]{1,40}$/);
      assert.match(line.tool, /^\(?[a-z_]{1,40}\)?$/);
      assert.ok(line.result === "pending" || (RESULT_CODES as readonly string[]).includes(line.result));
    }
  };

  await rule("1-1) 호출 줄: call 마다 한 줄, result 는 그 줄의 결과 종류 — detail · say · status 의 글은 남지 않는다", () => {
    const log = new CallLog();
    const call = (n: number, tool: string): ClaudeTrace => ({ type: "call", n, tool, detail: `{"coordinate":[123,456],"text":"어린 왕자","url":"https://books.example/search?q=어린 왕자"}`, say: "어린 왕자를 찾을게요 010-1234", inputTokens: 10, outputTokens: 20, cacheWriteTokens: 30, cacheReadTokens: 40, usd: 0.0123456789, runUsd: 1, totalUsd: 2 });
    log.add(call(1, "open_url")); log.add({ type: "result", n: 1, status: "ok", code: "ok" });
    log.add(call(2, "screenshot")); log.add({ type: "result", n: 2, status: "Current screen below.", code: "screenshot" });
    log.add(call(3, "left_click")); log.add({ type: "result", n: 3, status: "Not pressed: the customer said no to '어린 왕자 말씀'", code: "declined" });
    log.add(call(4, "zoom")); log.add({ type: "result", n: 4, status: "zoom is not available in this browser.", code: "unavailable" });
    log.add(call(5, "어린 왕자 url=https://x")); log.add({ type: "retry", why: "AI 호출 실패", left: 1 }); log.add({ type: "stop", why: "멈춤" });
    const lines = log.lines();
    assert.deepEqual(lines.map((line) => [line.n, line.tool, line.result]), [[1, "open_url", "ok"], [2, "screenshot", "screenshot"], [3, "left_click", "declined"], [4, "zoom", "unavailable"], [5, "other", "pending"]]);
    assert.deepEqual(lines[0], { n: 1, tool: "open_url", result: "ok", in: 10, out: 20, cacheWrite: 30, cacheRead: 40, usd: 0.012346 });
    clean(lines);
    assert.equal(callTally(lines), "calls=5 open_url=1,screenshot:screenshot=1,left_click:declined=1,zoom:unavailable=1,other=1");
    // 줄 수 상한
    const many = new CallLog();
    for (let n = 1; n <= MAX_CALL_LINES + 20; n++) many.add(call(n, "wait"));
    assert.equal(many.lines().length, MAX_CALL_LINES);
  });

  await rule("1-2) 진짜 두뇌(가짜 응답): 두뇌 안에서 답한 호출(화면 다시 달라 · 없는 행동 · 도구 없음)도 종류가 남는다 — 호출 수 = 줄 수", async () => {
    // 한 걸음 안에서 두뇌가 답하는 것은 세 번까지 — 화면 다시 달라 · 없는 행동 → 클릭 / 글만 → 끝
    const fake = fakeClaude([reply([computerUse("screenshot")]), reply([computerUse("zoom", { region: [0, 0, 5, 5] })]), reply([computerUse("left_click", { coordinate: [123, 456] })]), reply([{ type: "text", text: "어린 왕자 찾는 중" } as Anthropic.ContentBlock], "end_turn"), reply([use("finish", { summary: "어린 왕자를 담았어요", receipt_label: "", receipt_value: "" })])]);
    const log = new CallLog();
    const brain = createClaudeBrain({ call: fake.call, meter: meterOf(), allow: ["books.example"], onTrace: (item) => log.add(item) });
    const click = await brain.next(inputOf([]));
    assert.equal(click.kind, "click");
    const done = await brain.next(inputOf([{ by: "agent", action: click, outcome: "ok" }]));
    assert.equal(done.kind, "done");
    const lines = log.lines();
    assert.equal(lines.length, fake.requests.length, `AI 호출 수 = 줄 수 ${JSON.stringify(lines.map((l) => l.tool + ":" + l.result))} ${fake.requests.length}`);
    assert.deepEqual(lines.map((line) => `${line.tool}:${line.result}`), ["screenshot:screenshot", "zoom:unavailable", "left_click:ok", "(end_turn):no_tool", "finish:pending"]);
    clean(lines);
  });

  await rule("1-3) 작업 서버: 실행 기록 옆에 호출 줄을 저장하고, 실행 기록을 지울 때 함께 지운다 — 운영 로그 끝 줄에 호출 셈(이름과 숫자뿐)", async () => {
    const { RunnerCore, memorySummaries } = await import("./agent-runner/remote/core");
    const key = "k".repeat(40), ledgers = new Map<string, unknown>(), logs: string[] = [], summaries = memorySummaries();
    const web = new FakeWeb({ [SHOP]: { text: "어린 왕자", elements: [{ label: "자세히 보기", kind: "link", to: AFTER }] }, [AFTER]: { text: "됐어요" } });
    const core = new RunnerCore({
      config: { runnerKey: key, allowedOrigins: [], maxConcurrent: 10, handoffTimeoutMs: 60_000, runMaxMs: 60_000, runMaxSteps: 20, runUsd: 1, dailyUsd: 5, dailyRuns: 50, summaryTtlMs: 1000, brain: "claude", verify: false, port: 0, host: "127.0.0.1" },
      log: (line: string) => { logs.push(line); }, summaries, stepDelayMs: 0,
      ledgerFor: (day: string) => ({ read: () => ledgers.get(day) ?? null, write: (value: unknown) => { ledgers.set(day, value); } }) as never,
      createDriver: async () => ({ driver: web, dispose: async () => {} }),
      createBrain: ((input: { onTrace?: (item: ClaudeTrace) => void }) => {
        let n = 0;
        const say = (tool: string, code: ResultCode) => { n++; input.onTrace?.({ type: "call", n, tool, detail: "https://books.example/search?q=어린 왕자", say: "어린 왕자", inputTokens: 1, outputTokens: 2, cacheWriteTokens: 3, cacheReadTokens: 4, usd: 0.01, runUsd: 0, totalUsd: 0 }); input.onTrace?.({ type: "result", n, status: "Current screen below.", code }); };
        const plan: Array<() => AgentAction> = [() => ({ kind: "navigate", url: SHOP }), () => ({ kind: "click", ...web.spot("자세히 보기") }), () => ({ kind: "done", summary: "됐어요" })];
        const brain: Brain = { wantsScreenshot: false, async next(): Promise<AgentAction> { say("screenshot", "screenshot"); return (plan.shift() ?? plan[0] ?? (() => ({ kind: "done", summary: "됐어요" })))(); } };
        return brain;
      }) as never,
    } as never);
    const started = await core.handle({ method: "POST", path: "/runs", headers: { "x-agent-key": key }, body: async () => ({ owner: "o".repeat(32), goal: "어린 왕자 찾아 줘", startUrl: SHOP }) });
    assert.equal(started.status, 200, JSON.stringify(started.body));
    const runId = (started.body as { runId: string }).runId;
    for (let i = 0; i < 200; i++) { const state = (await core.handle({ method: "GET", path: `/runs/${runId}`, headers: { "x-agent-key": key }, body: async () => null })).body as RunState; if (state.status !== "running") break; await new Promise((ok) => setTimeout(ok, 5)); }
    const lines = summaries.calls!(runId)!;
    assert.equal(lines?.length, 3, `호출 줄 ${JSON.stringify(lines)}`);
    assert.ok(lines.every((line) => line.tool === "screenshot" && line.result === "screenshot"));
    clean(lines);
    const end = logs.find((line) => line.startsWith(`run end run=${runId}`)) ?? "";
    assert.match(end, /calls=\d+ screenshot:screenshot=\d+/, end);
    assert.ok(!logs.join("\n").includes("어린 왕자"), "운영 로그에 화면 글 · 손님 말 없음");
    summaries.remove(runId);
    assert.equal(summaries.calls!(runId), null, "실행 기록과 함께 지운다");
  });

  await rule("1-4) 파일 저장(runs/<id>.calls.json) — 실행 기록 목록에 섞이지 않고, 지우면 함께 지워진다", async () => {
    const { fileSummaries } = await import("./agent-runner/remote/files");
    const dir = mkdtempSync(join(tmpdir(), "calls-"));
    try {
      const store = fileSummaries(dir), id = "run-0123456789abcdef0123";
      store.put({ id, owner: "o", planId: "p" } as never);
      store.putCalls!(id, [{ n: 1, tool: "screenshot", result: "screenshot", in: 1, out: 2, cacheWrite: 3, cacheRead: 4, usd: 0.01 }]);
      store.putCalls!("../evil", []);
      assert.deepEqual(readdirSync(join(dir, "runs")).sort(), [`${id}.calls.json`, `${id}.json`]);
      assert.equal(store.all().length, 1, "호출 줄은 실행 기록 목록에 섞이지 않는다");
      assert.equal(JSON.parse(readFileSync(join(dir, "runs", `${id}.calls.json`), "utf8"))[0].tool, "screenshot");
      store.remove(id);
      assert.deepEqual(readdirSync(join(dir, "runs")), []);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("agent-run-waste: 걸음별 기록 · 끝나면 finish · 승인 문 규칙 통과");
}

/* ── 가짜 Claude 도우미 ── */
let serial = 0;
const usage = (input: number, output: number, write = 0, read = 0): Anthropic.Usage => ({ input_tokens: input, output_tokens: output, cache_creation_input_tokens: write, cache_read_input_tokens: read } as unknown as Anthropic.Usage);
const use = (name: string, input: Record<string, unknown>, computer = false): Anthropic.ToolUseBlock => ({ type: "tool_use", id: `toolu_${++serial}`, name, input, ...(computer ? { toolset_name: "computer" } : {}) } as unknown as Anthropic.ToolUseBlock);
const computerUse = (name: string, input: Record<string, unknown> = {}) => use(name, input, true);
const reply = (blocks: Anthropic.ContentBlock[], stop: Anthropic.Message["stop_reason"] = "tool_use"): Anthropic.Message => ({ id: "msg", type: "message", role: "assistant", model: CLAUDE_BRAIN_MODEL, content: blocks, stop_reason: stop, stop_sequence: null, usage: usage(100, 50, 200, 5000) } as unknown as Anthropic.Message);
function fakeClaude(replies: Anthropic.Message[]) {
  const requests: Anthropic.MessageCreateParamsNonStreaming[] = [];
  const call: ClaudeCall = async (params) => { requests.push(JSON.parse(JSON.stringify(params)) as Anthropic.MessageCreateParamsNonStreaming); return replies[Math.min(requests.length - 1, replies.length - 1)]; };
  return { call, requests };
}
const meterOf = () => { const meter = new CostMeter({ store: memoryLedger(), model: CLAUDE_BRAIN_MODEL, limits: {} }); meter.begin("run-1", "시험"); return meter; };
const observation = (): Observation => ({ url: "https://books.example/item?q=어린 왕자", title: "", text: "어린 왕자", elements: [{ label: "장바구니", kind: "link", rect: { x: 0, y: 0, w: 100, h: 40 } }], focused: null });
const inputOf = (history: HistoryItem[]): BrainInput => ({ goal: "책 한 권 장바구니에 담기, 결제는 하지 않기", vault: FULL_VAULT, sealed: [], observation: observation(), history });

void main();
