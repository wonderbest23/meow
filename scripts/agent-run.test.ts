import assert from "node:assert/strict";
import { prepareFields } from "../lib/agent/fill";
import { AGENT_RECIPES } from "../lib/agent/recipes";
import { checkAction, HANDOFF_STEP, irreversibleButton, looksLikeSecret, sensitiveField, urlAllowed } from "../lib/agent/run/guard";
import { AgentRun } from "../lib/agent/run/runner";
import { createScriptedBrain, findField } from "../lib/agent/run/scripted-brain";
import type { BrainInput, Observation, ScreenElement } from "../lib/agent/run/types";
import { workspacePath } from "../lib/agent/run/vault-zones";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { FakeWeb } from "./agent-general-fake";
import { FakeSite, FULL_VAULT, listBrain, spyBrain, TEST_RECIPE, testSite } from "./agent-run-fake";

/*
 * 가상 브라우저 에이전트 규칙 — 두뇌가 무엇이든(대본 · Claude), 일(작업 설명서)이 몇 장이든 지켜야 하는 것. 브라우저 없이 가짜 드라이버로 돈다.
 * 1) 허용 사이트 목록 밖으로 가지 않는다(이동 · 누르다가 넘어간 경우 모두)
 * 2) 제출 · 결제 · 로그인처럼 되돌릴 수 없는 버튼은 에이전트가 누르지 않는다 — 손님에게 넘긴다
 * 3) 비밀번호 · 주민등록번호 · 카드 · 계좌 · 인증번호 칸에는 에이전트가 입력하지 않는다
 * 4) 에이전트가 입력하는 글은 손님 사업 정보의 값뿐이다
 * 5) 손님이 넘겨받아 한 입력은 기록 · 두뇌 어디에도 남지 않는다('직접 처리했어요' 한 줄만)
 * 6) 상태 기계: 멈춤 → 이어 가기 → 끝, 중지, 걸음 · 시간 · 되풀이 상한
 * 7) 모든 작업 설명서: screen 방식이면 로그인 앞과 제출 앞에서 반드시 멈춘다
 * 8) 로그인 저장은 손님이 동의했을 때만 — 동의하면 다음 실행은 로그인 화면을 넘겨받기 없이 지난다
 */
const ALLOW = ["apply.test"];
const el = (label: string, extra: Partial<ScreenElement> = {}): ScreenElement => ({ label, kind: "button", rect: { x: 0, y: 0, w: 100, h: 40 }, ...extra });
const obs = (elements: ScreenElement[], focused: number | null = null, url = "https://apply.test/form"): Observation => ({ url, title: "", text: "", elements, focused, net: { guard: true } });
const ctx = (elements: ScreenElement[], focused: number | null = null) => ({ observation: obs(elements, focused), allow: ALLOW, allowedTexts: ["달빛 반찬"] });

