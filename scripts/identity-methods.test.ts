import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import table from "../lib/rules/identity-methods.json";
import { IDENTITY_METHOD_LIST, IDENTITY_METHODS, IDENTITY_PICK_MESSAGE, identityMethodOf, identityMethodsOn } from "../lib/agent/identity";
import { AGENT_RECIPES } from "../lib/agent/recipes";
import { AgentRun } from "../lib/agent/run/runner";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { failLine } from "../lib/agent/run/fail-kinds";
import type { BrainInput, RunState, ScreenElement } from "../lib/agent/run/types";
import type { AgentRecipe } from "../lib/agent/types";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { pendingRequestState } from "../lib/talk/tools";
import { FakeSite, FULL_VAULT, spyBrain, TEST_RECIPE } from "./agent-run-fake";

/*
 * 간편인증 수단 고르기 · 인증 앞에서 멈추기 — 규칙 시험(가짜 사이트 · AI 0번).
 *   (가) 수단은 표 한 곳(lib/rules/identity-methods.json)에서만 — 줄마다 이름 · 낱말 · 승인 한 줄, 엔진 · 대화 쪽 코드에 수단 이름을 직접 쓰지 않는다
 *   (나) 표의 줄마다: 그 앱 이름 글자가 그 줄로 읽히고(가장 길게 맞는 줄), 그 수단을 고르면 그 수단으로 인증 요청 → 그 줄의 승인 한 줄 — 줄을 더하면 시험이 늘어난다
 *   (다) 화면에 수단이 둘 이상 → 인증 요청을 보내기 전에 고르기 카드(표 순서 · 앱 이름) · 두뇌(AI)는 이 화면을 보지 않는다 · 하나면 카드 없이 그대로
 *   (라) 고르기 카드에서 '보내지 마'(닫기) → 인증 요청 0번 · 끝 한 줄은 실패 종류 표의 identity_not_sent
 *   (마) 카드가 떠 있을 때 손님이 일을 멈춤 → 같은 한 줄 · 인증 요청을 보낸 뒤 멈춤은 그 줄이 아니다
 *   (바) 대화 AI 는 고르기 카드에 '보내지 마'를 닫기(dismiss)로 넘길 수 있다
 */
