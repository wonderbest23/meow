import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙 시험 — 로그인해야 보이는 화면 지켜보기(표 lib/rules/wait-wake.json 의 확인 길 session).
 * 작업 서버 쪽(scripts/agent-runner/remote/watch.ts · core.ts POST /watch)과 오늘창업 서버 쪽(lib/wait/session-probe.ts) — 실제 브라우저 · 실제 사이트 · 실제 AI 없음.
 *   ① 금고 꺼내 쓰기 그대로: 그 사이트에 손님이 맡겨 둔 로그인 상태(session)가 있을 때만 브라우저를 연다. 금고가 없음 · 허락 기간 끝(금고 API 가 거절) ·
 *      그 사이트 것이 없음 · 꺼내다 실패 → 막힘(login) — 브라우저를 열지 않는다. 아이디 · 비밀번호를 칸에 넣지 않는다(지켜보기는 글자를 치지 않는다)
 *   ② 읽기만: 화면 글을 코드가 견준다(lib/wait/probes.ts judgePage — 공개 화면 길과 같은 함수). AI · 두뇌를 부르지 않는다. 끝나면 브라우저를 늘 닫는다
 *   ③ 작업 서버 길: 열쇠 없으면 401 · 모양이 틀리면 400 · 동시 상한이면 429(확인으로 세지 않음) · 답은 판정만(화면 글 · 주소 없음)
 *   ④ 오늘창업 서버 길: 금고를 쓸 수 있는 계정(맡긴 일의 금고와 같은 문 — agentAccess "operator")만 작업 서버에 묻는다. 묻는 것은 가명 · 주소 · 조건 · 번호뿐.
 *      예전 작업 서버(404) → 지금처럼 막힘(login) · 바쁨(429) → 다음에 · 그 밖 → 막힘(network). 하루 맡긴 일 장부 · 일 시작 길을 쓰지 않는다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