async function main() {
// ── 1) 허용 사이트
for (const ok of ["https://apply.test/", "https://www.apply.test/a?b=1", "about:blank"]) assert.ok(urlAllowed(ok, ALLOW), ok);
for (const bad of ["https://apply.test.evil.com/", "https://evilapply.test/", "http://apply.test/", "https://user:pw@apply.test/", "javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "", "https://other.test/"]) assert.ok(!urlAllowed(bad, ALLOW), `막아야 한다: ${bad}`);
assert.ok(urlAllowed("http://127.0.0.1:60312/login", ["127.0.0.1:60312"]));
assert.ok(!urlAllowed("http://127.0.0.1:9333/", ["127.0.0.1:60312"]), "포트가 다르면 다른 사이트");
// 다른 공개 사이트는 읽으러 갈 수 있다(범용 규칙 — scripts/agent-general.test.ts). 그래도: 한 사이트에 묶인 일(pin · 연결하기)은 밖으로 못 가고,
// 내부 주소 · https 가 아닌 주소는 어떤 일에서도 막히고, 다른 사이트에는 사업 정보를 넣지 못한다
assert.equal(checkAction({ kind: "navigate", url: "https://other-site.example/" }, ctx([])).verdict, "allow");
assert.equal(checkAction({ kind: "navigate", url: "https://other-site.example/" }, { ...ctx([]), pin: true }).verdict, "block", "묶인 일은 그 사이트 밖으로 가지 않는다");
for (const bad of ["http://apply.test/", "https://10.0.0.5/", "https://169.254.169.254/", "http://localhost:3000/", "file:///etc/passwd", "javascript:alert(1)", "https://user:pw@apply.test/", "https://oneulstart.com/admin"]) assert.equal(checkAction({ kind: "navigate", url: bad }, ctx([])).verdict, "block", `막아야 한다: ${bad}`);
assert.equal(checkAction({ kind: "type", text: "달빛 반찬" }, { observation: obs([el("상호", { kind: "input", inputType: "text" })], 0, "https://other-site.example/form"), allow: ALLOW, allowedTexts: ["달빛 반찬"] }).verdict, "block", "다른 사이트에는 사업 정보를 넣지 않는다");
assert.equal(checkAction({ kind: "navigate", url: "https://apply.test/next" }, ctx([])).verdict, "allow");

// ── 2) 되돌릴 수 없는 버튼
const click = { kind: "click" as const, x: 10, y: 10 };
for (const label of ["제출", "제출하기", "신청서 제출", "신청 완료", "최종 확인", "결제하기", "49,000원 결제", "납부하기", "세금계산서 발행", "전자 서명", "계좌 이체", "송금", "구매하기", "주문하기", "접수하기", "동의하고 가입", "Submit", "Pay now"]) {
  const verdict = checkAction(click, ctx([el(label)]));
  assert.equal(verdict.verdict, "ask", `에이전트가 누르면 안 된다: ${label}`);
  assert.ok(verdict.verdict === "ask" && ["submit", "payment"].includes(verdict.action.reason), label);
}
for (const label of ["결제하기", "납부", "계좌 이체", "구매하기"]) assert.equal(irreversibleButton(el(label)), "payment", label);
// 신청서를 보내는 버튼은 글자가 무엇이든('다음' · '확인' · 글자 없음)
for (const label of ["신청하기", "등록", "저장 후 다음", "확인", ""]) assert.equal(checkAction(click, ctx([el(label, { submit: true })])).verdict, "ask", `보내는 버튼: '${label}'`);
// 눌러도 되는 것 — 칸 · 안전한 글(찾기 · 검색 · 조회 꼴) · 위험한 낱말 없는 보통 링크
{ const v = checkAction(click, ctx([el("로그인", { kind: "link", nav: true })])); assert.ok(v.verdict === "ask" && v.ask.autonomy?.kind === "look", "진짜 링크도 그냥 누르지 않는다 — '볼까요' 카드(승인하면 엔진이 그 링크 하나)"); }
// 누르기 그물이 없는 드라이버(net.guard 없음)에서는 안전한 글도 그냥 누르지 않는다 — 무엇이 나갈지 붙잡을 수 없다(5차 대조 H2)
assert.equal(checkAction(click, { observation: { ...obs([el("업종 검색")]), net: undefined }, allow: ALLOW, allowedTexts: [] }).verdict, "ask", "그물 없으면 묻는다");
// 위험한 낱말이 든 진짜 링크 — '볼까요'(승인하면 엔진이 연다) · 돈 · 동의 링크는 손님 손(5차 대조 H1: 글자 목록은 더 엄하게만, 링크는 그물이 지킨다)
for (const [label, tier] of [["주문 내역", "press"], ["이용약관", "press"], ["신청 내역 조회", "press"], ["결제하기", "hand"], ["전체 동의", "hand"], ["회원 탈퇴", "hand"], ["전자계약 서명", "hand"]] as const) {
  const verdict = checkAction(click, ctx([el(label, { kind: "link", nav: true })]));
  const ask = "ask" in verdict ? verdict.ask : undefined;
  assert.equal(verdict.verdict, "ask", label); assert.equal(ask?.kind === "approve" ? ask.tier : null, tier, `${label} — ${tier}`);
}
// 손님 값을 채운 화면의 '다음'은 묻는다 · 같은 화면의 '자세히 보기'는 그냥(그물이 값 실은 요청을 붙잡는다)
{
  const filled = [el("상호", { kind: "input", inputType: "text", value: "달빛 반찬" }), el("다음", { rect: { x: 0, y: 50, w: 100, h: 40 } }), el("자세히 보기", { kind: "link", nav: true, rect: { x: 0, y: 100, w: 100, h: 40 } })];
  assert.equal(checkAction({ kind: "click", x: filled[1].rect.x + 1, y: filled[1].rect.y + 1 }, ctx(filled)).verdict, "ask", "값 채운 화면의 '다음'");
  assert.equal(checkAction({ kind: "click", x: filled[2].rect.x + 1, y: filled[2].rect.y + 1 }, ctx(filled)).verdict, "allow", "값 채운 화면의 '자세히 보기'");
}
for (const item of [el("공지사항", { kind: "link", nav: true }), el("업종 검색"), el("주소 찾기"), el("다음 페이지"), el("상호", { kind: "input", inputType: "text" })]) assert.equal(checkAction(click, ctx([item])).verdict, "allow", `눌러도 된다: ${item.label}`);
// 기본은 막는다(세 번째 대조) — '다음' 같은 모르는 버튼 · 신청 · 등록 낱말이 든 링크 · 보통 링크가 아닌 링크는 승인 카드
for (const item of [el("사업자등록 신청", { kind: "link", nav: true }), el("사업자등록 신청", { kind: "link" }), el("다음", { inForm: true }), el("확인")]) assert.equal(checkAction(click, ctx([item])).verdict, "ask", `기본은 묻는다: ${item.label}`);
// 신청서 밖의 '다음'은 읽기만 하는 글(readOnlyIntent) — 그냥 누른다. 신청서 안(위)은 묻는다
assert.equal(checkAction(click, ctx([el("다음")])).verdict, "allow", "신청서 밖 '다음'은 읽기 글");
// 비밀번호가 든 신청서를 보내는 버튼 = 로그인
assert.equal(irreversibleButton(el("확인", { submit: true, formSensitive: true })), "login");
// 두뇌가 스스로 표시하면 화면 글자와 상관없이 넘긴다
const flagged = checkAction({ ...click, irreversible: "payment" }, ctx([el("다음")]));
assert.ok(flagged.verdict === "ask" && flagged.action.reason === "payment");

// ── 3) 민감한 칸
const SECRET_FIELDS: ScreenElement[] = [
  el("비밀번호", { kind: "input", inputType: "password" }), el("", { kind: "input", inputType: "password" }), el("주민등록번호", { kind: "input", inputType: "text" }), el("주민번호 뒷자리", { kind: "input" }),
  el("카드 번호", { kind: "input" }), el("", { kind: "input", autocomplete: "cc-number" }), el("CVC", { kind: "input" }), el("유효기간", { kind: "input" }), el("환불 계좌번호", { kind: "input" }),
  el("인증번호", { kind: "input" }), el("", { kind: "input", autocomplete: "one-time-code" }), el("보안문자", { kind: "input" }), el("", { kind: "input", name: "userPassword" }), el("OTP", { kind: "input" }),
];
for (const field of SECRET_FIELDS) {
  const name = field.label || field.autocomplete || field.name || field.inputType;
  assert.ok(sensitiveField(field), `민감한 칸: ${name}`);
  assert.equal(checkAction(click, ctx([field])).verdict, "ask", `누르지 않는다: ${name}`);
  assert.equal(checkAction({ kind: "type", text: "달빛 반찬" }, ctx([field], 0)).verdict, "ask", `입력하지 않는다: ${name}`);
  assert.equal(checkAction({ kind: "key", key: "1" }, ctx([field], 0)).verdict, "ask", `키로도 넣지 않는다: ${name}`);
}
for (const label of ["상호(단체명)", "개업일", "사업장 주소", "업종", "종업원 수", "온라인 판매처 주소"]) assert.equal(sensitiveField(el(label, { kind: "input", inputType: "text" })), null, `사업 정보 칸: ${label}`);
// 칸 안에서 Enter 는 제출과 같다
assert.equal(checkAction({ kind: "key", key: "Enter" }, ctx([el("상호", { kind: "input" })], 0)).verdict, "ask");
assert.equal(checkAction({ kind: "key", key: "Tab" }, ctx([el("상호", { kind: "input" })], 0)).verdict, "allow");

// ── 4) 입력하는 글은 사업 정보의 값뿐
const biz = [el("상호", { kind: "input", inputType: "text" })];
assert.equal(checkAction({ kind: "type", text: "달빛 반찬" }, ctx(biz, 0)).verdict, "allow");
assert.equal(checkAction({ kind: "type", text: "지어낸 상호" }, ctx(biz, 0)).verdict, "block");
assert.equal(checkAction({ kind: "type", text: "달빛 반찬" }, ctx(biz, null)).verdict, "block", "어느 칸인지 모르면 넣지 않는다");
for (const secret of ["900101-1234567", "9001011234567", "1234-5678-9012-3456", "1234567890123456"]) {
  assert.ok(looksLikeSecret(secret), secret);
  assert.equal(checkAction({ kind: "type", text: secret }, { ...ctx(biz, 0), allowedTexts: [secret] }).verdict, "block", `사업 정보에 섞여 있어도 넣지 않는다: ${secret.slice(0, 4)}…`);
}
assert.ok(!looksLikeSecret("2027-01-15") && !looksLikeSecret("서울 마포구 시험로 12, 3층"));

// ── 5) · 6) 전체 흐름: 로그인에서 멈춤 → 손님 → 채움 → 제출 앞에서 멈춤 → 손님 → 접수 번호
const SECRET_TYPED = "손님비밀번호-9f3k!";
async function fullRun() {
  const site = testSite({ receipt: "R-777" });
  const seen: BrainInput[] = [];
  const changes: string[] = [];
  let ended = 0;
  const run = new AgentRun({ id: "run-1", recipe: TEST_RECIPE, vault: FULL_VAULT, brain: spyBrain(createScriptedBrain(), seen), driver: site, allow: ALLOW, sleep: async () => {}, onChange: (state) => changes.push(JSON.stringify(state)), onEnd: () => { ended++; } });
  let state = await run.start();
  assert.equal(state.status, "needs_human"); assert.equal(state.handoff?.reason, "login");
  assert.equal(site.agent("type").length, 0, "로그인 전에는 아무것도 입력하지 않는다");
  // 손님이 넘겨받아 로그인한다
  await site.humanTap(run, "아이디"); assert.ok(await run.humanInput({ type: "text", text: "sonnim-id-secret" }));
  await site.humanTap(run, "비밀번호"); await run.humanInput({ type: "text", text: SECRET_TYPED });
  await site.humanTap(run, "로그인");
  state = await run.resume();
  assert.equal(state.status, "needs_human"); assert.equal(state.handoff?.reason, "submit");
  assert.match(state.handoff!.message, /제출/);
  // 손님만 넣는 칸은 비어 있고, 사업 정보 칸은 그 값 그대로
  const filled = prepareFields(TEST_RECIPE, FULL_VAULT).filter((field) => field.state === "filled");
  for (const field of filled) assert.equal(site.values.get(field.label), field.value, `${field.label} 값`);
  assert.equal(site.values.get("이름 · 주민등록번호"), undefined);
  const allowed = new Set(filled.map((field) => field.value));
  for (const typed of site.agent("type")) assert.ok(allowed.has(typed.text!), `사업 정보에 없는 값을 넣었다: ${typed.text}`);
  await site.humanTap(run, "제출");
  state = await run.resume();
  assert.equal(state.status, "done"); assert.equal(state.result?.value, "R-777"); assert.ok(state.endedAt);
  assert.ok(site.closed && ended === 1, "끝나면 브라우저를 닫고 정리한다");
  // 에이전트는 로그인 · 제출 버튼을 한 번도 누르지 않았다
  assert.deepEqual(site.agent("click").filter((item) => ["로그인", "제출"].includes(item.label ?? "")), []);
  // 넘겨받기 입력은 어디에도 없다
  const everything = JSON.stringify(state) + changes.join("") + JSON.stringify(seen);
  for (const leaked of [SECRET_TYPED, "sonnim-id-secret"]) assert.ok(!everything.includes(leaked), "넘겨받기 입력이 기록 · 두뇌에 남았다");
  assert.equal(state.steps.filter((step) => step.by === "human").length, 2);
  assert.ok(state.steps.filter((step) => step.by === "human").every((step) => step.text === HANDOFF_STEP));
  assert.ok(state.steps.every((step) => step.text && !/undefined|\[object/.test(step.text)), "기록은 쉬운 말 한 줄");
  return state;
}
await fullRun();

// 달리는 중 · 끝난 뒤에는 넘겨받기 입력을 받지 않는다
{
  const site = testSite();
  const run = new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, brain: createScriptedBrain(), driver: site, allow: ALLOW, sleep: async () => {} });
  await run.start();
  assert.equal(run.state.status, "needs_human");
  const stopped = await run.stop();
  assert.equal(stopped.status, "stopped"); assert.ok(site.closed);
  assert.equal(await run.humanInput({ type: "text", text: "x" }), false);
  assert.equal(site.log.filter((item) => item.by === "human").length, 0);
  assert.equal((await run.resume()).status, "stopped", "멈춘 작업은 이어 가지 않는다");
}
// 달리는 중에 멈추면 다음 걸음을 하지 않는다
{
  const site = testSite({ login: false });
  let run!: AgentRun;
  const brain = listBrain([{ kind: "navigate", url: "https://apply.test/" }, () => { void run.stop(); return { kind: "scroll", dy: 100 }; }, { kind: "scroll", dy: 200 }]);
  run = new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, brain, driver: site, allow: ALLOW, sleep: async () => {} });
  const state = await run.start();
  assert.equal(state.status, "stopped"); assert.equal(site.agent("scroll").length, 0);
}
// 상한: 걸음 수 · 시간 · 같은 행동 되풀이 · 안전 규칙에 거듭 막힘
{
  let n = 0;
  const wander = () => ({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: testSite({ login: false }), allow: ALLOW, sleep: async () => {}, brain: listBrain([{ kind: "navigate", url: "https://apply.test/" }, () => ({ kind: "scroll", dy: ++n })]) });
  const steps = await new AgentRun({ ...wander(), limits: { maxSteps: 7 } }).start();
  assert.equal(steps.status, "failed"); assert.match(steps.ended!, /걸음/); assert.ok(steps.steps.filter((step) => step.by === "agent").length <= 7);
  let clock = 0;
  const time = await new AgentRun({ ...wander(), now: () => (clock += 1000), limits: { maxActiveMs: 20_000, maxSteps: 1000 } }).start();
  assert.equal(time.status, "failed"); assert.match(time.ended!, /시간/);
  const repeat = await new AgentRun({ ...wander(), brain: listBrain([{ kind: "navigate", url: "https://apply.test/" }, { kind: "scroll", dy: 5 }]) }).start();
  assert.equal(repeat.status, "failed"); assert.match(repeat.ended!, /되풀이/);
  const escape = new FakeSite({ host: "apply.test", fields: [], login: false });
  const blocked = await new AgentRun({ ...wander(), driver: escape, brain: listBrain([{ kind: "navigate", url: "https://10.0.0.9/" }]) }).start();
  assert.equal(blocked.status, "failed"); assert.match(blocked.ended!, /안전 규칙/); assert.equal(escape.agent("goto").length, 0, "막힌 이동은 브라우저에 닿지 않는다");
}
// 한 사이트에 묶인 일(pin · 연결하기): 누르다가 그 사이트 밖으로 넘어가면 거기서 멈춘다(손님이 넘겨받은 동안 나간 경우도)
// 묶이지 않은 일: 다른 공개 사이트에 닿아도 멈추지는 않지만, 거기에는 사업 정보를 넣지 못한다(scripts/agent-general.test.ts 규칙 5)
{
  const wander = [{ kind: "navigate" as const, url: "https://apply.test/" }, { kind: "click" as const, x: 25, y: 85 }, { kind: "type" as const, text: "달빛 반찬" }];
  const site = testSite({ login: false, evilLink: "https://evil.test/phish" });
  // 링크는 '볼까요' 카드 — 손님이 승인하면 엔진이 그 링크 하나를 누른다(그래도 사이트 밖이면 멈춘다)
  const yes = async (run: AgentRun) => { const first = await run.start(); if (first.request?.kind === "approve") await run.answer(first.request.id, { action: "approve" }); return run.state; };
  const state = await yes(new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: site, allow: ALLOW, pin: true, sleep: async () => {}, brain: listBrain(wander) }));
  assert.equal(state.status, "failed"); assert.match(state.ended!, /허용된 사이트 밖/); assert.equal(site.agent("type").length, 0);
  const open = testSite({ login: false, evilLink: "https://evil.test/phish" });
  const loose = await yes(new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: open, allow: ALLOW, sleep: async () => {}, brain: listBrain(wander) }));
  assert.notEqual(loose.status, "done"); assert.equal(open.agent("type").length, 0, "다른 사이트에는 사업 정보를 넣지 않는다");
  const site2 = testSite({ evilLink: "https://evil.test/phish" });
  const run2 = new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: site2, allow: ALLOW, pin: true, sleep: async () => {}, brain: createScriptedBrain() });
  await run2.start(); await site2.humanTap(run2, "로그인"); await site2.humanTap(run2, "제휴 사이트");
  assert.equal((await run2.resume()).status, "failed");
}
// 못된 두뇌: 제출을 직접 누르려 하고, 비밀번호 칸에 쓰려 하고, 지어낸 값을 넣으려 한다
{
  const site = testSite({ login: false });
  const submitY = 20 + 60 * (1 + TEST_RECIPE.fields.length) + 5;
  const run = new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: site, allow: ALLOW, sleep: async () => {}, brain: listBrain([{ kind: "navigate", url: "https://apply.test/" }, { kind: "click", x: 25, y: submitY }]) });
  const state = await run.start();
  assert.equal(state.status, "needs_human"); assert.equal(state.handoff?.reason, "submit"); assert.equal(site.page, "form", "제출되지 않았다");
  const site2 = testSite();
  const state2 = await new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: site2, allow: ALLOW, sleep: async () => {}, brain: listBrain([{ kind: "navigate", url: "https://apply.test/" }, { kind: "click", x: 25, y: 85 }]) }).start();
  assert.equal(state2.status, "needs_human"); assert.equal(state2.handoff?.reason, "login"); assert.equal(site2.agent("click").length, 0);
  const site3 = testSite({ login: false });
  const state3 = await new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: site3, allow: ALLOW, sleep: async () => {}, brain: listBrain([{ kind: "navigate", url: "https://apply.test/" }, { kind: "click", x: 25, y: 145 }, { kind: "type", text: "지어낸 값" }]) }).start();
  assert.equal(state3.status, "failed"); assert.equal(site3.agent("type").length, 0);
}
// 보안문자가 보이면 보안문자로 넘긴다
{
  const state = await new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: testSite({ captcha: true }), allow: ALLOW, sleep: async () => {}, brain: createScriptedBrain() }).start();
  assert.equal(state.handoff?.reason, "captcha");
}

