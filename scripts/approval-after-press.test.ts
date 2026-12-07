import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APPROVAL_TOO_LATE, approvalCancelSaid, isDeclinedLine, pressedLabel, pressedSaid, pressedStep } from "../lib/agent/run/approval";
import { IRREVERSIBLE_TABLE } from "../lib/agent/run/guard";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, Brain, RunState } from "../lib/agent/run/types";
import { mv } from "../lib/measured/index.mjs";
import { workReport } from "../lib/talk/report";
import { resultLinkCard } from "../lib/talk/result-link";
import { FakeWeb, type FakePage } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * 승인 뒤 맺음 · 승인한 뒤 누르기 전 [멈추기] — 표(guard.ts IRREVERSIBLE_TABLE)의 press 줄 모든 예 단추를 돈다(사례 하나가 아니라).
 *   1) 엔진이 승인받고 누르면 작업 기록에 '승인받고 [단추]를 눌렀어요' 한 줄(approval.ts pressedStep — 엔진 · 결과 차례 · 화면이 같은 꼴을 쓴다)
 *   2) 결과 차례의 맺음은 한 말풍선 — 무엇을 눌렀는지 + 어떻게 됐는지(AI 자료에 누른 단추 · AI 가 말을 안 해도 나가는 한 줄이 '[단추] 단추를 눌렀어요. 결과').
 *      카드는 따로 짓지 않는다(실측: 결과 글 말풍선 1개 · 끝 카드 · 영수증 카드 없음) — 링크는 원래 있던 결과 링크 카드 하나(웹 주소일 때만)
 *   3) 승인했지만 엔진이 아직 누르기 전에 손님이 멈추면(승인한 카드 아래 [멈추기]) 누르지 않고 '…않고 …닫았어요' 한 줄로 끝난다(AI 없이 전함).
 *      이미 눌렀으면 그 멈춤은 '눌렀다'를 지우지 않는다 · 화면은 '이미 눌러서 되돌릴 수 없어요'
 *   4) 화면: 승인한 되돌리기 어려운 단추 카드는 누르기 전까지 카드 아래 [멈추기]가 살아 있고(카드의 두 단추는 답한 뒤 잠김 그대로 — approval-card 4), 취소 말풍선에 일 이름과 단추 이름이 다 들어간다
 * 가짜 두뇌 · 가짜 웹(실제 AI 0).
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
type Extra = { request?: { id: string; kind: string; verb?: string } | null };
const view = (state: RunState) => state as RunState & Extra;
const done: AgentAction = { kind: "done", summary: "주문이 접수됐어요" };

async function pressRun(label: string, hook?: (run: AgentRun, web: FakeWeb) => void) {
  const start = "https://shop.example/", after = "https://shop.example/after";
  const pages: Record<string, FakePage> = { [start]: { text: "주문서", elements: [{ label: "메모", kind: "input", inputType: "text" }, { label, kind: "button", submit: true, to: after }] }, [after]: { text: "처리됨" } };
  const web = new FakeWeb(pages);
  web.values.set(`${start}|메모`, "처음 값");
  const brain: Brain = { wantsScreenshot: false, async next() { return web.at === start ? { kind: "click", ...web.spot(label) } : done; } };
  const run = new AgentRun({ id: "run-p", task: { goal: "주문해 줘", start }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {} });
  await web.goto(start);
  const state = view(await run.start());
  hook?.(run, web);
  return { web, run, state, presses: () => web.agent("click").filter((item) => item.label === label).length };
}
const pressRows = IRREVERSIBLE_TABLE.filter((row) => row.tier === "press");

