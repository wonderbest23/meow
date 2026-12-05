import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { prepareFields } from "../../lib/agent/fill";
import { findRecipe } from "../../lib/agent/recipes";
import type { RunState } from "../../lib/agent/run/types";
import { createScriptedBrain } from "../../lib/agent/run/scripted-brain";
import { customerSignIn, FAKE_CUSTOMER } from "./customer-login";
import { FAKE_SITE } from "./fake-site";
import { DEMO_VAULT, startRunner } from "./server";
import { WORKSPACE_ROOT } from "./workspace";

/*
 * 통합 시험(크롬 필요 · PR 검사에는 넣지 않는다) — 사람 없이 전체 흐름을 돈다. 실제 AI · 유료 서비스 0원.
 *   node --import tsx scripts/agent-runner/e2e.ts            가짜 사이트 1 · 2번째 실행
 *   node --import tsx scripts/agent-runner/e2e.ts --hometax  + 홈택스 간편인증 창 앞까지(아무것도 입력 · 로그인 · 제출하지 않는다)
 *   node --import tsx scripts/agent-runner/e2e.ts --simple-login  가짜 사이트 간편인증 창을 '가짜 손님'이 넘겨받아 로그인(customer-login.ts — e2e-claude.ts 와 같은 함수)
 *   node --env-file=<열쇠 파일> --import tsx scripts/agent-runner/e2e.ts --brain=claude --case=fake --ledger=<장부>   진짜 Claude 두뇌(유료 · e2e-claude.ts)
 *   SHOTS=<폴더> 를 주면 그 폴더에 캡처를 남긴다(저장소 밖 폴더로)
 * 시험 속 '손님'은 진짜 손님과 같은 길(넘겨받기 통로: POST /runs/:id/input)로만 입력한다.
 */
const PORT = 60311;
const BASE = `http://127.0.0.1:${PORT}`;
const SHOTS = process.env.SHOTS;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const post = async (path: string, body: unknown = {}) => { const res = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() as Record<string, unknown> }; };
const getState = async (id: string) => (await (await fetch(`${BASE}/runs/${id}`)).json()) as RunState;
async function until(id: string, done: (state: RunState) => boolean, label: string, ms = 60_000): Promise<RunState> {
  const end = Date.now() + ms;
  for (;;) { const state = await getState(id); if (done(state)) return state; if (Date.now() > end) throw new Error(`기다리다 시간 초과: ${label} (지금 ${state.status})\n${state.steps.map((step) => `  ${step.n}. [${step.by}] ${step.text}`).join("\n")}`); await sleep(150); }
}

/** 화면 스트림 구독 — 손님 화면(카드)과 같은 것을 받는다 */
function subscribe(id: string) {
  const got = { frames: 0, states: 0, fields: [] as Array<{ x: number; y: number; w: number; h: number; secret: boolean }>, lastFrame: "" };
  const abort = new AbortController();
  void (async () => {
    const res = await fetch(`${BASE}/runs/${id}/events`, { signal: abort.signal });
    const reader = res.body!.getReader(); const decoder = new TextDecoder(); let buffer = "";
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let cut: number;
      while ((cut = buffer.indexOf("\n\n")) >= 0) {
        const block = buffer.slice(0, cut); buffer = buffer.slice(cut + 2);
        const event = /^event: (.+)$/m.exec(block)?.[1]; const data = /^data: (.+)$/m.exec(block)?.[1];
        if (!event || !data) continue;
        if (event === "frame") { got.frames++; got.lastFrame = (JSON.parse(data) as { data: string }).data; }
        else if (event === "state") got.states++;
        else if (event === "fields") got.fields = JSON.parse(data);
      }
    }
  })().catch(() => {});
  return { got, close: () => abort.abort() };
}
function saveFrame(name: string, base64: string) {
  if (!SHOTS || !base64) return;
  mkdirSync(SHOTS, { recursive: true });
  writeFileSync(`${SHOTS}/${name}.jpg`, Buffer.from(base64, "base64"));
  console.log(`  캡처: ${SHOTS}/${name}.jpg`);
}

