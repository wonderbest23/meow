import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { VAULT_CARD_TEXT } from "../lib/agent/vault-login/card";
import { asScreenLogin, socialLoginButtons, socialOnlyLogin, socialSignupSaid, vaultCardFits } from "../lib/agent/vault-login/other-way";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { REST_SAID } from "../lib/talk/cards-rest";
import { FakeSite, FULL_VAULT, TEST_RECIPE, testSite, type FakeSiteOptions } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type PublicRun } from "./agent-runner/remote/core";

/*
 * 규칙: 로그인 카드에는 아이디 · 비밀번호 말고 손님이 직접 로그인하는 길이 늘 하나 있다 — 실제 AI 0 · 운영 DB 0 · 가짜 사이트.
 * 운영에서 본 구멍: 네이버 · 카카오 아이디로 가입한 사이트는 금고형 로그인 카드(아이디 · 비밀번호 칸뿐)로 갈 길이 없었다 —
 * 손님이 대화로 말해야 AI 가 '직접 해 주세요'라고 했고, 틀린 값으로 로그인이 실패한 뒤에야 화면 카드가 떴다.
 *   1) 카드 — 금고 카드 · 대화 로그인 카드 둘 다 '다른 방법으로 로그인(네이버 · 카카오 등)' 한 줄이 늘 보이고, 칸이 비어 있어도 누를 수 있다
 *   2) 누르면 AI 를 부르지 않고 같은 요청(같은 번호)을 화면 넘겨받기로 연다 — 금고 표시를 떼고 화면 차례
 *   3) 엔진 — 로그인 화면에 소셜 로그인 단추만 있거나 부탁에 소셜 가입이라고 적혀 있으면 아이디 · 비밀번호 카드는 소용없다:
 *      소셜 단추가 읽혔으면 칸 없는 단추 카드(2026-12-08 바뀜 — scripts/login-card-social-buttons.test.ts 6), 안 읽혔으면 처음부터 화면 넘겨받기
 *   4) 가짜 사이트 끝까지 — 금고 카드 · 처음부터 넘겨받기 어느 쪽이든 손님이 화면에서 소셜로 로그인하고 [다 했어요] → 그 로그인 상태로 일이 이어진다
 *      (에이전트는 소셜 단추 · 비밀번호 칸을 건드리지 않고, 금고에 아무것도 남지 않는다)
 * 참고 앱 실측(사장님 기록 2026-12-06)처럼 사이트의 소셜 로그인 단추가 읽히면 이름 그대로 카드 아래 단추로 보인다(scripts/login-card-social-buttons.test.ts) — 이 한 줄은 단추가 안 읽힌 카드의 길.
 */
const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
/** 소스에서 data 표시가 붙은 단추 한 개(여는 꺾쇠부터 닫는 </button> 까지) */
const buttonWith = (source: string, mark: string) => {
  const at = source.indexOf(mark);
  if (at < 0) return "";
  const open = source.lastIndexOf("<button", at);
  const close = source.indexOf("</button>", at);
  return open >= 0 && close > at ? source.slice(open, close + "</button>".length) : "";
};

const KEY = `runner-key-${"k".repeat(40)}`;
const ORIGIN = "https://oneulstart.com";
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
/** 작업 서버가 받는 손님 표시 모양(32자 이상) */
const owner = (name: string) => `other-way-${name}`.padEnd(32, "x");
/** 작업 서버(가짜 사이트 · 정해진 두뇌) — 금고형 로그인 카드가 켜진 운영자 실행 */
async function world(site: Partial<FakeSiteOptions>) {
  const read = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: ORIGIN });
  assert.ok(read.ok);
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  const sites: FakeSite[] = [];
  const core = new RunnerCore({
    config: read.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: () => Date.parse("2026-12-06T01:00:00Z"),
    schedule: () => () => {},
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
    createDriver: async () => { const made = testSite({ host: "apply.test", ...site }); sites.push(made); return { driver: made, dispose: async () => {} }; },
    createBrain: () => createScriptedBrain({ loginScreen: /로그인/ }),
    sealedFor: (owner) => vault.forCustomer(owner),
    saveVaultItem: async () => ({ ok: true, saved: [] }) as never,
  });
  const call = async (method: string, path: string, body?: unknown) => { const reply = await core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null }); return { status: reply.status, json: reply.body as Record<string, unknown> }; };
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).json as unknown as PublicRun;
  const settle = async (id: string, before?: PublicRun) => { for (let i = 0; i < 2000; i++) { const now = await state(id); if (now.status !== "running" && (!before || now.request?.id !== before.request?.id || now.status !== before.status)) return now; await tick(); } throw new Error("끝나지 않았어요"); };
  const start = async (who: string) => String((await call("POST", "/runs", { owner: who, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, allowSave: true })).json.runId);
  const run = (id: string) => (core as unknown as { live: Map<string, { run: { humanInput(input: unknown): Promise<boolean> } }> }).live.get(id)!.run;
  return { vault, sites, call, state, settle, start, run };
}

