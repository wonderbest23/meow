import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { APPROVAL_APP, DEMAND_SAY, DEMAND_TABLE, DEMANDS, OUTCOMES, type Demand, type OutcomeId } from "../lib/agent/run/demands";
import { FAIL_KINDS, failLine, isFailLine } from "../lib/agent/run/fail-kinds";
import { REQUEST_KINDS } from "../lib/agent/run/requests";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import type { Brain } from "../lib/agent/run/types";
import { saveVaultItemOnRunner } from "../lib/agent/vault-login/runner-save";
import { newTransitKeys, sealForRunner, transitPrivateKey } from "../lib/agent/vault-login/transit";
import { loginWays, wayNames, waysHint } from "../lib/agent/vault-login/ways";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FULL_VAULT, listBrain, TEST_RECIPE, testSite, type FakeSite, type FakeSiteOptions } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type PublicRun } from "./agent-runner/remote/core";

/*
 * 규칙: 손님에게 넘기는 장면은 표 하나(lib/rules/human-demands.json)로 예측한다 — 요구 종류 × 결과 갈래(잘 됨 · 값이 틀림 · 시간 지남 · 거절/닫음/답 없음 · 사이트가 막음 · 나중에 다시 풀림).
 * (2026-12-06 사장님: "우리가 그래도 예측은 할 수 있어야지") 실제 AI 0 · 운영 DB 0 · 가짜 사이트.
 *   (가) 표의 모든 칸에 카드 종류와 다음 행동이 정해져 있다(뜻 없는 칸은 '해당 없음' + 까닭)
 *   (나) 엔진은 칸의 한 줄을 표에서 읽는다 — runner.ts 에 표 칸의 줄 이름을 직접 적지 않는다
 *   (다) 'done' 칸은 가짜 사이트에서 실제로 한 번 돌려 정한 대로 가는지 본다. 표에 칸을 더하면 이 시험이 저절로 늘고, done 인데 돌림이 없으면 떨어진다
 *   미구현(todo) 칸은 숨기지 않고 수를 적는다.
 * 다른 길(참고 앱 실측 — 저장소 밖 03-행동-표 ①B · ⑦A/C): 로그인 화면에 보이는 아이디 찾기 · 일회용 번호 · QR 은 카드의 보기 + 한 줄, 고르면 그 페이지로,
 * 거기서 손님만 가진 것(인증번호)은 늘 쓰던 카드로, 찾은 아이디를 대화에 알리고 로그인 카드로 돌아온다. 2단계 앱 승인은 기다렸다가 이어서 · 시간이 지나면 다시 보낼지.
 */
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const KEY = `runner-key-${"k".repeat(40)}`;
const SITE = "apply.test";
const RIGHT = { username: "me@example.com", password: "right-pw-1234" };
const CODE = "246810";
let seq = 0;
const owner = (name: string) => `demand-${name}-${++seq}`.slice(0, 32).padEnd(32, "x");

