import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { failLine, isFailLine, type FailKind } from "../lib/agent/run/fail-kinds";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FULL_VAULT, TEST_RECIPE, testSite, type FakeSite } from "./agent-run-fake";
import { BROWSER_GONE_REASON, HANDOFF_TIMEOUT_REASON, memorySummaries, readConfig, RunnerCore, type PublicRun } from "./agent-runner/remote/core";

/*
 * 규칙: 막다른 곳 없음 — 넘겨받은 화면(needs_human)이나 도는 일에서 손님이 볼 수 있는 막다른 상태가 생기면 한 줄이 간다:
 * 무엇이 안 됐는지 · 까닭 · 다음에 할 것 하나. 조용히 멈춘 화면만 남지 않는다. 말은 실패 종류 표(lib/agent/run/fail-kinds.ts)에서 읽는다.
 * (2026-12-06 사장님: "안 되거나 로그인이 풀리면 거기에 상응하는 답변도 없어") 실제 AI 0 · 가짜 사이트.
 * 모든 갈림길에서 같은 검사(nextPlace): 손님 차례면 대기 카드가 꼭 하나이고 그 카드의 한 줄이 표의 말 · 끝났으면 끝 한 줄이 표의 말 · 그 한 줄이 일의 기록(대화)에도 있다.
 *   ① 문서 이동이 주소 규칙에 막힘(넘겨받은 화면) → 카드의 한 줄이 '이 주소는 열 수 없어요 — 까닭. 뒤로 가서 …'
 *   ② 로그인했던(저장해 둔) 로그인이 풀림 · 만료 → '로그인이 풀렸어요. 다시 로그인해 주세요.'
 *   ③ 저장된 아이디 · 비밀번호가 안 먹음 → '아이디나 비밀번호가 맞지 않아요. 다시 입력해 주세요.'(같은 금고 카드 — scripts/login-branches.test.ts 와 같은 길)
 *   ④ 손님 차례 시간 초과로 닫힘 · 서버 브라우저가 스스로 닫힘 → 끝 한 줄 '까닭. 처음부터 다시 …, 아니면 …?'(실패 답 꼴)
 *   ⑤ 손님이 [다 했어요]를 눌렀는데 아직 로그인 화면 → '아직 로그인이 안 됐어요. 다시 로그인해 주세요.'(같은 종류의 카드 다시 · 머리말 겹침 없음)
 */
const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const KEY = `runner-key-${"k".repeat(40)}`;
const SITE = "apply.test";
const owner = (name: string) => `dead-end-${name}`.padEnd(32, "x");

/** 막다른 곳 없음 — 다음 자리가 꼭 하나 있고, 그 한 줄이 표의 말이며 대화(일의 기록)에도 있다 */
function nextPlace(state: PublicRun, kind: FailKind, subject?: string) {
  const line = subject === undefined ? failLine(kind) : failLine(kind, subject);
  assert.ok(isFailLine(line), `${kind}: 표의 말`);
  if (state.status === "needs_human") {
    const pending = (state.requests ?? []).filter((request) => request.status === "pending");
    assert.equal(pending.length, 1, `손님 차례에는 대기 카드가 꼭 하나 — ${pending.length}`);
    assert.equal(state.request?.message, line, `카드의 한 줄 — ${state.request?.message}`);
  } else {
    assert.ok(["stopped", "failed", "done"].includes(state.status), state.status);
    assert.equal(state.ended, line, `끝 한 줄 — ${state.ended}`);
  }
  assert.equal(state.steps.filter((step) => step.by === "system").at(-1)?.text, line, "같은 한 줄이 일의 기록(대화)에");
}

async function world(opts: { saveCard?: boolean; site?: Parameters<typeof testSite>[0] } = {}) {
  const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
  assert.ok(config.ok);
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  const sites: FakeSite[] = [];
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const hooks: { gone?: () => void; blocked?: (why: string) => void } = {};
  const core = new RunnerCore({
    config: config.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: () => Date.parse("2026-12-06T01:00:00Z"),
    schedule: (fn: () => void, ms: number) => { timers.push({ fn, ms }); return () => {}; },
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async ({ onGone, onBlocked }) => { hooks.gone = onGone; hooks.blocked = onBlocked; const made = testSite({ host: SITE, login: true, account: { username: "me", password: "right-pw" }, ...opts.site }); sites.push(made); return { driver: made, dispose: async () => {} }; },
    createBrain: () => createScriptedBrain({ loginScreen: /로그인/ }),
    sealedFor: (who) => vault.forCustomer(who),
    ...(opts.saveCard ? { saveVaultItem: async () => ({ ok: true as const, saved: [] }) } : {}),
  });
  const call = async (method: string, path: string, body?: unknown) => (await core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null })).body as Record<string, unknown>;
  const state = async (id: string) => (await call("GET", `/runs/${id}`)) as unknown as PublicRun;
  const settle = async (id: string, before?: PublicRun) => { const until = Date.now() + 10_000; while (Date.now() < until) { const now = await state(id); if (now.status !== "running" && (!before || now.request?.id !== before.request?.id || now.status !== before.status)) return now; await new Promise((resolve) => setTimeout(resolve, 2)); } throw new Error("끝나지 않았어요"); };
  const start = async (who: string) => String((await call("POST", "/runs", { owner: who, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, allowSave: true })).runId);
  return { vault, sites, timers, hooks, call, state, settle, start, handoffMs: config.config.handoffTimeoutMs };
}