(async () => {
await rule("1) 로그인 카드에는 아이디 · 비밀번호 말고 손님이 직접 로그인하는 길이 늘 하나 있다 — 금고 카드 · 대화 로그인 카드, 칸이 비어 있어도 누른다", () => {
  assert.match(VAULT_CARD_TEXT.otherWay, /네이버/); assert.match(VAULT_CARD_TEXT.otherWay, /카카오/);
  const vaultCard = read("components/agent-vault-login-card.tsx");
  const other = buttonWith(vaultCard, "data-vault-login-other");
  assert.ok(other, "금고 카드에 '다른 방법으로 로그인' 단추(data-vault-login-other)가 있다");
  assert.match(other, /\{VAULT_CARD_TEXT\.otherWay\}/, "글은 한 표(VAULT_CARD_TEXT.otherWay)에서");
  assert.match(other, /onOtherWay/, "누르면 부르는 쪽의 onOtherWay(화면 넘겨받기)");
  assert.doesNotMatch(other, /onSay|disabled/, "대화(AI)에 말을 보내지 않고, 칸이 비어도 꺼지지 않는다");
  const before = vaultCard.slice(0, vaultCard.indexOf("data-vault-login-other"));
  assert.ok(before.lastIndexOf("{menu &&") < before.lastIndexOf("</div>}"), "떠 있는 메뉴 안이 아니라 늘 보이는 줄");
  const restCards = read("components/talk-rest-cards.tsx");
  const rest = buttonWith(restCards, "data-rest-login-other");
  assert.ok(rest, "대화 로그인 카드에도 같은 줄(data-rest-login-other)");
  assert.match(rest, /\{VAULT_CARD_TEXT\.otherWay\}/);
  assert.match(rest, /send\(REST_SAID\.login\)/, "대화 로그인 카드는 원래 '직접 로그인할게요'(화면 넘겨받기) 길 — 칸을 채우지 않아도 그 말을 보낸다");
  assert.doesNotMatch(rest, /disabled/);
  assert.match(REST_SAID.login, /직접 로그인/);
});

await rule("2) 누르면 AI 를 부르지 않고 같은 요청(같은 번호)을 화면 넘겨받기로 연다 — 금고 표시를 떼고 화면 차례", () => {
  const vaultAsk = { id: "req-3", kind: "login" as const, status: "pending" as const, reason: "login" as const, message: "여기서 로그인해 주세요", since: 1, screen: false, vault: "apply.test" };
  const opened = asScreenLogin(vaultAsk);
  assert.equal(opened.id, "req-3", "같은 요청 — 답([다 했어요])은 그 번호로 간다");
  assert.equal(opened.screen, true, "화면 차례");
  assert.equal("vault" in opened, false, "금고 카드 표시는 뗀다 — 카드가 다시 그려지지 않는다");
  assert.equal(opened.message, vaultAsk.message);
  const screenAsk = { ...vaultAsk, vault: undefined, screen: true };
  assert.equal(asScreenLogin(screenAsk), screenAsk, "금고 카드가 아니면 그대로");
  const approve = { ...vaultAsk, kind: "approve" as const };
  assert.equal(asScreenLogin(approve), approve, "로그인 요청에만");
  const runCard = read("components/agent-run-card.tsx");
  assert.match(runCard, /asScreenLogin\(/, "작업 카드가 고른 요청을 화면 넘겨받기로 본다");
  const handler = runCard.slice(runCard.indexOf("const chooseOtherWay"), runCard.indexOf("};", runCard.indexOf("const chooseOtherWay")));
  assert.ok(handler.length > 20, "다른 방법 처리 한 곳(chooseOtherWay)");
  assert.match(handler, /setOpened\(true\)/); assert.match(handler, /setBig\(true\)/, "누르면 바로 실시간 화면(전체 화면)을 연다");
  assert.doesNotMatch(handler, /onSay|answerRequest|link\.current\?\.answer/, "AI 를 부르지 않고 · 작업 서버에 답하지도 않는다(답은 손님의 [다 했어요])");
  assert.match(runCard, /onOtherWay=\{\(\) => chooseOtherWay\(vaultLogin\.id\)\}/, "금고 카드의 줄이 그 처리로 이어진다");
  assert.match(runCard, /otherWayRef\.current === [^\n]*asScreenLogin/, "넘겨받기 상태 기계도 같은 요청을 화면 차례로 본다([다 했어요] 다시 보내기 · 닫힘 안내)");
});

await rule("3) 엔진 — 로그인 화면에 소셜 로그인 단추만 있거나 부탁에 소셜 가입이라고 했으면 아이디 · 비밀번호 카드 대신 단추 카드(단추가 안 읽히면 화면 넘겨받기)", async () => {
  const social = [{ label: "네이버로 로그인", kind: "link" as const }, { label: "카카오 계정으로 시작하기", kind: "button" as const }];
  const idpw = [{ label: "아이디", kind: "input" as const, inputType: "text" }, { label: "비밀번호", kind: "input" as const, inputType: "password" }, { label: "로그인", kind: "button" as const }];
  assert.deepEqual(socialLoginButtons(social), ["네이버로 로그인", "카카오 계정으로 시작하기"]);
  for (const label of ["Sign in with Google", "Continue with Apple", "구글 계정으로 계속하기", "NAVER 아이디로 로그인"]) assert.equal(socialLoginButtons([{ label, kind: "button" }]).length, 1, label);
  for (const label of ["로그인", "네이버 지도 보기", "카카오톡 상담", "회원가입"]) assert.equal(socialLoginButtons([{ label, kind: "button" }]).length, 0, `소셜 단추 아님: ${label}`);
  assert.equal(socialOnlyLogin(social), true, "소셜 단추만");
  assert.equal(socialOnlyLogin([...idpw, ...social]), false, "아이디 · 비밀번호 칸도 있으면 금고 카드(카드의 '다른 방법' 줄이 길)");
  assert.equal(socialOnlyLogin(idpw), false);
  for (const said of ["네이버로 가입했어", "카카오 계정으로 가입한 사이트야", "구글 아이디로 로그인해", "소셜 로그인만 돼", "Naver 로 가입함"]) assert.equal(socialSignupSaid(said), true, said);
  for (const said of ["카카오톡으로 보내 줘", "네이버 지도에서 찾아 줘", "아이디로 로그인해 줘", "구글 캘린더에 넣어 줘", ""]) assert.equal(socialSignupSaid(said), false, `소셜 가입 아님: ${said}`);
  assert.equal(vaultCardFits({ elements: idpw }), true);
  assert.equal(vaultCardFits({ elements: social }), false);
  assert.equal(vaultCardFits({ elements: idpw, goal: "네이버 아이디로 가입한 쇼핑몰에서 주문 내역 봐 줘" }), false);
  const runner = read("lib/agent/run/runner.ts");
  // 판단 한 곳(엔진의 금고 카드 판단 바로 앞에서 한 번 — 그 값으로 금고 카드 · 단추 카드를 가른다)
  const decide = runner.slice(runner.indexOf("const all = ask.kind"), runner.indexOf("const request = this.open", runner.indexOf("const vaultSite")));
  // 판단에 쓰는 화면은 화면 아래(스크롤해야 보이는 곳)까지 읽은 것(all — loginScreen). 2026-12-08 운영: 작은 화면에서 소셜 단추가 잘려 빠졌다(login-card-social-buttons 8)
  assert.match(decide, /const all = [^\n]*await this\.loginScreen\(observation\)/, "판단할 화면은 화면 아래까지 읽은 것");
  assert.match(decide, /const fits = vaultCardFits\(\{ elements: all, goal: this\.task\.goal \}\)/, "엔진의 금고 카드 판단 한 곳에서 부른다");
  assert.match(decide, /&& \(fits \|\| socials\.length > 0\)/, "맞지 않으면 소셜 단추가 읽혔을 때만 카드");
  // 가짜 사이트 — 소셜 단추만 있는 로그인 화면: 아이디 · 비밀번호 칸은 내지 않는다. 단추가 읽혔으니 칸 없는 단추 카드(2026-12-08 바뀜 — 예전에는 처음부터 화면 넘겨받기)
  const only = await world({ social: "only" });
  const onlyRun = await only.settle(await only.start(owner("only")));
  assert.equal(onlyRun.request?.kind, "login");
  assert.equal(onlyRun.request?.socialOnly, true, "아이디 · 비밀번호 칸 없는 카드(소셜 단추만)");
  assert.equal(onlyRun.request?.screen, false, "단추가 읽혔으면 처음부터 전체 화면이 아니다");
  assert.ok((onlyRun.request?.options ?? []).length > 0, "카드에 소셜 단추가 실린다");
  // 아이디 · 비밀번호 칸이 있는 화면은 예전처럼 금고 카드
  const both = await world({ social: "also" });
  const bothRun = await both.settle(await both.start(owner("also")));
  assert.equal(bothRun.request?.vault, "apply.test", "칸이 있으면 금고 카드는 그대로(카드의 '다른 방법' 줄이 소셜 손님의 길)");
});

await rule("4) 가짜 사이트 끝까지 — 손님이 화면에서 소셜로 로그인하고 [다 했어요] → 그 로그인 상태로 일이 이어진다", async () => {
  for (const kind of ["also", "only"] as const) {
    const w = await world({ social: kind });
    const id = await w.start(owner(`${kind}-done`));
    const waiting = await w.settle(id);
    assert.equal(waiting.request?.kind, "login", `${kind}: 로그인 차례`);
    // 'also' 는 금고 카드 → 손님이 '다른 방법으로 로그인'(화면만 바뀌고 작업 서버에는 아무것도 가지 않는다) → 같은 요청에 화면에서 로그인
    const site = w.sites.at(-1)!;
    assert.equal(await site.humanTap(w.run(id), "네이버로 로그인"), true, `${kind}: 사람 차례에는 손님 입력을 받는다(금고 카드 요청이어도)`);
    assert.equal(site.loggedIn, true);
    assert.deepEqual((await w.call("POST", `/runs/${id}/answer`, { requestId: waiting.request!.id, answer: { action: "done" } })).json, { ok: true }, `${kind}: [다 했어요]는 같은 요청 번호로`);
    const next = await w.settle(id, waiting);
    assert.notEqual(next.request?.kind === "login" ? next.request.reason : "", "login", `${kind}: 다시 로그인을 묻지 않는다`);
    assert.notEqual(next.status, "failed", `${kind}: 일이 이어진다 — ${next.ended ?? ""}`);
    assert.ok(["form", "done"].includes(site.page), `${kind}: 로그인 뒤 화면(신청서)으로 — 지금 ${site.page}`);
    assert.ok(site.log.filter((item) => item.by === "agent").every((item) => !/네이버|카카오|비밀번호/.test(item.label ?? "")), `${kind}: 에이전트는 소셜 단추 · 비밀번호 칸을 건드리지 않는다`);
    assert.equal((await w.vault.refs(owner(`${kind}-done`))).length, 0, `${kind}: 금고에 아무것도 남지 않는다`);
  }
});

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("vault-login-other-way: 로그인 카드의 '다른 방법' 길 · 소셜 화면은 처음부터 넘겨받기 · [다 했어요] 뒤 이어짐 — 통과");
})().catch((error) => { console.error(error); process.exit(1); });
