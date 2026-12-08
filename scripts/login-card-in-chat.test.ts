import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AgentConnection } from "../lib/agent/connections";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import type { Brain, SealedRefView } from "../lib/agent/run/types";
import { WAITING_RUN_SITE } from "../lib/agent/vault-login/items";
import { saveVaultItemOnRunner } from "../lib/agent/vault-login/runner-save";
import { newTransitKeys, sealForRunner, transitPrivateKey } from "../lib/agent/vault-login/transit";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FULL_VAULT, TEST_RECIPE, testSite, type FakeSite } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type PublicRun } from "./agent-runner/remote/core";

/*
 * 로그인은 대화 안 카드가 먼저 — 연결하기 · 맡긴 일 어느 쪽이든(2026-12-08 사장님: 운영에서 [연결하기]를 누르면 전체 화면 '직접 하실 차례'가 떴다).
 * 진단: 연결하기 일은 작업 서버(core.ts)가 금고 카드를 붙이지 않았고(vaultLogin = … && !connect), 엔진(runner.ts)도 연결이면 금고 카드를 내지 않았고(!this.opts.connect),
 *       연결 대본(connect-brain.ts)은 늘 화면 넘겨받기만 냈고, 대화의 연결 카드는 처음부터 전체 화면 팝업(useConnectRun defaultOpen)으로 열었다.
 * 규칙(매 PR · 실제 AI 0 · 실제 사이트 0 · 가짜 값만):
 *   1) 연결하기 — 서버 일이 아이디 · 비밀번호 화면을 만나면 대화 안 금고 카드(screen:false)가 먼저. 카드 값으로 엔진이 로그인하고 연결을 마친다(AI 0번)
 *   2) 맡긴 일 — 같은 규칙(금고 카드 먼저 · 카드 값으로 로그인이 이어진다)
 *   3) 카드로 받은 값은 로그인 성공 + 손님이 '저장'을 골랐을 때만 금고에 — 고르지 않으면 로그인에만 쓰고 버린다 · 틀린 값은 저장 없음
 *   4) 카드로 받은 값은 일의 상태 · 기록 · 로그 · 요약 · 대화 답 어디에도 없다
 *   5) 일의 카드 값(forRun)은 기다리는 일이 없으면 받지 않는다(금고에 바로 넣지 않는다) · 대화 로그인 카드(사이트 이름만 아는 카드)는 기다리는 일로 가고 [다 했어요]를 작업 서버가 대신
 *   6) 카드로 안 되는 것(2단계 인증)은 대화 안 카드(화면 보기) — 연결하기도 로그인이 받아들여진 뒤에는 표대로
 *   7) 화면 — 대화 안 연결(대화의 연결 카드 · 연결 부탁 답)은 팝업을 열지 않는다(전체 화면은 손님이 [화면 보기]를 누를 때만) · 대화 로그인 카드의 값은 금고 카드와 같은 길
 */
const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const KEY = `runner-key-${"k".repeat(40)}`;
const SITE = "apply.test";
const RIGHT = { username: "MARK-id-5521@example.com", password: "MARK-pw-9087" };
const WRONG = "MARK-wrong-3310";
const owner = (name: string) => `login-chat-${name}`.padEnd(32, "x");
const SHOP: AgentConnection = { id: "test-shop", name: "시험 가게", category: "sell", summary: "시험이에요.", loginUrl: `https://${SITE}/login`, site: SITE, allow: [SITE], loginPage: [/\/login$/], keepDays: 30, status: "ready", verified: true, probe: { at: "2026-12-08", headless: "ok", headed: "ok" } };