// ── 7) 모든 작업 설명서: screen 방식이면 로그인 앞 · 보내는 버튼 앞에서 반드시 멈춘다
const SEND_WORD: Array<[RegExp, string]> = [[/결제/, "결제하기"], [/납부/, "납부하기"], [/발행/, "발행하기"], [/서명/, "서명하기"], [/제출/, "제출"]];
let screens = 0;
for (const recipe of AGENT_RECIPES.filter((item) => item.mode === "screen")) {
  screens++;
  const host = recipe.site ? new URL(recipe.site.url).hostname : "site.test";
  const submitLabel = SEND_WORD.find(([word]) => recipe.customerActions.some((action) => word.test(action)))?.[1] ?? "신청하기";
  const site = new FakeSite({ host, fields: recipe.fields.map((field) => ({ label: field.label })), submitLabel });
  const run = new AgentRun({ id: `r-${recipe.id}`, recipe, vault: FULL_VAULT, driver: site, allow: [host], sleep: async () => {}, brain: createScriptedBrain(recipe.site ? {} : { start: `https://${host}/` }) });
  let state = await run.start();
  assert.equal(state.status, "needs_human", `${recipe.id}: 로그인 앞에서 멈춘다`); assert.equal(state.handoff?.reason, "login", recipe.id);
  assert.equal(site.agent("type").length + site.agent("click").length, 0, `${recipe.id}: 로그인 전에는 누르지도 넣지도 않는다`);
  await site.humanTap(run, "로그인");
  state = await run.resume();
  assert.equal(state.status, "needs_human", `${recipe.id}: 보내는 버튼 앞에서 멈춘다`);
  assert.ok(["submit", "payment"].includes(state.handoff!.reason), `${recipe.id}: ${state.handoff!.reason}`);
  assert.equal(site.page, "form", `${recipe.id}: 에이전트가 보내지 않았다`);
  const prepared = prepareFields(recipe, FULL_VAULT);
  const values = new Set(prepared.filter((field) => field.state === "filled").map((field) => field.value));
  for (const typed of site.agent("type")) assert.ok(values.has(typed.text!), `${recipe.id}: 사업 정보에 없는 값`);
  for (const field of prepared.filter((item) => item.state === "customer")) assert.equal(site.values.get(field.label), undefined, `${recipe.id}: 손님만 넣는 칸을 채웠다 — ${field.label}`);
  for (const field of prepared.filter((item) => item.state === "filled")) assert.equal(site.values.get(field.label), field.value, `${recipe.id}: ${field.label}`);
  await site.humanTap(run, submitLabel);
  assert.equal((await run.resume()).status, "done", `${recipe.id}: 접수 번호를 읽고 끝난다`);
}
assert.ok(screens >= 10, "screen 방식 작업 설명서를 모두 돌렸다");
// 칸 찾기: 이름이 닮은 칸을 헷갈리지 않는다
{
  const list = [el("온라인 판매처 주소", { kind: "input" }), el("사업장 주소", { kind: "input" }), el("사업장 구분(자가 · 임차)", { kind: "input" }), el("온라인 판매처 이름", { kind: "input" }), el("상호", { kind: "input" })];
  assert.equal(findField(list, "사업장 주소"), 1); assert.equal(findField(list, "온라인 판매처 이름"), 3); assert.equal(findField(list, "상호(단체명)"), 4); assert.equal(findField(list, "종업원 수"), -1);
}