(async () => {
await rule("① 넘겨받은 화면에서 문서 이동이 주소 규칙에 막히면 — 카드의 한 줄이 '이 주소는 열 수 없어요 — 까닭. 뒤로 가서 …'(크롬 오류 화면만 남지 않는다)", async () => {
  const w = await world();
  const id = await w.start(owner("blocked"));
  const first = await w.settle(id);
  assert.equal(first.status, "needs_human");
  w.hooks.blocked!("내부 주소는 열지 않아요");
  const now = await w.state(id);
  nextPlace(now, "page_blocked", "내부 주소는 열지 않아요");
  assert.equal(now.request?.id, first.request?.id, "카드는 그대로 — 한 줄만 그 까닭으로");
});

await rule("② 저장해 둔 로그인이 풀림 · 만료 → '로그인이 풀렸어요. 다시 로그인해 주세요.'", async () => {
  const w = await world();
  const who = owner("lost");
  await w.vault.forCustomer(who).saveSession(SITE, `${SITE} 로그인`, JSON.stringify({ cookie: "expired" }));
  const id = await w.start(who);
  const now = await w.settle(id);
  assert.ok(now.steps.some((step) => /불러왔어요/.test(step.text)), "저장해 둔 로그인 상태를 불러왔다");
  assert.equal(now.request?.kind, "login");
  nextPlace(now, "login_lost");
});

await rule("③ 저장된 아이디 · 비밀번호가 안 먹으면 → '아이디나 비밀번호가 맞지 않아요. 다시 입력해 주세요.'(같은 금고 카드)", async () => {
  const w = await world({ saveCard: true });
  const who = owner("stale");
  await w.vault.saveLogin(who, SITE, { username: "me", password: "old-pw" });
  const id = await w.start(who);
  const now = await w.settle(id);
  assert.equal(now.request?.vault, SITE);
  nextPlace(now, "login_wrong");
});

await rule("④ 손님 차례 시간 초과로 닫힘 · 서버 브라우저가 스스로 닫힘 → 끝 한 줄 '까닭 + 처음부터 다시 · 다른 길 물음'", async () => {
  const w = await world();
  const id = await w.start(owner("timeout"));
  const first = await w.settle(id);
  assert.equal(first.status, "needs_human");
  const timer = w.timers.find((item) => item.ms === w.handoffMs);
  assert.ok(timer, "손님 차례 시간 상한이 걸렸다");
  timer!.fn();
  const ended = await w.settle(id, first);
  assert.equal(HANDOFF_TIMEOUT_REASON, failLine("handoff_timeout"));
  nextPlace(ended, "handoff_timeout");
  assert.match(ended.ended!, /처음부터 다시 해 드릴까요, 아니면 .+\?$/, "다음에 할 것 — 다른 길 두 가지를 한 물음으로");

  const g = await world();
  const id2 = await g.start(owner("gone"));
  const before = await g.settle(id2);
  g.hooks.gone!();
  const gone = await g.settle(id2, before);
  assert.equal(BROWSER_GONE_REASON, failLine("browser_gone"));
  nextPlace(gone, "browser_gone");
  assert.match(gone.ended!, /처음부터 다시 해 드릴까요, 아니면 .+\?$/);
});

await rule("⑤ [다 했어요]를 눌렀는데 아직 로그인 화면 → '아직 로그인이 안 됐어요. 다시 로그인해 주세요.'(같은 종류의 카드 다시 · 머리말 겹침 없음)", async () => {
  // 화면 넘겨받기(금고 카드가 켜진 일이어도 화면이었으면 화면 그대로) · 금고 카드(값을 넣지 않고 마쳤다고 함) 둘 다
  for (const [name, setup] of [["screen", { saveCard: true, site: { social: "only" as const } }], ["screen-no-card", { saveCard: false }], ["card", { saveCard: true }]] as const) {
    const w = await world(setup);
    const id = await w.start(owner(`not-yet-${name}`));
    const first = await w.settle(id);
    assert.equal(first.request?.kind, "login", name);
    await w.call("POST", `/runs/${id}/answer`, { requestId: first.request!.id, answer: { action: "done" } });
    const again = await w.settle(id, first);
    assert.notEqual(again.request?.id, first.request?.id, name);
    assert.equal(again.request?.kind, "login", name);
    assert.equal(again.request?.vault, first.request?.vault, `${name}: 같은 종류의 카드 다시`);
    nextPlace(again, "login_not_yet");
  }
  const runCard = read("components/agent-run-card.tsx");
  assert.match(runCard, /browser\.retry && !isFailLine\(browser\.message\) \?/, "표의 말 앞에 '아직 끝나지 않은 것 같아요'를 겹쳐 붙이지 않는다");
});

if (failures.length) { console.log(`\n${failures.length} dead-end rule(s) failed`); process.exit(1); }
console.log("\nall dead-end rules passed");
})().catch((error) => { console.error(error); process.exit(1); });
