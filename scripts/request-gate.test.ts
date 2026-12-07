import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { FAIL_KINDS, failLine } from "../lib/agent/run/fail-kinds";
import { checkUrl } from "../lib/agent/run/net-guard";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { FULL_VAULT, TEST_RECIPE, testSite, type FakeSite } from "./agent-run-fake";
import { LocalChromeDriver } from "./agent-runner/local-chrome-driver";
import { memorySummaries, readConfig, RunnerCore, type PublicRun } from "./agent-runner/remote/core";
import { blockedWhere, createRequestGate, documentVerdict, NAME_TTL_MS, type RequestVerdict } from "./agent-runner/request-gate";

/*
 * 서버 크롬의 문서 문지기 규칙 — 실제 AI 0 · 실제 크롬 0(가짜 요청 · 가짜 사이트).
 * 2026-12-06 운영: 예스24 일의 넘겨받은 화면에서 네이버 로그인을 하던 중 'nid.naver.com이(가) 차단됨 · ERR_BLOCKED_BY_CLIENT'.
 *   재현: 문지기(main.ts allowRequest)의 첫 줄 checkUrl 이 http://nid.naver.com/... 를 'https 사이트만 열어요'로 막았다(로그인 마무리의 http 이동).
 *   실제 크롬에서 가로챈 307 응답은 따라가고, 올린 주소의 요청도 문지기를 다시 지난다(내 컴퓨터에서 확인).
 *   1) 공개 사이트의 http 문서 이동은 막다른 차단 화면이 되지 않는다 — 같은 주소의 https 로 올려 보낸다(307)
 *   2) 내부 주소 · 오늘창업 자신의 주소 · 아이디가 든 주소 · 기본이 아닌 포트 · 내부로 풀리는 이름은 http 여도 그대로 막는다(올리지 않는다)
 *   3) 이름 풀이가 한 번 실패했다고 그 호스트를 계속 막지 않는다 — 실패는 30초만 기억한다
 *   4) 막을 때는 기록 한 줄(호스트 + 경로 + 까닭 — 쿼리 · 값 없이)과 일의 기록 한 줄('이 주소는 열 수 없어요 — 까닭', 실패 종류 표). 넘겨받은 화면이어도
 *   5) 넘겨받은 화면의 로그인 — 가게 사이트 → 로그인 제공자(다른 도메인) → http 마무리 → 가게로 돌아오기까지 한 번도 끊기지 않는다
 */
const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const PUBLIC_IP = ["93.184.216.34"];
const GATE = { local: [] as string[], self: ["oneulstart.com", "runner.oneulstart.com"] };
const publicGate = () => createRequestGate({ gate: GATE, resolveHost: async () => PUBLIC_IP });

/** 크롬의 요청 하나 흉내 — 문지기가 무엇으로 답했는지 남긴다 */
type Answer = { kind: "continue" } | { kind: "respond"; status: number; location: string } | { kind: "abort"; code: string };
function fakeRequest(url: string, type = "document") {
  const answer: { value: Answer | null } = { value: null };
  return {
    answer,
    request: {
      url: () => url, resourceType: () => type, isInterceptResolutionHandled: () => answer.value !== null,
      continue: async () => { answer.value = { kind: "continue" }; },
      respond: async (reply: { status: number; headers?: Record<string, string> }) => { answer.value = { kind: "respond", status: reply.status, location: reply.headers?.location ?? "" }; },
      abort: async (code: string) => { answer.value = { kind: "abort", code }; },
    },
  };
}
/** 진짜 드라이버의 문지기 자리(gateRequests)에 가짜 창을 붙인다 — 요청 하나를 보내고 답을 돌려준다 */
async function driverGate(allowRequest: (url: string) => Promise<boolean | RequestVerdict>, onBlocked?: (where: { host: string; path: string; why: string }) => void) {
  const driver = new LocalChromeDriver({ profileDir: "/nonexistent", allowRequest, ...(onBlocked ? { onBlocked } : {}) });
  let handler: ((request: unknown) => void) | null = null;
  const page = { setRequestInterception: async () => {}, on: (event: string, fn: (request: unknown) => void) => { if (event === "request") handler = fn; } };
  await (driver as unknown as { gateRequests(page: unknown): Promise<void> }).gateRequests(page);
  return async (url: string, type = "document") => {
    const made = fakeRequest(url, type);
    handler!(made.request);
    for (let i = 0; i < 50 && !made.answer.value; i++) await new Promise((resolve) => setImmediate(resolve));
    return made.answer.value;
  };
}

