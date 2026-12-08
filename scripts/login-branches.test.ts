import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { failLine } from "../lib/agent/run/fail-kinds";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import type { AgentAction, Brain, SealedRefView } from "../lib/agent/run/types";
import { VAULT_CARD_TEXT } from "../lib/agent/vault-login/card";
import { LOGIN_LOOKS, LOGIN_MAX_FAILS, loginOutcome } from "../lib/agent/vault-login/login-watch";
import { saveVaultItemOnRunner } from "../lib/agent/vault-login/runner-save";
import { newTransitKeys, sealForRunner, transitPrivateKey } from "../lib/agent/vault-login/transit";
import { TrialLogins } from "../lib/agent/vault-login/trial";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FULL_VAULT, TEST_RECIPE, testSite, type FakeSite, type FakeSiteOptions } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type PublicRun } from "./agent-runner/remote/core";

/*
 * 규칙: 로그인이 틀리면 손님은 같은 자리에서 다시 넣을 수 있다 · 성공 전에는 저장하지 않는다 — 실제 AI 0 · 운영 DB 0 · 가짜 사이트.
 * 2026-12-06 운영: 금고 카드에 틀린 비밀번호를 넣으면 그 값이 곧바로 금고에 들어갔고, 로그인이 실패한 뒤에는 실시간 화면 카드만 떴다.
 * 갈림길마다 두 가지를 본다 — 손님이 갈 다음 자리가 늘 하나 있다(막다른 곳 없음) · 틀린 / 확인되지 않은 값은 금고에 없다.
 *   ① 틀린 비밀번호 → 사이트의 오류 창은 엔진이 닫고, 같은 금고 카드가 까닭 한 줄과 다시(AI 를 부르지 않는다)
 *   ② 맞는 값 → 사이트가 받아 준 뒤에야 금고에 저장 + 일의 기록 한 줄 · 그 로그인으로 일이 이어진다(⑦)
 *   ③ 같은 카드로 세 번 틀리면 그때 화면 넘겨받기(까닭 한 줄)
 *   ④ 저장해 둔 로그인이 바뀌었으면(만료 · 변경) 같은 카드가 까닭과 함께 — 옛 값은 성공한 새 값으로만 바뀐다
 *   ⑤ 카드에서 하지 않기를 고르면 깔끔하게 끝나고, 다시 시키면 카드가 다시
 *   ⑥ 같은 사이트를 다시 시키면 로그인 카드 없이 저장된 로그인으로(⑧)
 *   ⑦ 시험 값 자리(trial.ts) — 버리면 저장되지 않고, 확인되면 그때 한 번 · 시험 값이 있는 동안 옛 로그인은 가려진다
 *   ⑧ 화면 — 다시 뜬 카드는 까닭 한 줄 + 방금 넣은 아이디(비밀번호는 비움), 답한 알약은 '받았어요'(저장은 엔진이 확인한 뒤)
 * 손님에게 여는 범위는 이 시험이 정하지 않는다(운영자 · 손님 같은 엔진 — 카드가 열리는 문은 다른 곳의 스위치).
 */
const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const KEY = `runner-key-${"k".repeat(40)}`;
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const owner = (name: string) => `login-branch-${name}`.padEnd(32, "x");
const SITE = "apply.test";
const RIGHT = { username: "me@example.com", password: "right-pw-1234" };