async function main() {
  await rule("1) 엔진이 승인받고 누르면 기록에 '승인받고 [단추]를 눌렀어요' 한 줄 — press 줄 모든 예", async () => {
    for (const row of pressRows) for (const label of row.examples) {
      const { run, state, presses } = await pressRun(label);
      await run.answer(state.request!.id, { action: "approve" });
      assert.equal(presses(), 1, `${row.kind} · ${label}: 눌렀다`);
      const lines = run.state.steps.filter((step) => step.by === "agent").map((step) => pressedLabel(step.text)).filter(Boolean);
      assert.deepEqual(lines, [label], `${row.kind} · ${label}: 누른 줄 하나`);
    }
    assert.equal(pressedLabel(pressedStep("장바구니 담기")), "장바구니 담기");
    assert.match(read("lib/agent/run/runner.ts"), /this\.record\("agent", pressedStep\(press\.label\)\)/, "엔진은 같은 꼴(pressedStep)로 적는다");
  });

  await rule("2) 결과 차례 맺음 — 누른 단추 + 결과 한 말풍선 · 카드는 원래 결과 링크 하나(웹 주소일 때만)", async () => {
    const result = mv("doc09/after-submit/result.form");
    assert.match(String(result), /말풍선 1개/, "실측: 결과 글 말풍선 하나");
    assert.match(String(result), /끝 카드 · 영수증 카드 없음/, "실측: 끝 카드 없음");
    for (const row of pressRows) {
      const label = row.examples[0];
      const { run, state } = await pressRun(label);
      await run.answer(state.request!.id, { action: "approve" });
      const report = workReport({ ...run.state, goal: "주문해 줘", id: "run-p" })!;
      assert.ok(report.state.includes(`승인받고 누른 단추: [${label}]`), `${label}: AI 자료에 누른 단추`);
      assert.match(report.state, /Pressed rule: begin your answer with which button you pressed/, `${label}: 맺음 앞말 지침`);
      assert.ok(report.say.startsWith(pressedSaid(label)) && report.say.includes("주문이 접수됐어요"), `${label}: AI 가 말을 안 해도 '[단추] 눌렀어요. 결과' (${report.say})`);
      assert.equal(report.card, undefined, `${label}: 새 카드를 짓지 않는다(실측 끝 카드 없음)`);
      assert.ok(report.work, `${label}: 끝난 일 — 결과 링크 카드 자리(route 가 resultLinkCard 를 놓는다)`);
    }
    // 누르지 않은 일은 예전 그대로(앞말 없음)
    const plain = workReport({ status: "done", result: { summary: "찾았어요" }, ended: null, steps: [{ n: 1, at: 1, by: "agent", text: "검색했어요" }] })!;
    assert.equal(plain.say, "찾았어요");
    assert.ok(!plain.state.includes("승인받고 누른 단추"));
    // 화면이 보낸 글이 아니라 작업 서버 기록의 agent 줄만 — system · human 줄의 같은 꼴은 세지 않는다
    const forged = workReport({ status: "done", result: { summary: "끝" }, ended: null, steps: [{ n: 1, at: 1, by: "system", text: pressedStep("결제하기") }] })!;
    assert.ok(!forged.state.includes("승인받고 누른 단추"), "agent 줄만");
    // 링크 카드: 웹 주소면 그 사이트 첫 화면 하나 · 아니면 없음(원래 부품 그대로)
    assert.equal(resultLinkCard({ site: "https://shop.example/after?x=1", runId: "run-p" })?.url, "https://shop.example/");
    assert.equal(resultLinkCard({ site: "tel:0212345678", runId: "run-p" }), null);
    assert.match(read("app/api/talk/route.ts"), /if \(report\?\.work && !followUp\?\.avoid && read && "run" in read\.body\) resultLink = resultLinkCard\(/, "끝난 일의 결과 차례에 링크 카드");
  });

  await rule("3) 승인했지만 누르기 전에 멈추면 누르지 않고 '…않고 …닫았어요' 한 줄 — press 줄 모든 예 · 이미 눌렀으면 멈춤이 '눌렀다'를 지우지 않는다", async () => {
    for (const row of pressRows) for (const label of row.examples) {
      let stopped = false;
      const { run, state, presses } = await pressRun(label, (r, web) => {
        // 엔진이 누르기 직전 화면을 다시 읽는 그 사이에 손님이 [취소] — 작업 서버의 stop
        const url = web.url.bind(web);
        web.url = async () => { if (!stopped && r.state.status === "running") { stopped = true; await r.stop(); } return url(); };
      });
      const verb = state.request?.verb;
      await run.answer(state.request!.id, { action: "approve" });
      assert.ok(stopped, `${label}: 누르기 전에 멈췄다`);
      assert.equal(presses(), 0, `${row.kind} · ${label}: 누르지 않았다`);
      assert.equal(run.state.status, "stopped", label);
      assert.ok(run.state.ended && isDeclinedLine(run.state.ended), `${label}: [취소] 뒤 한 줄 꼴 (${run.state.ended})`);
      assert.ok(!run.state.steps.some((step) => pressedLabel(step.text)), `${label}: '눌렀어요' 줄이 없다`);
      const report = workReport({ ...run.state })!;
      // 영어 낱말 셋 이상인 단추 이름(Add to cart)은 실패 답 꼴(fail-kinds.ts failShape)이 손님 말로 보지 않아 결과 차례 AI 가 전한다 — 보통 [취소]와 같은 길
      if (!/[A-Za-z]+(?:\s+[A-Za-z]+){2,}/.test(label)) assert.equal(report.fixed, true, `${label}: AI 없이 그 한 줄을 전한다`);
      assert.ok(verb, label);
    }
    // 이미 누른 뒤의 멈춤 — 누른 줄은 그대로
    const late = await pressRun("Add to cart");
    await late.run.answer(late.state.request!.id, { action: "approve" });
    await late.run.stop();
    assert.equal(late.presses(), 1);
    assert.ok(late.run.state.steps.some((step) => pressedLabel(step.text) === "Add to cart"), "누른 줄은 남는다");
  });

  await rule("4) 화면 — 승인한 단추 카드는 누르기 전까지 아래 [멈추기]가 살아 있고(카드 두 단추는 잠김), 취소 말풍선에 일 이름 · 단추 이름", () => {
    const said = approvalCancelSaid("장바구니 담기", "책 두 권 담기");
    assert.ok(said.includes("책 두 권 담기") && said.includes("[장바구니 담기]"), `일 이름 · 단추 이름 (${said})`);
    assert.ok(approvalCancelSaid("제출", "사업자 서류 제출").includes("[제출]"), "표의 동사여도 단추 이름");
    assert.match(APPROVAL_TOO_LATE, /되돌릴 수 없어요/);
    const card = read("components/agent-approval-card.tsx"), runCard = read("components/agent-run-card.tsx"), talk = read("app/plan/talk/Talk.tsx");
    assert.equal((card.match(/disabled=\{Boolean\(chosen\)\}/g) ?? []).length, 2, "답한 카드의 두 단추는 그대로 잠김(approval-card 4)");
    assert.match(runCard, /<AgentApprovalCard key=\{`pressing-\$\{pressing\.id\}`\} view=\{pressing\.view\} chosen="approve" questionClassName=\{questionClassName\} \/>/, "누르기 전 카드 = 답한 카드 그대로");
    assert.match(runCard, /if \(choice === "approve" && declineCloses\(view\.verb\)\) setPressing\(/, "되돌리기 어려운 단추 카드를 승인하면 누르기 전까지 붙잡는다");
    assert.match(runCard, /const stopButton = status === "running" && <AppButton variant="secondary" className=\{styles\.action\} loading=\{busy\} onClick=\{\(\) => \{ setBusy\(true\); setPressing\(\(now\) => \(now \? \{ \.\.\.now, cancel: true \} : now\)\); link\.current\?\.stop\(\); \}\}>멈추기<\/AppButton>;/, "[멈추기] = 원래 있던 멈추기 단추 그대로 · 누르기 전이면 취소로 적고 일 멈추기");
    assert.match(runCard, /questionClassName=\{questionClassName\} \/>\n\s*\{stopButton\}\n\s*<\/section>;/, "누르기 전 카드 아래 = 그 [멈추기](새 단추 없음)");
    assert.match(runCard, /pressedLabel\(step\.text\) !== null/, "눌렀는지는 작업 기록의 누른 줄로");
    assert.match(runCard, /approvalCancelSaid\(pressing\.view\.verb, pressing\.view\.title\)/, "취소 말풍선");
    assert.match(runCard, /text: APPROVAL_TOO_LATE/, "이미 눌렀으면 한 줄");
    assert.match(talk, /text: card\.said \?\? approvalSaid\(card\.verb, card\.chosen\)/, "대화가 그 말풍선을 쓴다");
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\napproval-after-press: 누른 뒤 맺음(누른 단추 + 결과 한 말풍선) · 누르기 전 [멈추기](누르지 않고 한 줄)");
}
void main();