async function world(site: Partial<FakeSiteOptions> = {}, brain?: () => Brain) {
  const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
  assert.ok(config.ok);
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  const keys = await newTransitKeys(), privateKey = await transitPrivateKey(keys.privateKey);
  const sites: FakeSite[] = [];
  const core = new RunnerCore({
    config: config.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: () => Date.parse("2026-12-06T01:00:00Z"), schedule: () => () => {},
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async () => { const made = testSite({ host: SITE, login: true, account: RIGHT, ...site }); sites.push(made); return { driver: made, dispose: async () => {} }; },
    createBrain: brain ?? (() => createScriptedBrain({ loginScreen: /로그인/ })),
    sealedFor: (who) => vault.forCustomer(who),
    saveVaultItem: (who, item) => saveVaultItemOnRunner(vault, privateKey, who, item),
    openVaultItem: (into, who, item) => saveVaultItemOnRunner(into, privateKey, who, item),
  });
  const call = async (method: string, path: string, body?: unknown) => { const reply = await core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null }); return { status: reply.status, json: reply.body as Record<string, unknown> }; };
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).json as unknown as PublicRun;
  const settle = async (id: string, before?: PublicRun) => { const until = Date.now() + 10_000; while (Date.now() < until) { const now = await state(id); if (now.status !== "running" && (!before || now.request?.id !== before.request?.id || now.status !== before.status)) return now; await new Promise((resolve) => setTimeout(resolve, 2)); } throw new Error("끝나지 않았어요"); };
  const who = owner("w");
  const start = async () => { const reply = await call("POST", "/runs", { owner: who, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, allowSave: true }); assert.ok(reply.json.runId, JSON.stringify(reply.json)); return String(reply.json.runId); };
  const answer = async (id: string, body: Record<string, unknown>) => { const now = await state(id); const reply = await call("POST", `/runs/${id}/answer`, { requestId: now.request!.id, answer: body }); assert.equal(reply.json.ok, true, `답이 먹어야 한다 — ${JSON.stringify(reply.json)} · ${JSON.stringify(now.request)}`); return settle(id, now); };
  /** 손님이 금고 카드에 넣고 [로그인] */
  const submit = async (id: string, values: { username: string; password: string }) => {
    const now = await state(id);
    assert.ok(now.request?.vault, `금고 카드가 떠 있어야 한다 — ${JSON.stringify(now.request)}`);
    // 저장 칸을 골랐다(remember — 2026-12-08 부터 고른 값만 저장, scripts/login-card-in-chat.test.ts ③) · 일의 카드 값(forRun)
    const saved = await call("POST", "/vault/item", { owner: who, forRun: true, item: { kind: "login", site: now.request!.vault, username: values.username, password: await sealForRunner(keys.publicKey, "password", values.password), remember: true } });
    assert.equal(saved.json.ok, true, `금고에 맡기기가 받아져야 한다 — ${saved.status} ${JSON.stringify(saved.json)}`);
    return answer(id, { action: "done" });
  };
  /** 손님이 넘겨받은 화면에서 직접 — 칸을 누르고 친다 · 단추를 누른다(엔진 · 두뇌를 지나지 않는다) */
  const byHand = async (label: string, text?: string) => {
    const site = sites[0], el = (await site.read()).elements.find((item) => item.label === label);
    if (!el) throw new Error(`화면에 없는 것: ${label}`);
    await site.human({ type: "tap", x: el.rect.x + 5, y: el.rect.y + 5 });
    if (text !== undefined) await site.human({ type: "text", text });
  };
  const choose = async (id: string, label: string) => { const now = await state(id); const option = now.request?.options?.find((item) => item.label === label); assert.ok(option, `보기에 '${label}' — ${JSON.stringify(now.request?.options)}`); return answer(id, { action: "choose", optionId: option!.id }); };
  return { vault, who, sites, state, settle, start, answer, submit, byHand, choose };
}
type World = Awaited<ReturnType<typeof world>>;

/** 칸을 한 번 돌린 결과 — handed: 그 요구를 손님에게 넘긴 카드가 뜬 상태 · after: 결과 갈래 뒤 상태 */
type Ran = { handed: PublicRun; after: PublicRun; subject?: string; ways?: boolean };

/* 흔한 앞 단계 — 금고 카드에 맞는 값 → 인증번호 화면 / 2단계 앱 승인 화면 */
async function toCode(w: World) { const id = await w.start(); await w.settle(id); const handed = await w.submit(id, RIGHT); return { id, handed }; }
async function toApproval(w: World) { const id = await w.start(); await w.settle(id); const handed = await w.submit(id, RIGHT); return { id, handed }; }