async function main() {
  const runner = await startRunner({ port: PORT, stepDelayMs: 120 });
  const recipe = findRecipe("biz-registration")!;
  const PASSWORD = "e2e-비밀번호-Zx81!", USER = "e2e-sonnim";
  try {
    // ── 시연 1: 가짜 신청 사이트, 첫 실행
    console.log("시연 1 — 가짜 신청 사이트(첫 실행)");
    const { body: created } = await post("/runs", { demo: "fake", customer: "e2e-c1" });
    const id = created.id as string;
    let view = subscribe(id);
    let state = await until(id, (s) => s.status !== "running", "로그인에서 멈춤");
    assert.equal(state.status, "needs_human"); assert.equal(state.handoff?.reason, "login"); assert.equal(state.handoff?.offerSave, true);
    const profileRoot = `${WORKSPACE_ROOT}/e2e-c1/${id}`;
    assert.ok(existsSync(`${profileRoot}/profile`), "손님별 분리 프로필 폴더");
    await until(id, () => view.got.fields.length >= 2 && view.got.frames > 0, "화면과 입력칸 자리 도착");
    saveFrame("1-fake-login-handoff", view.got.lastFrame);
    // 손님이 넘겨받아 로그인한다(아이디 칸 → 글자 → 비밀번호 칸 → 글자 → 로그인 버튼)
    const tapField = async (field: { x: number; y: number; w: number; h: number }) => assert.equal((await post(`/runs/${id}/input`, { type: "tap", x: field.x + field.w / 2, y: field.y + field.h / 2 })).status, 200);
    await tapField(view.got.fields.find((field) => !field.secret)!); await post(`/runs/${id}/input`, { type: "text", text: USER });
    await tapField(view.got.fields.find((field) => field.secret)!); await post(`/runs/${id}/input`, { type: "text", text: PASSWORD });
    const live = runner.runs.get(id)!;
    const tapButton = async (label: RegExp) => {
      for (let i = 0; i < 12; i++) {
        const { elements } = await live.driver.read();
        const button = elements.find((el) => el.kind === "button" && label.test(el.label));
        if (button) { const size = live.driver.size; return post(`/runs/${id}/input`, { type: "tap", x: (button.rect.x + button.rect.w / 2) / size.width, y: Math.min(button.rect.y + button.rect.h / 2, size.height - 2) / size.height }); }
        await post(`/runs/${id}/input`, { type: "scroll", dy: 300 }); await sleep(250);
      }
      throw new Error("버튼을 찾지 못했어요");
    };
    await tapButton(/로그인/);
    await sleep(600);
    assert.equal(runner.fake!.logins.count, 1, "손님 입력으로 로그인됐다");
    // 손님이 앱을 끈다(연결 끊기) → '다 했어요'는 이미 눌렀다고 치고 → 서버에서 작업이 이어진다
    await post(`/runs/${id}/resume`, { saveLogin: true });
    view.close();
    const framesBefore = view.got.frames;
    state = await until(id, (s) => s.status === "needs_human" && s.handoff?.reason === "submit", "제출 앞에서 멈춤");
    assert.equal(view.got.frames, framesBefore, "끊긴 화면에는 아무것도 가지 않았다");
    // 다시 연결하면 지금 상태와 지난 걸음이 보인다
    view = subscribe(id);
    await until(id, () => view.got.states > 0 && view.got.frames > 0, "다시 연결");
    const filledSteps = state.steps.filter((step) => step.by === "agent" && /칸을 채웠어요/.test(step.text));
    assert.ok(filledSteps.length >= 5, `끊긴 동안 칸을 채웠다(${filledSteps.length}칸)`);
    assert.match(state.handoff!.message, /제출/);
    assert.equal(runner.fake!.submissions.length, 0, "에이전트는 제출하지 않았다");
    saveFrame("2-fake-form-filled-before-submit", view.got.lastFrame);
    // 손님이 [제출]을 직접 누른다
    await tapButton(/제출/);
    await until(id, () => runner.fake!.submissions.length === 1, "손님이 제출");
    await post(`/runs/${id}/resume`);
    state = await until(id, (s) => s.status === "done" || s.status === "failed", "끝");
    assert.equal(state.status, "done", state.ended ?? "");
    const submission = runner.fake!.submissions[0];
    assert.equal(state.result?.value, submission.receipt, "접수 번호를 화면에서 읽었다");
    // 제출된 값 = 손님 사업 정보 그대로
    const prepared = prepareFields(recipe, DEMO_VAULT);
    prepared.forEach((field, index) => {
      const sent = submission.values[`f${index}`] ?? "";
      if (field.state === "filled" && field.vaultKey !== "taxType") assert.equal(sent, field.value, `${field.label}`);
      else assert.equal(sent, "", `${field.label} 은(는) 에이전트가 채우지 않는다`);
    });
    assert.equal((await post(`/runs/${id}/input`, { type: "text", text: "x" })).status, 409, "끝난 작업은 입력을 받지 않는다");
    // 넘겨받기 입력은 기록에 없다. 작업이 끝나면 프로필 폴더가 지워진다
    const record = JSON.stringify(state);
    assert.ok(!record.includes(PASSWORD) && !record.includes(USER), "넘겨받기 입력이 기록에 남았다");
    await sleep(500);
    assert.ok(!existsSync(profileRoot), "작업이 끝나면 프로필 · 작업 폴더를 지운다");
    console.log(`  끝: ${state.result?.summary} · 접수 번호 ${state.result?.value} · 걸음 ${state.steps.length}개`);
    for (const step of state.steps) console.log(`    ${step.n}. [${step.by}] ${step.text}`);
    view.close();

    // ── 시연 1-2: 두 번째 실행 — 동의해 저장한 로그인 상태로 로그인 화면을 넘겨받기 없이 지난다
    console.log("시연 1-2 — 가짜 신청 사이트(두 번째 실행 · 저장한 로그인)");
    const vaultList = await (await fetch(`${BASE}/vault?customer=e2e-c1`)).json() as { items: Array<Record<string, string>> };
    assert.equal(vaultList.items.length, 1); assert.deepEqual(Object.keys(vaultList.items[0]).sort(), ["id", "kind", "label", "site"]);
    const id2 = (await post("/runs", { demo: "fake", customer: "e2e-c1" })).body.id as string;
    let state2 = await until(id2, (s) => s.status !== "running", "두 번째 실행");
    assert.equal(state2.status, "needs_human"); assert.equal(state2.handoff?.reason, "submit", "제출 앞에서만 멈춘다");
    assert.equal(state2.steps.filter((step) => step.by === "human").length, 0); assert.equal(runner.fake!.logins.count, 1, "로그인 화면을 다시 거치지 않았다");
    for (const step of state2.steps) console.log(`    ${step.n}. [${step.by}] ${step.text}`);
    await post(`/runs/${id2}/stop`);
    state2 = await until(id2, (s) => s.status === "stopped", "중지");
    // 다른 손님은 그 로그인을 쓰지 못한다
    const id3 = (await post("/runs", { demo: "fake", customer: "e2e-c2" })).body.id as string;
    assert.equal((await until(id3, (s) => s.status !== "running", "다른 손님")).handoff?.reason, "login");
    await post(`/runs/${id3}/stop`);
    // 저장한 로그인 지우기 → 다음 실행은 다시 로그인에서 멈춘다
    assert.equal((await (await fetch(`${BASE}/vault/${vaultList.items[0].id}?customer=e2e-c1`, { method: "DELETE" })).json() as { removed: boolean }).removed, true);
    const id4 = (await post("/runs", { demo: "fake", customer: "e2e-c1" })).body.id as string;
    assert.equal((await until(id4, (s) => s.status !== "running", "지운 뒤")).handoff?.reason, "login", "지우면 다시 직접 로그인");
    await post(`/runs/${id4}/stop`);
    // 다른 사이트의 화면이 이 서버를 부르지 못한다
    assert.equal((await fetch(`${BASE}/runs`, { method: "POST", headers: { origin: "https://evil.example", "content-type": "application/json" }, body: "{}" })).status, 403);

    // ── 시연 2: 홈택스 — 간편인증 창에서 멈추는 데까지만
    if (process.argv.includes("--hometax")) {
      console.log("시연 2 — 홈택스(간편인증 창 앞까지 · 입력 없음)");
      const hid = (await post("/runs", { demo: "hometax", customer: "e2e-c1" })).body.id as string;
      const hview = subscribe(hid);
      const hstate = await until(hid, (s) => s.status !== "running", "홈택스 간편인증 창", 90_000);
      for (const step of hstate.steps) console.log(`    ${step.n}. [${step.by}] ${step.text}`);
      assert.equal(hstate.status, "needs_human", hstate.ended ?? ""); assert.equal(hstate.handoff?.reason, "login");
      await sleep(1500);
      saveFrame("3-hometax-simple-auth-handoff", hview.got.lastFrame);
      hview.close();
      await post(`/runs/${hid}/stop`);
      await until(hid, (s) => s.status === "stopped", "홈택스 중지");
    }
    await sleep(800);
    const left = existsSync(`${WORKSPACE_ROOT}/e2e-c1`) ? readdirSync(`${WORKSPACE_ROOT}/e2e-c1`) : [];
    assert.deepEqual(left, [], "모든 작업의 프로필 폴더가 지워졌다");
    console.log("\n통합 시험 통과: 전체 흐름이 끝까지 돌았어요");
  } finally {
    await runner.close();
  }
}
/*
 * --simple-login: 두뇌가 간편인증 창(비밀번호 칸 없음)을 골랐을 때 '가짜 손님'이 넘겨받아 로그인하는 길(customer-login.ts) — 대본 두뇌 · AI 0원.
 * e2e-claude.ts 와 같은 함수로 간편인증 → 신청서 → 제출 앞 멈춤까지 본다.
 */
