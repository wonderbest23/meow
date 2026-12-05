import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanIdentity, findIdentityElement, formatIdentity, IDENTITY_APPROVED_LABEL, IDENTITY_METHODS, IDENTITY_SITE, type IdentityStep } from "../lib/agent/identity";
import { AGENT_RECIPES } from "../lib/agent/recipes";
import { agentIdentitySaved, answerAgentRun, readAgentIdentity, readAgentRun, removeAgentIdentity, saveAgentIdentity, startAgentRun, type AgentDeps, type AgentIdentity } from "../lib/agent/remote/service";
import { AGENT_KEY_HEADER } from "../lib/agent/remote/token";
import { checkAction, identityButton } from "../lib/agent/run/guard";
import { AgentRun, IDENTITY_FALLBACK, IDENTITY_MAX_RETRY } from "../lib/agent/run/runner";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import type { BrainInput, RunState, ScreenElement } from "../lib/agent/run/types";
import type { AgentRecipe } from "../lib/agent/types";
import { vaultApi } from "../lib/agent/vault-api";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { cleanTalkCard, talkHistory } from "../lib/talk/storage";
import { TALK_TOOLS, taskCard, type TalkToolContext } from "../lib/talk/tools";
import { talkSystemPrompt } from "../lib/talk/prompt";
import { FakeSite, FULL_VAULT, listBrain, spyBrain, TEST_RECIPE } from "./agent-run-fake";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { memorySummaries, readConfig, RunnerCore, type LiveSink } from "./agent-runner/remote/core";
import { assertNoSecrets } from "./lib/no-secrets";

/*
 * 본인확인(간편인증) 대행의 규칙 — 설명서가 몇 장이든, 두뇌가 무엇이든 지켜야 하는 것. 브라우저 · 실제 AI 없이 돈다.
 * 시험 값은 누가 봐도 가짜다(홍길동 · 19900101 · 01000000000). 이 값을 처음부터 끝까지 흘려 보내고, 나오면 안 되는 모든 곳에서 그 글자를 찾는다.
 * 1) 본인 정보는 금고(암호문)와 '사이트의 입력칸' 두 곳에만 있다 — 작업 상태 · 걸음 기록 · 두뇌(AI)에게 가는 것 · 작업 서버 로그 · 요약 · 손님 화면으로 가는 답 · 콘솔 · 대화 AI 의 도구 결과 · 카드 어디에도 없다
 * 2) 엔진은 어떤 설명서에서도 제출 · 신청 · 결제 · 로그인 버튼을 누르지 않는다. 누르는 것은 본인확인의 [인증 요청] · [인증 완료]뿐 — 설명서가 제출 버튼을 가리켜도 누르지 않는다
 * 3) 손님 차례는 '앱에서 승인'뿐(handoff.approve). 아직 승인 전이면 다시 기다리고, 끝내 안 되면 화면을 넘긴다. 넣지 못하면 지금 방식(화면에서 직접)으로
 * 4) 금고: 본인확인 정보는 정해진 자리에만 · 부분(이름 · 생년월일 · 번호)을 하나씩만 · 종류가 다르면 꺼내지 못한다 · 두뇌는 꺼낼 수 없다
 * 5) 한 번만 묻는다 — 맡긴 뒤에는 '받았어요'만 돌아오고, 지우면 다시 묻는다
 */
const FACTS = { name: "홍길동", birth: "19900101", phone: "01000000000" };
/** 나오면 안 되는 글자 — 값 그대로, 사이트에 넣는 모양(앞자리를 뺀 번호), 흔한 적는 모양 */
const MARKS = [FACTS.name, FACTS.birth, FACTS.phone, "00000000", "1990-01-01", "900101", "010-0000-0000"];
const clean = (label: string, value: unknown) => { const text = typeof value === "string" ? value : JSON.stringify(value) ?? ""; if (process.env.DBG) for (const mark of MARKS) { const at = text.indexOf(mark); if (at >= 0) process.stderr.write(`${label} ${mark.length} ${text.slice(Math.max(0, at - 80), at + 40)}\n`); } for (const mark of MARKS) assert.ok(!text.includes(mark), `${label}에 본인 정보가 있다(${mark.length}글자짜리 표식)`); };
const ALLOW = ["apply.test"];
const STEP: IdentityStep = AGENT_RECIPES.find((recipe) => recipe.identity)!.identity!;
const RECIPE: AgentRecipe = { ...TEST_RECIPE, identity: STEP };
const idSite = (identity: NonNullable<ConstructorParameters<typeof FakeSite>[0]["identity"]> = {}, host = "apply.test", fields = TEST_RECIPE.fields.map((field) => ({ label: field.label })), submitLabel = "제출") => new FakeSite({ host, fields, submitLabel, identity });
const SUBMITTY = /제출|신청|결제|납부|발행|서명|로그인|접수/;
const agentClicks = (site: FakeSite) => site.agent("click").map((item) => item.label ?? "");
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