async function world(siteOptions: { twoStep?: boolean } = {}) {
  const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
  assert.ok(config.ok);
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  const keys = await newTransitKeys(), privateKey = await transitPrivateKey(keys.privateKey);
  const sites: FakeSite[] = [], logs: string[] = [];
  let direct = 0;
  const core = new RunnerCore({
    config: config.config, log: (line) => logs.push(line), summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: () => Date.parse("2026-12-08T01:00:00Z"), schedule: () => () => {},
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined), connections: (id) => (id === SHOP.id ? SHOP : undefined),
    createDriver: async () => { const made = testSite({ host: SITE, login: true, account: RIGHT, wrongShows: "modal", ...siteOptions }); sites.push(made); return { driver: made, dispose: async () => {} }; },
    createBrain: () => createScriptedBrain({ loginScreen: /로그인/ }) satisfies Brain,
    sealedFor: (who) => vault.forCustomer(who),
    saveVaultItem: (who, item) => { direct++; return saveVaultItemOnRunner(vault, privateKey, who, item); },
    openVaultItem: (into, who, item) => saveVaultItemOnRunner(into, privateKey, who, item),
  });
  const call = async (method: string, path: string, body?: unknown) => { const reply = await core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null }); return { status: reply.status, json: reply.body as Record<string, unknown> }; };
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).json as unknown as PublicRun;
  const settle = async (id: string, before?: PublicRun) => { const until = Date.now() + 10_000; while (Date.now() < until) { const now = await state(id); if (now.status !== "running" && (!before || now.request?.id !== before.request?.id || now.status !== before.status)) return now; await new Promise((resolve) => setTimeout(resolve, 2)); } throw new Error("끝나지 않았어요"); };
  const connect = async (who: string) => { const reply = await call("POST", "/runs", { owner: who, kind: "connect", connectionId: SHOP.id, viewport: { width: 412, height: 640 } }); assert.ok(reply.json.runId, JSON.stringify(reply.json)); return String(reply.json.runId); };
  const task = async (who: string) => { const reply = await call("POST", "/runs", { owner: who, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, allowSave: true }); assert.ok(reply.json.runId, JSON.stringify(reply.json)); return String(reply.json.runId); };
  /** 손님이 금고 카드에 넣고 [로그인] — 브라우저처럼 상자로 잠가 forRun 으로 보내고, 받아지면 그 카드에 '다 했어요'(화면이 하는 일) */
  const box = (password: string) => sealForRunner(keys.publicKey, "password", password);
  const submit = async (who: string, id: string, values: { username: string; password: string }, remember: boolean) => {
    const now = await state(id);
    assert.ok(now.request?.vault, `금고 카드가 떠 있어야 한다 — ${JSON.stringify(now.request)}`);
    const saved = await call("POST", "/vault/item", { owner: who, forRun: true, item: { kind: "login", site: now.request!.vault, username: values.username, password: await box(values.password), ...(remember ? { remember: true } : {}) } });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    const answered = await call("POST", `/runs/${id}/answer`, { requestId: now.request!.id, answer: { action: "done" } });
    assert.equal(answered.json.ok, true, JSON.stringify(answered.json));
    return settle(id, now);
  };
  const stored = async (who: string): Promise<SealedRefView[]> => (await vault.forCustomer(who).refs());
  return { vault, sites, logs, call, state, settle, connect, task, submit, box, stored, direct: () => direct };
}