async function simpleLoginMain() {
  const runner = await startRunner({ port: PORT, stepDelayMs: 0, brain: () => createScriptedBrain({ start: `http://${FAKE_SITE}/simple`, loginScreen: /간편인증/, loginMessage: "간편인증으로 로그인해 주세요" }) });
  try {
    console.log("간편인증 넘겨받기 — 대본 두뇌(AI 0원)");
    const id = (await post("/runs", { demo: "fake", customer: "e2e-simple" })).body.id as string;
    let state = await until(id, (s) => s.status !== "running", "간편인증 창에서 멈춤");
    assert.equal(state.status, "needs_human", state.ended ?? ""); assert.equal(state.handoff?.reason, "login");
    const live = runner.runs.get(id)!;
    const way = await customerSignIn({ read: () => live.driver.read(), size: live.driver.size, input: async (event) => assert.equal((await post(`/runs/${id}/input`, event)).status, 200), sleep });
    assert.equal(way, "simple", "비밀번호 칸이 없으면 간편인증 길");
    const asked = runner.fake!.identityRequests;
    assert.equal(asked.length, 1, "간편인증 요청이 한 번 갔다");
    assert.deepEqual({ ...asked[0] }, { name: FAKE_CUSTOMER.name, birth: FAKE_CUSTOMER.birth, phonePrefix: "010", phone: FAKE_CUSTOMER.phoneTail, provider: "kakao", agreed: true }, "누가 봐도 가짜 값 · KAKAO · 전체동의");
    assert.equal(runner.fake!.logins.count, 1, "[인증 완료] 뒤 로그인됐다");
    await post(`/runs/${id}/resume`);
    state = await until(id, (s) => s.status === "needs_human" && s.handoff?.reason === "submit", "제출 앞에서 멈춤");
    assert.equal(runner.fake!.submissions.length, 0, "에이전트는 제출하지 않았다");
    assert.ok(!JSON.stringify(state).includes(FAKE_CUSTOMER.phoneTail), "넘겨받기 입력이 기록에 남지 않는다");
    for (const step of state.steps) console.log(`    ${step.n}. [${step.by}] ${step.text}`);
    await post(`/runs/${id}/stop`);
    console.log("\n간편인증 넘겨받기 통과");
  } finally { await runner.close(); }
}
// --brain=claude: 진짜 Claude 두뇌(유료) — scripts/agent-runner/e2e-claude.ts. 그 밖에는 대본 두뇌(0원)
const entry = process.argv.includes("--brain=claude") ? import("./e2e-claude").then((mod) => mod.runClaudeE2E()).then((code) => process.exit(code))
  : process.argv.includes("--simple-login") ? simpleLoginMain().then(() => process.exit(0)) : main().then(() => process.exit(0));
entry.catch((error) => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
