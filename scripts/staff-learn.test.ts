import assert from "node:assert/strict";
import { signLiveToken } from "../lib/agent/remote/token";
import { startAgentRun, type AgentDeps, type AgentIdentity } from "../lib/agent/remote/service";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import type { ScreenElement, ScreenRead } from "../lib/agent/run/types";
import { ACTION_KINDS } from "../lib/prefs/autonomy";
import { LEARN_LIMITS, STAFF_LEARN_ENV, STOP_ALWAYS } from "../lib/staff-learn/config";
import { draftFromRecording, playbookViolations } from "../lib/staff-learn/draft";
import { cleanLearnEvents, LEARN_VALUE_PASTED, LEARN_VALUE_PERSON, LearnRecorder, learnPage, type LearnEvent, type LearnSnapshot } from "../lib/staff-learn/record";
import { confirmLearn, finishLearn, listLearn, readLearn, uniqueName, type LearnDeps } from "../lib/staff-learn/service";
import { memoryLearnStore } from "../lib/staff-learn/store";
import { FakeSite, testSite } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type LiveSink } from "./agent-runner/remote/core";

/*
 * 직원 연결 2단계 — 한 번 보고 따라 하기(보여 주며 가르치기). 실제 AI · 실제 브라우저 · 네트워크 0(가짜 사이트 · 가짜 작업 서버 · 메모리 저장).
 * 가) 기록기: 좌표 · 크기 · 입력 글 없이 이름만 · 비밀 칸(비밀번호 · 전화 · 인증번호)은 [직접 입력] · 붙여넣기는 [붙여넣음] · 보통 칸 값은 화면이 읽은 값을 가린 뒤(메일 · 전화 · 긴 번호 · 날짜)
 * 나) 작업 서버 learn 작업: AI 두뇌를 만들지 않는다 · 시작 화면 → 곧바로 사람에게 · 넘겨받기 입력이 이름으로 적힌다 · [다 했어요] → 기록은 그 가명에게 한 번만 · 멈추면 버린다
 *     · 가짜 값(붙여 넣은 글 · 비밀 칸 글 · 친 글)이 로그 · 상태 · 요약 · 기록 어디에도 없다(설계 13 E9 · E10)
 * 다) 초안: 코드가 짓는다 · 첫 걸음은 시작 화면 · 비밀 칸 · 붙여 넣은 값 · 로그인 · 결제 · 송금(표의 hand — 최종 제출 · 담기 같은 press 는 AI 걸음, scripts/press-claims-match-table.test.ts 4)은 '사람이 해요' · 멈출 조건이 늘 있다 · 마지막 문이 좌표 · 가릴 것이 남은 글 · 모르는 종류를 거절한다
 * 라) 문 · 확정: 스위치가 꺼지면 없는 길(시작 · 마치기 모두) · 초안은 확정 전 draft · 사람이 누른 길에서만 active · 남의 것은 404 · 이름은 계정 안에서 하나 · 시작 몸통은 가명 · 주소 · 화면 크기뿐
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const SIZE = { width: 412, height: 640 };
const KEY = `runner-key-MARK-${"k".repeat(40)}`;
const ORIGIN = "https://oneulstart.com";
const OWNER = "MARK-owner-learn".padEnd(32, "x");
const PASTE_MARK = "붙여넣은-글-MARK-5521";
const SECRET_MARK = "비밀-글-MARK-9031";
const TYPED_MARK = "친-글-MARK-3307";
const COORD_KEYS = /"(x|y|w|h|rect)"\s*:/;

const el = (label: string, kind: ScreenElement["kind"], extra: Partial<ScreenElement> = {}): ScreenElement => ({ label, kind, rect: { x: 0, y: 0, w: 100, h: 40 }, ...extra });
function screen(elements: ScreenElement[], focused: number | null = null): ScreenRead {
  return { text: "", elements: elements.map((item, i) => ({ ...item, rect: { x: 10, y: 10 + i * 50, w: 200, h: 40 } })), focused };
}
const at = (i: number) => ({ x: 20, y: 20 + i * 50 });

async function main() {
  await rule("가) 기록기 — 누른 것은 이름 · 종류만(좌표 · 크기 없음) · 화면 주소는 쿼리 · 조각 · www 를 뺀다", async () => {
    const rec = new LearnRecorder(() => 1000);
    const snap: LearnSnapshot = { url: "https://www.shop.test/orders/list?token=abc#top", screen: screen([el("신규주문", "link"), el("발송처리", "button")]) };
    await rec.note({ type: "tap", ...at(1) }, async () => snap);
    const { events } = rec.finish(snap);
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], { at: 1000, page: "shop.test/orders/list", act: "tap", target: { kind: "button", label: "발송처리" } });
    assert.ok(!COORD_KEYS.test(JSON.stringify(events)), "좌표 칸 없음");
    assert.equal(learnPage("https://shop.test/user/hong@example.com/orders/1234567890"), "shop.test/user/[메일]/orders/[번호]", "경로의 메일 · 긴 번호도 가린다");
    assert.equal(learnPage("javascript:alert(1)"), "");
  });

  await rule("가) 기록기 — 입력 글은 보지 않는다 · 칸을 떠날 때 화면이 읽은 값을 가린 뒤 · 비밀 칸 · 전화 칸은 [직접 입력] · 붙여넣기는 [붙여넣음]", async () => {
    const rec = new LearnRecorder(() => 1000);
    let fields = [el("메모", "input", { inputType: "text", name: "memo", value: "" }), el("비밀번호", "input", { inputType: "password", name: "pw", value: "" }), el("연락처", "input", { inputType: "text", name: "contact", value: "" }), el("송장번호", "input", { inputType: "text", value: "" }), el("저장", "button", { submit: true })];
    let focused: number | null = null;
    const read = async (): Promise<LearnSnapshot> => ({ url: "https://shop.test/form", screen: screen(fields, focused) });
    // 메모 칸: 누르고 친 글(화면 값에는 메일 · 날짜가 섞여 있다)
    await rec.note({ type: "tap", ...at(0) }, read); focused = 0;
    await rec.note({ type: "text", text: TYPED_MARK }, read);
    fields = fields.map((item, i) => (i === 0 ? { ...item, value: "hong@example.com 에게 2026-12-10 발송" } : item));
    // 비밀번호 칸
    await rec.note({ type: "tap", ...at(1) }, read); focused = 1;
    await rec.note({ type: "text", text: SECRET_MARK }, read);
    // 연락처 칸(전화 이름) — 값이 화면에 있어도 적지 않는다
    await rec.note({ type: "tap", ...at(2) }, read); focused = 2;
    fields = fields.map((item, i) => (i === 2 ? { ...item, value: "010-1234-5678" } : item));
    await rec.note({ type: "text", text: "010" }, read);
    // 송장번호 칸에 붙여넣기
    await rec.note({ type: "tap", ...at(3) }, read); focused = 3;
    await rec.note({ type: "paste", text: PASTE_MARK }, read);
    fields = fields.map((item, i) => (i === 3 ? { ...item, value: PASTE_MARK } : item));
    await rec.note({ type: "key", key: "Enter" }, read);
    const { events } = rec.finish(await read());
    const fills = events.filter((event) => event.act === "fill");
    assert.deepEqual(fills.map((event) => [event.target?.label, event.value]), [["메모", "[메일] 에게 [날짜] 발송"], ["비밀번호", LEARN_VALUE_PERSON], ["연락처", LEARN_VALUE_PERSON], ["송장번호", LEARN_VALUE_PASTED]]);
    assert.deepEqual(events.filter((event) => event.act === "key").map((event) => [event.key, event.target?.label]), [["Enter", "송장번호"]]);
    const text = JSON.stringify(events);
    for (const mark of [TYPED_MARK, SECRET_MARK, PASTE_MARK, "010-1234-5678", "hong@example.com"]) assert.ok(!text.includes(mark), `기록에 없다: ${mark}`);
    assert.ok(!COORD_KEYS.test(text), "좌표 칸 없음");
  });

  await rule("가) 받는 쪽 — 같은 규칙으로 다시 짓는다(모르는 동작 · 가릴 것이 남은 글 · 비밀 칸의 진짜 값 · 상한 넘는 줄은 버린다)", () => {
    const good: LearnEvent = { at: 1, page: "shop.test", act: "tap", target: { kind: "button", label: "저장" } };
    const raw = [good, { ...good, act: "drag" }, { ...good, target: { kind: "button", label: "hong@example.com" } }, { at: 2, page: "shop.test", act: "fill", target: { kind: "input", label: "비밀번호", type: "password" }, value: "pw-123" }, { ...good, x: 10, target: { ...good.target, rect: { x: 1 } } }];
    const { events, dropped } = cleanLearnEvents(raw);
    assert.equal(events.length, 2, "좋은 줄 · 좌표 칸이 붙은 줄은 다시 지어 좌표 없이");
    assert.ok(!COORD_KEYS.test(JSON.stringify(events)));
    assert.equal(dropped, 3);
    assert.equal(cleanLearnEvents(Array.from({ length: LEARN_LIMITS.events + 5 }, () => good)).events.length, LEARN_LIMITS.events, "줄 상한");
  });

  await rule("나) 작업 서버 learn — AI 두뇌 0번 · 사람에게 곧바로 · 입력이 이름으로 적힘 · 기록은 그 가명에게 한 번만 · 가짜 값이 어디에도 없음", async () => {
    const h = harness();
    const id = await h.start({ owner: OWNER, kind: "learn", startUrl: "https://apply.test/", viewport: SIZE, allowSave: false });
    await h.until(id, "needs_human");
    assert.equal(h.brains, 0, "AI 두뇌를 만들지 않는다");
    const site = h.sites[0];
    const a = await h.attach(id);
    a.session.onMessage({ type: "input", input: { type: "tap", ...(await h.spot(site, "아이디")) } });
    a.session.onMessage({ type: "input", input: { type: "text", text: TYPED_MARK } });
    a.session.onMessage({ type: "input", input: { type: "tap", ...(await h.spot(site, "비밀번호")) } });
    a.session.onMessage({ type: "input", input: { type: "paste", text: SECRET_MARK } });
    a.session.onMessage({ type: "input", input: { type: "tap", ...(await h.spot(site, "로그인")) } });
    for (let i = 0; i < 40; i++) await tick();
    a.session.onMessage({ type: "resume" });
    await h.until(id, "done");
    const take = (owner: string) => h.core.handle({ method: "POST", path: `/runs/${id}/recording`, headers: { "x-agent-key": KEY }, body: async () => ({ owner }) });
    assert.equal((await take("someone-else".padEnd(32, "y"))).status, 404, "남의 가명이면 없음");
    const got = await take(OWNER);
    assert.equal(got.status, 200);
    const body = got.body as { events: LearnEvent[]; start: string };
    // 보통 칸의 값은 화면이 읽은 값(가린 뒤)으로만 · 비밀 칸은 표시뿐
    assert.deepEqual(body.events.map((event) => [event.act, event.target?.label, event.value ?? null]), [["fill", "아이디", TYPED_MARK], ["fill", "비밀번호", LEARN_VALUE_PERSON], ["tap", "로그인", null]]);
    assert.equal(body.start, "apply.test");
    assert.equal((await take(OWNER)).status, 404, "한 번 내주면 지운다");
    const outside = JSON.stringify({ logs: h.logs, summaries: h.summaries.all(), sent: a.got.filter((message) => message.event !== "frame") });
    for (const mark of [TYPED_MARK, SECRET_MARK]) assert.ok(!outside.includes(mark), `로그 · 상태 · 요약 · 기기로 가는 것에 없다: ${mark}`);
    assert.ok(!JSON.stringify(body.events).includes(SECRET_MARK), "기록에 비밀 칸 글 없음");
    assert.ok(!COORD_KEYS.test(JSON.stringify(body.events)), "기록에 좌표 없음");
    assert.ok(h.logs.some((line) => line.includes(`run start run=${id} learn=demo`)));
  });

  await rule("나) 작업 서버 learn — 멈추면 기록을 버린다 · 시작 주소 규칙(내부 주소 · https 아님 400) · 기기 브라우저로는 열지 않는다", async () => {
    const h = harness();
    const id = await h.start({ owner: OWNER, kind: "learn", startUrl: "https://apply.test/", viewport: SIZE, allowSave: false });
    await h.until(id, "needs_human");
    await h.core.handle({ method: "POST", path: `/runs/${id}/stop`, headers: { "x-agent-key": KEY }, body: async () => null });
    await h.until(id, "stopped");
    assert.equal((await h.core.handle({ method: "POST", path: `/runs/${id}/recording`, headers: { "x-agent-key": KEY }, body: async () => ({ owner: OWNER }) })).status, 404);
    for (const startUrl of ["http://169.254.169.254/", "file:///etc/passwd", "", "about:blank"]) {
      const reply = await h.core.handle({ method: "POST", path: "/runs", headers: { "x-agent-key": KEY }, body: async () => ({ owner: OWNER, kind: "learn", startUrl, viewport: SIZE }) });
      assert.equal(reply.status, 400, startUrl);
    }
    const device = await h.core.handle({ method: "POST", path: "/runs", headers: { "x-agent-key": KEY }, body: async () => ({ owner: OWNER, kind: "learn", startUrl: "https://apply.test/", where: "device", viewport: SIZE }) });
    assert.equal(device.status, 400);
  });

  const recording: LearnEvent[] = [
    { at: 1, page: "shop.test/login", act: "fill", target: { kind: "input", label: "아이디", type: "text" }, value: "shop-owner" },
    { at: 2, page: "shop.test/login", act: "fill", target: { kind: "input", label: "비밀번호", type: "password" }, value: LEARN_VALUE_PERSON },
    { at: 3, page: "shop.test/login", act: "tap", target: { kind: "button", label: "로그인", submit: true, secretForm: true } },
    { at: 4, page: "shop.test/orders", act: "tap", target: { kind: "link", label: "신규주문" } },
    { at: 5, page: "shop.test/orders/[번호]", act: "fill", target: { kind: "input", label: "송장번호", type: "text" }, value: LEARN_VALUE_PASTED },
    { at: 6, page: "shop.test/orders/[번호]", act: "key", target: null, key: "Tab" },
    { at: 7, page: "shop.test/orders/[번호]", act: "tap", target: { kind: "button", label: "결제하기" } },
    { at: 8, page: "shop.test/orders/[번호]", act: "tap", target: { kind: "button", label: "발송처리" } },
  ];

  await rule("다) 초안 — 코드가 짓는다 · 첫 걸음은 시작 화면 · 사람 몫(비밀 칸 · 붙여 넣은 값 · 로그인 · 결제) · 멈출 조건 · 마지막 문 통과", () => {
    const draft = draftFromRecording(recording, { name: "아침 주문 발송", start: "shop.test/login" })!;
    assert.ok(draft);
    const { steps } = draft.body;
    assert.equal(steps[0].line, "'shop.test/login' 열기");
    assert.equal(steps.length, 1 + recording.length - 1, "Tab 은 걸음이 아니다");
    const by = Object.fromEntries(steps.map((step) => [step.clue || step.line, [step.kind, step.by, step.input]]));
    assert.deepEqual(by["비밀번호"], ["auth", "person", "person"]);
    assert.deepEqual(by["로그인"], ["auth", "person", "none"]);
    assert.deepEqual(by["송장번호"], ["fill", "person", "ask"]);
    assert.deepEqual(by["결제하기"], ["pay", "person", "none"]);
    assert.deepEqual(by["신규주문"], ["look", "ai", "none"]);
    assert.deepEqual(by["아이디"], ["fill", "ai", "sample"]);
    for (const step of steps) assert.ok(Object.hasOwn(ACTION_KINDS, step.kind));
    assert.ok(draft.body.stops.includes(STOP_ALWAYS));
    assert.deepEqual(draft.body.sites, ["shop.test"]);
    assert.equal(draft.body.trigger.kind, "request");
    assert.deepEqual(playbookViolations(draft.name, draft.body), []);
    assert.equal(draftFromRecording([], { name: "빈 것", start: "shop.test" }), null, "걸음이 없으면 초안 없음");
  });

  await rule("다) 마지막 문 — 좌표 칸 · 가릴 것이 남은 글 · 모르는 종류 · 사람 몫을 ai 로 · 멈출 조건 빠짐 · 모르는 칸은 거절", () => {
    const draft = draftFromRecording(recording, { name: "아침 주문 발송", start: "shop.test/login" })!;
    const broken = (patch: (body: Record<string, unknown> & typeof draft.body) => void) => { const body = structuredClone(draft.body) as Record<string, unknown> & typeof draft.body; patch(body); return playbookViolations(draft.name, body); };
    assert.ok(broken((b) => { (b.steps[1] as Record<string, unknown>).rect = { x: 1, y: 2 }; }).length, "좌표");
    assert.ok(broken((b) => { b.steps[1].sample = "010-1234-5678"; }).length, "전화");
    assert.ok(broken((b) => { b.steps[1].line = "카드 4111 1111 1111 1111 넣기"; }).length, "카드");
    assert.ok(broken((b) => { b.steps[1].kind = "hack" as never; }).length, "모르는 종류");
    assert.ok(broken((b) => { b.steps.find((step) => step.kind === "pay")!.by = "ai"; }).length, "결제를 ai 로");
    assert.ok(broken((b) => { b.stops = []; }).length, "멈출 조건");
    assert.ok(broken((b) => { b.screenshot = "data"; }).length, "그림 칸");
    assert.ok(playbookViolations("hong@example.com 업무", draft.body).length, "이름에 메일");
  });

  await rule("라) 문 · 확정 — 스위치 꺼짐 404 · 초안은 draft · 사람이 누른 길에서만 active · 남의 것 404 · 이름은 하나 · 기록이 없으면 404", async () => {
    const store = memoryLearnStore();
    const me: AgentIdentity = { userId: "u-1", email: "a@test", ownerHash: "hash-1" };
    const other: AgentIdentity = { userId: "u-2", email: "b@test", ownerHash: "hash-2" };
    let taken = 0;
    const deps = (on: boolean): LearnDeps => ({ env: on ? { [STAFF_LEARN_ENV]: "1" } : {}, sees: () => true, store: () => store, now: () => new Date("2026-12-06T03:00:00Z"), take: async (_who, runId) => { taken++; return runId === "run-ok" ? { status: 200, body: { events: recording, truncated: false, start: "shop.test/login" } } : { status: 404, body: { error: { code: "AGENT_RUN_NOT_FOUND", message: "" } } }; } });
    assert.equal((await finishLearn(me, { runId: "run-ok", name: "아침 주문" }, deps(false))).status, 404, "꺼짐");
    assert.equal((await listLearn(me, deps(false))).status, 404);
    assert.equal(taken, 0, "꺼져 있으면 작업 서버를 부르지 않는다");
    assert.equal((await finishLearn(null, { runId: "run-ok", name: "아침 주문" }, deps(true))).status, 401);
    assert.equal((await finishLearn(me, { runId: "run-gone", name: "아침 주문" }, deps(true))).status, 404);
    assert.equal((await finishLearn(me, { runId: "run-ok", name: "hong@example.com" }, deps(true))).status, 400, "이름에 메일");
    const first = await finishLearn(me, { runId: "run-ok", name: "아침 주문" }, deps(true));
    assert.equal(first.status, 200);
    const saved = (first.body as { playbook: { id: string; status: string; name: string } }).playbook;
    assert.equal(saved.status, "draft", "초안");
    const second = await finishLearn(me, { runId: "run-ok", name: "아침 주문" }, deps(true));
    assert.equal((second.body as { playbook: { name: string } }).playbook.name, "아침 주문 2", "이름은 하나");
    assert.equal(uniqueName("가".repeat(40), ["가".repeat(40)]).length, 40);
    assert.equal((await readLearn(other, saved.id, deps(true))).status, 404, "남의 것");
    assert.equal((await confirmLearn(other, saved.id, deps(true))).status, 404);
    const confirmed = await confirmLearn(me, saved.id, deps(true));
    assert.equal((confirmed.body as { playbook: { status: string } }).playbook.status, "active");
    assert.equal(((await listLearn(me, deps(true))).body as { items: unknown[] }).items.length, 2);
    assert.equal(((await listLearn(other, deps(true))).body as { items: unknown[] }).items.length, 0);
  });

  await rule("라) 시작 길 — 스위치가 꺼지면 403 · 켜지면 작업 서버로 가는 것은 가명 · 종류 · 시작 주소 · 화면 크기 · allowSave 뿐 · 기기 브라우저 400", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const deps = (on: boolean): AgentDeps => ({
      env: { AGENT_RUNNER_URL: "https://runner.test", AGENT_RUNNER_KEY: KEY, ...(on ? { [STAFF_LEARN_ENV]: "1" } : {}), OPEN_ALL_TO_SIGNED_IN: "1" },
      isOperator: () => false, loadPlan: async () => null, countDailyStart: async () => true,
      fetch: (async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ runId: "run-abc", saveOff: true }), { status: 200 }); }) as unknown as typeof fetch,
    });
    const me: AgentIdentity = { userId: "u-1", email: "a@test", ownerHash: "hash-1" };
    assert.equal((await startAgentRun(me, { kind: "learn", startUrl: "https://shop.test/" }, deps(false))).status, 403);
    assert.equal((await startAgentRun(me, { kind: "learn", startUrl: "https://shop.test/", where: "device" }, deps(true))).status, 400);
    assert.equal((await startAgentRun(me, { kind: "learn", startUrl: "http://10.0.0.1/" }, deps(true))).status, 400);
    const ok = await startAgentRun(me, { kind: "learn", startUrl: "https://shop.test/", viewport: SIZE, planId: "p-1", goal: "몰래", vault: { bizName: "x" } }, deps(true));
    assert.equal(ok.status, 200);
    assert.deepEqual(Object.keys(sent[sent.length - 1]).sort(), ["allowSave", "kind", "owner", "startUrl", "viewport"]);
  });

  await rule("마) 화면 · 길 — 꺼지면 입구 · 화면이 없다 · 길은 서비스 문만 지난다 · 확정은 초안 화면의 누름에서만 · AI 를 부르지 않는다 · 화면 글은 번역 표", async () => {
    const { readFileSync, readdirSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const ROOT = new URL("..", import.meta.url).pathname;
    const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
    const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    // 스위치가 꺼지면 화면 문도 닫힌다(넘겨받은 판정이 참이어도)
    const { staffLearnOn } = await import("../lib/staff-learn/config");
    assert.equal(staffLearnOn({ sees: true, env: {} }), false, "꺼짐");
    assert.equal(staffLearnOn({ sees: false, env: { [STAFF_LEARN_ENV]: "1" } }), false, "판정이 거짓");
    assert.equal(staffLearnOn({ sees: true, env: { [STAFF_LEARN_ENV]: "1" } }), true);
    // 사람 탭 입구 — on 이 거짓이면 아무것도 그리지 않는다 · 사람 탭은 스위치 판정을 그대로 넘긴다
    assert.match(code("app/plan/people/LearnEntry.tsx"), /on \? <StaffLearnEntry \/> : null/);
    assert.match(code("app/plan/people/page.tsx"), /learn=\{staffLearnPageOn\(gate\.sees\)\}/);
    assert.match(code("lib/staff-learn/server.ts"), /staffLearnPageOn = \(sees: boolean\) => staffLearnOn\(\{ sees \}\)/);
    for (const page of ["app/plan/people/learn/page.tsx", "app/plan/people/learn/[id]/page.tsx"]) assert.match(code(page), /if \(!staffLearnPageOn\(gate\.sees\)[^\n]*\) notFound\(\);/, `${page}: 꺼지면 없는 화면`);
    // 길 — /api/people/learn* 은 서비스 문(learnGate 를 지나는 함수)과 서버 연결(learnDeps)만 부른다 · 쓰는 길은 다른 사이트에서 막힌다
    const routes: string[] = [];
    const walk = (dir: string) => { for (const name of readdirSync(join(ROOT, dir))) { const path = `${dir}/${name}`; if (statSync(join(ROOT, path)).isDirectory()) walk(path); else if (name === "route.ts") routes.push(path); } };
    walk("app/api/people/learn");
    assert.deepEqual(routes.sort(), ["app/api/people/learn/[id]/confirm/route.ts", "app/api/people/learn/[id]/route.ts", "app/api/people/learn/route.ts"]);
    for (const path of routes) {
      const src = code(path);
      assert.match(src, /learnDeps\)/, `${path}: 서버 연결로 서비스를 부른다`);
      assert.ok(!/lib\/llm|anthropic|completeJson|talkModelCall/.test(src), `${path}: AI 를 부르지 않는다`);
      for (const m of src.matchAll(/export async function (POST|DELETE)[\s\S]*?\n}/g)) assert.match(m[0], /crossSiteBlocked\(request\)/, `${path} ${m[1]}: 다른 사이트 막기`);
    }
    assert.ok(!/lib\/llm|anthropic|completeJson/.test(code("lib/staff-learn/server.ts")), "서버 연결도 AI 를 부르지 않는다");
    // 확정 — 확정 길(POST …/confirm)을 부르는 화면은 초안 화면 하나(누름 처리기 안) · 대화 도구 · 대화 엔진은 이 기능을 모른다
    const screens = ["app/plan/people/learn/Learn.tsx", "app/plan/people/learn/[id]/LearnItem.tsx", "app/plan/people/LearnEntry.tsx", "app/plan/people/learn/loading.tsx", "app/plan/people/learn/[id]/loading.tsx"];
    for (const path of screens) assert.equal(/\/confirm`/.test(code(path)), path.endsWith("LearnItem.tsx"), `${path}: 확정 길`);
    assert.match(code("app/plan/people/learn/[id]/LearnItem.tsx"), /onClick=\{\(\) => void confirm\(\)\} data-staff-learn-confirm/);
    for (const path of ["lib/talk/tools.ts", "lib/schedule/tool.ts"]) assert.ok(!/staff-learn|confirmLearn|people\/learn/.test(read(path)), `${path}: 대화 도구에 가르치기 길이 없다`);
    // 화면 글 — 한국어를 직접 적지 않고 번역 표에서(learn.* 열쇠는 다섯 언어 모두)
    const HANGUL = /[가-힯]/;
    for (const path of screens) assert.ok(!HANGUL.test(code(path)), `${path}: 한국어 직접 적기 없음`);
    const { CATALOGS } = await import("../lib/i18n");
    const keys = Object.keys(CATALOGS.ko).filter((key) => key.startsWith("learn."));
    assert.ok(keys.length >= 30, "learn.* 열쇠");
    const used = screens.map(code).join("\n") + code("app/plan/people/learn/page.tsx");
    for (const key of keys) assert.ok(used.includes(`"${key}"`), `${key}: 쓰지 않는 열쇠`);
  });

  if (failures.length) { console.log(`\nstaff-learn: ${failures.length}개 실패`); process.exit(1); }
  console.log("staff-learn: 기록기(이름만 · 비밀 · 붙여넣기 표시) · 받는 쪽 다시 짓기 · 작업 서버 learn(AI 0 · 한 번만 · 멈추면 버림) · 초안 · 마지막 문 · 문 · 확정 · 시작 길 · 화면 · 길 통과");
}

function harness() {
  const read = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "sk-ant-MARK", AGENT_ALLOWED_ORIGINS: ORIGIN });
  assert.ok(read.ok);
  const logs: string[] = [];
  const clock = { at: Date.parse("2026-12-06T03:00:00Z") };
  const summaries = memorySummaries();
  const sites: FakeSite[] = [];
  const ledger = memoryLedger();
  let brains = 0;
  const core = new RunnerCore({
    config: read.config, log: (line) => logs.push(line), summaries, stepDelayMs: 0,
    ledgerFor: () => ledger,
    now: () => clock.at,
    schedule: () => () => {},
    createDriver: async () => { const site = testSite({ login: true } as never); sites.push(site); return { driver: site, dispose: async () => {} }; },
    createBrain: () => { brains++; return createScriptedBrain(); },
  });
  const state = async (id: string) => (await core.handle({ method: "GET", path: `/runs/${id}`, headers: { "x-agent-key": KEY }, body: async () => null })).body as { status: string };
  const until = async (id: string, status: string) => { for (let i = 0; i < 3000; i++) { if ((await state(id)).status === status) return; await tick(); } throw new Error(`${status} 가 되지 않았어요: ${(await state(id)).status}`); };
  const start = async (body: Record<string, unknown>) => {
    const reply = await core.handle({ method: "POST", path: "/runs", headers: { "x-agent-key": KEY }, body: async () => body });
    assert.equal(reply.status, 200, JSON.stringify(reply.body));
    return String((reply.body as { runId: string }).runId);
  };
  const attach = async (id: string) => {
    const auth = await core.authorizeLive({ path: `/runs/${id}/live`, token: await signLiveToken(KEY, { runId: id, owner: OWNER }, Math.floor(clock.at / 1000)), origin: ORIGIN });
    assert.ok(auth.ok);
    const got: Array<{ event: string; data: unknown }> = [];
    const sink: LiveSink = { send: (message) => { got.push(message); }, close: () => {} };
    return { session: core.attach(id, auth.exp, sink), got };
  };
  const spot = async (site: FakeSite, label: string) => { const found = (await site.readAll()).elements.find((item) => item.label === label)!; return { x: (found.rect.x + 5) / SIZE.width, y: (found.rect.y + 5) / SIZE.height }; };
  return { core, logs, summaries, sites, start, until, attach, spot, get brains() { return brains; } };
}

void main();