const SCENARIOS: Record<string, () => Promise<Ran>> = {
  "credentials.ok": async () => { const w = await world(); const id = await w.start(); const handed = await w.settle(id); const after = await w.submit(id, RIGHT); assert.ok(after.steps.some((step) => step.text === "로그인 정보를 저장했어요")); return { handed, after }; },
  "credentials.wrong": async () => {
    const w = await world({ ways: { code: CODE } });
    const id = await w.start(); const handed = await w.settle(id);
    const after = await w.submit(id, { username: RIGHT.username, password: "wrong-pw" });
    return { handed, after, ways: true, subject: wayNames(loginWays((await w.sites[0].read()).elements)) };
  },
  "credentials.declined": async () => { const w = await world(); const id = await w.start(); const handed = await w.settle(id); return { handed, after: await w.answer(id, { action: "dismiss" }) }; },
  "credentials.blocked": async () => { const w = await world({ locks: true }); const id = await w.start(); const handed = await w.settle(id); return { handed, after: await w.submit(id, { username: RIGHT.username, password: "wrong-pw" }) }; },
  "credentials.lost": async () => {
    const w = await world();
    await w.vault.forCustomer(w.who).saveSession(SITE, `${SITE} 로그인`, JSON.stringify({ cookie: "expired" }));
    const id = await w.start(); const after = await w.settle(id);
    assert.ok(after.steps.some((step) => /불러왔어요/.test(step.text)), "저장해 둔 로그인 상태를 불러왔다");
    return { handed: after, after };
  },
  "code.ok": async () => { const w = await world({ otp: { code: CODE } }); const { id, handed } = await toCode(w); await w.byHand("인증번호", CODE); await w.byHand("확인"); return { handed, after: await w.answer(id, { action: "done" }) }; },
  "code.wrong": async () => { const w = await world({ otp: { code: CODE } }); const { id, handed } = await toCode(w); await w.byHand("인증번호", "000000"); await w.byHand("확인"); return { handed, after: await w.answer(id, { action: "done" }) }; },
  "code.expired": async () => { const w = await world({ otp: { code: CODE } }); const { id, handed } = await toCode(w); w.sites[0].expireCode(); return { handed, after: await w.answer(id, { action: "done" }) }; },
  "code.declined": async () => { const w = await world({ otp: { code: CODE } }); const { id, handed } = await toCode(w); return { handed, after: await w.answer(id, { action: "dismiss" }) }; },
  "app_approval.ok": async () => { const w = await world({ twoStep: true }); const { id, handed } = await toApproval(w); w.sites[0].approveTwoStep(); return { handed, after: await w.answer(id, { action: "done" }) }; },
  "app_approval.wrong": async () => { const w = await world({ twoStep: true }); const { id, handed } = await toApproval(w); return { handed, after: await w.answer(id, { action: "done" }) }; },
  "app_approval.expired": async () => { const w = await world({ twoStep: true }); const { id, handed } = await toApproval(w); w.sites[0].expireTwoStep(); return { handed, after: await w.answer(id, { action: "done" }) }; },
  "app_approval.declined": async () => { const w = await world({ twoStep: true }); const { id, handed } = await toApproval(w); return { handed, after: await w.answer(id, { action: "dismiss" }) }; },
  "captcha.declined": async () => { const w = await world({ captcha: true }); const id = await w.start(); const handed = await w.settle(id); return { handed, after: await w.answer(id, { action: "dismiss" }) }; },
  "choice.ok": async () => {
    const w = await world({ login: false }, () => listBrain([{ kind: "ask_choice", question: "어느 지점으로 할까요?", options: ["강남점", "홍대점"] }, { kind: "done", summary: "골라 주신 지점으로 했어요" }]));
    const id = await w.start(); const handed = await w.settle(id);
    return { handed, after: await w.choose(id, "홍대점") };
  },
  "choice.declined": async () => {
    const w = await world({ login: false }, () => listBrain([{ kind: "ask_choice", question: "어느 지점으로 할까요?", options: ["강남점", "홍대점"] }, { kind: "done", summary: "지점 없이 마쳤어요" }]));
    const id = await w.start(); const handed = await w.settle(id);
    return { handed, after: await w.answer(id, { action: "dismiss" }) };
  },
};

