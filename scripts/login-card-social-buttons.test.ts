import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AgentConnection } from "../lib/agent/connections";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { cleanRequest } from "../lib/agent/run/requests";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import type { AgentAction, Brain } from "../lib/agent/run/types";
import { saveVaultItemOnRunner } from "../lib/agent/vault-login/runner-save";
import { SOCIAL_HOP, socialLoginLabel, socialWays } from "../lib/agent/vault-login/other-way";
import { loginWays } from "../lib/agent/vault-login/ways";
import { newTransitKeys, sealForRunner, transitPrivateKey } from "../lib/agent/vault-login/transit";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FULL_VAULT, TEST_RECIPE, testSite, type FakeSite, type FakeSiteOptions } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type PublicRun } from "./agent-runner/remote/core";

/*
 * 로그인 카드 아래 소셜 로그인 단추 — 사이트의 소셜 로그인 단추를 이름 그대로 카드에 싣고, 손님이 누르면 엔진이 그 단추를 대신 누른다(2026-12-08 사장님 승인).
 * 예전에는 '다른 방법으로 로그인(네이버 · 카카오 등)' 한 줄만 있어 누르면 전체 화면(화면 넘겨받기)이 열렸다(lib/agent/vault-login/other-way.ts 의 '다음 PR').
 * 규칙(매 PR · 실제 AI 0 · 실제 사이트 0 · 가짜 값만):
 *   1) 엔진 — 로그인 화면의 소셜 단추(화면에 보이는 링크 · 단추, 이름 그대로)를 로그인 요청의 보기로 싣는다. 읽힌 단추가 없으면 보기도 없다
 *   2) 카드 — 보기 가운데 소셜 단추를 카드 아래에 이름 그대로 단추로. 단추가 없을 때만 '다른 방법으로 로그인' 한 줄(화면 넘겨받기)이 남는다 — 어느 쪽이든 직접 로그인하는 길이 늘 하나
 *   3) 답 — 손님이 누르면 요청 번호 + 보기 번호(choose)로 작업 서버에 가고, 엔진이 그 화면 요소를 직접 누른다(AI 를 부르지 않는다 · 전체 화면을 열지 않는다).
 *      요청에 실린 보기가 아니면(없는 번호 · 글 · 좌표) 받지 않는다
 *   4) 넘어간 화면에 아이디 · 비밀번호 칸이 있으면 그 사이트 이름으로 금고 카드가 다시 — 연결 · 맡긴 일 둘 다. 카드 값으로 로그인이 이어진다
 *   5) 카드로 안 되는 화면 — 보안문자는 화면 넘겨받기, 휴대폰 앱 승인 기다림은 표(lib/rules/human-demands.json)의 앱 승인 카드
 *   6) 소셜 단추만 있는 화면 · '네이버로 가입했어' 류 부탁도 단추가 읽혔으면 단추 카드 먼저(칸 없는 카드) — 단추가 안 읽히면 예전처럼 화면 넘겨받기
 *   7) 넘어감(hop)은 좁다 — 소셜 단추를 누른 직후의 넘어감에만 열리고(SOCIAL_HOP.looks 번 안에 밖으로 안 나가면 닫힘), 더하는 호스트는 SOCIAL_HOP.hosts 개까지,
 *      두뇌의 걸음이 한 번이라도 실행되면 그 뒤 새 호스트는 더하지 않는다(이미 더한 호스트 안의 금고 카드 로그인 · 원래 사이트로 돌아오기는 그대로),
 *      일이 끝나거나 손님이 다른 카드에 답하면 닫힌다
 *   8) 화면 아래(스크롤해야 보이는 곳)의 소셜 단추 · 다른 길도 카드에 실린다(운영 2026-12-08: 작은 서버 화면에서 로그인 단추 아래가 잘려 소셜 단추가 빠졌다).
 *      숨겨진 것(보이지 않음 · 크기 0 · 꺼짐)은 드라이버가 읽지도 않는다(lib/agent/run/read-script.ts). 고르면 엔진이 그 요소를 화면 안으로 데려온 뒤(reveal) 다시 읽어 누른다.
 *      데려와도 없으면 '화면이 바뀌어서 누르지 않았어요' — 연결 · 맡긴 일 둘 다
 *   9) 넘어간 서비스의 금고 카드는 안내 한 줄도 그 서비스 이름으로(운영 2026-12-08: 다른 서비스 카드인데 한 줄은 앞 서비스에 로그인하라고 남았다)
 */