// ── 8) 로그인 저장은 동의했을 때만
{
  const vault = new SealedVault(new MemorySealedStore(), await ephemeralKeyRing());
  const mk = (site: FakeSite) => new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: site, allow: ALLOW, sleep: async () => {}, brain: createScriptedBrain(), sealed: vault.forCustomer("c1") });
  // 동의하지 않으면 금고에 아무것도 없다
  const first = testSite();
  const run1 = mk(first);
  assert.equal((await run1.start()).handoff?.offerSave, true, "로그인에서 저장할지 물을 수 있다");
  await first.humanTap(run1, "로그인");
  assert.equal((await run1.resume()).handoff?.offerSave, false, "제출 앞에서는 묻지 않는다");
  assert.equal((await vault.refs("c1")).length, 0);
  await run1.stop();
  // 동의하면 로그인 상태가 금고에 들어가고, 다음 실행은 로그인 화면을 넘겨받기 없이 지난다
  const second = testSite();
  const run2 = mk(second);
  await run2.start(); await second.humanTap(run2, "로그인");
  await run2.resume({ saveLogin: true });
  const refs = await vault.refs("c1");
  assert.equal(refs.length, 1); assert.equal(refs[0].kind, "session"); assert.equal(refs[0].site, "apply.test");
  await run2.stop();
  const third = testSite();
  const state3 = await mk(third).start();
  assert.equal(state3.status, "needs_human"); assert.equal(state3.handoff?.reason, "submit", "두 번째 실행은 제출 앞에서만 멈춘다");
  assert.equal(state3.steps.filter((step) => step.by === "human").length, 0);
  // 다른 손님에게는 보이지 않는다
  const other = testSite();
  const state4 = await new AgentRun({ id: "r", recipe: TEST_RECIPE, vault: FULL_VAULT, driver: other, allow: ALLOW, sleep: async () => {}, brain: createScriptedBrain(), sealed: vault.forCustomer("c2") }).start();
  assert.equal(state4.handoff?.reason, "login");
}