/** 칸에 정한 대로 갔는가 — 넘긴 카드 종류 · 다음 행동 · 한 줄(그 줄이 일의 기록에도) */
function expectCell(demand: Demand, outcome: OutcomeId, ran: Ran) {
  const cell = demand.cells[outcome], where = `${demand.id}.${outcome}`;
  assert.equal(ran.handed.request?.kind, demand.card, `${where}: 넘긴 카드 — ${JSON.stringify(ran.handed.request)}`);
  const kind = ran.ways && cell.lineWays ? cell.lineWays : cell.line;
  const line = kind ? (ran.subject === undefined ? failLine(kind) : failLine(kind, ran.subject)) : null;
  const { after } = ran;
  if (cell.next === "continue") {
    assert.ok(after.status === "done" || (after.status === "needs_human" && after.request?.id !== ran.handed.request?.id && !isFailLine(after.request?.message ?? "")), `${where}: 이어서 — ${after.status} · ${JSON.stringify(after.request)} · ${after.ended}`);
    assert.ok(!after.ended || after.status === "done", `${where}: 멈추지 않았다 — ${after.ended}`);
  } else if (cell.next === "same_card") {
    assert.equal(after.status, "needs_human", where);
    assert.equal(after.request?.kind, demand.card, `${where}: 같은 종류의 카드`);
    if (ran.handed !== ran.after) assert.notEqual(after.request?.id, ran.handed.request?.id, `${where}: 새 카드`);
    assert.equal(after.request?.message, line, `${where}: 카드의 한 줄`);
  } else if (cell.next === "pick_way") {
    assert.equal(after.status, "needs_human", where);
    assert.equal(after.request?.kind, "choice", `${where}: 고르기 카드`);
    assert.equal(after.request?.message, line, `${where}: 카드의 한 줄`);
    assert.ok((after.request?.options ?? []).length >= 2, `${where}: 길이 둘 이상`);
  } else if (cell.next === "wait") {
    assert.equal(after.status, "needs_human", where);
    assert.equal(after.request?.kind, demand.card, where);
  } else if (cell.next === "say_stop") {
    assert.ok(["stopped", "failed"].includes(after.status), `${where}: 멈춤 — ${after.status}`);
    assert.equal(after.ended, line, `${where}: 끝 한 줄`);
  } else assert.fail(`${where}: 다음 행동이 없다`);
  if (line) assert.equal(after.steps.filter((step) => step.by === "system").at(-1)?.text, line, `${where}: 같은 한 줄이 일의 기록(대화)에`);
  const pending = (after.requests ?? []).filter((request) => request.status === "pending");
  assert.equal(pending.length, after.status === "needs_human" ? 1 : 0, `${where}: 대기 카드는 손님 차례에 꼭 하나`);
}