(async () => {
  await rule("1) 연결하기 — 아이디 · 비밀번호 화면이면 대화 안 금고 카드(screen:false)가 먼저 · 카드 값으로 엔진이 로그인하고 연결을 마친다(AI 0번)", async () => {
    const w = await world();
    const who = owner("connect"), id = await w.connect(who);
    const first = await w.settle(id);
    assert.equal(first.status, "needs_human");
    assert.equal(first.request?.kind, "login");
    assert.equal(first.request?.vault, SITE, `연결도 금고 카드 — ${JSON.stringify(first.request)}`);
    assert.equal(first.request?.screen, false, "화면 넘겨받기(전체 화면)가 아니다");
    const done = await w.submit(who, id, RIGHT, true);
    assert.equal(done.status, "done", `카드 값으로 로그인해 연결을 마친다 — ${done.status} ${JSON.stringify(done.request)}`);
    assert.equal(w.sites[0].loggedIn, true);
    assert.ok(done.steps.some((step) => step.text === "로그인 상태를 안전하게 저장했어요"), "연결 = 로그인 상태 저장(연결이 곧 동의)");
    assert.ok(w.logs.some((line) => /run end .* usd=0\.0000/.test(line)), "AI 0원");
  });

  await rule("2) 맡긴 일 — 아이디 · 비밀번호 화면이면 금고 카드 먼저 · 카드 값으로 로그인이 이어진다", async () => {
    const w = await world();
    const who = owner("task"), id = await w.task(who);
    const first = await w.settle(id);
    assert.equal(first.request?.vault, SITE, "금고 카드");
    assert.equal(first.request?.screen, false);
    const after = await w.submit(who, id, RIGHT, false);
    assert.equal(w.sites[0].loggedIn, true, "카드 값으로 로그인했다");
    assert.notEqual(after.request?.kind, "login", "다음 자리는 로그인이 아니다");
  });

  await rule("3) 카드 값은 로그인 성공 + 손님이 '저장'을 골랐을 때만 금고에 — 고르지 않으면 버린다 · 틀린 값은 저장 없음", async () => {
    // 연결 · 고르지 않음 → 로그인 상태(연결)만, 아이디 · 비밀번호는 없다
    const a = await world();
    const whoA = owner("no-remember"), idA = await a.connect(whoA);
    await a.settle(idA);
    const wrong = await a.submit(whoA, idA, { username: RIGHT.username, password: WRONG }, true);
    assert.equal(wrong.request?.vault, SITE, "틀리면 같은 카드가 다시");
    assert.deepEqual((await a.stored(whoA)).filter((ref) => ref.kind === "login"), [], "틀린 값은 저장하지 않는다(저장을 골랐어도)");
    const done = await a.submit(whoA, idA, RIGHT, false);
    assert.equal(done.status, "done");
    assert.deepEqual((await a.stored(whoA)).filter((ref) => ref.kind === "login"), [], "저장을 고르지 않았으면 아이디 · 비밀번호는 금고에 없다");
    assert.ok(!done.steps.some((step) => step.text === "로그인 정보를 저장했어요"));
    assert.equal((await a.stored(whoA)).filter((ref) => ref.kind === "session").length, 1, "연결(로그인 상태)은 저장된다");
    // 맡긴 일 · 골랐음 → 성공한 뒤에 한 번
    const b = await world();
    const whoB = owner("remember"), idB = await b.task(whoB);
    await b.settle(idB);
    const after = await b.submit(whoB, idB, RIGHT, true);
    assert.ok(after.steps.some((step) => step.text === "로그인 정보를 저장했어요"), "성공 뒤 저장 한 줄");
    assert.equal((await b.stored(whoB)).filter((ref) => ref.kind === "login").length, 1);
  });

  await rule("4) 카드로 받은 값은 일의 상태 · 기록 · 로그 · 요약 어디에도 없다", async () => {
    const w = await world();
    const who = owner("leak"), id = await w.connect(who);
    await w.settle(id);
    await w.submit(who, id, { username: RIGHT.username, password: WRONG }, true);
    const done = await w.submit(who, id, RIGHT, true);
    assert.equal(done.status, "done");
    const everything = JSON.stringify([done, await w.state(id), w.logs, (await w.call("GET", "/runs", undefined)).json]);
    for (const secret of [RIGHT.username, RIGHT.password, WRONG]) assert.ok(!everything.includes(secret), `평문이 새었다: ${secret.slice(0, 8)}…`);
  });

  await rule("5) 일의 카드 값(forRun)은 기다리는 일이 없으면 받지 않는다 · 대화 로그인 카드는 기다리는 일로 가고 [다 했어요]를 작업 서버가 대신", async () => {
    const w = await world();
    const who = owner("no-run");
    const none = await w.call("POST", "/vault/item", { owner: who, forRun: true, item: { kind: "login", site: SITE, username: RIGHT.username, password: await w.box(RIGHT.password), remember: true } });
    assert.equal(none.status, 409, "기다리는 일이 없다");
    const byName = await w.call("POST", "/vault/item", { owner: who, item: { kind: "login", site: WAITING_RUN_SITE, username: RIGHT.username, password: await w.box(RIGHT.password) } });
    assert.equal(byName.status, 409, "대화 로그인 카드도 기다리는 일이 없으면 받지 않는다");
    assert.equal(w.direct(), 0, "금고에 바로 넣지 않았다");
    assert.deepEqual(await w.stored(who), []);
    // 기다리는 일이 있으면 — 사이트 이름만 아는 대화 로그인 카드의 값이 그 일로 가고, 작업 서버가 [다 했어요]를 보낸다
    const id = await w.connect(who);
    const first = await w.settle(id);
    const sent = await w.call("POST", "/vault/item", { owner: who, forRun: true, answer: true, item: { kind: "login", site: WAITING_RUN_SITE, username: RIGHT.username, password: await w.box(RIGHT.password) } });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    const done = await w.settle(id, first);
    assert.equal(done.status, "done", `대화 로그인 카드의 값으로 연결을 마쳤다 — ${done.status}`);
    assert.equal(w.direct(), 0, "시험 자리로만 — 금고에 바로 넣는 길을 타지 않았다");
  });

  await rule("6) 카드로 안 되는 것(2단계 앱 승인)은 대화 안 카드 — 연결하기도 카드 로그인이 받아들여진 뒤에는 표대로(전체 화면을 열지 않는다)", async () => {
    const w = await world({ twoStep: true });
    const who = owner("two-step"), id = await w.connect(who);
    await w.settle(id);
    const next = await w.submit(who, id, RIGHT, false);
    assert.equal(next.status, "needs_human");
    assert.equal(next.request?.kind, "login");
    assert.ok(next.request?.app, `앱 승인 카드 — ${JSON.stringify(next.request)}`);
    assert.equal(next.request?.screen, false, "화면을 펼치지 않는 카드");
  });

  await rule("7) 화면 — 대화 안 연결은 팝업을 열지 않고(전체 화면은 [화면 보기]를 누를 때만) · 대화 로그인 카드의 값은 금고 카드와 같은 길", () => {
    const connect = code("components/agent-connect.tsx");
    assert.match(connect, /inline \? \{ layout: "inline" as const, onLine: setLine \} : \{ defaultOpen: true \}/, "대화 안이면 팝업(defaultOpen) 없이 대화 안 카드");
    assert.match(connect, /onClick=\{line\.open\}[^>]*data-agent-connect-peek/, "진행 중에는 한 줄 + [화면 보기](누를 때만)");
    assert.match(connect, /useConnectRun\(\(\) => void reload\(\), \{ inline: true \}\)/, "연결 부탁 답의 [연결하기]는 대화 안");
    const rest = code("components/talk-rest-cards.tsx");
    assert.match(rest, /useConnectRun\(\(\) => void reload\(\), \{ inline: true \}\)/, "대화의 연결 카드는 대화 안");
    assert.match(rest, /saveVaultLoginFromCard\(WAITING_RUN_SITE, id\.trim\(\), password, \{ remember, answer: true \}\)/, "대화 로그인 카드의 값은 금고 카드와 같은 길(일로만)");
    assert.doesNotMatch(rest, /localStorage|sessionStorage|console\.|onSay\([^)]*password/, "값을 기기 · 로그 · 대화에 두지 않는다");
    const card = code("components/agent-vault-login-card.tsx");
    assert.match(card, /forRun: true/, "금고 카드 값은 늘 일의 값(기다리는 일이 없으면 저장 없음)");
    assert.match(card, /name="remember"/, "저장 칸");
    assert.doesNotMatch(card, /name="remember"[^>]*defaultChecked/, "저장 칸은 기본 꺼짐");
    const core = code("scripts/agent-runner/remote/core.ts");
    assert.match(core, /const vaultLogin = Boolean\(this\.deps\.saveVaultItem && !device && !saveOff\);/, "연결하기에도 금고 카드");
  });

  console.log(failures.length ? `\n${failures.length} rule(s) failed` : "\nall rules passed");
  if (failures.length) process.exitCode = 1;
})();
