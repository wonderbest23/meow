import assert from "node:assert/strict";
import { valuesChanged, valuesStamp, VALUES_CHANGED_MESSAGE } from "../lib/agent/run/approved-values";
import { IRREVERSIBLE_TABLE, pressTier } from "../lib/agent/run/guard";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, Brain, RunState, ScreenElement } from "../lib/agent/run/types";
import { FakeWeb, type FakePage } from "./agent-general-fake";
import { FULL_VAULT } from "./agent-run-fake";

/*
 * 승인한 값 그대로만 실행한다(뼈대 2 · 승인 카드) — 사례 하나가 아니라 되돌리기 어려운 상태 변경 표(guard.ts IRREVERSIBLE_TABLE)의 모든 줄 · 모든 예 단추를 돈다.
 *   1) 도장   값 · 고름 · 켜짐이 바뀌면 도장이 바뀐다. 자리만 밀리면 같다. 단추 글 · 숨은 칸은 보지 않는다. 도장에 손님 값이 글로 남지 않는다
 *   2) 엔진이 누르는 줄(press)의 모든 예 단추 — 승인한 뒤 화면 값이 그대로면 그 단추 하나를 한 번 누른다.
 *      승인한 뒤 값이 바뀌면 누르지 않고 바뀐 값을 실은 승인 카드를 다시 연다 · 다시 승인하면 그때 한 번 누른다 · 다시 거절하면 누르지 않는다
 *   3) 최종 제출 · 신청(사장님 결정 D4) — 승인하면 엔진이 누른다(화면을 넘기지 않는다). 결제 · 송금 · 탈퇴 · 서명 · 발행은 승인해도 손님이 · 정부 사이트는 모두 손님이
 * 가짜 두뇌 · 가짜 웹(실제 AI · 실제 사이트 0).
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
type Extra = { request?: { id: string; kind: string; status: string; message: string; pairs?: Array<{ name: string; value: string }> } | null; requests?: Array<{ id: string; status: string; kind: string }> };
const view = (state: RunState) => state as RunState & Extra;
const done: AgentAction = { kind: "done", summary: "끝냈어요" };

/** 메모 칸 하나 + 단추 하나인 화면. 처음 메모 값은 '처음 값' */
async function pressRun(label: string, host = "shop.example") {
  const start = `https://${host}/`, after = `https://${host}/after`;
  const pages: Record<string, FakePage> = { [start]: { text: "신청서", elements: [{ label: "메모", kind: "input", inputType: "text" }, { label, kind: "button", submit: true, to: after }] }, [after]: { text: "처리됨" } };
  const web = new FakeWeb(pages);
  web.values.set(`${start}|메모`, "처음 값");
  const brain: Brain = { wantsScreenshot: false, async next() { return web.at === start ? { kind: "click", ...web.spot(label) } : done; } };
  const run = new AgentRun({ id: "run-v", task: { goal: "신청서를 채워 줘", start }, vault: FULL_VAULT, brain, driver: web, stepDelayMs: 0, sleep: async () => {} });
  await web.goto(start);
  const state = view(await run.start());
  return { web, run, state, start, presses: () => web.agent("click").filter((item) => item.label === label).length };
}
const field = (over: Partial<ScreenElement>): ScreenElement => ({ label: "메모", kind: "input", inputType: "text", value: "처음 값", rect: { x: 0, y: 0, w: 10, h: 10 }, ...over });