(async () => {
  const { watchOnce, cleanWatch } = await import("./agent-runner/remote/watch");
  const { RunnerCore } = await import("./agent-runner/remote/core");
  const { sessionProbe } = await import("../lib/wait/session-probe");
  type SealedAccess = import("../lib/agent/run/types").SealedAccess;
  type Wait = import("../lib/wait/machine").Wait;

  const URL_ = "https://example.com/my/reservations";
  const TEST = { type: "appears" as const, text: "예약가능" };

  function fakeSealed(refs: Array<{ id: string; site: string; kind: string; label: string }> | Error, used: string[] = [], useFails = false): SealedAccess {
    return {
      refs: async () => { if (refs instanceof Error) throw refs; return refs as never; },
      use: async (refId, part, sink) => { used.push(`${refId}:${part}`); if (useFails) throw new Error("vault closed"); await sink("cookie-bundle"); },
      saveSession: async () => { throw new Error("지켜보기는 저장하지 않는다"); },
    };
  }
  function fakeBrowser(page: { text: string; password?: boolean; status?: number | null; gotoFails?: boolean }) {
    const calls: string[] = [];
    let disposed = 0;
    const driver = {
      lastStatus: page.status ?? 200,
      async goto(url: string) { calls.push(`goto ${url}`); if (page.gotoFails) throw new Error("net"); },
      async read() { calls.push("read"); return { text: page.text, elements: page.password ? [{ label: "비밀번호", kind: "input" as const, inputType: "password" }] : [], focused: null }; },
      async url() { return URL_; },
      async title() { return "내 예약"; },
      async restoreSession(data: string, site: string) { calls.push(`restore ${site} ${data.length}`); },
      async type() { calls.push("type"); }, async key() { calls.push("key"); }, async click() { calls.push("click"); },
    };
    return { calls, disposed: () => disposed, open: async () => { calls.push("open"); return { driver, dispose: async () => { disposed += 1; } }; } };
  }
  const SESSION = { id: "ref-1", site: "example.com", kind: "session", label: "example.com 로그인" };

  // ① 금고 꺼내 쓰기 그대로 — 없거나 막히면 브라우저를 열지 않는다
  for (const [why, sealed] of [
    ["금고 없음", undefined],
    ["허락 기간 끝 · 접근 꺼짐(금고 API 거절)", fakeSealed(new Error("금고 접근이 꺼져 있어요"))],
    ["그 사이트 로그인 상태 없음", fakeSealed([{ id: "ref-2", site: "other.example", kind: "session", label: "다른 곳" }])],
    ["아이디 · 비밀번호만 있음(지켜보기는 칸에 넣지 않는다)", fakeSealed([{ id: "ref-3", site: "example.com", kind: "login", label: "example.com 로그인" }])],
  ] as const) {
    const browser = fakeBrowser({ text: "예약가능" });
    assert.deepEqual(await watchOnce({ url: URL_, test: TEST }, { sealed, open: browser.open }), { state: "blocked", reason: "login" }, why);
    assert.deepEqual(browser.calls, [], `${why}: 브라우저를 열지 않는다`);
  }
  {
    const used: string[] = [];
    const browser = fakeBrowser({ text: "예약가능" });
    assert.deepEqual(await watchOnce({ url: URL_, test: TEST }, { sealed: fakeSealed([SESSION], used, true), open: browser.open }), { state: "blocked", reason: "login" }, "꺼내다 실패(기간 끝)");
    assert.equal(browser.disposed(), 1, "열었으면 닫는다");
  }
  // ② 읽기만 — 로그인 상태를 되돌리고 그 주소를 읽어 코드가 견준다
  {
    const used: string[] = [];
    const browser = fakeBrowser({ text: "내 예약 · 예약가능 1석" });
    assert.deepEqual(await watchOnce({ url: URL_, test: TEST }, { sealed: fakeSealed([SESSION], used), open: browser.open }), { state: "met" });
    assert.deepEqual(used, ["ref-1:session"], "꺼내 쓰는 것은 그 사이트 로그인 상태 하나뿐");
    assert.deepEqual(browser.calls, ["open", `restore example.com ${"cookie-bundle".length}`, `goto ${URL_}`, "read"], "되돌리기 → 그 주소 → 읽기, 글자 치기 · 누르기 없음");
    assert.equal(browser.disposed(), 1);
  }
  const verdict = async (page: Parameters<typeof fakeBrowser>[0], test: typeof TEST | { type: "below"; value: number } = TEST) => {
    const browser = fakeBrowser(page);
    const out = await watchOnce({ url: URL_, test }, { sealed: fakeSealed([SESSION]), open: browser.open });
    assert.equal(browser.disposed(), 1, "늘 닫는다");
    assert.ok(!browser.calls.some((call) => /^(type|key|click)$/.test(call)), "글자 치기 · 누르기 없음");
    return out;
  };
  assert.deepEqual(await verdict({ text: "매진" }), { state: "not_yet" });
  assert.deepEqual(await verdict({ text: "최저가 45,000원" }, { type: "below", value: 50000 }), { state: "met" });
  assert.deepEqual(await verdict({ text: "아이디 비밀번호 로그인", password: true }), { state: "blocked", reason: "login" }, "로그인 상태가 끝났으면(비밀번호 칸) 막힘 — 칸에 넣지 않는다");
  assert.deepEqual(await verdict({ text: "Access Denied", status: 403 }), { state: "blocked", reason: "site_blocked" });
  assert.deepEqual(await verdict({ text: "error", status: 500 }), { state: "blocked", reason: "http" });
  assert.deepEqual(await verdict({ text: "" }), { state: "blocked", reason: "unreadable" });
  assert.deepEqual(await verdict({ text: "x", gotoFails: true }), { state: "blocked", reason: "network" });

  const watchCode = strip(read("scripts/agent-runner/remote/watch.ts"));
  for (const word of ["claude-brain", "createBrain", "Brain", "anthropic", "llm", ".type(", ".key(", ".click(", "saveSession", "putLogin", "\"password\"", "\"username\""]) assert.ok(!watchCode.includes(word), `지켜보기 코드에 '${word}' 없음(AI · 글자 치기 · 저장 없음)`);
  assert.match(watchCode, /judgePage\(/, "공개 화면 길과 같은 견주기 함수");

  // 모양 검사 — 가명 · 번호 · https 공개 주소 · 네 가지 조건만
  const ok = { owner: "o".repeat(32), watchId: "wait-0123456789abcdef", url: URL_, test: TEST };
  assert.ok(cleanWatch(ok));
  for (const [why, bad] of [
    ["가명 모양", { ...ok, owner: "me@example.com" }], ["번호 모양", { ...ok, watchId: "../x" }], ["http", { ...ok, url: "http://example.com/a" }],
    ["내부 주소", { ...ok, url: "https://127.0.0.1/admin" }], ["조건", { ...ok, test: { type: "script", text: "x" } }], ["조건 글 비밀", { ...ok, test: { type: "appears", text: "비밀번호 1234abcd!!" } }],
  ] as const) assert.equal(cleanWatch(bad), null, why);

  // ③ 작업 서버 길 — POST /watch
  {
    const key = "k".repeat(40);
    let opened = 0;
    const sealedOwners: string[] = [];
    const core = new RunnerCore({
      config: { runnerKey: key, allowedOrigins: [], maxConcurrent: 1, handoffTimeoutMs: 60_000, runMaxMs: 60_000, runMaxSteps: 20, runUsd: 1, dailyUsd: 5, dailyRuns: 50, summaryTtlMs: 1000, brain: "claude", verify: false, port: 0, host: "127.0.0.1" },
      log: () => {}, summaries: { get: () => null, put: () => {}, prune: () => 0 } as never,
      ledgerFor: () => ({ read: () => null, write: () => {} }) as never,
      createDriver: async () => { opened += 1; return { driver: (await fakeBrowser({ text: "예약가능" }).open()).driver as never, dispose: async () => {} }; },
      createBrain: (() => { throw new Error("지켜보기는 두뇌를 만들지 않는다"); }) as never,
      sealedFor: (owner: string, runId?: string) => { sealedOwners.push(`${owner}:${runId}`); return fakeSealed([SESSION]); },
    } as never);
    const post = (body: unknown, headers: Record<string, string> = { "x-agent-key": key }) => core.handle({ method: "POST", path: "/watch", headers, body: async () => body });
    assert.equal((await post(ok, {})).status, 401, "열쇠 없으면 401");
    assert.equal((await post({ ...ok, url: "http://x" })).status, 400);
    const reply = await post(ok);
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, { state: "met" }, "답은 판정만(화면 글 · 주소 · 금고 항목 없음)");
    assert.deepEqual(sealedOwners, [`${ok.owner}:${ok.watchId}`], "금고 사용 기록의 '어느 작업' = 기다림 번호");
    assert.equal(opened, 1);
    // 동시 상한 — 실행 중인 일 · 지켜보기가 자리를 다 쓰면 429(다음 차례에)
    const slow = new RunnerCore({
      config: { runnerKey: key, allowedOrigins: [], maxConcurrent: 1, handoffTimeoutMs: 60_000, runMaxMs: 60_000, runMaxSteps: 20, runUsd: 1, dailyUsd: 5, dailyRuns: 50, summaryTtlMs: 1000, brain: "claude", verify: false, port: 0, host: "127.0.0.1" },
      log: () => {}, summaries: { get: () => null, put: () => {}, prune: () => 0 } as never, ledgerFor: () => ({ read: () => null, write: () => {} }) as never,
      createDriver: async () => { await new Promise((done) => setTimeout(done, 30)); return { driver: (await fakeBrowser({ text: "매진" }).open()).driver as never, dispose: async () => {} }; },
      createBrain: (() => { throw new Error("no brain"); }) as never,
      sealedFor: () => fakeSealed([SESSION]),
    } as never);
    const first = slow.handle({ method: "POST", path: "/watch", headers: { "x-agent-key": key }, body: async () => ok });
    const second = await slow.handle({ method: "POST", path: "/watch", headers: { "x-agent-key": key }, body: async () => ({ ...ok, watchId: "wait-fedcba9876543210" }) });
    assert.equal(second.status, 429, "자리가 없으면 429");
    assert.deepEqual((await first).body, { state: "not_yet" });
    // 금고가 없는 작업 서버 — 브라우저를 열지 않고 막힘(login)
    const noVault = new RunnerCore({
      config: { runnerKey: key, allowedOrigins: [], maxConcurrent: 2, handoffTimeoutMs: 60_000, runMaxMs: 60_000, runMaxSteps: 20, runUsd: 1, dailyUsd: 5, dailyRuns: 50, summaryTtlMs: 1000, brain: "claude", verify: false, port: 0, host: "127.0.0.1" },
      log: () => {}, summaries: { get: () => null, put: () => {}, prune: () => 0 } as never, ledgerFor: () => ({ read: () => null, write: () => {} }) as never,
      createDriver: async () => { throw new Error("금고가 없으면 열지 않는다"); }, createBrain: (() => { throw new Error("no brain"); }) as never,
    } as never);
    assert.deepEqual((await noVault.handle({ method: "POST", path: "/watch", headers: { "x-agent-key": key }, body: async () => ok })).body, { state: "blocked", reason: "login" });
  }
  const coreCode = strip(read("scripts/agent-runner/remote/core.ts"));
  assert.ok(coreCode.indexOf('req.path === "/watch"') > coreCode.indexOf("runnerKeyMatches("), "POST /watch 는 열쇠 검사 뒤에만");
  assert.ok(!/watch[\s\S]{0,400}ledger/.test(coreCode.slice(coreCode.indexOf("async watch("), coreCode.indexOf("async watch(") + 1500)), "지켜보기는 하루 실행 장부를 쓰지 않는다(AI 비용 없음)");

  // ④ 오늘창업 서버 길 — sessionProbe
  const wait = { id: "0123abcd-0000-4000-8000-000000000001", ownerHash: "h".repeat(64), name: "내 예약 자리", kind: "condition", check: { how: "session", url: URL_, test: TEST, everyMin: 10 } } as unknown as Wait;
  const RUNNER = { url: "https://runner.example.com", key: "r".repeat(40), liveBase: "wss://runner.example.com" };
  function fakeFetch(reply: { status: number; body?: unknown } | Error) {
    const sent: Array<{ url: string; init: RequestInit }> = [];
    const fn = async (url: string, init: RequestInit) => { sent.push({ url, init }); if (reply instanceof Error) throw reply; return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status, headers: { "content-type": "application/json" } }); };
    return { sent, fn: fn as unknown as typeof fetch };
  }
  {
    const f = fakeFetch({ status: 200, body: { state: "met" } });
    assert.deepEqual(await sessionProbe({ runner: null, fetch: f.fn, ownerFor: async () => "o".repeat(32) })(wait), { state: "blocked", reason: "login" }, "작업 서버가 없으면 지금처럼 막힘");
    assert.deepEqual(await sessionProbe({ runner: RUNNER, fetch: f.fn, ownerFor: async () => null })(wait), { state: "blocked", reason: "login" }, "금고를 쓸 수 없는 계정이면 묻지 않고 막힘");
    assert.equal(f.sent.length, 0);
  }
  {
    const f = fakeFetch({ status: 200, body: { state: "met", text: "화면 글", url: URL_ } });
    assert.deepEqual(await sessionProbe({ runner: RUNNER, fetch: f.fn, ownerFor: async () => "o".repeat(32) })(wait), { state: "met" }, "판정만 받는다");
    const sent = f.sent[0];
    assert.equal(sent.url, `${RUNNER.url}/watch`);
    assert.equal((sent.init.headers as Record<string, string>)["x-agent-key"], RUNNER.key);
    assert.equal(sent.init.redirect, "manual");
    assert.deepEqual(Object.keys(JSON.parse(String(sent.init.body))).sort(), ["owner", "test", "url", "watchId"], "묻는 것은 가명 · 주소 · 조건 · 번호뿐(이름 · 사업 · 계정 없음)");
    assert.equal(JSON.parse(String(sent.init.body)).watchId, `wait-${wait.id}`);
  }
  const probeWith = async (reply: { status: number; body?: unknown } | Error) => sessionProbe({ runner: RUNNER, fetch: fakeFetch(reply).fn, ownerFor: async () => "o".repeat(32) })(wait);
  assert.deepEqual(await probeWith({ status: 200, body: { state: "not_yet" } }), { state: "not_yet" });
  assert.deepEqual(await probeWith({ status: 200, body: { state: "blocked", reason: "site_blocked" } }), { state: "blocked", reason: "site_blocked" });
  assert.deepEqual(await probeWith({ status: 200, body: { state: "blocked", reason: "made-up" } }), { state: "blocked", reason: "network" }, "모르는 까닭은 network");
  assert.deepEqual(await probeWith({ status: 404 }), { state: "blocked", reason: "login" }, "예전 작업 서버(/watch 없음) → 지금처럼 막힘");
  assert.deepEqual(await probeWith({ status: 429 }), { state: "later" }, "바쁨 → 다음 차례(확인으로 세지 않음)");
  assert.deepEqual(await probeWith({ status: 500 }), { state: "blocked", reason: "network" });
  assert.deepEqual(await probeWith(new Error("down")), { state: "blocked", reason: "network" });

  const probeCode = strip(read("lib/wait/session-probe.ts"));
  for (const word of ["countDailyStart", "startAgentRun", "/runs", "anthropic", "llm"]) assert.ok(!probeCode.includes(word), `로그인 화면 확인은 '${word}' 를 쓰지 않는다(하루 장부 · 일 시작 · AI 없음)`);
  const server = strip(read("lib/wait/server.ts"));
  assert.match(server, /session: sessionProbe\(\{[^}]*ownerFor: \(wait\) => vaultOwnerFor\(/, "5분 실행이 로그인 화면 확인 함수를 넘긴다 — 가명은 금고 문을 지난 계정만");
  // 금고 문은 기다림 문과 따로 한 파일 — 기존 규칙을 그대로 빌려 쓴다(맡긴 일의 금고와 같은 agentAccess operator · 작업 서버 열쇠로 만든 가명)
  const gates = strip(read("lib/wait/borrowed-gates.ts"));
  assert.match(gates, /agentVaultAllowed\(who\.email, agentDeps\)/, "금고를 쓸 수 있는 계정 = 맡긴 일의 금고와 같은 한 함수");
  assert.ok(!/remote\/access["']/.test(read("lib/wait/borrowed-gates.ts")), "서버 브라우저 문(access.ts)을 새로 가져다 쓰지 않는다 — 맡긴 일의 금고 함수를 빌린다");
  assert.match(gates, /ownerAlias\(/, "작업 서버에는 가명만");
  const remoteService = strip(read("lib/agent/remote/service.ts"));
  assert.match(remoteService, /export const agentVaultAllowed = \(email: string \| null, deps: [^)]*\): boolean => agentAccess\(email, deps, "operator"\);/, "금고 함수 = 운영자 범위(agentAccess operator)");
  assert.match(remoteService, /const canSave = agentVaultAllowed\(identity!\.email, deps\);/, "빌려 쓰는 규칙이 맡긴 일의 금고 규칙과 같은 함수 · 같은 범위");

  console.log("wait-wake-session: 금고 꺼내 쓰기 5갈래 · 읽기 판정 7갈래 · 작업 서버 길 5 · 오늘창업 서버 길 10 통과");
})().catch((error) => { console.error(error); process.exit(1); });