/** 작업 서버(가짜 사이트 · 정해진 두뇌 · 진짜 금고 · 진짜 상자 열쇠) */
async function world(site: Partial<FakeSiteOptions> = {}) {
  const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
  assert.ok(config.ok);
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  const keys = await newTransitKeys(), privateKey = await transitPrivateKey(keys.privateKey);
  const sites: FakeSite[] = [];
  /** 두뇌가 돌려준 걸음(부른 횟수 = 길이) */
  const brainSaid: AgentAction[] = [];
  const core = new RunnerCore({
    config: config.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: () => Date.parse("2026-12-06T01:00:00Z"), schedule: () => () => {},
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async () => { const made = testSite({ host: SITE, login: true, account: RIGHT, ...site }); sites.push(made); return { driver: made, dispose: async () => {} }; },
    createBrain: () => { const inner = createScriptedBrain({ loginScreen: /로그인/ }); return { wantsScreenshot: false, async next(input) { const action = await inner.next(input); brainSaid.push(action); return action; } } satisfies Brain; },
    sealedFor: (who) => vault.forCustomer(who),
    saveVaultItem: (who, item) => saveVaultItemOnRunner(vault, privateKey, who, item),
    openVaultItem: (into, who, item) => saveVaultItemOnRunner(into, privateKey, who, item),
  });
  const call = async (method: string, path: string, body?: unknown) => { const reply = await core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null }); return { status: reply.status, json: reply.body as Record<string, unknown> }; };
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).json as unknown as PublicRun;
  // 엔진이 로그인 뒤 화면을 몇 번 볼 때는 실제로 잠깐 기다린다(LOGIN_LOOK_MS) — 시계로 10초까지
  const settle = async (id: string, before?: PublicRun) => { const until = Date.now() + 10_000; while (Date.now() < until) { const now = await state(id); if (now.status !== "running" && (!before || now.request?.id !== before.request?.id || now.status !== before.status)) return now; await new Promise((resolve) => setTimeout(resolve, 2)); } throw new Error("끝나지 않았어요"); };
  const start = async (who: string) => { const reply = await call("POST", "/runs", { owner: who, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, allowSave: true }); assert.ok(reply.json.runId, JSON.stringify(reply.json)); return String(reply.json.runId); };
  /** 손님이 금고 카드에 넣고 [로그인] — 브라우저처럼 상자로 잠가 보내고, 저장되면 그 카드에 '다 했어요'. 저장 칸은 골랐다(remember — 2026-12-08 부터 고른 값만 저장, scripts/login-card-in-chat.test.ts ③) */
  const submit = async (who: string, id: string, values: { username: string; password: string }) => {
    const now = await state(id);
    assert.ok(now.request?.vault, `금고 카드가 떠 있어야 한다 — ${JSON.stringify(now.request)}`);
    const saved = await call("POST", "/vault/item", { owner: who, forRun: true, item: { kind: "login", site: now.request!.vault, username: values.username, password: await sealForRunner(keys.publicKey, "password", values.password), remember: true } });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    const answered = await call("POST", `/runs/${id}/answer`, { requestId: now.request!.id, answer: { action: "done" } });
    assert.equal(answered.json.ok, true, JSON.stringify(answered.json));
    return settle(id, now);
  };
  const logins = async (who: string): Promise<SealedRefView[]> => (await vault.forCustomer(who).refs()).filter((ref) => ref.kind === "login");
  /** 금고에 든 비밀번호 — 시험만 들여다본다(제품에는 꺼내는 길이 없다) */
  const passwordOf = async (who: string) => { const ref = (await logins(who))[0]; if (!ref) return null; let plain = ""; await vault.use(who, ref.id, "password", async (value) => { plain = value; }); return plain; };
  return { vault, sites, brainSaid, call, state, settle, start, submit, logins, passwordOf };
}