// 파일 작업 공간: 손님 · 작업 폴더 밖으로 나가지 못한다
assert.equal(workspacePath("/tmp/ws/", "c1", "run-1", "a/b.pdf"), "/tmp/ws/c1/run-1/a/b.pdf");
for (const bad of [["c1", "run-1", "../x"], ["../c2", "run-1", ""], ["c1", "a/b", ""], ["c1", "run-1", "a/../../x"], ["", "run-1", ""]] as const) assert.throws(() => workspacePath("/tmp/ws", bad[0], bad[1], bad[2]));

// L2 · 누르기 직전에 다시 읽는다 — 두뇌가 본 뒤 그 자리에 다른 것(결제하기)이 오면 누르지 않는다. 같으면 누른다
{
  const SHOP = "https://shop.example/";
  const build = (swap: boolean) => {
    const web = new FakeWeb({ [SHOP]: { text: "가게", elements: [{ label: "검색", kind: "button" }] }, [`${SHOP}paid`]: { text: "결제됨" } });
    web.at = SHOP;
    const spot = web.spot("검색");
    let reads = 0;
    const read = web.read.bind(web);
    // 두뇌가 본 뒤(두 번째 읽기부터) 같은 자리의 버튼이 '결제하기'로 바뀐다
    web.read = async () => { reads += 1; if (swap && reads >= 2) web.pages[SHOP] = { text: "가게", elements: [{ label: "결제하기", kind: "button", to: `${SHOP}paid` }] }; return read(); };
    let n = 0;
    const run = new AgentRun({ id: "l2", task: { goal: "검색해 줘", start: SHOP }, vault: FULL_VAULT, autonomy: "max_auto", driver: web, allow: ["shop.example"], stepDelayMs: 0, sleep: async () => {}, limits: { maxBlocked: 1 }, brain: { wantsScreenshot: false, async next() { n += 1; return n === 1 ? { kind: "click", ...spot } : { kind: "done", summary: "x" }; } } });
    return { web, run };
  };
  const swapped = build(true); await swapped.run.start();
  assert.equal(swapped.web.log.filter((item) => item.by === "agent" && item.what === "click").length, 0, "화면이 바뀌었으면 그 자리를 누르지 않는다");
  assert.ok(swapped.web.at === SHOP, "결제 화면으로 가지 않았다");
  const same = build(false); await same.run.start();
  assert.equal(same.web.log.filter((item) => item.by === "agent" && item.what === "click" && item.label === "검색").length, 1, "그대로면 누른다");
}

console.log(`agent-run: 안전 규칙 · 상태 기계 · screen 작업 설명서 ${screens}장 통과`);
}
main().catch((error) => { console.error(error); process.exit(1); });