async function main() {
  await rule("1) 값 도장 — 값 · 고름 · 켜짐이 바뀌면 다르고, 자리만 밀리면 같고, 손님 값이 글로 남지 않는다", async () => {
    const base = [field({}), field({ label: "동의", inputType: "checkbox", value: "", checked: false }), field({ label: "지점", kind: "select", inputType: undefined, value: "강남점" }), field({ label: "보내기", kind: "button", inputType: undefined, value: undefined })];
    const stamp = valuesStamp(base);
    assert.equal(valuesStamp(base.map((el) => ({ ...el, rect: { ...el.rect, y: el.rect.y + 40 } }))), stamp, "자리만 밀리면 같다");
    assert.equal(valuesStamp(base.map((el) => el.kind === "button" ? { ...el, label: "보내기 →" } : el)), stamp, "단추 글은 보지 않는다");
    assert.equal(valuesStamp([...base, field({ label: "숨은 칸", inputType: "hidden", value: "x" })]), stamp, "숨은 칸은 보지 않는다");
    for (const [what, changed] of [["글 값", base.map((el, i) => i === 0 ? { ...el, value: "바뀐 값" } : el)], ["켜짐", base.map((el, i) => i === 1 ? { ...el, checked: true } : el)], ["고름", base.map((el, i) => i === 2 ? { ...el, value: "홍대점" } : el)], ["칸 하나 더", [...base, field({ label: "받는 사람", value: "김" })]]] as const) {
      assert.notEqual(valuesStamp(changed), stamp, `${what}이 바뀌면 도장이 바뀐다`);
      assert.equal(valuesChanged(stamp, changed), true, what);
    }
    assert.equal(valuesChanged(stamp, base), false);
    assert.equal(valuesChanged(undefined, base), false, "도장이 없던 예전 카드는 바뀌지 않은 것으로 본다");
    assert.ok(!stamp.includes("처음") && /^[0-9a-f]{16}$/.test(stamp), "도장은 짧은 해시 — 값 글이 없다");
  });

  const pressRows = IRREVERSIBLE_TABLE.filter((row) => row.tier === "press");
  await rule("2) 엔진이 누르는 줄의 모든 예 단추 — 값이 그대로면 승인한 그 단추를 한 번 누른다", async () => {
    for (const row of pressRows) for (const label of row.examples) {
      const where = `${row.kind} · ${label}`;
      const { run, state, presses } = await pressRun(label);
      assert.equal(state.request?.kind, "approve", `승인 카드: ${where}`);
      assert.ok(state.request?.pairs?.some((pair) => pair.name === "메모" && pair.value === "처음 값"), `카드에 승인할 값: ${where}`);
      assert.equal(await run.answer(state.request!.id, { action: "approve" }), true, where);
      assert.equal(presses(), 1, `한 번 눌렀다: ${where}`);
      assert.equal(run.state.status, "done", where);
    }
  });

  await rule("2) 승인한 뒤 값이 바뀌면 누르지 않고 바뀐 값으로 다시 묻는다 · 다시 승인하면 한 번 · 거절하면 안 누름", async () => {
    for (const row of pressRows) for (const label of row.examples) {
      const where = `${row.kind} · ${label}`;
      const { web, run, state, start, presses } = await pressRun(label);
      web.values.set(`${start}|메모`, "바뀐 값");
      await run.answer(state.request!.id, { action: "approve" });
      assert.equal(presses(), 0, `값이 바뀌었으면 누르지 않는다: ${where}`);
      const again = view(run.state);
      assert.equal(again.status, "needs_human", where);
      assert.equal(again.request?.kind, "approve", `다시 승인 카드: ${where}`);
      assert.notEqual(again.request?.id, state.request!.id, `새 카드: ${where}`);
      assert.equal(again.request?.message, VALUES_CHANGED_MESSAGE, where);
      assert.ok(again.request?.pairs?.some((pair) => pair.name === "메모" && pair.value === "바뀐 값"), `새 카드에 바뀐 값: ${where}`);
      assert.equal(again.requests?.find((item) => item.id === state.request!.id)?.status, "answered", where);
      if (label.length % 2) {
        await run.answer(again.request!.id, { action: "approve" });
        assert.equal(presses(), 1, `다시 승인하면 그 값으로 한 번: ${where}`);
      } else {
        await run.answer(again.request!.id, { action: "decline" });
        assert.equal(presses(), 0, `다시 거절하면 누르지 않는다: ${where}`);
      }
    }
  });

  await rule("3) 최종 제출 · 신청은 승인하면 엔진이 누르고(D4) · 결제 · 송금 · 탈퇴 · 정부 사이트는 승인해도 손님이", async () => {
    for (const label of ["제출", "신청서 제출", "최종 확인", "신청하기", "Submit"]) {
      const { run, state, presses } = await pressRun(label);
      await run.answer(state.request!.id, { action: "approve" });
      assert.equal(presses(), 1, `최종 제출도 승인한 값 그대로면 엔진이: ${label}`);
    }
    for (const label of ["결제하기", "송금하기", "회원 탈퇴", "제출하고 결제"]) {
      const { run, state, presses } = await pressRun(label);
      await run.answer(state.request!.id, { action: "approve" });
      assert.equal(presses(), 0, `손님 몫: ${label}`);
      assert.equal(view(run.state).request?.kind, "browser", `화면을 넘긴다: ${label}`);
    }
    for (const label of ["제출", "신청하기", "보내기"]) {
      const { run, state, presses } = await pressRun(label, "minwon.go.kr");
      await run.answer(state.request!.id, { action: "approve" });
      assert.equal(presses(), 0, `정부 사이트는 손님이: ${label}`);
    }
    // 표의 판정 그대로(누르는 쪽은 pressTier 하나가 정한다)
    const button = (label: string): ScreenElement => ({ label, kind: "button", submit: true, rect: { x: 0, y: 0, w: 1, h: 1 } });
    assert.equal(pressTier(button("신청서 제출"), "submit", "https://shop.example/"), "press");
    assert.equal(pressTier(button("신청서 제출"), "submit", "https://www.hometax.go.kr/"), "hand");
    assert.equal(pressTier(button("탈퇴하기"), "submit", "https://shop.example/"), "hand");
  });

  await rule("3) 서명 · 발행 낱말이 하나라도 섞인 단추는 승인해도 손님이 · 제출 · 신청은 값 그대로일 때만 엔진이", async () => {
    const hand = ["서명하기", "전자서명 제출", "세금계산서 발행", "Sign and submit", "계약서 서명 후 제출", "E-sign"];
    for (const label of hand) {
      const { run, state, presses } = await pressRun(label);
      assert.equal(state.request?.kind, "approve", `묻는다: ${label}`);
      await run.answer(state.request!.id, { action: "approve" });
      assert.equal(presses(), 0, `승인해도 엔진은 누르지 않는다: ${label}`);
      assert.equal(view(run.state).request?.kind, "browser", `화면을 넘긴다: ${label}`);
    }
    for (const label of ["제출하기", "신청하기"]) {
      const same = await pressRun(label);
      await same.run.answer(same.state.request!.id, { action: "approve" });
      assert.equal(same.presses(), 1, `값 그대로면 엔진이 한 번: ${label}`);
      const moved = await pressRun(label);
      moved.web.values.set(`${moved.start}|메모`, "바뀐 값");
      await moved.run.answer(moved.state.request!.id, { action: "approve" });
      assert.equal(moved.presses(), 0, `값이 바뀌면 누르지 않는다: ${label}`);
      assert.equal(view(moved.run.state).request?.message, VALUES_CHANGED_MESSAGE, label);
    }
    // 로그인 · 가입의 sign 은 서명이 아니다(로그인 단추 길 그대로)
    const button = (label: string): ScreenElement => ({ label, kind: "button", rect: { x: 0, y: 0, w: 1, h: 1 } });
    for (const label of ["Sign in", "Sign up"]) assert.ok(!IRREVERSIBLE_TABLE.find((row) => row.kind === "sign")!.words.test(label), label);
    for (const label of hand) assert.equal(pressTier(button(label), "submit", "https://shop.example/"), "hand", label);
  });

  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\n승인한 값 그대로 — 모두 통과");
}
void main();