(async () => {
await rule("① 틀린 비밀번호 → 사이트의 오류 창은 엔진이 닫고, 같은 금고 카드가 까닭 한 줄과 다시 — AI(두뇌) 0번 · 틀린 값은 금고에 없다", async () => {
  const w = await world({ wrongShows: "modal" });
  const who = owner("wrong"), id = await w.start(who);
  const first = await w.settle(id);
  assert.equal(first.request?.vault, SITE, "처음에는 금고 카드");
  const again = await w.submit(who, id, { username: RIGHT.username, password: "wrong-pw" });
  assert.equal(again.status, "needs_human");
  assert.equal(again.request?.kind, "login");
  assert.equal(again.request?.vault, SITE, "같은 사이트의 금고 카드가 다시(화면 넘겨받기가 아니다)");
  assert.equal(again.request?.screen, false);
  assert.notEqual(again.request?.id, first.request?.id, "새 카드 번호 — 화면은 같은 자리에 새 카드");
  assert.equal(again.request?.retry, true);
  assert.equal(again.request?.message, failLine("login_wrong"), "까닭 한 줄은 실패 종류 표에서");
  assert.match(again.request!.message, /아이디나 비밀번호가 맞지 않아요/);
  assert.equal(w.sites[0].errorsClosed, 1, "사이트의 오류 창 [확인]은 엔진이 눌러 닫았다");
  assert.equal(w.sites[0].errorModal, false);
  const last = w.brainSaid.at(-1);
  assert.ok(last?.kind === "click" && last.note === "로그인 버튼을 눌렀어요", `로그인을 누른 뒤로는 두뇌를 부르지 않았다 — ${JSON.stringify(last)}`);
  assert.deepEqual(await w.logins(who), [], "틀린 값은 금고에 없다");
  // 알림창으로 오류를 내는 사이트(글이 남지 않음)도 같은 카드 — 엔진이 몇 번 보고 판단한다
  const quiet = await world();
  const who2 = owner("wrong-alert"), id2 = await quiet.start(who2);
  await quiet.settle(id2);
  const again2 = await quiet.submit(who2, id2, { username: RIGHT.username, password: "wrong-pw" });
  assert.equal(again2.request?.vault, SITE);
  assert.equal(again2.request?.message, failLine("login_wrong"));
  assert.deepEqual(await quiet.logins(who2), []);
});

await rule("② 맞는 값 → 사이트가 받아 준 뒤에야 금고에 저장 + 일의 기록 한 줄 — 그 로그인으로 일이 이어진다", async () => {
  const w = await world({ wrongShows: "modal" });
  const who = owner("right"), id = await w.start(who);
  await w.settle(id);
  await w.submit(who, id, { username: RIGHT.username, password: "wrong-pw" });
  const before = await w.state(id);
  // 카드에 보낸 순간 — 아직 저장되지 않는다
  await w.call("POST", "/vault/item", { owner: who, item: { kind: "login", site: SITE, username: RIGHT.username, password: await sealForRunner((await newTransitKeys()).publicKey, "password", "x") } }).catch(() => null);
  assert.deepEqual(await w.logins(who), [], "다른 열쇠로 잠근 상자는 열리지 않고 저장도 없다");
  const after = await w.submit(who, id, RIGHT);
  assert.notEqual(after.request?.id, before.request?.id);
  assert.ok(after.steps.some((step) => step.by === "system" && step.text === "로그인 정보를 저장했어요"), "사이트가 받아 준 뒤 저장 한 줄");
  assert.equal((await w.logins(who)).length, 1, "맞는 값 하나가 금고에");
  assert.equal(await w.passwordOf(who), RIGHT.password);
  assert.equal(w.sites[0].loggedIn, true);
  assert.ok(after.steps.some((step) => /칸을 채웠어요/.test(step.text)), "로그인 뒤 신청서를 채웠다(일이 이어진다)");
  assert.ok(after.status === "done" || (after.status === "needs_human" && after.request?.kind !== "login"), `다음 자리는 로그인이 아니다 — ${after.status} ${after.request?.kind}`);
  const saveLine = after.steps.findIndex((step) => step.text === "로그인 정보를 저장했어요");
  const wrongLine = after.steps.findIndex((step) => step.text === failLine("login_wrong"));
  assert.ok(wrongLine >= 0 && wrongLine < saveLine, "틀림 한 줄 → (다시 넣음) → 저장 한 줄 차례");
});

await rule("③ 같은 카드로 세 번 틀리면 그때 화면 넘겨받기(까닭 한 줄) — 금고에는 아무것도 없다", async () => {
  const w = await world({ wrongShows: "modal" });
  const who = owner("thrice"), id = await w.start(who);
  await w.settle(id);
  let now = await w.state(id);
  for (let i = 1; i < LOGIN_MAX_FAILS; i++) { now = await w.submit(who, id, { username: RIGHT.username, password: `wrong-${i}` }); assert.equal(now.request?.vault, SITE, `${i}번째 틀림 — 아직 카드`); }
  now = await w.submit(who, id, { username: RIGHT.username, password: "wrong-last" });
  assert.equal(now.status, "needs_human", "막다른 곳이 아니다 — 다음 자리가 있다");
  assert.equal(now.request?.kind, "login");
  assert.ok(!now.request?.vault, "세 번째에는 금고 카드가 아니라");
  assert.notEqual(now.request?.screen, false, "화면 넘겨받기");
  assert.equal(now.request?.message, failLine("login_wrong_thrice"));
  assert.deepEqual(await w.logins(who), []);
  assert.equal(w.sites[0].errorsClosed, LOGIN_MAX_FAILS);
});

await rule("④ 저장해 둔 로그인이 바뀌었으면 같은 카드가 까닭과 함께 — 옛 값은 성공한 새 값으로만 바뀐다", async () => {
  const w = await world({ wrongShows: "modal" });
  const who = owner("changed");
  await w.vault.saveLogin(who, SITE, { username: RIGHT.username, password: "old-pw" });
  const id = await w.start(who);
  const first = await w.settle(id);
  assert.equal(first.request?.vault, SITE, "저장한 로그인이 안 먹으면 금고 카드");
  assert.equal(first.request?.message, failLine("login_wrong"));
  assert.equal(await w.passwordOf(who), "old-pw", "틀렸다고 옛 값을 지우지 않는다");
  const again = await w.submit(who, id, { username: RIGHT.username, password: "also-wrong" });
  assert.equal(again.request?.vault, SITE);
  assert.equal(await w.passwordOf(who), "old-pw", "틀린 새 값으로 바꾸지 않는다");
  await w.submit(who, id, RIGHT);
  assert.equal(await w.passwordOf(who), RIGHT.password, "성공한 새 값으로만 바뀐다");
  assert.equal((await w.logins(who)).length, 1, "같은 자리에 하나");
});

await rule("⑤ 카드에서 하지 않기를 고르면 깔끔하게 끝나고, 다시 시키면 카드가 다시", async () => {
  const w = await world();
  const who = owner("dismiss"), id = await w.start(who);
  const first = await w.settle(id);
  await w.call("POST", `/runs/${id}/answer`, { requestId: first.request!.id, answer: { action: "dismiss" } });
  const ended = await w.settle(id, first);
  assert.equal(ended.status, "stopped");
  assert.ok(ended.ended && /[가-힣]/.test(ended.ended), "끝난 까닭 한 줄");
  assert.deepEqual(await w.logins(who), []);
  const id2 = await w.start(who);
  const again = await w.settle(id2);
  assert.equal(again.request?.vault, SITE, "다시 시키면 카드가 다시");
});

await rule("⑥ 같은 사이트를 다시 시키면 로그인 카드 없이 저장된 로그인으로", async () => {
  const w = await world();
  const who = owner("again"), id = await w.start(who);
  await w.settle(id);
  await w.submit(who, id, RIGHT);
  await w.call("POST", `/runs/${id}/stop`);
  for (let i = 0; i < 200 && (await w.state(id)).status !== "stopped"; i++) await tick();
  const id2 = await w.start(who);
  const next = await w.settle(id2);
  assert.ok(!(next.requests ?? []).some((request) => request.kind === "login"), `로그인 카드 없음 — ${JSON.stringify((next.requests ?? []).map((request) => request.kind))}`);
  assert.equal(w.sites[1].loggedIn, true, "저장된 로그인으로 들어갔다");
});

await rule("⑦ 시험 값 자리 — 버리면 저장되지 않고, 확인되면 그때 한 번 · 시험 값이 있는 동안 옛 로그인은 가려진다", async () => {
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  const who = owner("trial");
  await vault.saveLogin(who, SITE, { username: "old", password: "old-pw" });
  const commits: unknown[] = [];
  const trial = new TrialLogins(vault.forCustomer(who), async (into, _who, item) => ({ ok: true, saved: [await into.saveLogin("trial", SITE, item as { username: string; password: string })] }), async (item) => { commits.push(item); return true; });
  assert.ok((await trial.put(SITE, { username: "new", password: "new-pw" })).ok);
  const shown = (await trial.refs()).filter((ref) => ref.kind === "login");
  assert.equal(shown.length, 1, "같은 사이트의 로그인은 하나만 보인다");
  assert.ok(trial.owns(shown[0].id), "보이는 것은 시험 값");
  let typed = ""; await trial.use(shown[0].id, "password", async (plain) => { typed = plain; });
  assert.equal(typed, "new-pw");
  await trial.dropAll();
  assert.deepEqual(commits, [], "버리면 저장되지 않는다");
  assert.equal(await trial.confirm(SITE), false, "버린 뒤 확인할 것이 없다");
  const back = (await trial.refs()).filter((ref) => ref.kind === "login");
  assert.equal(back.length, 1); assert.ok(!trial.owns(back[0].id), "옛 로그인이 다시 보인다");
  await trial.put(SITE, { username: "new", password: "new-pw", remember: true });
  assert.equal(trial.remembers(SITE), true, "저장 칸을 골랐다");
  assert.equal(await trial.confirm(SITE), true);
  assert.equal(commits.length, 1, "확인되면 한 번 저장");
  assert.equal(await trial.confirm(SITE), false, "두 번 저장하지 않는다");
  assert.equal(JSON.stringify({ trial }), JSON.stringify({ trial: "[시험 중인 로그인]" }), "직렬화에 값이 없다");
  // 엔진의 눈 — 누른 뒤 화면
  const el = (label: string, extra: object = {}) => ({ label, kind: "input" as const, rect: { x: 0, y: 0, w: 10, h: 10 }, ...extra });
  const login = [el("아이디"), el("비밀번호", { inputType: "password" })];
  assert.equal(loginOutcome({ text: "", elements: [el("검색")] }, 1).kind, "ok", "비밀번호 칸이 사라지면 맞은 것");
  assert.equal(loginOutcome({ text: "휴대폰으로 받은 인증번호를 넣어 주세요", elements: [el("인증번호", { autocomplete: "one-time-code" })] }, 1).kind, "ok", "인증번호 화면은 비밀번호를 받아 준 것");
  assert.equal(loginOutcome({ text: "로그인 아이디 · 비밀번호 찾기", elements: login }, 1).kind, "wait", "늘 있는 글은 틀림이 아니다");
  assert.equal(loginOutcome({ text: "로그인", elements: login }, LOGIN_LOOKS).kind, "wrong", "세 번 봐도 그대로면 틀림");
  assert.equal(loginOutcome({ text: "비밀번호가 일치하지 않습니다", elements: login }, 1).kind, "wrong");
  assert.equal(loginOutcome({ text: "Invalid password", elements: login }, 1).kind, "wrong");
  assert.equal(loginOutcome({ text: "보안문자를 입력하세요", elements: login }, 1).kind, "hand", "보안문자는 손님에게(값은 저장하지 않는다)");
});

await rule("⑧ 화면 — 다시 뜬 카드는 까닭 한 줄 + 방금 넣은 아이디(비밀번호는 비움), 답한 알약은 '받았어요'(저장은 엔진이 확인한 뒤)", () => {
  const card = read("components/agent-vault-login-card.tsx");
  assert.match(card, /\{notice && <p [^>]*data-vault-login-retry/, "까닭 한 줄 자리");
  assert.match(card, /name="username" defaultValue=\{defaultUsername\}/, "아이디는 채워 둔다");
  const password = card.slice(card.indexOf('name="password"') - 200, card.indexOf('name="password"') + 200);
  assert.doesNotMatch(password, /defaultValue|value=/, "비밀번호는 채우지 않는다");
  assert.match(card, /state === "sent"/);
  assert.equal(VAULT_CARD_TEXT.sent, "로그인 정보를 받았어요");
  const runCard = read("components/agent-run-card.tsx");
  assert.match(runCard, /state: "sent" \}\); \}\} \/>\}/, "카드에 답한 순간의 알약은 '받았어요'");
  assert.doesNotMatch(runCard, /onSaved=\{[^}]*state: "saved"/, "답한 순간에 '저장했어요'라고 하지 않는다");
  assert.match(runCard, /vaultLogin\.retry \? \{ notice: vaultLogin\.message/, "다시 뜬 카드에 엔진의 까닭 한 줄");
  assert.match(runCard, /typedUser\.current = \{ site, username \}/, "아이디만 메모리에(비밀번호는 두지 않는다)");
  assert.doesNotMatch(runCard, /typedUser\.current = \{[^}]*password/);
});

if (failures.length) { console.log(`\n${failures.length} login-branch rule(s) failed`); process.exit(1); }
console.log("\nall login-branch rules passed");
})().catch((error) => { console.error(error); process.exit(1); });