const FACTS = { name: "홍길동", birth: "19900101", phone: "01000000000" };
const STEP = AGENT_RECIPES.find((recipe) => recipe.identity)!.identity!;
const RECIPE: AgentRecipe = { ...TEST_RECIPE, identity: STEP };
const ALLOW = ["apply.test"];
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${(error as Error).message.split("\n").join("\n     ")}`); }
}

(async () => {
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  await vault.putIdentity("c1", FACTS);
  const sealed = vault.forCustomer("c1");
  const world = (methods?: string[]) => {
    const site = new FakeSite({ host: "apply.test", fields: TEST_RECIPE.fields.map((field) => ({ label: field.label })), submitLabel: "제출", identity: methods ? { methods } : {} });
    const seen: BrainInput[] = [];
    const run = new AgentRun({ id: "id-m", recipe: RECIPE, vault: FULL_VAULT, brain: spyBrain(createScriptedBrain(), seen), driver: site, allow: ALLOW, sleep: async () => {}, identityWaitMs: 0, sealed });
    return { site, run, seen };
  };
  const pressed = (site: FakeSite) => site.agent("click").map((item) => item.label ?? "");
  const lastLine = (state: RunState) => state.steps[state.steps.length - 1]?.text ?? "";

  await rule("(가) 수단은 표 한 곳에서만 — 줄마다 이름 · 낱말 · 승인 한 줄, 번호가 겹치지 않고, 엔진 · 대화 코드에 수단 이름을 직접 쓰지 않는다", () => {
    assert.ok(table.methods.length >= 5, "참고 앱 고르기 카드 수준(다섯 줄 이상)");
    assert.equal(new Set(table.methods.map((method) => method.id)).size, table.methods.length, "번호가 겹치지 않는다");
    for (const method of table.methods) {
      assert.ok(method.id && method.app && method.words && method.approve, `${method.id}: 칸이 다 있다`);
      assert.doesNotThrow(() => new RegExp(method.words), `${method.id}: 낱말이 정규식으로 읽힌다`);
      assert.ok(method.approve.includes(method.app.slice(0, 2)) || method.approve.includes("앱"), `${method.id}: 승인 한 줄이 어느 앱인지 말한다`);
      assert.ok(!/제출|결제|신청|납부/.test(method.words), `${method.id}: 낱말이 제출 · 결제 단추를 가리키지 않는다`);
    }
    assert.deepEqual(IDENTITY_METHOD_LIST.map((method) => method.id), table.methods.map((method) => method.id), "엔진은 표를 그대로 읽는다");
    for (const file of ["lib/agent/run/runner.ts", "lib/talk/tools.ts", "lib/agent/identity.ts"]) {
      const code = read(file);
      for (const method of table.methods) assert.ok(!code.includes(`"${method.app}"`) && !code.includes(method.approve), `${file} 에 수단 '${method.app}' 를 직접 쓰지 않는다(표에서 읽는다)`);
    }
    assert.ok(read("lib/agent/identity.ts").includes('from "../rules/identity-methods.json"'), "identity.ts 가 표를 가져온다");
  });

  for (const method of table.methods) {
    await rule(`(나) 표의 줄 '${method.app}' — 그 이름이 그 줄로 읽히고, 고르면 그 수단으로 인증 요청 · 승인 카드는 그 줄의 한 줄`, async () => {
      assert.equal(identityMethodOf(method.app)?.id, method.id, "앱 이름 글자가 그 줄로 읽힌다(가장 길게 맞는 줄)");
      const other = method.id === "kakao" ? undefined : [method.app];
      const { site, run } = world(other);
      let state = await run.start();
      if (other) {
        assert.equal(state.request?.kind, "choice", "수단이 둘 — 고르기 카드");
        const option = state.request!.options!.find((item) => item.label === method.app)!;
        assert.ok(option, "보기에 그 수단이 있다");
        await run.answer(state.request!.id, { action: "choose", optionId: option.id });
        state = run.state;
      }
      assert.deepEqual(site.identityRequests, [FACTS], "인증 요청 한 번");
      assert.deepEqual(site.identityMethods, [other ? method.app : "KAKAO(카카오)"], "고른 수단이 눌려 있었다");
      assert.deepEqual(state.handoff?.approve, { app: method.app }, "승인 카드의 앱 이름은 표에서");
      assert.equal(state.handoff?.message, method.approve, "승인 카드의 한 줄은 표에서");
      await run.stop();
    });
  }

  await rule("(다) 화면에 수단이 셋 — 인증 요청 전에 고르기 카드(표 순서 · 앱 이름) · 두뇌는 본인확인 화면을 보지 않는다 · 하나면 카드 없이", async () => {
    const { site, run, seen } = world(["통신사PASS", "네이버 인증서"]);
    const state = await run.start();
    assert.equal(state.status, "needs_human");
    assert.equal(state.request?.kind, "choice");
    assert.equal(state.request?.message, IDENTITY_PICK_MESSAGE, "카드의 한 줄은 표에서");
    const order = table.methods.map((method) => method.app).filter((app) => ["카카오톡", "네이버", "PASS"].includes(app));
    assert.deepEqual(state.request?.options?.map((option) => option.label), order, "보기는 표 순서 · 앱 이름");
    assert.deepEqual(site.identityRequests, [], "고르기 전에는 인증 요청을 보내지 않는다");
    assert.ok(!pressed(site).includes("인증 요청"));
    assert.equal(seen.length, 1, "두뇌는 첫 걸음(사이트 열기)만 — 본인확인 화면은 엔진이 본다");
    await run.stop();
    const one = world();
    const single = await one.run.start();
    assert.ok(single.handoff?.approve, "수단이 하나면 고르지 않고 그대로 인증 요청까지");
    assert.equal(one.site.identityRequests.length, 1);
    await one.run.stop();
    // 화면 글 읽기 — 단추 · 링크만, 제출 단추는 아니다, 수단마다 하나
    const el = (label: string, extra: Partial<ScreenElement> = {}): ScreenElement => ({ label, kind: "link", rect: { x: 0, y: 0, w: 10, h: 10 }, ...extra });
    assert.deepEqual(identityMethodsOn([el("네이버"), el("NAVER 인증"), el("카카오 인증서 제출", { kind: "button", submit: true }), el("토스", { kind: "input", inputType: "text" })]).map((item) => item.method.id), ["naver"]);
    assert.equal(identityMethodOf("삼성 PASS")?.id, "samsung", "겹치면 가장 길게 맞는 줄");
  });

  await rule("(라) 고르기 카드에서 '보내지 마'(닫기) — 인증 요청 0번 · 끝 한 줄은 실패 종류 표의 identity_not_sent", async () => {
    const { site, run } = world(["네이버"]);
    let state = await run.start();
    assert.equal(state.request?.kind, "choice");
    await run.answer(state.request!.id, { action: "dismiss" });
    state = run.state;
    assert.equal(state.status, "stopped");
    assert.equal(lastLine(state), failLine("identity_not_sent"));
    assert.deepEqual(site.identityRequests, []); assert.ok(!pressed(site).includes("인증 요청"), "인증 요청 단추를 누르지 않았다");
  });

  await rule("(마) 카드가 떠 있을 때 손님이 일을 멈추면 같은 한 줄 · 인증 요청을 보낸 뒤 멈춤은 그 줄이 아니다", async () => {
    const before = world(["토스"]);
    await before.run.start();
    const stopped = await before.run.stop();
    assert.equal(stopped.status, "stopped"); assert.equal(lastLine(stopped), failLine("identity_not_sent"));
    assert.deepEqual(before.site.identityRequests, []);
    const after = world(["토스"]);
    let state = await after.run.start();
    await after.run.answer(state.request!.id, { action: "choose", optionId: state.request!.options![0].id });
    state = await after.run.stop();
    assert.equal(after.site.identityRequests.length, 1);
    assert.notEqual(lastLine(state), failLine("identity_not_sent"), "보낸 뒤에는 '보내기 전에 멈췄어요'라고 하지 않는다");
    // 서버가 닫는 까닭(기다림 상한 등)은 그대로
    const timed = world(["토스"]);
    await timed.run.start();
    assert.equal(lastLine(await timed.run.stop("기다리는 시간이 지나서 닫았어요")), "기다리는 시간이 지나서 닫았어요");
  });

  await rule("(바) 대화 AI 는 고르기 카드에 '보내지 마'를 닫기(dismiss)로 넘길 수 있다", async () => {
    const { run } = world(["네이버"]);
    const state = await run.start();
    const line = pendingRequestState(state.request!);
    assert.match(line, /answer_request choose/); assert.match(line, /answer_request dismiss/);
    await run.stop();
  });

  assert.ok(IDENTITY_METHODS.kakao, "설명서의 기본 수단(kakao)이 표에 있다");
  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
  else console.log(`\nall identity-method rules passed — 수단 ${table.methods.length}줄`);
})();
