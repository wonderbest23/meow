import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AgentAction, Brain, RunState } from "../lib/agent/run/types";
import { FakeWeb } from "./agent-general-fake";

/*
 * 다른 앱으로 넘겨 승인하는 로그인(QR 찍기)은 손님 휴대폰 안 브라우저에서 — 2026-12-07 사장님 결정.
 * 서버 브라우저에서 QR 로그인 화면이 뜨면 손님은 같은 휴대폰이라 그 QR 을 찍을 수 없다(화면만 보며 기다리다 시간 초과).
 * 실제 AI · 실제 사이트 · 작업 서버 0.
 *   1) 알아채기    'QR 코드를 찍어(스캔해) 로그인' 화면을 사이트 이름 없이 화면 글 · 칸 모양으로 안다.
 *                  아이디 · 비밀번호 칸이 보이는 화면(QR 은 다른 길 링크일 뿐) · 로그인이 아닌 QR · 앱 승인 알림(휴대폰으로 가는 알림 — 서버에서도 된다)은 아니다
 *   2) 넘길 수 있나 휴대폰이 이어받을 수 있는 칸(앱 안 + 기기 문 + 지금 보는 일 + 그 사이트 휴대폰 칸 열림)은 표(lib/agent/where.ts)의 모든 조합에서 정해진다.
 *                  표가 device 로 보내는 칸은 언제나 이어받을 수 있는 칸이다(서로 어긋나지 않는다)
 *   3) 엔진       서버에서 돌고 휴대폰이 이어받을 수 있으면(phoneNext) QR 로그인 화면에서 그 자리에서 끝내고 blocked{kind:"app_login"} 을 남긴다 — 두뇌를 다시 부르지 않고
 *                  화면을 넘기지 않는다. 막힌 자리는 일이 처음 연 사이트(로그인 사이트가 아님). phoneNext 가 없거나(웹 손님 — PC 에서는 찍을 수 있다) 기기에서 도는 일이면 예전 그대로
 *   4) 대화       앱 손님(기기 문 열림)이 서버 브라우저로 시작하는 일(서버에 저장된 로그인 · 기기 시작 실패)은 phoneNext 를 싣는다. 웹 손님 · 기기로 시작한 일은 싣지 않는다
 *   5) 문지기     사이트는 기기 스위치(DEVICE_BROWSER_ENABLED=1) + 운영자 문이 열려 있을 때만 phoneNext 를 작업 서버로 보낸다. 작업 서버 → 사이트로 app_login 이 넘어온다
 *   6) 이어 가기   결과 차례가 그 자리에서 휴대폰 안 브라우저로 같은 일을 다시 시작하고(처음 연 사이트에서), 손님 말은 '서버 브라우저가 막혔다'가 아니라 '휴대폰으로 로그인해야 한다'
 *   7) 작업 서버   시작 요청의 phoneNext 를 서버 브라우저 일에만 엔진에 넘긴다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");

const SHOP = "https://shop.example/";
const LOGIN = "https://accounts.example/login";
const QR_PAGE = { text: "QR코드 로그인 휴대폰 카메라로 QR코드를 스캔하면 로그인돼요. 남은 시간 4:59", elements: [{ label: "아이디로 로그인", kind: "link" as const }] };
const ID_PAGE = { text: "로그인 아이디 비밀번호 QR코드 로그인", elements: [{ label: "아이디", kind: "input" as const, inputType: "text" }, { label: "비밀번호", kind: "input" as const, inputType: "password" }, { label: "QR코드 로그인", kind: "link" as const }] };

async function main() {
  const demands = await import("../lib/agent/run/demands");
  const where = await import("../lib/agent/where");

  await rule("1) QR 로그인 화면을 화면 글 · 칸 모양으로 안다(사이트 이름 없음) — 아이디 칸이 보이는 화면 · 로그인 아닌 QR · 앱 승인 알림은 아니다", async () => {
    const { qrLoginShown } = demands;
    const el = (items: Array<{ label: string; kind?: string; inputType?: string }>) => items.map((item, index) => ({ label: item.label, kind: (item.kind ?? "button") as "button", ...(item.inputType ? { inputType: item.inputType } : {}), rect: { x: 0, y: index * 40, w: 100, h: 30 } }));
    for (const text of [
      QR_PAGE.text,
      "휴대폰으로 QR 코드를 찍어 로그인하세요",
      "앱에서 QR코드를 촬영하면 로그인이 완료됩니다",
      "로그인 · 카카오톡 앱의 코드 스캔으로 아래 QR 코드를 인식해 주세요",
      "Sign in — scan the QR code with your phone",
      "Log in by scanning this QR code with the mobile app",
    ]) assert.equal(qrLoginShown({ text, elements: el([{ label: "다른 방법으로 로그인", kind: "link" }]) }), true, text);
    assert.equal(qrLoginShown({ text: ID_PAGE.text, elements: el(ID_PAGE.elements) }), false, "아이디 · 비밀번호 칸이 보이면 그 칸으로(QR 은 다른 길 링크)");
    assert.equal(qrLoginShown({ text: "QR코드를 스캔해 로그인하세요", elements: el([{ label: "비밀번호", kind: "input", inputType: "password" }]) }), false, "비밀번호 칸이 보이면 아니다");
    assert.equal(qrLoginShown({ text: "매장 QR 코드를 스캔해 메뉴를 보세요", elements: [] }), false, "로그인이 아닌 QR");
    assert.equal(qrLoginShown({ text: "카카오톡 앱에서 로그인 요청을 승인해 주세요", elements: [] }), false, "앱 승인 알림은 휴대폰으로 간다 — 서버에서도 된다");
    assert.equal(qrLoginShown({ text: "", elements: [] }), false);
  });

  await rule("2) 휴대폰이 이어받을 수 있는 칸은 표의 모든 조합에서 정해지고, 표가 device 로 보내는 칸은 언제나 이어받을 수 있다", async () => {
    const { phoneCanTakeOver, whereToRun, allWhereInputs } = where;
    let yes = 0;
    for (const input of allWhereInputs()) {
      const can = phoneCanTakeOver(input);
      assert.equal(can, input.inApp && input.door && input.job === "now" && input.siteDevice, JSON.stringify(input));
      if (whereToRun(input).where === "device") assert.ok(can, `표가 device 로 보내는 칸: ${JSON.stringify(input)}`);
      if (can) yes++;
    }
    assert.ok(yes > 0);
    assert.equal(phoneCanTakeOver({ inApp: true, door: true, job: "scheduled", serverLogin: true, serverBlocked: false, siteDevice: true, phoneOnly: false }), false, "예약한 일 — 손님이 앱을 보고 있지 않다");
  });

  const { AgentRun } = await import("../lib/agent/run/runner") as unknown as { AgentRun: new (opts: Record<string, unknown>) => { start(): Promise<RunState>; state: RunState } };
  const brainOf = (actions: AgentAction[], calls: { n: number }): Brain => ({ wantsScreenshot: false, async next() { const action = actions[Math.min(calls.n, actions.length - 1)]; calls.n++; return action; } });
  const shopToLogin = () => new FakeWeb({ [SHOP]: { text: "가게 첫 화면", elements: [{ label: "로그인", kind: "link", to: LOGIN }] }, [LOGIN]: QR_PAGE });
  const steps: AgentAction[] = [{ kind: "navigate", url: SHOP }, { kind: "navigate", url: LOGIN }, { kind: "done", summary: "끝" }];
  const make = (web: FakeWeb, calls: { n: number }, extra: Record<string, unknown>) => new AgentRun({ id: "run-q", task: { goal: "주문 내역 확인해 줘", start: SHOP }, vault: {}, brain: brainOf(steps, calls), driver: web, allow: ["shop.example", "accounts.example"], stepDelayMs: 0, sleep: async () => {}, ...extra });

  await rule("3) 엔진 — 서버 일 + phoneNext 면 QR 로그인 화면에서 끝내고 app_login 을 남긴다(처음 연 사이트 · 두뇌 다시 안 부름 · 화면 안 넘김), 아니면 예전 그대로", async () => {
    const web = shopToLogin(), calls = { n: 0 };
    const state = await make(web, calls, { phoneNext: true }).start();
    assert.equal(state.status, "failed");
    assert.deepEqual(state.blocked && { site: state.blocked.site, kind: state.blocked.kind }, { site: "shop.example", kind: "app_login" }, "막힌 자리는 일이 처음 연 사이트");
    assert.equal(calls.n, 2, "QR 화면을 본 뒤 두뇌를 다시 부르지 않는다");
    assert.equal(state.request ?? null, null, "찍을 수 없는 QR 화면을 손님에게 넘기지 않는다");
    assert.match(state.ended ?? "", /휴대폰/);
    assert.ok(!/막았어요/.test(state.ended ?? ""), "사이트가 막은 것이 아니다");
    // 웹 손님(PC 에서 찍을 수 있다) — phoneNext 없음: 예전 그대로(이 규칙으로 끝내지 않는다)
    const plain = await make(shopToLogin(), { n: 0 }, {}).start();
    assert.notEqual(plain.blocked?.kind, "app_login", "phoneNext 가 없으면 끝내지 않는다");
    // 기기에서 도는 일 — 작업 서버가 phoneNext 를 싣지 않는다(7번 규칙). 엔진은 where 로 갈래를 타지 않는다(where-to-run 6번)
    const onDevice = await make(shopToLogin(), { n: 0 }, { where: "device" }).start();
    assert.notEqual(onDevice.blocked?.kind, "app_login", "기기에서 도는 일은 넘기지 않는다");
    // 아이디 · 비밀번호 칸이 있는 로그인 화면은 이 규칙이 아니다
    const idWeb = new FakeWeb({ [SHOP]: { text: "가게" }, [LOGIN]: ID_PAGE });
    const idRun = await make(idWeb, { n: 0 }, { phoneNext: true }).start();
    assert.notEqual(idRun.blocked?.kind, "app_login");
  });

  // 대화 start_work — 부른 것을 적는다
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const tool = TALK_TOOLS.find((item) => item.name === "start_work")!;
  const talk = async (opts: { deviceBrowser: boolean; connected?: boolean; deviceFails?: boolean }) => {
    const started: Array<Record<string, unknown>> = [], say: string[] = [];
    const ctx = {
      ownerHash: "o", planId: null, said: ["주문 내역 확인해 줘"], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하지 않는다"); } }, remoteAvailable: true, now: () => new Date("2026-12-07T03:00:00Z"), emit: () => {},
      turn: { say, question: "", cards: 0 }, deviceBrowser: opts.deviceBrowser,
      connections: async () => (opts.connected ? [{ id: "naver", connected: true }] : []),
      work: { start: async (spec: Record<string, unknown>) => { started.push(spec); if (spec.where === "device" && opts.deviceFails) return { ok: false as const, message: "x" }; return { ok: true as const, runId: `run-${started.length}` }; }, pending: async () => null, answer: async () => false },
    };
    const result = await tool.run!(ctx as never, { goal: "주문 내역 확인", plan: "주문 내역을 볼게요.", title: "주문 내역 확인", start_url: opts.connected ? "https://sell.smartstore.naver.com/" : SHOP }, "call-1") as Record<string, unknown>;
    return { result, started };
  };

  await rule("4) 대화 — 앱 손님이 서버 브라우저로 시작하는 일만 phoneNext 를 싣는다(웹 손님 · 기기로 시작한 일은 아님)", async () => {
    const connected = await talk({ deviceBrowser: true, connected: true });
    assert.equal(connected.result.where, "server", "서버에 저장된 로그인 — 서버 브라우저로");
    assert.equal(connected.started.length, 1);
    assert.equal(connected.started[0].phoneNext, true, "로그인이 풀려 QR 이 나오면 휴대폰으로 이어 가게");
    // 2026-12-08: 앱 안 지금 하는 일의 기본은 서버(대화 안 로그인 카드 먼저 — scripts/login-card-first.test.ts) — 열린 사이트도 서버 + phoneNext
    const phone = await talk({ deviceBrowser: true });
    assert.equal(phone.started.length, 1); assert.equal(phone.started[0].where, undefined); assert.equal(phone.started[0].phoneNext, true, "QR 을 만나면 휴대폰 안으로 이어 가게");
    const fellBack = await talk({ deviceBrowser: true, deviceFails: true });
    assert.deepEqual(fellBack.started.map((spec) => spec.where ?? "server"), ["server"], "기기로 시작하지 않는다");
    const webOnly = await talk({ deviceBrowser: false, connected: true });
    assert.equal(webOnly.started.length, 1); assert.equal(webOnly.started[0].phoneNext, undefined, "웹 손님 — 휴대폰 안 브라우저가 없다(PC 면 QR 을 찍을 수 있다)");
  });

  const { startAgentRun, readAgentRun } = await import("../lib/agent/remote/service");
  const { ownerAlias } = await import("../lib/agent/remote/token");
  const KEY = "k".repeat(40), identity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };

  await rule("5) 문지기 — phoneNext 는 기기 스위치 + 운영자 문이 열려 있을 때만 작업 서버로, 작업 서버의 app_login 은 사이트로 넘어온다", async () => {
    const sent: Array<Record<string, unknown>> = [];
    const deps = (env: Record<string, string>, operator: boolean) => ({
      env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, OPEN_ALL_TO_SIGNED_IN: "0", ...env },
      fetch: (async (_url: string, init: { body: string }) => { sent.push(JSON.parse(init.body)); return new Response(JSON.stringify({ runId: "run-1" }), { status: 200, headers: { "content-type": "application/json" } }); }) as unknown as typeof fetch,
      isOperator: () => operator, loadPlan: async () => null, countDailyStart: async () => true, now: () => new Date("2026-12-07T03:00:00Z"),
    });
    const body = { goal: "주문 내역 확인", startUrl: SHOP, phoneNext: true };
    await startAgentRun(identity, body, deps({ DEVICE_BROWSER_ENABLED: "1" }, true) as never);
    await startAgentRun(identity, body, deps({}, true) as never);
    await startAgentRun(identity, { ...body, phoneNext: "yes" }, deps({ DEVICE_BROWSER_ENABLED: "1" }, true) as never);
    const runs = sent.filter((item) => item.goal);
    assert.equal(runs.length, 3, JSON.stringify(sent));
    assert.equal(runs[0].phoneNext, true, "스위치 켜짐 + 운영자");
    assert.equal(runs[1].phoneNext, undefined, "스위치 꺼짐 — 싣지 않는다");
    assert.equal(runs[2].phoneNext, undefined, "true 가 아니면 싣지 않는다");
    const owner = await ownerAlias(KEY, identity.userId);
    const reply = async () => new Response(JSON.stringify({ id: "run-1", owner, recipeId: "", status: "failed", steps: [], handoff: null, result: null, ended: "x", startedAt: 1, endedAt: 2, blocked: { site: "shop.example", kind: "app_login", signal: "QR 로그인" } }), { status: 200, headers: { "content-type": "application/json" } });
    const read = await readAgentRun(identity, "run-1", { env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY }, fetch: reply as unknown as typeof fetch, isOperator: () => true, loadPlan: async () => null, countDailyStart: async () => true, now: () => new Date("2026-12-07T03:00:00Z") } as never);
    assert.deepEqual((read.body as { run: RunState }).run.blocked, { site: "shop.example", kind: "app_login", signal: "QR 로그인" });
  });

  await rule("6) 이어 가기 — 결과 차례가 처음 연 사이트에서 휴대폰 안 브라우저로 같은 일을 다시 시작하고, '막았어요'가 아니라 '휴대폰으로 로그인'이라고 말한다", async () => {
    const { reportFollowUp } = await import("../lib/talk/continue");
    const { workReport } = await import("../lib/talk/report");
    const { failLine } = await import("../lib/agent/run/fail-kinds");
    const ended = failLine("login_needs_phone", "가게가");
    const run = { id: "run-1", status: "failed" as const, result: null, ended, goal: "주문 내역 확인", title: "주문 내역 확인", steps: [], blocked: { site: "shop.example", kind: "app_login" as const, signal: "QR 로그인" } };
    const starts: Array<Record<string, unknown>> = [];
    const follow = await reportFollowUp(run, { deviceBrowser: true, startDevice: async (spec) => { starts.push(spec as Record<string, unknown>); return { ok: true as const, runId: "run-2" }; } });
    assert.equal(starts.length, 1); assert.equal(starts[0].where, "device"); assert.equal(starts[0].startUrl, SHOP);
    assert.match(String(starts[0].goal), /^주문 내역 확인 \(이어서: .*휴대폰/);
    assert.ok(!/막혀/.test(String(starts[0].goal)), "이어 가는 목표에 '막혀'가 없다");
    assert.ok(follow?.card, "작업 카드");
    const say = follow!.report.say;
    assert.match(say, /휴대폰/); assert.ok(!/막았어요|막아요/.test(say), say);
    assert.ok(!/does not let the server browser in/.test(follow!.report.state), "AI 에게도 '사이트가 막았다'고 하지 않는다");
    // 휴대폰 길이 없으면(웹) — 막혔다고 하지 않고, 서버 브라우저로 다시 하자고도 하지 않는다
    const web = workReport(run, { deviceBrowser: false })!;
    assert.ok(!/막았어요|막아요/.test(web.say), web.say);
    assert.ok(!/does not let the server browser in/.test(web.state));
  });

  await rule("7) 작업 서버 — 시작 요청의 phoneNext 를 서버 브라우저 일에만 엔진에 넘긴다", async () => {
    const core = code("scripts/agent-runner/remote/core.ts");
    assert.match(core, /phoneNext\s*=\s*raw\.phoneNext\s*===\s*true\s*&&\s*!device/);
    assert.match(core, /\.\.\.\(phoneNext \? \{ phoneNext: true \} : \{\}\)/);
  });

  await rule("8) 휴대폰 안 브라우저 — 다른 앱(로그인 승인 앱)은 손님 차례에 손님이 누른 것만 열고(scripts/device-no-app-jump.test.ts 2), Android 는 앱이 없으면 사이트가 적은 https 대신 갈 주소로(스토어로 튀지 않는다)", async () => {
    const swift = code("mobile/plugins/device-browser/ios/Sources/DeviceBrowserPlugin/DeviceBrowserPlugin.swift");
    assert.match(swift, /if Self\.customerChose\(agentTurn: agentTurn, paused: paused, [\s\S]*?\) \{\s*UIApplication\.shared\.open\(url\)\s*\}/, "iOS — 손님 차례 + 손님이 고름에만 열고, canOpenURL 을 쓰지 않는다(Info.plist LSApplicationQueriesSchemes 가 필요 없다)");
    assert.ok(!/canOpenURL/.test(swift));
    const java = code("mobile/plugins/device-browser/android/src/main/java/com/oneulstart/devicebrowser/DeviceBrowserPlugin.java");
    assert.match(java, /if \(OtherAppRule\.customerChose\(agentTurn, paused, [\s\S]*?\)\) openOtherApp\(view, url, scheme\);/);
    assert.match(java, /intent\.setComponent\(null\);\s*intent\.setSelector\(null\);/, "사이트가 이 앱 안의 화면을 부르지 못하게");
    assert.match(java, /getStringExtra\("browser_fallback_url"\)[\s\S]*openable\(back\)/, "대신 갈 주소는 https(openable)만");
    assert.ok(!/market:\/\//.test(java), "앱이 없으면 웹 화면에 남는다 — 스토어로 튀지 않는다(scripts/device-no-app-jump.test.ts 3)");
  });

  console.log(failures.length ? `\n${failures.length} rule(s) failed` : "\nall rules passed");
  if (failures.length) process.exitCode = 1;
}

void main();