(async () => {
  // 콘솔에 찍히는 것도 모두 모아 본다
  const consoleLines: string[] = [];
  const original = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const name of ["log", "warn", "error", "info"] as const) console[name] = (...args: unknown[]) => { consoleLines.push(args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" ")); };
  try {
    assert.ok(STEP && STEP.method === "kakao", "본인확인 단계가 있는 설명서가 있다(홈택스가 첫 사례)");

    // ── 모양 확인 · 사이트에 넣는 모양 ──
    assert.deepEqual(cleanIdentity({ name: " 홍길동 ", birth: "1990-01-01", phone: "010-0000-0000" }), { ok: true, facts: FACTS });
    for (const [bad, field] of [[{ ...FACTS, name: "홍" }, "name"], [{ ...FACTS, name: "<script>" }, "name"], [{ ...FACTS, birth: "19901301" }, "birth"], [{ ...FACTS, birth: "900101" }, "birth"], [{ ...FACTS, birth: "29990101" }, "birth"], [{ ...FACTS, phone: "0212345678" }, "phone"], [{ ...FACTS, phone: "010123" }, "phone"], [null, "name"], ["홍길동", "name"]] as const) {
      const result = cleanIdentity(bad);
      assert.ok(!result.ok && result.field === field, `틀린 모양은 어느 칸인지만 답한다 — ${field}`);
      clean("틀린 모양의 답", result);
    }
    assert.equal(formatIdentity({ part: "birth", format: "yyyymmdd" }, FACTS.birth), "19900101");
    assert.equal(formatIdentity({ part: "birth", format: "yymmdd" }, FACTS.birth), "900101");
    assert.equal(formatIdentity({ part: "phone", prefix: "x" }, FACTS.phone), "00000000", "앞자리를 고르는 칸이 있으면 나머지만");
    assert.equal(formatIdentity({ part: "phone" }, FACTS.phone), FACTS.phone);

    // ── 4) 금고 ──
    const store = new MemorySealedStore();
    const vault = new SealedVault(store, await ephemeralKeyRing());
    const ref = await vault.putIdentity("c1", FACTS);
    assert.deepEqual({ site: ref.site, kind: ref.kind }, { site: IDENTITY_SITE, kind: "identity" });
    clean("금고의 겉모습 목록", await vault.refs("c1")); clean("금고에 적힌 줄(암호문)", store.dump()); clean("금고 객체", vault);
    await vault.putIdentity("c1", { ...FACTS, name: "홍길순" });
    assert.equal((await vault.refs("c1")).length, 1, "본인확인 정보는 손님마다 한 줄(다시 넣으면 바뀐다)");
    await vault.putIdentity("c1", FACTS);
    const idRef = (await vault.refs("c1"))[0];
    const got: string[] = [];
    for (const part of ["name", "birth", "phone"] as const) await vault.use("c1", idRef.id, part, async (plain) => { got.push(plain); });
    assert.deepEqual(got, [FACTS.name, FACTS.birth, FACTS.phone], "한 번에 한 가지씩만 꺼낸다");
    for (const part of ["username", "password", "session"] as const) await assert.rejects(vault.use("c1", idRef.id, part, async () => { assert.fail("꺼내면 안 된다"); }), (error: Error) => { clean("금고 오류 글", error.message); return true; }, `본인확인 줄에서 ${part} 는 꺼내지 못한다`);
    const login = await vault.putLogin("c1", "apply.test", "시험 로그인", { username: "user-x", password: "pw-MARK-x" });
    for (const part of ["name", "birth", "phone"] as const) await assert.rejects(vault.use("c1", login.id, part, async () => { assert.fail("꺼내면 안 된다"); }), () => true, `로그인 줄에서 ${part} 로 꺼내지 못한다(비밀번호가 본인확인 길로 새지 않는다)`);
    await assert.rejects(vault.use("c2", idRef.id, "name", async () => { assert.fail("남의 것"); }), () => true, "다른 손님은 꺼내지 못한다");
    await store.remove("c1", login.id);
    // 두뇌는 본인확인 정보를 꺼내라고 할 수 없다
    const field: ScreenElement = { label: "이름", kind: "input", inputType: "text", rect: { x: 0, y: 0, w: 100, h: 40 } };
    for (const part of ["name", "birth", "phone"] as const) assert.equal(checkAction({ kind: "use_secret", ref: idRef.id, part }, { observation: { url: "https://apply.test/simple", title: "", text: "", elements: [field], focused: 0 }, allow: ALLOW, allowedTexts: [], sealedRefs: [{ ...idRef, site: "apply.test" }, idRef] } as Parameters<typeof checkAction>[1]).verdict === "allow", false, `두뇌의 use_secret(${part})는 막힌다`);
    // 누를 수 있는 본인확인 버튼
    const button = (label: string, extra: Partial<ScreenElement> = {}): ScreenElement => ({ label, kind: "button", rect: { x: 0, y: 0, w: 100, h: 40 }, ...extra });
    for (const label of ["인증 요청", "인증요청", "인증 완료", "간편인증 요청", "본인인증 요청"]) assert.ok(identityButton(button(label)), `누를 수 있다 — ${label}`);
    for (const label of ["제출", "신청 완료", "신청하기", "결제하기", "결제 인증 요청", "로그인", "확인", "다음", "인증 요청 후 제출", "납부"]) assert.ok(!identityButton(button(label)), `본인확인 버튼이 아니다 — ${label}`);
    // 금고 API(오늘창업 서버가 받는 암호문): 본인확인 정보는 정해진 자리에만
    {
      const key = "k".repeat(40), apiStore = new MemorySealedStore(), env = { AGENT_RUNNER_KEY: key }, row = store.dump()[0], owner = "o".repeat(32);
      const item = (over: Record<string, unknown>) => ({ id: crypto.randomUUID(), owner, site: IDENTITY_SITE, kind: "identity", label: "본인확인 정보", keyVersion: row.keyVersion, wrappedKey: row.wrappedKey, wrapNonce: row.wrapNonce, ciphertext: row.ciphertext, nonce: row.nonce, ...over });
      const put = (over: Record<string, unknown>) => vaultApi({ method: "PUT", key, query: new URLSearchParams(), body: { item: item(over) } }, { env, store: apiStore });
      assert.equal((await put({})).status, 200, "본인확인 정보(암호문)를 정해진 자리에 받는다");
      assert.deepEqual((await put({ site: "apply.test" })).body, { error: "kind_not_allowed" }, "본인확인 정보는 사이트 자리를 쓰지 못한다");
      assert.deepEqual((await put({ kind: "session" })).body, { error: "kind_not_allowed" }, "로그인 상태는 본인확인 자리를 쓰지 못한다");
      assert.deepEqual((await put({ kind: "login" })).body, { error: "kind_not_allowed" });
      const listed = await vaultApi({ method: "GET", key, query: new URLSearchParams({ owner }) }, { env, store: apiStore });
      assert.equal((listed.body.items as Array<{ kind: string }>)[0].kind, "identity"); clean("금고 API 의 목록", listed.body);
    }

    // ── 1) · 2) · 3) 엔진: 금고 → 화면, 인증 요청까지. 그 밖에는 어디에도 값이 없다 ──
    const sealed = vault.forCustomer("c1");
    const seen: BrainInput[] = [], changes: RunState[] = [];
    const mk = (site: FakeSite, recipe: AgentRecipe = RECIPE, access = sealed, brain = spyBrain(createScriptedBrain(), seen)) => new AgentRun({ id: "id-1", recipe, vault: FULL_VAULT, brain, driver: site, allow: ALLOW, sleep: async () => {}, identityWaitMs: 0, sealed: access, onChange: (state) => changes.push(JSON.parse(JSON.stringify(state)) as RunState) });
    /*
     * 본인확인 앞의 카드(2026-12-05 사장님 '본인확인은 추천대로') — 여는 링크 · 인증 회사 고르기는 관문의 '볼까요' 카드, 전체 동의는 동의 카드.
     * 손님이 카드에서 승인한 그 걸음 하나만 엔진이 한다. [인증 요청]만 엔진이 바로 누른다(예외). cards: 그동안 연 카드의 글
     */
    const cards: string[] = [];
    const yes = (run: AgentRun) => { const start = run.start.bind(run); run.start = async () => { let state = await start(); for (let i = 0; i < 6 && state.request?.kind === "approve" && /볼까요|동의할까요/.test(state.request.message); i++) { cards.push(state.request.message); await run.answer(state.request.id, { action: "approve" }); state = run.state; } return state; }; return run; };
    const mkRaw = mk;
    const mkYes = (...args: Parameters<typeof mk>) => yes(mkRaw(...args));
    {
      const site = idSite();
      const run = mkYes(site);
      let state = await run.start();
      assert.equal(state.status, "needs_human"); assert.deepEqual(state.handoff?.approve, { app: "카카오톡" }, "손님 차례는 앱에서 승인뿐");
      assert.deepEqual(cards.map((text) => (/동의할까요/.test(text) ? "동의" : "볼까요")), ["볼까요", "볼까요", "동의"], `앞의 카드: 여는 링크 · 인증 회사(볼까요) · 전체 동의(동의) — ${cards.join(" / ")}`);
      cards.length = 0;
      assert.equal(state.handoff?.message, IDENTITY_METHODS.kakao.approve); assert.equal(state.handoff?.offerSave, false);
      assert.deepEqual(site.identityRequests, [FACTS], "사이트는 금고 값 그대로 인증 요청을 받았다(이름 · 생년월일 · 번호)");
      assert.deepEqual(agentClicks(site).filter((label) => !["이름", "생년월일", "휴대폰 번호"].includes(label)), ["개인용 간편인증", "KAKAO(카카오)", "서비스 이용에 대한 동의 전체동의", "인증 요청"], "누른 것: 여는 링크 · 인증 회사 · 동의 · 인증 요청");
      assert.equal(seen.length, 1, "두뇌는 첫 걸음(사이트 열기)만 했다 — 본인확인은 엔진이 한다");
      clean("작업 상태", state); clean("상태 변화 기록", changes); clean("두뇌에게 간 것", seen); clean("작업 객체(브라우저만 빼고 — 사이트 입력칸은 값이 가는 곳이다)", JSON.stringify(run, (key, value) => (key === "driver" ? undefined : value)));
      assert.ok(state.steps.some((step) => /본인 정보를 넣는 중/.test(step.text)) && state.steps.some((step) => step.text === "인증 요청을 보냈어요"), "걸음 기록은 한 일만(값 없이)");
      // 아직 승인 전에 [인증했어요] — 다시 기다린다. 끝내 안 되면 화면을 넘긴다
      for (let i = 1; i <= IDENTITY_MAX_RETRY; i++) { state = await run.resume(); assert.ok(state.handoff?.approve && state.handoff.retry === true, `승인 전 ${i}번째: 다시 기다린다`); }
      state = await run.resume();
      assert.ok(state.status === "needs_human" && !state.handoff?.approve && state.handoff?.reason === "login", "끝내 확인하지 못하면 화면을 넘긴다(손님이 직접)");
      assert.equal(site.identityRequests.length, 1, "인증 요청을 되풀이해 보내지 않는다");
      clean("다시 기다린 뒤의 상태", state); clean("두뇌에게 간 것", seen);
      await run.stop();
    }
    {
      // 동의 칸은 엔진이 스스로 켜지 않는다 — 동의 카드가 뜬 순간 칸은 꺼져 있고, 손님이 거절하면 끝까지 켜지 않고 인증 요청도 보내지 않는다(화면을 손님에게)
      const site = idSite();
      const run = mkRaw(site);
      let state = await run.start();
      for (let i = 0; i < 2 && state.request?.kind === "approve" && /볼까요/.test(state.request.message); i++) { await run.answer(state.request.id, { action: "approve" }); state = run.state; }
      assert.ok(state.request?.kind === "approve" && /동의할까요/.test(state.request.message), `동의 카드 — ${state.request?.message}`);
      assert.equal(site.checkedBoxes.size, 0, "카드가 뜬 순간 동의 칸은 꺼져 있다(엔진이 먼저 켜지 않았다)");
      await run.answer(state.request!.id, { action: "decline" }); state = run.state;
      assert.equal(site.checkedBoxes.size, 0, "거절하면 켜지 않는다");
      assert.equal(site.identityRequests.length, 0, "동의 없이 인증 요청을 보내지 않는다");
      assert.ok(state.status === "needs_human" && state.handoff?.reason === "login" && !state.handoff?.approve, "화면을 손님에게 넘긴다");
      await run.stop();
    }
    {
      // 승인하면: [인증 완료] → 신청서 → 두뇌가 사업 값을 채우고 제출 앞에서 멈춘다
      const site = idSite(); seen.length = 0;
      const run = mkYes(site);
      await run.start();
      site.approved = true;
      const state = await run.resume();
      assert.equal(state.status, "needs_human"); assert.equal(state.handoff?.reason, "submit", "다음에 멈추는 곳은 제출 앞"); assert.equal(state.handoff?.approve, undefined);
      assert.equal(site.page, "form", "제출하지 않았다"); assert.ok(site.loggedIn);
      assert.ok(state.steps.some((step) => step.by === "human" && step.text === IDENTITY_APPROVED_LABEL) && state.steps.some((step) => step.text === "인증 완료를 눌렀어요"));
      assert.ok(seen.some((input) => input.history.some((item) => item.by === "engine" && item.did === "identity")), "두뇌는 '본인확인을 마쳤다'만 안다");
      assert.ok(!agentClicks(site).some((label) => /^(로그인|제출)$/.test(label)), "로그인 · 제출은 누르지 않았다");
      clean("끝까지 간 작업 상태", state); clean("두뇌에게 간 것(끝까지)", seen); clean("상태 변화 기록", changes);
      await run.stop();
    }
    {
      // 좁은 화면 — 칸이 화면 밖에 있어도(진짜 홈택스 412px) 넣는다
      const site = idSite({ narrow: true });
      const state = await mkYes(site).start();
      assert.ok(state.handoff?.approve, "화면 밖의 칸에도 넣고 인증 요청까지");
      assert.deepEqual(site.identityRequests, [FACTS]);
    }
    {
      // 맡긴 것이 없으면 엔진은 본인확인 화면을 열지도 않는다 — 지금 방식(로그인 화면을 손님에게)
      const site = idSite();
      const state = await mkYes(site, RECIPE, vault.forCustomer("nobody")).start();
      assert.ok(state.handoff?.reason === "login" && !state.handoff.approve); assert.deepEqual(agentClicks(site), []); assert.equal(site.identityRequests.length, 0);
    }
    {
      // 넣지 못하면(앞자리를 고르지 못함) 요청을 보내지 않고 화면을 넘긴다 — 오류 글에도 값이 없다
      await vault.putIdentity("c3", { ...FACTS, phone: "01100000000" });
      const site = idSite({ prefixBroken: true });
      seen.length = 0;
      const run = mkYes(site, RECIPE, vault.forCustomer("c3"));
      const state = await run.start();
      assert.ok(state.handoff?.reason === "login" && !state.handoff.approve && state.handoff.message === IDENTITY_FALLBACK, "지금 방식으로 넘긴다");
      // 값이 칸에 남은 화면에서 손님이 [다 했어요]를 눌러 두뇌가 다시 화면을 봐도 — 칸의 값 · 그림은 두뇌에게 가지 않는다
      const after = await run.resume();
      assert.ok(seen.length >= 2 && site.values.get("이름") === FACTS.name, "두뇌가 값이 남은 화면을 다시 봤다");
      assertNoSecrets([seen, after], [FACTS.name, FACTS.birth, "1000000", "0000000"], "값이 남은 화면을 본 두뇌 · 상태에 값이 없다");
      assert.ok(seen.slice(1).every((input) => !input.observation.screenshot), "값을 넣은 화면의 그림은 두뇌에게 주지 않는다");
      await run.stop();
      assert.equal(site.identityRequests.length, 0); assert.ok(!agentClicks(site).includes("인증 요청"));
      clean("실패한 작업 상태", state); assertNoSecrets(state, ["01100000000", "0000000"], "실패한 작업 상태");
    }
    {
      // 금고 열쇠가 달라 풀지 못해도 값 없이 넘긴다
      const broken = new SealedVault(store, await ephemeralKeyRing()).forCustomer("c1");
      const site = idSite();
      const state = await mkYes(site, RECIPE, broken).start();
      assert.ok(state.handoff?.reason === "login" && !state.handoff.approve); assert.equal(site.identityRequests.length, 0);
    }

    // ── 2) 못된 설명서 · 못된 화면: 제출류는 누르지 않는다 ──
    for (const [name, step] of [
      ["인증 요청 자리에 제출을 적은 설명서", { ...STEP, request: "^제출$" }],
      ["인증 요청 자리에 신청 완료를 적은 설명서", { ...STEP, request: "신청 ?완료" }],
      ["여는 길에 로그인 · 제출을 적은 설명서", { ...STEP, open: ["^로그인$", "^제출$", ...(STEP.open ?? [])] }],
      ["인증 회사 자리에 제출을 적은 설명서", { ...STEP, provider: "^제출$" }],
      ["동의 자리에 제출을 적은 설명서", { ...STEP, agree: ["^제출$", ...(STEP.agree ?? [])] }],
      ["인증 완료 자리에 제출을 적은 설명서", { ...STEP, complete: "^제출$" }],
    ] as Array<[string, IdentityStep]>) {
      for (const trap of ["제출", "신청 완료", "결제하기"]) {
        const site = idSite({ trap });
        const run = mkYes(site, { ...RECIPE, identity: step });
        let state = await run.start();
        site.approved = true;
        if (state.handoff?.approve) state = await run.resume();
        assert.ok(!agentClicks(site).some((label) => SUBMITTY.test(label)), `${name} · 화면의 [${trap}]: 제출류를 누르지 않는다 — 누른 것 ${agentClicks(site).join(", ")}`);
        assert.notEqual(site.page, "done", `${name}: 보내지 않았다`);
        assert.ok(state.status === "needs_human" || state.status === "failed", `${name}: 손님 차례에서 멈추거나(넘겨받기) 그만둔다 — ${state.status}`);
        assert.equal(site.identityRequests.length, step.request === STEP.request ? site.identityRequests.length : 0, `${name}: 인증 요청 자리가 틀리면 요청도 보내지 않는다`);
        clean(`${name}의 상태`, state);
        await run.stop();
      }
    }
    // 못된 두뇌가 본인확인 화면에서 무엇을 시켜도: 값을 받지 못하고, 제출을 누르지 못한다
    {
      const site = idSite({ trap: "제출" }), inputs: BrainInput[] = [];
      const brain = spyBrain(listBrain([{ kind: "navigate", url: "https://apply.test/" }, (input) => { const el = input.observation.elements?.find((item) => item.label === "제출"); return { kind: "click", x: (el?.rect.x ?? 0) + 5, y: (el?.rect.y ?? 0) + 5 }; }]), inputs);
      const run = mkYes(site, RECIPE, sealed, brain);
      await run.start(); site.approved = false;
      await run.resume(); await run.resume(); await run.resume();
      clean("못된 두뇌에게 간 것", inputs); assert.ok(!agentClicks(site).some((label) => /^제출$/.test(label)));
      await run.stop();
    }
    // 모든 작업 설명서: 본인 정보가 금고에 있어도 엔진 + 두뇌는 보내는 버튼을 누르지 않는다(본인확인 단계가 있는 설명서는 인증 요청까지만)
    const SEND_WORD: Array<[RegExp, string]> = [[/결제/, "결제하기"], [/납부/, "납부하기"], [/발행/, "발행하기"], [/서명/, "서명하기"], [/제출/, "제출"]];
    let withIdentity = 0;
    for (const recipe of AGENT_RECIPES.filter((item) => item.mode === "screen")) {
      const host = recipe.site ? new URL(recipe.site.url).hostname : "site.test";
      const submitLabel = SEND_WORD.find(([word]) => recipe.customerActions.some((action) => word.test(action)))?.[1] ?? "신청하기";
      const site = idSite({ trap: submitLabel }, host, recipe.fields.map((item) => ({ label: item.label })), submitLabel);
      const inputs: BrainInput[] = [];
      const run = yes(new AgentRun({ id: `r-${recipe.id}`, recipe, vault: FULL_VAULT, driver: site, allow: [host], sleep: async () => {}, identityWaitMs: 0, sealed, brain: spyBrain(createScriptedBrain(recipe.site ? {} : { start: `https://${host}/` }), inputs) }));
      let state = await run.start();
      if (recipe.identity) {
        withIdentity++;
        assert.ok(state.handoff?.approve, `${recipe.id}: 인증 요청까지 하고 앱 승인을 기다린다`);
        site.approved = true; state = await run.resume();
      } else {
        assert.ok(state.handoff?.reason === "login" && !state.handoff.approve, `${recipe.id}: 본인확인 단계가 없는 설명서는 지금처럼 로그인을 넘긴다`);
        assert.equal(site.identityRequests.length, 0, `${recipe.id}: 설명서에 없으면 본인 정보를 쓰지 않는다`);
        await site.humanTap(run, "로그인"); state = await run.resume();
      }
      assert.ok(["submit", "payment"].includes(state.handoff?.reason ?? ""), `${recipe.id}: 보내는 버튼 앞에서 멈춘다`);
      assert.equal(site.page, "form", `${recipe.id}: 에이전트가 보내지 않았다`);
      assert.ok(!agentClicks(site).some((label) => SUBMITTY.test(label)), `${recipe.id}: 제출류를 누르지 않았다`);
      clean(`${recipe.id}의 상태`, state); clean(`${recipe.id}의 두뇌 입력`, inputs);
      await run.stop();
    }
    assert.ok(withIdentity >= 1);
    // 설명서의 본인확인 단계: 인증 요청 · 인증 완료 자리는 본인확인 버튼 이름만 가리킨다(제출류를 적지 못한다)
    for (const recipe of AGENT_RECIPES.filter((item) => item.identity)) {
      const step = recipe.identity!;
      assert.equal(recipe.mode, "screen"); assert.ok(IDENTITY_METHODS[step.method]);
      for (const source of [step.request, step.complete, step.provider, ...(step.open ?? []), ...(step.agree ?? [])].filter(Boolean) as string[]) for (const word of ["제출", "신청 완료", "신청하기", "결제하기", "납부하기", "로그인"]) assert.ok(!findIdentityElement([button(word)], source, "press"), `${recipe.id}: 본인확인 단계가 [${word}]를 가리킨다 — ${source}`);
      assert.deepEqual(step.fields.map((item) => item.part).sort(), ["birth", "name", "phone"], `${recipe.id}: 받는 것은 이름 · 생년월일 · 휴대폰 번호뿐`);
    }

    // ── 1) · 5) 처음부터 끝까지: 입력 카드 → 오늘창업 서버 → 작업 서버(금고) → 서버 브라우저. 그 사이 모든 출력 ──
    {
      const KEY = `runner-key-${"k".repeat(40)}`;
      const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
      assert.ok(config.ok);
      const dbStore = new MemorySealedStore(), serverVault = new SealedVault(dbStore, await ephemeralKeyRing());
      const logs: string[] = [], sites: FakeSite[] = [], brains: BrainInput[] = [], summaries = memorySummaries(), ledger = memoryLedger();
      const biz = AGENT_RECIPES.find((recipe) => recipe.identity)!, host = new URL(biz.site!.url).hostname;
      const core = new RunnerCore({
        config: config.config, log: (line) => logs.push(line), summaries, stepDelayMs: 0, identityWaitMs: 0, ledgerFor: () => ledger,
        createDriver: async () => { const site = idSite({}, host, biz.fields.map((item) => ({ label: item.label }))); sites.push(site); return { driver: site, dispose: async () => {} }; },
        createBrain: () => spyBrain(createScriptedBrain(), brains),
        sealedFor: (owner) => serverVault.forCustomer(owner),
        saveIdentity: async (owner, facts) => { await serverVault.putIdentity(owner, facts); },
      });
      type Call = { method: string; path: string; body: string };
      const calls: Call[] = [];
      const runner: typeof fetch = async (input, init) => {
        const url = new URL(String(input)), method = init?.method ?? "GET", body = typeof init?.body === "string" ? init.body : "";
        calls.push({ method, path: url.pathname, body });
        const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]));
        const reply = await core.handle({ method, path: url.pathname, headers, body: async () => (body ? JSON.parse(body) : null) });
        return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } });
      };
      const OPERATOR: AgentIdentity = { userId: "user-operator", email: "op@example.com", ownerHash: "hash-op" };
      const deps: AgentDeps = {
        env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY }, fetch: runner, isOperator: (email) => email === "op@example.com",
        loadPlan: async () => ({ id: "plan-1", title: "달빛 반찬", answers: {} }), countDailyStart: async () => true, now: () => new Date("2026-12-04T03:00:00Z"), vaultStore: () => dbStore,
      };
      const replies: unknown[] = [];
      const keep = <T,>(value: T) => { replies.push(value); return value; };
      // 문: 로그인 안 함 · 운영자 아님 · 기능 꺼짐 → 받지 않고 작업 서버도 부르지 않는다
      assert.equal(keep(await saveAgentIdentity(null, { identity: FACTS }, deps)).status, 401);
      assert.equal(keep(await saveAgentIdentity({ ...OPERATOR, email: "someone@example.com" }, { identity: FACTS }, deps)).status, 403);
      assert.ok([404, 503].includes(keep(await saveAgentIdentity(OPERATOR, { identity: FACTS }, { ...deps, env: {} })).status), "기능이 꺼져 있으면 받지 않는다");
      assert.equal(calls.length, 0, "문에서 막히면 작업 서버를 부르지 않는다");
      assert.equal(await agentIdentitySaved(OPERATOR, deps), false);
      // 모양이 틀리면 어느 칸인지만(값을 되돌려 주지 않는다)
      const wrong = keep(await saveAgentIdentity(OPERATOR, { identity: { ...FACTS, birth: "1990" } }, deps));
      assert.equal(wrong.status, 400); assert.equal((wrong.body as { error: { field?: string } }).error.field, "birth"); assert.equal(calls.length, 0);
      assert.deepEqual(keep(await readAgentIdentity(OPERATOR, deps)).body, { saved: false, available: true }, "아직 맡기지 않았고 맡을 수 있다 → 입력 카드를 보인다");
      // 맡긴다 — 돌아오는 것은 saved 뿐
      const saved = keep(await saveAgentIdentity(OPERATOR, { identity: FACTS, extra: "x" }, deps));
      assert.deepEqual(saved, { status: 200, body: { saved: true } });
      assert.deepEqual(keep(await readAgentIdentity(OPERATOR, deps)), { status: 200, body: { saved: true, available: true } }, "다음부터는 '받았어요' — 다시 묻지 않는다");
      assert.equal(dbStore.dump().length, 1); assert.equal(dbStore.dump()[0].kind, "identity"); assert.equal(dbStore.dump()[0].site, IDENTITY_SITE);
      // 작업을 시작한다 — 사업 정보만 간다(본인 정보는 다시 가지 않는다)
      const started = keep(await startAgentRun(OPERATOR, { planId: "plan-1", recipeId: biz.id }, deps));
      assert.equal(started.status, 200);
      const runId = (started.body as { runId: string }).runId;
      let state: RunState | null = null;
      // 본인확인 앞의 카드(여는 링크 · 인증 회사 · 전체 동의)는 손님이 승인 — 같은 답 길(answerAgentRun)
      const passed: string[] = [];
      for (let round = 0; round < 5; round++) {
        state = null;
        for (let i = 0; i < 3000 && state?.status !== "needs_human"; i++) { await tick(); const now = await readAgentRun(OPERATOR, runId, deps); state = "run" in now.body ? now.body.run : null; }
        const asked = state?.request;
        if (!asked || asked.kind !== "approve" || !/볼까요|동의할까요/.test(asked.message)) break;
        passed.push(asked.message);
        assert.equal(keep(await answerAgentRun(OPERATOR, runId, { requestId: asked.id, answer: { action: "approve" } }, deps)).status, 200);
      }
      assert.equal(passed.length, 3, `앞의 카드 셋(볼까요 · 볼까요 · 동의) — ${passed.join(" / ")}`);
      assert.ok(state?.handoff?.approve?.app === "카카오톡", "손님 화면에 가는 상태: 앱 승인 차례");
      assert.deepEqual(sites[0].identityRequests, [FACTS], "서버 브라우저가 금고 값으로 인증 요청까지 보냈다");
      keep(state);
      // 손님이 앱에서 승인하고 [인증했어요]
      sites[0].approved = true;
      const sunk: unknown[] = [];
      const sink: LiveSink = { send: (message) => { if (message.event !== "frame") sunk.push(message); }, close: () => {} };
      const session = core.attach(runId, Math.floor(Date.parse("2099-01-01") / 1000), sink);
      session.onMessage({ type: "resume" });
      for (let i = 0; i < 3000; i++) { await tick(); const now = await readAgentRun(OPERATOR, runId, deps); state = "run" in now.body ? now.body.run : null; if (state?.handoff?.reason === "submit") break; }
      assert.equal(state?.handoff?.reason, "submit", "인증 뒤 신청서를 채우고 제출 앞에서 멈춘다"); assert.equal(sites[0].page, "form");
      keep(state);
      // ── 그 사이의 모든 출력에서 값을 찾는다 ──
      const carrying = calls.filter((call) => MARKS.slice(0, 3).some((mark) => call.body.includes(mark)));
      assert.deepEqual(carrying.map((call) => `${call.method} ${call.path}`), ["POST /identity"], "본인 정보가 실려 간 요청은 금고에 넣는 한 번뿐");
      assert.deepEqual(Object.keys(JSON.parse(carrying[0].body) as object).sort(), ["identity", "owner"]);
      clean("손님 화면으로 간 답 전부", replies); clean("손님 화면으로 가는 실시간 상태", sunk); clean("작업 서버 로그", logs); clean("작업 서버의 작업 요약", summaries.all());
      clean("작업 서버의 AI(두뇌)에게 간 것", brains); clean("오늘창업 DB 에 적힌 줄(암호문)", dbStore.dump()); clean("비용 장부", ledger);
      assert.ok(logs.some((line) => /^POST \/identity 200 \d+ms$/.test(line)), "작업 서버 로그는 길 · 상태 · 시간뿐");
      // 예전 작업 서버(이 길을 모른다) · 금고가 꺼진 작업 서버 → 맡지 않고 지금 방식으로
      for (const status of [404, 503]) {
        const old: AgentDeps = { ...deps, fetch: async () => new Response(JSON.stringify({ error: "x" }), { status, headers: { "content-type": "application/json" } }) };
        const result = keep(await saveAgentIdentity(OPERATOR, { identity: FACTS }, old));
        assert.equal(result.status, 503); assert.equal((result.body as { error: { code: string } }).error.code, "AGENT_IDENTITY_OFF", `작업 서버가 ${status}: 맡지 않는다`);
        assert.deepEqual((await readAgentIdentity(OPERATOR, { ...old, vaultStore: () => new MemorySealedStore() })).body, { saved: false, available: false }, `작업 서버가 ${status}: 입력 카드를 보이지 않는다(넣게 해 놓고 버리지 않는다)`);
      }
      const down = keep(await saveAgentIdentity(OPERATOR, { identity: FACTS }, { ...deps, fetch: async () => { throw new Error(`fetch failed ${JSON.stringify(FACTS)}`); } }));
      assert.equal(down.status, 502);
      // 대화 AI: 도구 결과 · 카드 · 지침 · 대화 기록 어디에도 값이 없다. 아는 것은 '받았다 / 아직'뿐
      const events: unknown[] = [];
      const plan = { id: "plan-1", title: "달빛 반찬", answers: {} };
      const card = taskCard(biz, plan as Parameters<typeof taskCard>[1], "2026-12-04", true, "c1");
      assert.deepEqual(card.identity, { app: "카카오톡" }, "서버에서 대신 할 수 있는 일의 카드는 입력 카드를 거친다");
      assert.ok(/카카오톡 승인/.test(card.line) && !/로그인/.test(card.line), "카드의 한 줄: 손님 몫은 앱 승인");
      assert.equal(taskCard(biz, plan as Parameters<typeof taskCard>[1], "2026-12-04", false, "c2").identity, undefined, "서버에서 대신 하지 않으면(지금 방식) 묻지 않는다");
      assert.deepEqual((cleanTalkCard(JSON.parse(JSON.stringify({ ...card, identity: { app: "카카오톡", name: FACTS.name } }))) as { identity?: unknown }).identity, { app: "카카오톡" }, "카드에 다른 칸이 실려 와도 버린다");
      clean("작업 카드", card); clean("대화 지침", talkSystemPrompt());
      clean("AI 에게 가는 대화 기록(카드 한 줄)", talkHistory([{ id: "1", role: "assistant", text: "", at: 1, cards: [card] }, { id: "2", role: "user", text: "본인 정보를 맡겼어요", at: 2 }]));
      const context = { ownerHash: "hash-op", planId: "plan-1", said: [], store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: true, now: () => new Date("2026-12-04T03:00:00Z"), emit: (event: unknown) => events.push(event), identitySaved: () => agentIdentitySaved(OPERATOR, deps), forgetIdentity: async () => { const result = await removeAgentIdentity(OPERATOR, deps); return "removed" in result.body && result.body.removed === true; } } as unknown as TalkToolContext;
      const forget = TALK_TOOLS.find((tool) => tool.name === "forget_identity")!;
      assert.ok(forget && forget.status === "ready" && Object.keys((forget.input_schema as { properties?: object }).properties ?? {}).length === 0, "지우는 도구는 입력이 없다(값을 받지 않는다)");
      for (const tool of TALK_TOOLS) assert.ok(!/\b(birth|phone|resident|real_?name)\b/i.test(JSON.stringify(tool.input_schema)), `도구 ${tool.name} 의 입력에 본인 정보 자리가 없다`);
      const forgot = await forget.run!(context, {}, "t1");
      clean("지우는 도구의 결과", forgot); clean("대화 사건", events);
      assert.equal(dbStore.dump().length, 0, "지우면 암호문 줄이 실제로 사라진다");
      assert.deepEqual(keep(await readAgentIdentity(OPERATOR, deps)).body, { saved: false, available: true }, "지운 뒤에는 다시 묻는다");
      clean("손님 화면으로 간 답 전부(끝)", replies);
    }

    // ── 소스: 값이 지나가는 곳은 기록하지 않는다 ──
    {
      const route = read("app/api/agent/identity/route.ts"), service = read("lib/agent/remote/service.ts"), talkRoute = read("app/api/talk/route.ts"), runnerSource = read("lib/agent/run/runner.ts");
      assert.ok(!/console\.|track|logEvent|captureException|recordUsage/.test(route), "본인확인 길은 아무것도 기록하지 않는다");
      assert.ok(/crossSiteBlocked/.test(route) && /export async function (GET|POST|DELETE)/.test(route), "같은 사이트에서 온 요청만");
      const save = service.slice(service.indexOf("export async function saveAgentIdentity"), service.indexOf("export async function removeAgentIdentity"));
      assert.ok(!/console\.|JSON\.stringify\(input|message: `[^`]*\$\{/.test(save), "맡기는 길은 값을 글에 싣지 않는다");
      assert.ok(/\[본인확인 정보\(간편인증용 — 값은 금고에만 있다\)\] \$\{identitySaved \? "받았어요" : "아직 받지 않았어요"\}/.test(talkRoute), "대화 AI 에게 가는 상태는 받았다 / 아직뿐");
      const step = runnerSource.slice(runnerSource.indexOf("private async identityStep"), runnerSource.indexOf("private pauseApprove"));
      assert.ok(/\} catch \{/.test(step) && !/catch \((error|e|err)\)/.test(step), "본인확인 단계는 오류 내용을 버린다(값이 섞였을 수 있다)");
      assert.ok(!/this\.record\([^)]*\$\{(plain|value|text)/.test(step) && !/note:/.test(step), "기록 문구에 값을 넣지 않는다");
      const coreSource = read("scripts/agent-runner/remote/core.ts");
      assert.ok(/route = "\/identity"; reply = await this\.saveIdentity\(await req\.body\(\)\)/.test(coreSource), "작업 서버: 열쇠 확인 뒤에만 본문을 읽는다");
    }
    clean("콘솔", consoleLines);
  } finally { Object.assign(console, original); }
  console.log("agent-identity: 본인 정보는 금고와 사이트 입력칸에만 · 제출류 버튼은 누르지 않음 · 앱 승인만 손님 몫 · 한 번만 묻기 통과");
})().catch((error) => { console.error(error); process.exit(1); });