(async () => {
const NEXTS = DEMAND_TABLE.nexts.map((item) => item.id);
const cells = DEMANDS.flatMap((demand) => OUTCOMES.map((outcome) => ({ demand, outcome, cell: demand.cells[outcome] })));

await rule("(가) 표의 모든 칸에 카드 종류와 다음 행동이 정해져 있다 — 요구 종류마다 여섯 갈래 · 뜻 없는 칸은 '해당 없음' + 까닭 · 줄은 실패 종류 표에 있다", () => {
  assert.ok(DEMANDS.length >= 14, `요구 종류 ${DEMANDS.length}`);
  assert.deepEqual(OUTCOMES, ["ok", "wrong", "expired", "declined", "blocked", "lost"]);
  assert.equal(new Set(DEMANDS.map((demand) => demand.id)).size, DEMANDS.length, "요구 종류 이름이 겹치지 않는다");
  for (const demand of DEMANDS) {
    assert.ok((REQUEST_KINDS as readonly string[]).includes(demand.card) && DEMAND_TABLE.cards.includes(demand.card), `${demand.id}: 카드 종류 ${demand.card}`);
    assert.deepEqual(Object.keys(demand.cells).sort(), [...OUTCOMES].sort(), `${demand.id}: 여섯 갈래가 모두 있다`);
  }
  for (const { demand, outcome, cell } of cells) {
    const where = `${demand.id}.${outcome}`;
    assert.ok(["done", "todo", "na"].includes(cell.state), `${where}: 상태 ${cell.state}`);
    if (cell.state === "na") { assert.ok(cell.note && cell.note.length >= 6, `${where}: 해당 없음의 까닭`); assert.equal(cell.next, undefined, `${where}: 해당 없음에는 다음 행동이 없다`); continue; }
    assert.ok(cell.next && NEXTS.includes(cell.next), `${where}: 다음 행동 ${cell.next}`);
    for (const line of [cell.line, cell.lineWays]) if (line) assert.ok(line in FAIL_KINDS, `${where}: 실패 종류 표에 없는 줄 ${line}`);
    if (cell.state === "done" && ["same_card", "pick_way", "say_stop"].includes(cell.next!)) assert.ok(cell.line, `${where}: 손님에게 보일 한 줄`);
  }
});

await rule("(나) 엔진은 칸의 한 줄을 표에서 읽는다 — runner.ts 에 표 칸의 줄 이름을 직접 쓰지 않는다(demandLine · demandCell 로만)", () => {
  const runner = read("lib/agent/run/runner.ts").replace(/^\s*(\/\/|\*).*$/gm, "");
  const lines = new Set(cells.flatMap(({ cell }) => [cell.line, cell.lineWays]).filter((line): line is NonNullable<typeof line> => Boolean(line)));
  for (const line of lines) assert.ok(!new RegExp(`failLine\\(\\s*"${line}"`).test(runner), `runner.ts 가 '${line}' 을 직접 쓴다 — 표(demandLine)에서 읽어야 한다`);
  assert.match(runner, /demandLine\("credentials", "wrong"/);
  assert.match(runner, /demandLine\("credentials", "lost"\)/);
  assert.match(runner, /demandCell\(demandOf\(/);
  assert.match(read("lib/agent/run/demands.ts"), /from "\.\.\/\.\.\/rules\/human-demands\.json"/, "정본은 lib/rules/human-demands.json 한 곳");
});

const done = cells.filter(({ cell }) => cell.state === "done"), todo = cells.filter(({ cell }) => cell.state === "todo"), na = cells.filter(({ cell }) => cell.state === "na");
await rule(`(다) 돌림 칸과 가짜 사이트 돌림이 짝이다 — done 인데 돌림이 없으면 · 돌림이 있는데 done 이 아니면 떨어진다(표 ${cells.length}칸: 돌림 ${done.length} · 미구현 ${todo.length} · 해당 없음 ${na.length})`, () => {
  const keys = new Set(done.map(({ demand, outcome }) => `${demand.id}.${outcome}`));
  for (const key of keys) assert.ok(SCENARIOS[key], `${key}: done 인데 가짜 사이트 돌림이 없다`);
  for (const key of Object.keys(SCENARIOS)) assert.ok(keys.has(key), `${key}: 돌림이 있는데 표에서 done 이 아니다`);
  console.log(`     미구현 ${todo.length}칸: ${todo.map(({ demand, outcome }) => `${demand.id}.${outcome}`).join(" · ")}`);
});
for (const { demand, outcome } of done) {
  const key = `${demand.id}.${outcome}`;
  await rule(`(다) ${demand.name} × ${DEMAND_TABLE.outcomes.find((item) => item.id === outcome)!.name} — ${demand.card} 카드 → ${DEMAND_TABLE.nexts.find((item) => item.id === demand.cells[outcome].next)!.name}`, async () => {
    const scenario = SCENARIOS[key];
    assert.ok(scenario, `${key}: 돌림 없음`);
    expectCell(demand, outcome, await scenario());
  });
}

await rule("(가') 로그인 화면에 다른 길이 보이면 — 처음 금고 카드부터 한 줄에 미리 알리고(보기로 싣고), 틀리면 '다시 넣거나 … 가운데 골라' 한 줄 · 틀린 값은 금고에 없다", async () => {
  const w = await world({ ways: { code: CODE } });
  const id = await w.start(); const first = await w.settle(id);
  const ways = loginWays((await w.sites[0].read()).elements);
  assert.deepEqual(ways.map((way) => way.kind), ["find_id", "find_pw", "one_time", "qr"], "화면의 링크 이름에서 읽은 넷");
  assert.equal(first.request?.vault, SITE);
  assert.ok(first.request!.message.endsWith(waysHint(ways).trim()), `처음 카드의 한 줄 — ${first.request!.message}`);
  assert.deepEqual(first.request?.options?.map((option) => option.label), ways.map((way) => way.label), "카드의 보기는 화면의 이름 그대로");
  const again = await w.submit(id, { username: RIGHT.username, password: "wrong-pw" });
  assert.equal(again.request?.message, failLine("login_wrong_ways", wayNames(ways)));
  assert.deepEqual(again.request?.options?.map((option) => option.label), ways.map((way) => way.label));
  assert.deepEqual((await w.vault.forCustomer(w.who).refs()).filter((ref) => ref.kind === "login"), [], "틀린 값은 금고에 없다");
  // 보기 밖의 고르기 · 짧은 답(value)은 로그인 카드가 받지 않는다
  const now = await w.state(id);
  const odd = await (async () => { const reply = await w.answer(id, { action: "choose", value: "아무 말" }).catch((error: Error) => error); return reply; })();
  assert.ok(odd instanceof Error, "로그인 카드는 보기 번호로만 고른다");
  assert.equal((await w.state(id)).request?.id, now.request?.id);
});

await rule("(나') '아이디 찾기'를 고르면 → 엔진이 그 링크를 누름 → 찾기 페이지(받기는 두뇌) → 인증번호 칸에서 otp 카드 → 찾은 아이디를 대화에 한 줄 → 로그인 카드로 돌아옴 → 맞는 값이면 이어서", async () => {
  const w = await world({ ways: { code: CODE } });
  const id = await w.start(); await w.settle(id);
  await w.submit(id, { username: "who-am-i", password: "wrong-pw" });
  const otp = await w.choose(id, "아이디 찾기");
  assert.equal(otp.request?.kind, "otp", `인증번호 카드 — ${JSON.stringify(otp.request)}`);
  assert.equal(w.sites[0].page, "find_code");
  assert.ok(otp.steps.some((step) => step.text === "'아이디 찾기'을(를) 눌렀어요"), "엔진이 화면의 그 링크를 눌렀다");
  assert.equal(w.sites[0].agent("type").filter((item) => item.label === "인증번호").length, 0, "엔진 · 두뇌는 인증번호 칸에 넣지 않는다");
  await w.byHand("인증번호", CODE); await w.byHand("확인");
  const back = await w.answer(id, { action: "done" });
  assert.ok(back.steps.some((step) => step.text === DEMAND_SAY.foundId(RIGHT.username)), `찾은 아이디를 대화에 — ${back.steps.map((step) => step.text).join(" / ")}`);
  assert.equal(back.request?.kind, "login", "로그인 카드로 돌아왔다");
  assert.equal(back.request?.vault, SITE);
  assert.equal(w.sites[0].page, "login");
  const after = await w.submit(id, RIGHT);
  assert.ok(after.status === "done" || (after.status === "needs_human" && after.request?.kind !== "login"), `맞는 값이면 이어서 — ${JSON.stringify(after.request)}`);
  assert.equal((await w.vault.forCustomer(w.who).refs()).filter((ref) => ref.kind === "login").length, 1, "사이트가 받아 준 값만 금고에");
});

await rule("(다') 로그인 통과 뒤 2단계 승인 — 입력칸 없는 기다림 화면이면 앱 승인 카드(화면 안 펼침, AI 0번) → 손님 '승인했어요' → 이어서 + '로그인을 마쳤어요' 한 줄", async () => {
  const w = await world({ twoStep: true });
  const { id, handed } = await toApproval(w);
  assert.equal(handed.request?.kind, "login"); assert.equal(handed.request?.app, APPROVAL_APP); assert.equal(handed.request?.screen, false);
  assert.equal(handed.request?.message, failLine("approval_wait"));
  assert.ok(handed.steps.some((step) => step.text === "로그인 정보를 저장했어요"), "비밀번호는 통과 — 그때 저장");
  w.sites[0].approveTwoStep();
  const after = await w.answer(id, { action: "done" });
  assert.ok(after.steps.some((step) => step.text === DEMAND_SAY.approvedByHuman));
  assert.ok(after.steps.some((step) => step.text === DEMAND_SAY.approvalPassed), "지나가면 한 줄 + 이어서");
  assert.notEqual(after.request?.kind, "login");
});

await rule("(라') 기다리다 시간이 지나면 — '승인 시간이 지났어요. 알림을 다시 보낼까요?' 고르기 → 다시 보내기면 엔진이 화면 단추를 한 번 누르고 새 승인 카드 · 그만두기면 한 줄로 멈춤", async () => {
  const w = await world({ twoStep: true });
  const { id } = await toApproval(w);
  w.sites[0].expireTwoStep();
  const ask = await w.answer(id, { action: "done" });
  assert.equal(ask.request?.kind, "choice"); assert.equal(ask.request?.message, failLine("approval_expired"));
  assert.deepEqual(ask.request?.options?.map((option) => option.label), ["다시 보내기", DEMAND_SAY.stopOption], "화면의 단추 이름 그대로 + 그만두기");
  const again = await w.choose(id, "다시 보내기");
  assert.equal(w.sites[0].twoResent, 1, "엔진이 다시 보내기를 한 번 눌렀다");
  assert.equal(again.request?.kind, "login"); assert.equal(again.request?.message, failLine("approval_wait"), "새 승인 카드");
  w.sites[0].approveTwoStep();
  const after = await w.answer(id, { action: "done" });
  assert.notEqual(after.request?.kind, "login", "승인 뒤 이어서");
  // 인증번호도 같은 틀 — 시간 지남 → 다시 받기 → 새 인증번호 카드
  const c = await world({ otp: { code: CODE } });
  const run = await toCode(c);
  c.sites[0].expireCode();
  const askCode = await c.answer(run.id, { action: "done" });
  assert.equal(askCode.request?.message, failLine("code_expired"));
  const codeAgain = await c.choose(run.id, "다시 받기");
  assert.equal(c.sites[0].otpResent, 1);
  assert.equal(codeAgain.request?.kind, "otp", "새 인증번호 카드");
  // 그만두기
  const s = await world({ twoStep: true });
  const stopRun = await toApproval(s);
  s.sites[0].expireTwoStep();
  await s.answer(stopRun.id, { action: "done" });
  const stopped = await s.choose(stopRun.id, DEMAND_SAY.stopOption);
  assert.equal(stopped.status, "stopped"); assert.equal(stopped.ended, failLine("human_declined"));
});

if (failures.length) { console.log(`\n${failures.length} human-demand rule(s) failed`); process.exit(1); }
console.log(`\nall human-demand rules passed — 표 ${cells.length}칸: 돌림 ${done.length} · 미구현 ${todo.length} · 해당 없음 ${na.length}`);
})().catch((error) => { console.error(error); process.exit(1); });