(async () => {
await rule("1) 공개 사이트의 http 문서 이동은 막다른 차단 화면이 되지 않는다 — 같은 주소의 https 로 올려 보낸다(307)", async () => {
  const finalize = "http://nid.naver.com/login/sso/finalize.nhn?url=https%3A%2F%2Fwww.yes24.com%2F&sid=abc";
  // 재현: 예전 문지기의 첫 줄 판단
  assert.equal(checkUrl(finalize).ok, false, "글자 규칙(checkUrl)은 그대로 https 만 — 바꾸지 않는다");
  assert.deepEqual(documentVerdict(finalize, GATE), { kind: "upgrade", to: "https://nid.naver.com/login/sso/finalize.nhn?url=https%3A%2F%2Fwww.yes24.com%2F&sid=abc" }, "경로 · 쿼리 그대로 https 로");
  assert.deepEqual(await publicGate()(finalize), { kind: "upgrade", to: finalize.replace("http:", "https:") });
  assert.deepEqual(await publicGate()("https://nid.naver.com/nidlogin.login"), { kind: "go" }, "https 는 그대로 보낸다");
  const send = await driverGate(publicGate());
  assert.deepEqual(await send(finalize), { kind: "respond", status: 307, location: finalize.replace("http:", "https:") }, "드라이버는 끊지 않고 307 로 https 에 보낸다");
  assert.deepEqual(await send(finalize.replace("http:", "https:")), { kind: "continue" }, "올린 주소는 문지기를 다시 지나 그대로 간다");
  assert.deepEqual(await send("http://cdn.example.com/a.png", "image"), { kind: "continue" }, "문서가 아닌 딸린 요청은 예전처럼 그대로");
});

await rule("2) 내부 주소 · 오늘창업 자신의 주소 · 아이디가 든 주소 · 기본이 아닌 포트 · 내부로 풀리는 이름은 http 여도 그대로 막는다", async () => {
  const blocked = [
    "http://localhost/", "http://127.0.0.1/", "http://127.0.0.1:3000/", "http://10.0.0.5/admin", "http://192.168.0.1/", "http://169.254.169.254/latest/meta-data/",
    "http://[::1]/", "http://intranet/", "http://printer.local/", "http://oneulstart.com/api/agent/vault", "http://runner.oneulstart.com/runs",
    "http://user:pw@shop.example.com/", "http://shop.example.com:8080/", "https://shop.example.com:8443/", "file:///etc/passwd", "ftp://shop.example.com/",
    "https://localhost/", "https://10.0.0.5/", "https://oneulstart.com/",
  ];
  const gate = publicGate();
  for (const url of blocked) {
    const verdict = await gate(url);
    assert.equal(verdict.kind, "block", `${url} 는 막는다 — ${JSON.stringify(verdict)}`);
  }
  // 공개 이름이어도 내부 주소로 풀리면 막는다(http 를 올린 뒤에도)
  const inner = createRequestGate({ gate: GATE, resolveHost: async () => ["10.0.0.7"] });
  assert.equal((await inner("http://rebind.example.com/")).kind, "block");
  assert.equal((await inner("https://rebind.example.com/")).kind, "block");
  // 드라이버도 끊는다
  const send = await driverGate(publicGate());
  assert.deepEqual(await send("http://169.254.169.254/latest/meta-data/"), { kind: "abort", code: "blockedbyclient" });
  // 예전 참/거짓 문지기도 그대로 돈다(거짓 = 막음)
  const legacy = await driverGate(async () => false);
  assert.deepEqual(await legacy("https://shop.example.com/"), { kind: "abort", code: "blockedbyclient" });
});

await rule("3) 이름 풀이가 한 번 실패했다고 그 호스트를 계속 막지 않는다 — 실패는 30초만, 성공은 다시 묻지 않는다", async () => {
  let now = 1_000_000, asked = 0, fail = true;
  const gate = createRequestGate({ gate: GATE, now: () => now, resolveHost: async () => { asked++; if (fail) throw Object.assign(new Error("getaddrinfo EAI_AGAIN"), { code: "EAI_AGAIN" }); return PUBLIC_IP; } });
  assert.equal((await gate("https://nid.naver.com/")).kind, "block", "지금 못 풀면 막는다(가장 엄격하게)");
  fail = false;
  now += 5_000;
  assert.equal((await gate("https://nid.naver.com/")).kind, "block", "30초 안에는 기억한 실패");
  now += NAME_TTL_MS.bad;
  assert.equal((await gate("https://nid.naver.com/")).kind, "go", "30초가 지나면 다시 물어 열린다");
  assert.ok(NAME_TTL_MS.bad <= 60_000, "실패 기억은 1분을 넘지 않는다");
  const before = asked;
  now += 60_000;
  assert.equal((await gate("https://nid.naver.com/x")).kind, "go");
  assert.equal(asked, before, "풀린 이름은 다시 묻지 않는다");
  assert.doesNotMatch(read("scripts/agent-runner/remote/main.ts"), /known\.set\(host,\s*fine\)/, "예전의 '실패도 영원히 기억' 줄이 남지 않는다");
});

await rule("4) 막을 때는 기록 한 줄(호스트 + 경로 + 까닭 — 쿼리 · 값 없이) + 일의 기록 '이 주소는 열 수 없어요 — 까닭' — 넘겨받은 화면이어도", async () => {
  const seen: Array<{ host: string; path: string; why: string }> = [];
  const send = await driverGate(publicGate(), (where) => seen.push(where));
  await send("http://10.0.0.5/admin/users?token=SECRET-123&id=user@example.com#frag");
  assert.deepEqual(seen, [{ host: "10.0.0.5", path: "/admin/users", why: "내부 주소는 열지 않아요" }]);
  assert.doesNotMatch(JSON.stringify(seen), /SECRET|token|user@example|frag/, "쿼리 · 조각 · 값은 기록에 없다");
  assert.deepEqual(blockedWhere("https://a.example.com/p?q=1"), { host: "a.example.com", path: "/p" });
  // 작업 서버의 기록 줄은 호스트 · 경로 · 까닭만
  const main = read("scripts/agent-runner/remote/main.ts");
  const line = main.match(/log\(`document blocked[^`]*`\)/)?.[0] ?? "";
  assert.ok(line, "막은 문서 요청마다 기록 한 줄");
  assert.deepEqual([...line.matchAll(/\$\{([^}]+)\}/g)].map((m) => m[1]).sort(), ["runId", "where.host", "where.path", "where.why"], `기록에는 작업 번호 · 호스트 · 경로 · 까닭만 — ${line}`);
  assert.ok(FAIL_KINDS.page_blocked.safety && /이 주소는 열 수 없어요/.test(FAIL_KINDS.page_blocked.customer), "말은 실패 종류 표에서");

  // 가짜 사이트 — 손님이 넘겨받은 로그인 화면에서 막힌 이동이 생기면 일의 기록에 한 줄, 화면 차례는 그대로
  const config = readConfig({ AGENT_RUNNER_KEY: `runner-key-${"k".repeat(40)}`, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
  assert.ok(config.ok);
  let blockedHook: ((why: string) => void) | undefined;
  const sites: FakeSite[] = [];
  const core = new RunnerCore({
    config: config.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: () => Date.parse("2026-12-06T01:00:00Z"), schedule: () => () => {},
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async ({ onBlocked }) => { blockedHook = onBlocked; const made = testSite({ host: "apply.test", login: true }); sites.push(made); return { driver: made, dispose: async () => {} }; },
    createBrain: () => createScriptedBrain({ loginScreen: /로그인/ }),
  });
  const call = async (method: string, path: string, body?: unknown) => (await core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: `runner-key-${"k".repeat(40)}` }, body: async () => body ?? null })).body as Record<string, unknown>;
  const id = String((await call("POST", "/runs", { owner: "gate-owner".padEnd(32, "x"), planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 } })).runId);
  let state = (await call("GET", `/runs/${id}`)) as unknown as PublicRun;
  for (let i = 0; i < 2000 && state.status === "running"; i++) { await new Promise((resolve) => setImmediate(resolve)); state = (await call("GET", `/runs/${id}`)) as unknown as PublicRun; }
  assert.equal(state.status, "needs_human", "로그인 화면을 손님에게 넘겼다");
  assert.ok(blockedHook, "작업 서버가 드라이버에 막힘 알림 자리를 넘긴다(core → createDriver onBlocked)");
  const requestBefore = state.request?.id;
  blockedHook!("내부 주소는 열지 않아요");
  blockedHook!("내부 주소는 열지 않아요");
  state = (await call("GET", `/runs/${id}`)) as unknown as PublicRun;
  const lines = state.steps.filter((step) => step.text.startsWith("이 주소는 열 수 없어요"));
  assert.equal(lines.length, 1, "같은 막힘이 잇따르면 한 줄만");
  assert.equal(lines[0].text, failLine("page_blocked", "내부 주소는 열지 않아요"));
  assert.match(lines[0].text, /까닭|내부 주소는 열지 않아요/);
  assert.match(lines[0].text, /뒤로/, "다음에 할 것 하나(뒤로 가서 다른 길)");
  assert.equal(state.status, "needs_human", "손님 차례는 그대로");
  assert.equal(state.request?.id, requestBefore, "카드도 그대로");
  await call("POST", `/runs/${id}/stop`);
});

await rule("5) 넘겨받은 화면의 로그인 — 가게 → 로그인 제공자(다른 도메인) → http 마무리 → 가게로 돌아오기까지 끊기지 않는다", async () => {
  const send = await driverGate(publicGate());
  const flow = [
    "https://www.shop-books.example/login?return=/order",
    "https://nid.provider-portal.example/oauth2.0/authorize?client_id=c&redirect_uri=https%3A%2F%2Fwww.shop-books.example%2Fcallback&state=s",
    "https://nid.provider-portal.example/nidlogin.login",
    "http://nid.provider-portal.example/login/sso/finalize?url=https%3A%2F%2Fnid.provider-portal.example%2Foauth2.0%2Fauthorize",
    "https://nid.provider-portal.example/login/sso/finalize?url=https%3A%2F%2Fnid.provider-portal.example%2Foauth2.0%2Fauthorize",
    "http://www.shop-books.example/callback?code=abc&state=s",
    "https://www.shop-books.example/callback?code=abc&state=s",
    "https://www.shop-books.example/order",
  ];
  const answers = [];
  for (const url of flow) answers.push(await send(url));
  assert.ok(answers.every((answer) => answer?.kind !== "abort"), `한 번도 끊기지 않는다 — ${JSON.stringify(answers)}`);
  assert.deepEqual(answers.filter((answer) => answer?.kind === "respond").map((answer) => (answer as { location: string }).location), [flow[4], flow[6]], "http 두 번은 같은 주소의 https 로");
  // 다른 큰 로그인 제공자 이름도 같은 길(사이트별 표 없음)
  for (const host of ["accounts.kakao.com", "accounts.google.com", "appleid.apple.com", "nid.naver.com", "auth.pass.example"]) {
    assert.equal((await send(`https://${host}/login`))?.kind, "continue", host);
    assert.equal((await send(`http://${host}/done`))?.kind, "respond", host);
  }
});

if (failures.length) { console.log(`\n${failures.length} request-gate rule(s) failed`); process.exit(1); }
console.log("\nall request-gate rules passed");
})().catch((error) => { console.error(error); process.exit(1); });