const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\{\s*\}/g, "");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const KEY = `runner-key-${"k".repeat(40)}`;
const SITE = "apply.test";
const HOP = "id.social.test";
const RIGHT = { username: "MARK-social-id@example.com", password: "MARK-social-pw-4471" };
const owner = (name: string) => `social-btn-${name}`.padEnd(32, "x");
const SHOP: AgentConnection = { id: "test-shop", name: "시험 가게", category: "sell", summary: "시험이에요.", loginUrl: `https://${SITE}/login`, site: SITE, allow: [SITE], loginPage: [/\/login$/], keepDays: 30, status: "ready", verified: true, probe: { at: "2026-12-08", headless: "ok", headed: "ok" } };

/** 엔진 속(시험만 본다) — 넘어감 상태 · 이 일의 사이트 · 닿은 주소 처리 · 끝내기 */
type Inside = { hop: unknown; sites: string[]; landed(url: string): void; finish(status: "stopped", ended: string | null): Promise<void> };
async function world(site: Partial<FakeSiteOptions>, brain: { onHop?: AgentAction } = {}) {
  const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
  assert.ok(config.ok);
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  const keys = await newTransitKeys(), privateKey = await transitPrivateKey(keys.privateKey);
  const sites: FakeSite[] = [];
  /** 손님이 소셜 단추를 고른 뒤 두뇌가 로그인 화면(원래 사이트)에서 불렸는가 — 그러면 엔진이 대신 누르지 않은 것 */
  const watch = { chosen: false, brainOnLogin: 0 };
  const core = new RunnerCore({
    config: config.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(), now: () => Date.parse("2026-12-08T01:00:00Z"), schedule: () => () => {},
    recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined), connections: (id) => (id === SHOP.id ? SHOP : undefined),
    createDriver: async () => { const made = testSite({ host: SITE, login: true, ...site }); sites.push(made); return { driver: made, dispose: async () => {} }; },
    createBrain: () => { const inner = createScriptedBrain({ loginScreen: /로그인/ }); let once = brain.onHop; return { wantsScreenshot: false, async next(input) { if (watch.chosen && input.observation.url === `https://${SITE}/login`) watch.brainOnLogin++; if (once && input.observation.url.startsWith(`https://${HOP}/`)) { const step = once; once = undefined; return step; } return inner.next(input); } } satisfies Brain; },
    sealedFor: (who) => vault.forCustomer(who),
    saveVaultItem: (who, item) => saveVaultItemOnRunner(vault, privateKey, who, item),
    openVaultItem: (into, who, item) => saveVaultItemOnRunner(into, privateKey, who, item),
  });
  const call = async (method: string, path: string, body?: unknown) => { const reply = await core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: KEY }, body: async () => body ?? null }); return { status: reply.status, json: reply.body as Record<string, unknown> }; };
  const state = async (id: string) => (await call("GET", `/runs/${id}`)).json as unknown as PublicRun;
  const settle = async (id: string, before?: PublicRun) => { const until = Date.now() + 10_000; while (Date.now() < until) { const now = await state(id); if (now.status !== "running" && (!before || now.request?.id !== before.request?.id || now.status !== before.status)) return now; await new Promise((resolve) => setTimeout(resolve, 2)); } throw new Error("끝나지 않았어요"); };
  const connect = async (who: string) => { const reply = await call("POST", "/runs", { owner: who, kind: "connect", connectionId: SHOP.id, viewport: { width: 412, height: 640 } }); assert.ok(reply.json.runId, JSON.stringify(reply.json)); return String(reply.json.runId); };
  const task = async (who: string, goal?: string) => { const reply = await call("POST", "/runs", { owner: who, planId: "plan-1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, viewport: { width: 412, height: 640 }, allowSave: true, ...(goal ? { goal } : {}) }); assert.ok(reply.json.runId, JSON.stringify(reply.json)); return String(reply.json.runId); };
  /** 손님이 카드 아래 소셜 단추를 누른다 — 요청 번호 + 보기 번호(choose)만 간다 */
  const press = async (id: string, label: string) => {
    const now = await state(id);
    const option = (now.request?.options ?? []).find((item) => item.label === label);
    assert.ok(option, `카드에 '${label}' 단추가 실려 있어야 한다 — ${JSON.stringify(now.request)}`);
    watch.chosen = true;
    const answered = await call("POST", `/runs/${id}/answer`, { requestId: now.request!.id, answer: { action: "choose", optionId: option!.id } });
    assert.equal(answered.json.ok, true, JSON.stringify(answered.json));
    return settle(id, now);
  };
  const submit = async (who: string, id: string, values: { username: string; password: string }) => {
    const now = await state(id);
    assert.ok(now.request?.vault, `금고 카드가 떠 있어야 한다 — ${JSON.stringify(now.request)}`);
    const saved = await call("POST", "/vault/item", { owner: who, forRun: true, item: { kind: "login", site: now.request!.vault, username: values.username, password: await sealForRunner(keys.publicKey, "password", values.password) } });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    assert.equal((await call("POST", `/runs/${id}/answer`, { requestId: now.request!.id, answer: { action: "done" } })).json.ok, true);
    return settle(id, now);
  };
  const inside = (id: string) => (core as unknown as { live: Map<string, { run: Inside }> }).live.get(id)!.run;
  return { sites, watch, call, state, settle, connect, task, press, submit, inside };
}

const SOCIAL_LABELS = ["네이버로 로그인", "카카오로 로그인"];

(async () => {
  await rule("1) 엔진 — 로그인 화면의 소셜 단추를 이름 그대로 로그인 요청의 보기로 싣는다 · 없으면 싣지 않는다", async () => {
    assert.deepEqual(socialWays([
      { label: "네이버로  로그인", kind: "link" }, { label: "네이버로 로그인", kind: "button" }, { label: "카카오 계정으로 시작하기", kind: "button" },
      { label: "구글로 로그인", kind: "button", offscreen: true }, { label: "로그인", kind: "button", submit: true }, { label: "카카오톡 상담", kind: "link" },
    ]).map((way) => way.label), ["네이버로 로그인", "카카오 계정으로 시작하기", "구글로 로그인"], "같은 이름은 한 번 · 소셜 단추만(띄어쓰기는 한 칸으로) · 화면 아래(offscreen)도 싣는다(2026-12-08 운영 — 아래 8번)");
    for (const label of ["네이버로 로그인", "Continue with Google", "카카오 계정으로 시작하기"]) assert.equal(socialLoginLabel(label), true, label);
    for (const label of ["아이디 찾기", "QR 코드 로그인", "로그인", "네이버 지도 보기"]) assert.equal(socialLoginLabel(label), false, label);
    const w = await world({ social: "also" });
    const first = await w.settle(await w.task(owner("also")));
    assert.equal(first.request?.vault, SITE, "아이디 · 비밀번호 칸이 있으니 금고 카드");
    assert.deepEqual((first.request?.options ?? []).map((option) => option.label), SOCIAL_LABELS, "소셜 단추 두 개가 이름 그대로 보기로");
    const plain = await world({});
    const none = await plain.settle(await plain.task(owner("plain")));
    assert.equal(none.request?.vault, SITE);
    assert.equal(none.request?.options, undefined, "소셜 단추가 없으면 보기도 없다");
  });

  await rule("2) 카드 — 소셜 단추를 카드 아래 이름 그대로 · 단추가 없을 때만 '다른 방법으로 로그인' 한 줄", () => {
    const card = code("components/agent-vault-login-card.tsx");
    assert.match(card, /data-vault-login-social/, "카드에 소셜 단추 자리(data-vault-login-social)");
    assert.match(card, /\{social\.label\}/, "단추 글은 사이트의 이름 그대로(보기의 label)");
    assert.match(card, /onClick=\{\(\) => void pressSocial\(social\.id\)\}/, "누르면 그 보기 번호로");
    assert.match(card, /onSocial\?\.\(optionId\)/, "그 보기 번호를 부르는 쪽(onSocial)에 넘긴다 — 글 · 좌표가 아니라 번호만");
    assert.match(card, /socials\.length \? [\s\S]{0,400}data-vault-login-social[\s\S]{0,600}: [\s\S]{0,200}data-vault-login-other/, "단추가 있으면 단추, 없으면 '다른 방법으로 로그인' 한 줄");
    assert.match(card, /fields \? [\s\S]{0,200}name="username"/, "소셜 단추만 있는 카드(fields=false)는 아이디 · 비밀번호 칸을 그리지 않는다");
    const runCard = code("components/agent-run-card.tsx");
    assert.match(runCard, /socialLoginLabel\(/, "작업 카드가 보기 가운데 소셜 단추만 골라 카드에 넘긴다(한 판정 — other-way.ts)");
    assert.match(runCard, /onSocial=\{[^\n]*answerRequest\(\{ action: "choose", optionId/, "누르면 같은 답 문(answerRequest)으로 choose + 보기 번호");
    assert.match(runCard, /fields=\{!vaultLogin\.socialOnly\}/, "소셜만 카드면 칸 없이");
    assert.doesNotMatch(runCard.slice(runCard.indexOf("onSocial="), runCard.indexOf("onSocial=") + 300), /setOpened|setBig|chooseOtherWay/, "소셜 단추는 전체 화면을 열지 않는다");
  });

  await rule("3) 답 — 손님이 고른 보기 번호로만, 엔진이 그 화면 요소를 직접 누른다(AI 0번) · 실리지 않은 보기 · 글 · 여러 개는 받지 않는다", async () => {
    const w = await world({ social: "also" });
    const id = await w.task(owner("press"));
    const first = await w.settle(id);
    const pending = first.request!;
    for (const bad of [{ action: "choose", optionId: "o9" }, { action: "choose", value: "네이버로 로그인" }, { action: "choose", optionIds: ["o1"] }, { action: "choose", optionId: "o1", x: 10, y: 10 }]) {
      const reply = await w.call("POST", `/runs/${id}/answer`, { requestId: pending.id, answer: bad });
      if (bad.optionId === "o1") { assert.equal(reply.json.ok, true, "x · y 는 답에서 버려지고 보기 번호만 남는다"); break; }
      assert.notEqual(reply.json.ok, true, `받지 않는다: ${JSON.stringify(bad)}`);
    }
    const after = await w.settle(id, first);
    const site = w.sites.at(-1)!;
    const clicks = site.log.filter((item) => item.by === "agent" && item.what === "click").map((item) => item.label);
    assert.ok(clicks.includes("네이버로 로그인"), `엔진이 고른 그 단추를 누른다 — ${clicks.join(",")}`);
    assert.ok(!clicks.includes("카카오로 로그인"), "고르지 않은 단추는 누르지 않는다");
    assert.equal(w.watch.brainOnLogin, 0, "고른 단추를 누르는 데 두뇌(AI)를 부르지 않는다");
    assert.ok(after.steps.some((step) => step.text === "'네이버로 로그인'을(를) 눌렀어요"), "일의 기록에 한 줄");
    assert.ok(!(after.request?.kind === "login" && after.request.screen), `로그인을 전체 화면(화면 넘겨받기)으로 넘기지 않는다 — ${JSON.stringify(after.request)}`);
    assert.equal(site.loggedIn, true, "그 단추로 로그인이 이어졌다(가짜 사이트는 누르면 바로 로그인)");
  });

  await rule("4) 넘어간 화면에 아이디 · 비밀번호 칸 → 그 사이트 이름으로 금고 카드가 다시 · 카드 값으로 로그인이 이어진다 — 맡긴 일 · 연결 둘 다", async () => {
    const run = await world({ social: "also", socialHop: { host: HOP, account: RIGHT } });
    const runId = await run.task(owner("hop-run"));
    await run.settle(runId);
    const hopped = await run.press(runId, "네이버로 로그인");
    assert.equal(hopped.request?.kind, "login", `맡긴 일: 로그인 카드 — ${JSON.stringify(hopped.request)} ${hopped.ended ?? ""}`);
    assert.equal(hopped.request?.vault, HOP, "넘어간 사이트 이름으로 금고 카드");
    assert.equal(hopped.request?.screen, false);
    const next = await run.submit(owner("hop-run"), runId, RIGHT);
    assert.equal(run.sites.at(-1)!.loggedIn, true, "카드 값으로 넘어간 화면에서 로그인했다");
    assert.notEqual(next.request?.kind, "login", `다시 로그인을 묻지 않는다 — ${JSON.stringify(next.request)}`);
    assert.notEqual(next.status, "failed", next.ended ?? "");

    const con = await world({ social: "also", socialHop: { host: HOP, account: RIGHT } });
    const conId = await con.connect(owner("hop-con"));
    const firstCon = await con.settle(conId);
    assert.deepEqual((firstCon.request?.options ?? []).map((option) => option.label), SOCIAL_LABELS, "연결 카드에도 소셜 단추");
    const conHop = await con.press(conId, "카카오로 로그인");
    assert.equal(conHop.request?.vault, HOP, `연결: 넘어간 사이트 이름으로 금고 카드 — ${JSON.stringify(conHop.request)} ${conHop.ended ?? ""}`);
    const done = await con.submit(owner("hop-con"), conId, RIGHT);
    assert.equal(done.status, "done", `연결을 마친다 — ${done.status} ${done.ended ?? ""}`);
  });

  await rule("5) 카드로 안 되는 화면 — 보안문자는 화면 넘겨받기 · 휴대폰 앱 승인 기다림은 표의 앱 승인 카드", async () => {
    const cap = await world({ social: "also", socialHop: { host: HOP, captcha: true } });
    const capId = await cap.task(owner("hop-captcha"));
    await cap.settle(capId);
    const captcha = await cap.press(capId, "네이버로 로그인");
    assert.equal(captcha.request?.screen, true, `보안문자는 화면 넘겨받기 — ${JSON.stringify(captcha.request)}`);
    assert.equal(captcha.request?.vault, undefined);
    const app = await world({ social: "also", socialHop: { host: HOP, approval: true } });
    const appId = await app.task(owner("hop-app"));
    await app.settle(appId);
    const approval = await app.press(appId, "카카오로 로그인");
    assert.equal(approval.request?.kind, "login");
    assert.ok(approval.request?.app, `앱 승인 카드(표의 기존 처리) — ${JSON.stringify(approval.request)}`);
    assert.equal(approval.request?.screen, false, "앱 승인은 화면을 펼치지 않는다");
  });

  await rule("6) 소셜 단추만 있는 화면 · 소셜 가입이라고 한 부탁 — 단추가 읽혔으면 칸 없는 단추 카드 먼저 · 안 읽히면 화면 넘겨받기", async () => {
    const only = await world({ social: "only" });
    const onlyRun = await only.settle(await only.task(owner("only")));
    assert.equal(onlyRun.request?.kind, "login");
    assert.equal(onlyRun.request?.screen, false, `처음부터 전체 화면이 아니다 — ${JSON.stringify(onlyRun.request)}`);
    assert.equal(onlyRun.request?.socialOnly, true, "칸 없는 단추 카드");
    assert.deepEqual((onlyRun.request?.options ?? []).map((option) => option.label), SOCIAL_LABELS);
    const said = await world({ social: "also" });
    const saidRun = await said.settle(await said.task(owner("said"), "네이버 아이디로 가입한 쇼핑몰에서 신청해 줘"));
    assert.equal(saidRun.request?.socialOnly, true, `'네이버로 가입했어' 류도 단추 카드 먼저 — ${JSON.stringify(saidRun.request)}`);
    assert.equal(saidRun.request?.screen, false);
    const bare = await world({});
    const bareRun = await bare.settle(await bare.task(owner("bare"), "네이버 아이디로 가입한 쇼핑몰에서 신청해 줘"));
    assert.equal(bareRun.request?.screen, true, "단추가 안 읽히면 예전처럼 화면 넘겨받기");
    assert.equal(bareRun.request?.socialOnly, undefined);
    // 손님 화면으로 가는 길에서도 표시가 남는다(로그인 요청에만)
    assert.equal(cleanRequest({ id: "req-1", kind: "login", status: "pending", reason: "login", message: "", since: 1, socialOnly: true, vault: SITE })?.socialOnly, true);
    assert.equal(cleanRequest({ id: "req-1", kind: "choice", status: "pending", reason: "confirm", message: "", since: 1, socialOnly: true })?.socialOnly, undefined);
  });

  await rule("7) 넘어감(hop)은 좁다 — 누른 직후에만 · 호스트 수 상한 · 두뇌 걸음 뒤 새 호스트 없음 · 끝 · 다른 답이면 닫힘", async () => {
    assert.ok(SOCIAL_HOP.looks >= 1 && SOCIAL_HOP.hosts >= 1, "값 한 곳(other-way.ts SOCIAL_HOP)");
    // 가) 누른 단추가 다른 호스트로 안 넘어감(가짜 사이트는 바로 로그인) — looks 번 안에 닫히고, 그 뒤 닿은 다른 호스트는 더하지 않는다
    const stay = await world({ social: "also" });
    const stayId = await stay.task(owner("hop-stay"));
    await stay.settle(stayId);
    await stay.press(stayId, "네이버로 로그인");
    const s1 = stay.inside(stayId);
    assert.equal(s1.hop, null, "밖으로 안 나갔으면 닫힌다");
    s1.landed("https://elsewhere.test/page");
    assert.ok(!s1.sites.includes("elsewhere.test"), "닫힌 뒤 닿은 호스트는 이 일의 사이트가 아니다");
    // 나) 원래 사이트에만 머문 채 looks 번 — 닫힌다(두뇌 걸음 없이도). 막 연 넘어감 그대로 놓고 본다
    s1.hop = { home: [...s1.sites], left: false, looks: 0, added: 0 };
    for (let i = 1; i < SOCIAL_HOP.looks; i++) { s1.landed(`https://${SITE}/login`); assert.ok(s1.hop, `${i} 번째까지는 열려 있다`); }
    s1.landed(`https://${SITE}/login`);
    assert.equal(s1.hop, null, `${SOCIAL_HOP.looks} 번 안에 밖으로 안 나가면 닫힌다`);
    s1.landed("https://elsewhere2.test/page");
    assert.ok(!s1.sites.includes("elsewhere2.test"));
    // 넘어가는 동안의 금고 카드
    const run = await world({ social: "also", socialHop: { host: HOP, account: RIGHT } });
    const runId = await run.task(owner("hop-cap"));
    await run.settle(runId);
    await run.press(runId, "네이버로 로그인");
    const r = run.inside(runId);
    assert.ok(r.hop, "넘어간 서비스의 금고 카드를 기다리는 동안은 열려 있다");
    assert.ok(r.sites.includes(HOP), "넘어간 호스트는 더해졌다");
    // 다) 호스트 수 상한 — 더한 것까지 SOCIAL_HOP.hosts 개, 넘으면 더하지 않고 닫힌다
    for (let i = 1; i <= SOCIAL_HOP.hosts + 1; i++) r.landed(`https://chain${i}.social.test/step`);
    const added = r.sites.filter((host) => host === HOP || /^chain\d+\.social\.test$/.test(host));
    assert.equal(added.length, SOCIAL_HOP.hosts, `더한 호스트는 ${SOCIAL_HOP.hosts} 개까지 — ${added.join(",")}`);
    assert.equal(r.hop, null, "상한을 넘으면 닫힌다");
    // 라) 끝나면 닫힌다
    const end = await world({ social: "also", socialHop: { host: HOP, account: RIGHT } });
    const endId = await end.task(owner("hop-end"));
    await end.settle(endId);
    await end.press(endId, "네이버로 로그인");
    const e = end.inside(endId);
    assert.ok(e.hop);
    await e.finish("stopped", null);
    assert.equal(e.hop, null, "일이 끝나면 닫힌다");
    // 마) 손님이 다른 카드에 답하면(여기서는 넘어간 서비스의 금고 카드) 닫힌다 — 이미 더한 호스트 안의 로그인 · 돌아오기는 그대로
    const ans = await world({ social: "also", socialHop: { host: HOP, account: RIGHT } });
    const ansId = await ans.task(owner("hop-answer"));
    await ans.settle(ansId);
    await ans.press(ansId, "네이버로 로그인");
    const next = await ans.submit(owner("hop-answer"), ansId, RIGHT);
    assert.equal(ans.sites.at(-1)!.loggedIn, true, "이미 더한 호스트 안에서 금고 카드 로그인은 된다");
    assert.notEqual(next.status, "failed", next.ended ?? "");
    const a = ans.inside(ansId);
    assert.ok(a, "일이 아직 살아 있다(신청서 차례)");
    assert.equal(a.hop, null, "다른 카드에 답하면 닫힌다");
    a.landed("https://late.test/x");
    assert.ok(!a.sites.includes("late.test"));
    // 바) 두뇌의 걸음이 한 번 실행되면 그 뒤 새 호스트는 더하지 않는다 — 금고 카드 로그인 · 원래 사이트로 돌아오기는 그대로(맡긴 일 — 연결하기는 대본이라 두뇌가 없다)
    const con = await world({ social: "also", socialHop: { host: HOP, account: RIGHT } }, { onHop: { kind: "scroll", dy: 200, note: "아래를 봤어요" } });
    const conId = await con.task(owner("hop-brain"));
    await con.settle(conId);
    const card = await con.press(conId, "카카오로 로그인");
    assert.equal(card.request?.vault, HOP, `두뇌가 한 걸음 한 뒤에도 넘어간 서비스의 금고 카드 — ${JSON.stringify(card.request)} ${card.ended ?? ""}`);
    const c = con.inside(conId);
    assert.equal(c.hop, null, "두뇌 걸음이 실행되면 닫힌다");
    c.landed("https://after-brain.test/x");
    assert.ok(!c.sites.includes("after-brain.test"), "그 뒤 닿은 새 호스트는 더하지 않는다");
    const done = await con.submit(owner("hop-brain"), conId, RIGHT);
    assert.equal(con.sites.at(-1)!.loggedIn, true, "이미 더한 호스트 안의 금고 카드 로그인은 된다");
    assert.notEqual(done.status, "failed", `원래 사이트로 돌아와 이어진다 — ${done.ended ?? ""}`);
    assert.notEqual(done.request?.kind, "login");
  });

  await rule("8) 화면 아래 소셜 단추 · 다른 길도 실리고, 고르면 엔진이 화면 안으로 데려와 누른다 — 연결 · 맡긴 일 · 못 데려오면 누르지 않음", async () => {
    assert.deepEqual(loginWays([{ label: "아이디 찾기", kind: "link", rect: { x: 0, y: 900, w: 80, h: 20 }, offscreen: true }]).map((way) => way.label), ["아이디 찾기"], "다른 길도 화면 아래 것을 싣는다");
    // 링크 · 단추 꼬리표 없이 누를 수 있게 꾸민 것(손가락 커서 — 드라이버의 kind "other")도 소셜 단추다 — 다른 길(loginWays)과 같은 판정
    assert.deepEqual(socialWays([{ label: "Facebook으로 로그인", kind: "other" }]).map((way) => way.label), ["Facebook으로 로그인"], "kind other 도 싣는다");
    // 맡긴 일 — 화면 아래 단추 → 카드 → 고름 → 데려와 누름 → 넘어간 서비스 금고 카드 → 로그인
    const run = await world({ social: "also", socialBelow: true, socialHop: { host: HOP, account: RIGHT } });
    const runId = await run.task(owner("below-run"));
    const first = await run.settle(runId);
    assert.equal((await run.sites.at(-1)!.read()).elements.some((el) => socialLoginLabel(el.label)), false, "가짜 사이트: 보이는 화면에는 소셜 단추가 없다");
    assert.deepEqual((first.request?.options ?? []).map((option) => option.label), SOCIAL_LABELS, `화면 아래 소셜 단추도 카드에 — ${JSON.stringify(first.request)}`);
    const hopped = await run.press(runId, "네이버로 로그인");
    const site = run.sites.at(-1)!;
    assert.ok(site.log.some((item) => item.by === "agent" && item.what === "click" && item.label === "네이버로 로그인"), "데려온 뒤 그 단추를 눌렀다");
    assert.equal(hopped.request?.vault, HOP, `넘어간 서비스 금고 카드 — ${JSON.stringify(hopped.request)} ${hopped.ended ?? ""}`);
    await run.submit(owner("below-run"), runId, RIGHT);
    assert.equal(site.loggedIn, true);
    // 연결하기 — 같은 길로 연결을 마친다
    const con = await world({ social: "also", socialBelow: true, socialHop: { host: HOP, account: RIGHT } });
    const conId = await con.connect(owner("below-con"));
    const conFirst = await con.settle(conId);
    assert.deepEqual((conFirst.request?.options ?? []).map((option) => option.label), SOCIAL_LABELS, "연결 카드에도");
    const conHop = await con.press(conId, "카카오로 로그인");
    assert.equal(conHop.request?.vault, HOP, `연결: 넘어간 서비스 금고 카드 — ${JSON.stringify(conHop.request)} ${conHop.ended ?? ""}`);
    const done = await con.submit(owner("below-con"), conId, RIGHT);
    assert.equal(done.status, "done", `연결을 마친다 — ${done.status} ${done.ended ?? ""}`);
    // 데려와도 화면 안에 안 오면 — 누르지 않고 한 줄
    const stuck = await world({ social: "also", socialBelow: "stuck" });
    const stuckId = await stuck.task(owner("below-stuck"));
    await stuck.settle(stuckId);
    const after = await stuck.press(stuckId, "네이버로 로그인");
    assert.ok(!stuck.sites.at(-1)!.log.some((item) => item.by === "agent" && item.what === "click" && item.label === "네이버로 로그인"), "누르지 않았다");
    assert.ok(after.steps.some((step) => step.text === "화면이 바뀌어서 누르지 않았어요"), "까닭 한 줄");
  });

  await rule("9) 넘어간 서비스의 카드는 안내 한 줄도 그 서비스 이름으로 — 앞 서비스 이름이 남지 않는다(연결 · 맡긴 일)", async () => {
    const con = await world({ social: "also", socialHop: { host: HOP, account: RIGHT } });
    const conId = await con.connect(owner("line-con"));
    const first = await con.settle(conId);
    assert.ok(first.request?.message.includes(SHOP.name), `처음 카드는 연결하는 서비스 이름 — ${first.request?.message}`);
    const hopped = await con.press(conId, "카카오로 로그인");
    assert.equal(hopped.request?.vault, HOP);
    assert.ok(hopped.request?.message.includes(HOP), `넘어간 카드의 한 줄에 그 서비스 이름 — ${hopped.request?.message}`);
    assert.ok(!hopped.request?.message.includes(SHOP.name), `앞 서비스 이름이 남지 않는다 — ${hopped.request?.message}`);

    const run = await world({ social: "also", socialHop: { host: HOP, account: RIGHT } });
    const runId = await run.task(owner("line-run"));
    await run.settle(runId);
    const moved = await run.press(runId, "네이버로 로그인");
    assert.ok(moved.request?.message.includes(HOP), `맡긴 일: 넘어간 카드의 한 줄에 그 서비스 이름 — ${moved.request?.message}`);
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("login-card-social-buttons: 소셜 단추를 카드 아래 이름 그대로 · 엔진이 대신 누름 · 넘어간 화면은 금고 카드 — 통과");
})().catch((error) => { console.error(error); process.exit(1); });
