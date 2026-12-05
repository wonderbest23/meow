import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanApprovalPairs } from "../lib/agent/run/approval";
import { diffLine, freshProof, PAYMENT_CHECK_FIRST, PAYMENT_ERROR_CHECK, PAYMENT_PRESET_MESSAGE, PAYMENT_TWICE_STOP, PaymentGuard, paymentPairs, parseWon, presetFromGoal, readPaymentScreen, readPaymentSwitch, tipBlock } from "../lib/agent/run/payment-guard";
import { AgentRun } from "../lib/agent/run/runner";
import type { AgentAction, Brain, HistoryItem, Observation } from "../lib/agent/run/types";
import { FakeWeb } from "./agent-general-fake";

/*
 * 결제 지킴이 규칙 — 저장소 밖 명세 03 「결제 전 승인」 · R22(참고 앱 웹 도움말 tasks/confirm-before-payment · faq), 승인 카드 모양 09 5-1 · 10 12-9 실측.
 *   1) 결제 버튼 앞 승인 카드 = 상품 · 합계 · 예약 조건(이름–값, 넷째 '상태'는 기존 부품) · 동사 '결제' — 에이전트는 결제 버튼을 누르지 않는다
 *   2) 결제 화면 금액이 승인 금액과 다르면(크든 작든, 1원이라도) 차이를 먼저 보이고 다시 묻는다
 *   3) 팁은 손님 몫 — 손님이 고른 값이 아니면 팁 칸을 건드리지 않는다
 *   4) 상품 · 시간이 바뀌면 다시 묻는다
 *   5) 무엇을 얼마에 살지 정해 맡겼으면 같은 내용은 다시 안 묻는다(그래도 결제 버튼은 손님)
 *   6) 결제 뒤 확인 번호 · 화면이 끊기면 재결제 막고 먼저 확인 · 같은 오류 두 번이면 멈춤
 *   7) 스위치 기본 꺼짐 — 꺼지면 예전 그대로
 *   8) 결제 뒤 증거는 넘기기 직전 화면에 없던 완료 글 · 확인 번호만 — 오류 글만으로 '결제 안 됨'이라 하지 않는다('모름 → 내역 먼저')
 * 진짜 결제 · 카드 입력 0 — 가짜 웹(FakeWeb)과 정해 둔 두뇌로만 돈다. 실제 AI 0원.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const SHOP = "https://shop.example/", CHECKOUT = `${SHOP}checkout`, DONE = `${SHOP}done`, ORDERS = `${SHOP}orders`;
const checkoutText = (total: string, extra = "") => `주문서\n상품: 아메리카노 2잔\n${extra}합계 ${total}`;
function shop(total = "25,000원", more: Array<{ label: string; kind?: "button" | "select" | "input" }> = []) {
  return new FakeWeb({
    [CHECKOUT]: { text: checkoutText(total), elements: [...more, { label: "결제하기", to: DONE }] },
    [DONE]: { text: "결제 완료\n주문번호: A1B2C3" },
    [ORDERS]: { text: "주문 내역이 없습니다" },
  });
}
/** 결제 화면에서 결제 버튼만 누르려는 두뇌 — 확인 번호가 보이면 끝. checkOrders 면 '결제됐는지 모름'을 들으면 주문 내역부터 연다 */
function payBrain(web: FakeWeb, seen: HistoryItem[][] = [], checkOrders = false): Brain {
  return { async next(input) {
    seen.push(JSON.parse(JSON.stringify(input.history)) as HistoryItem[]);
    if (input.observation.url === "about:blank") return { kind: "navigate", url: CHECKOUT };
    const last = input.history[input.history.length - 1];
    if (checkOrders && last?.by === "engine" && last.did === "payment" && last.state !== "confirmed") return { kind: "navigate", url: ORDERS };
    if (/주문번호/.test(input.observation.text ?? "")) return { kind: "done", summary: "주문했어요" };
    if (!/결제하기/.test(JSON.stringify(input.observation.elements ?? []))) return { kind: "navigate", url: CHECKOUT };
    return { kind: "click", ...web.spot("결제하기") } as AgentAction;
  } };
}
const runOf = (web: FakeWeb, goal: string, payment = true, brain?: Brain) => new AgentRun({ id: "pay-1", task: { goal, start: CHECKOUT }, vault: {}, brain: brain ?? payBrain(web), driver: web, allow: ["shop.example"], sleep: async () => {}, stepDelayMs: 0, ...(payment ? { payment: true } : {}) });
const agentPressedPay = (web: FakeWeb) => web.agent("click").filter((item) => item.label === "결제하기").length;
const obs = (text: string, elements: Observation["elements"] = []): Observation => ({ url: CHECKOUT, title: "", text, elements, focused: null });

async function main() {
  await rule("0) 금액 · 화면 읽기 — 합계 · 상품 · 예약 조건 · 팁 칸 · 확인 번호 · 오류 · 내역 없음", () => {
    assert.equal(parseWon("31,000원"), 31000); assert.equal(parseWon("₩ 25,000"), 25000); assert.equal(parseWon("3만 1천원"), 31000); assert.equal(parseWon("25000 원"), 25000); assert.equal(parseWon("금액 없음"), null);
    const screen = readPaymentScreen(obs("상품: 파스타 세트\n예약 일시: 2026-12-24 19:00\n상품 금액 25,000원\n수수료 3,000원\n팁 3,000원\n총 결제금액 31,000원", [{ label: "팁 선택", kind: "select", rect: { x: 0, y: 0, w: 10, h: 10 } }]));
    assert.equal(screen.total, 31000, "총 결제금액이 상품 금액보다 앞선다");
    assert.deepEqual(screen.items, ["파스타 세트"]);
    assert.equal(screen.time, "12월 24일 19:00", "숫자만인 날짜는 사람 말로(숫자 덩어리는 승인 카드가 지운다)");
    assert.deepEqual(screen.extras, ["수수료 3,000원", "팁 3,000원"]);
    assert.equal(screen.tipChoice, true);
    assert.equal(readPaymentScreen(obs("배달팁 3,000원\n합계 10,000원", [{ label: "배달팁 안내", kind: "button", rect: { x: 0, y: 0, w: 1, h: 1 } }])).tipChoice, false, "배달팁은 가게가 정한 값 — 손님 몫 팁이 아니다");
    assert.equal(readPaymentScreen(obs("결제 완료\n주문번호: a1b2c3")).confirmation, "A1B2C3");
    assert.equal(readPaymentScreen(obs("결제 실패: 카드 승인 거절")).error, "결제 실패: 카드 승인 거절");
    assert.equal(readPaymentScreen(obs("주문 내역이 없습니다")).noRecord, true);
  });

  await rule("1) 결제 버튼 앞 승인 카드 = 상품 · 합계(+예약 조건) · 동사 '결제' — 에이전트는 결제 버튼을 누르지 않고, 승인하면 화면을 넘긴다", async () => {
    // 규칙 표: approval-payment-card-storage
    const web = shop();
    const run = runOf(web, "카페에서 커피 사기");
    const state = await run.start();
    assert.equal(state.status, "needs_human");
    const card = state.request!;
    assert.equal(card.kind, "approve"); assert.equal(card.verb, "결제");
    assert.deepEqual(card.pairs, [{ name: "상품", value: "아메리카노 2잔" }, { name: "합계", value: "25,000원" }], "실측 4쌍 틀 — 상품 · 합계(예약 조건 없음) + 기존 부품의 '상태'");
    assert.match(card.message, /25,000원/);
    assert.ok(paymentPairs(readPaymentScreen(obs("상품: A\n예약 시간: 12월 24일 19:00\n합계 1,250,000원"))).length <= 3, "상태 쌍 자리를 남긴다(실측 4쌍)");
    const pairs = paymentPairs(readPaymentScreen(obs("상품: 파스타 세트\n예약 일시: 2026-12-24 19:00\n합계 1,250,000원")));
    assert.deepEqual(cleanApprovalPairs(pairs), pairs, "승인 카드 거르개를 그대로 지난다(금액 · 시간이 민감한 값으로 지워지지 않는다)");
    assert.equal(await run.answer(card.id, { action: "approve" }), true);
    const after = run.state;
    assert.equal(after.request?.kind, "browser"); assert.equal(after.request?.reason, "payment");
    assert.equal(agentPressedPay(web), 0, "결제 버튼은 손님이 누른다");
  });

  await rule("2) 결제 화면 금액이 승인 금액과 다르면 차이를 먼저 — 늘어도 · 줄어도 · 1원이라도 다시 묻는다", async () => {
    // 규칙 표: approval-payment-safety
    const guard = new PaymentGuard("커피 사기");
    const first = guard.decide(readPaymentScreen(obs(checkoutText("25,000원"))));
    assert.equal(first.kind, "ask");
    guard.agree(first.kind === "ask" ? first.snapshot : { total: 0, items: [], time: null });
    const up = guard.decide(readPaymentScreen(obs(checkoutText("31,000원", "수수료 3,000원\n팁 3,000원\n"))));
    assert.equal(up.kind, "ask"); assert.ok(up.kind === "ask" && up.message.startsWith("6,000원 늘었어요"), "차이가 맨 앞");
    assert.ok(up.kind === "ask" && up.pairs.some((pair) => pair.name === "달라진 금액" && pair.value === "25,000원 → 31,000원"));
    const down = guard.decide(readPaymentScreen(obs(checkoutText("24,000원"))));
    assert.ok(down.kind === "ask" && down.message.startsWith("1,000원 줄었어요"));
    const one = guard.decide(readPaymentScreen(obs(checkoutText("25,001원"))));
    assert.ok(one.kind === "ask" && one.why === "amount", "1원 차이도 묻는다");
    assert.equal(diffLine(25000, 31000), "6,000원 늘었어요");
    assert.equal(guard.decide(readPaymentScreen(obs(checkoutText("25,000원")))).kind, "hand", "같은 내용이면 카드를 다시 띄우지 않는다");

    // 엔진: 승인 → 결제 실패 글 → (모름) 주문 내역 '없음' 확인 → 금액이 늘어난 화면 → 차이 먼저 묻는 승인 카드
    const web = shop();
    const run = runOf(web, "카페에서 커피 사기", true, payBrain(web, [], true));
    let state = await run.start();
    await run.answer(state.request!.id, { action: "approve" });
    web.pages[CHECKOUT].text = `결제 실패: 카드 승인 거절\n${checkoutText("31,000원", "수수료 6,000원\n")}`;
    state = run.state;
    await run.answer(state.request!.id, { action: "done" });
    state = run.state;
    assert.equal(state.request?.kind, "approve");
    assert.match(state.request!.message, /^6,000원 늘었어요 — 승인하신 25,000원 → 결제 화면 31,000원/);
    assert.equal(agentPressedPay(web), 0);
  });

  await rule("3) 팁은 손님 몫 — 손님이 고르지 않은 팁 칸은 누르지도 채우지도 않고, 팁 칸이 보이면 맡긴 내용이어도 카드로 묻는다", async () => {
    const tipEl = { label: "팁 3,000원", kind: "button" as const, rect: { x: 0, y: 0, w: 100, h: 40 } };
    const here = obs(checkoutText("25,000원"), [tipEl]);
    assert.match(tipBlock({ kind: "click", x: 5, y: 5 }, here, []) ?? "", /customer's choice/);
    assert.equal(tipBlock({ kind: "click", x: 5, y: 5 }, here, [{ by: "customer", said: "chose", option: "팁 3,000원" }]), null, "손님이 고른 값이면 된다");
    assert.match(tipBlock({ kind: "type", text: "5000" }, { ...here, elements: [{ ...tipEl, label: "팁 직접 입력", kind: "input" }], focused: 0 }, []) ?? "", /customer's choice/);
    assert.equal(tipBlock({ kind: "click", x: 5, y: 5 }, { ...here, elements: [{ ...tipEl, label: "배달팁 안내" }] }, []), null, "배달팁(가게 몫)은 막지 않는다");

    const web = shop("25,000원", [{ label: "팁 3,000원" }]);
    const brain: Brain = { async next(input) { if (input.observation.url === "about:blank") return { kind: "navigate", url: CHECKOUT }; return { kind: "click", ...web.spot("팁 3,000원") }; } };
    const state = await runOf(web, "아메리카노 2잔 25,000원에 주문해 줘", true, brain).start();
    assert.equal(web.agent("click").filter((item) => item.label === "팁 3,000원").length, 0, "에이전트가 팁을 누르지 않았다");
    assert.equal(state.status, "failed"); assert.match(state.ended ?? "", /팁은 손님이 정해요/);
    const preset = new PaymentGuard("아메리카노 2잔 25,000원에 주문해 줘").decide(readPaymentScreen(here));
    assert.ok(preset.kind === "ask" && /팁은 정하지 않았어요/.test(preset.message), "팁 칸이 있으면 맡긴 내용이어도 묻는다");
  });

  await rule("4) 상품 · 시간이 바뀌면 다시 묻는다", () => {
    const guard = new PaymentGuard("예약하기");
    guard.agree({ total: 50000, items: ["파스타 세트"], time: "12월 24일 19:00" });
    const items = guard.decide(readPaymentScreen(obs("상품: 스테이크 세트\n예약 일시: 12월 24일 19:00\n합계 50,000원")));
    assert.ok(items.kind === "ask" && items.why === "items" && /파스타 세트 → 스테이크 세트/.test(items.message));
    const time = guard.decide(readPaymentScreen(obs("상품: 파스타 세트\n예약 일시: 12월 24일 20:30\n합계 50,000원")));
    assert.ok(time.kind === "ask" && time.why === "time" && /19:00 → 12월 24일 20:30/.test(time.message));
  });

  await rule("5) 무엇을 얼마에 살지 정해 맡겼으면 같은 내용은 다시 안 묻는다 — 그래도 결제 버튼은 손님이 누르고, 다르면 차이를 묻는다", async () => {
    assert.deepEqual(presetFromGoal("아메리카노 2잔 25,000원에 주문해 줘"), { amount: 25000, cap: false, goal: "아메리카노 2잔 25,000원에 주문해 줘" });
    assert.equal(presetFromGoal("3만원까지 운동화 사 줘")?.cap, true);
    assert.equal(presetFromGoal("25,000원 결제해 줘"), null, "무엇을 살지 없으면 맡긴 것이 아니다");
    assert.equal(presetFromGoal("아메리카노 주문해 줘"), null, "금액이 없으면 맡긴 것이 아니다");

    const web = shop();
    const run = runOf(web, "아메리카노 2잔 25,000원에 주문해 줘");
    let state = await run.start();
    assert.equal(state.request?.kind, "browser", "승인 카드 없이 바로 결제 화면을 넘긴다");
    assert.equal(state.request?.message, PAYMENT_PRESET_MESSAGE);
    assert.equal(state.requests!.filter((item) => item.kind === "approve").length, 0);
    assert.equal(agentPressedPay(web), 0, "결제 버튼은 손님이 누른다");
    web.at = DONE; // 손님이 화면에서 결제했다(가짜 결제)
    await run.answer(state.request!.id, { action: "done" });
    state = run.state;
    assert.equal(state.status, "done");
    assert.deepEqual([state.result?.label, state.result?.value], ["확인 번호", "A1B2C3"], "결제 뒤 확인 번호를 결과에");

    const dearer = await runOf(shop("27,000원"), "아메리카노 2잔 25,000원에 주문해 줘").start();
    assert.equal(dearer.request?.kind, "approve");
    assert.match(dearer.request!.message, /^2,000원 늘었어요 — 말씀하신 25,000원 → 결제 화면 27,000원/);
  });

  await rule("6) 결제 뒤 — 화면이 끊기면 재결제하지 않고 먼저 확인 · '내역 없음'을 보면 다시 · 확인 번호 · 같은 오류 두 번이면 멈춤", async () => {
    // 규칙 표: approval-payment-safety
    // 화면이 끊겼다(돌려받은 화면에 확인 번호도 오류도 없다) → 결제 버튼을 다시 넘기지 않는다
    const web = shop();
    const run = runOf(web, "카페에서 커피 사기");
    let state = await run.start();
    await run.answer(state.request!.id, { action: "approve" });
    web.pages[CHECKOUT].text = checkoutText("25,000원");
    await run.answer(run.state.request!.id, { action: "done" });
    state = run.state;
    assert.equal(state.status, "failed", "결제됐는지 모르는 채로 결제 버튼을 세 번 고르면 멈춘다");
    assert.match(state.ended ?? "", /결제됐는지 확인하지 못해/);
    assert.ok(state.steps.some((step) => step.text === PAYMENT_CHECK_FIRST));
    assert.equal(state.requests!.filter((item) => item.kind === "approve" || item.kind === "browser").length, 2, "승인 카드 한 장 · 화면 넘김 한 번뿐 — 두 번째 결제를 넘기지 않았다");
    assert.equal(agentPressedPay(web), 0);

    // '내역 없음'을 확인하면 다시 해 볼 수 있다(같은 내용이라 카드 없이 화면만)
    const guard = new PaymentGuard("커피 사기");
    const ask = guard.decide(readPaymentScreen(obs(checkoutText("25,000원"))));
    if (ask.kind !== "ask") throw new Error("처음은 묻는다");
    const checkoutPage = { text: checkoutText("25,000원"), url: CHECKOUT };
    guard.agree(ask.snapshot); guard.handed(ask.snapshot, checkoutPage);
    assert.equal(guard.afterHandback({ text: "", url: CHECKOUT }).kind, "unknown");
    assert.equal(guard.decide(readPaymentScreen(obs(checkoutText("25,000원")))).kind, "check_first");
    assert.equal(guard.watch({ text: "주문 내역이 없습니다", url: ORDERS }), "cleared");
    assert.equal(guard.decide(readPaymentScreen(obs(checkoutText("25,000원")))).kind, "hand");
    guard.handed(ask.snapshot, checkoutPage);
    assert.deepEqual(guard.afterHandback({ text: "결제 완료\n주문번호: Z9Y8X7", url: DONE }), { kind: "confirmed", number: "Z9Y8X7" });
    assert.equal(guard.decide(readPaymentScreen(obs(checkoutText("25,000원")))).kind, "check_first", "확인된 결제와 같은 내용은 두 번 결제하지 않는다");

    // 같은 오류 두 번 → 멈춤(첫 오류 뒤에는 주문 내역 '없음'을 본 다음에만 결제 화면을 다시 넘긴다)
    const web2 = shop();
    const run2 = runOf(web2, "카페에서 커피 사기", true, payBrain(web2, [], true));
    state = await run2.start();
    await run2.answer(state.request!.id, { action: "approve" });
    web2.pages[CHECKOUT].text = `결제 실패: 카드 승인 거절\n${checkoutText("25,000원")}`;
    await run2.answer(run2.state.request!.id, { action: "done" });
    state = run2.state;
    assert.ok(state.steps.some((step) => step.text === PAYMENT_ERROR_CHECK), "오류 글 = '모름 → 내역 먼저'");
    assert.ok(web2.reads.some((item) => item.url === ORDERS), "다시 넘기기 전에 주문 내역을 봤다");
    assert.equal(state.request?.kind, "browser", "내역 없음을 본 뒤 같은 내용 — 카드 없이 결제 화면만 다시 넘긴다");
    await run2.answer(state.request!.id, { action: "done" });
    state = run2.state;
    assert.equal(state.status, "failed"); assert.equal(state.ended, PAYMENT_TWICE_STOP);
    assert.equal(agentPressedPay(web2), 0);
  });

  await rule("7) 스위치 기본 꺼짐 — 켜는 값은 '1' 하나, 꺼지면 예전 승인 카드 그대로 · 작업 서버는 스위치로만 잇는다", async () => {
    assert.equal(readPaymentSwitch({}), false); assert.equal(readPaymentSwitch({ AGENT_PAYMENT_GUARD: "true" }), false); assert.equal(readPaymentSwitch({ AGENT_PAYMENT_GUARD: "1" }), true);
    const web = shop();
    const run = runOf(web, "아메리카노 2잔 25,000원에 주문해 줘", false);
    const state = await run.start();
    assert.equal(state.request?.kind, "approve", "꺼져 있으면 맡긴 내용이어도 예전처럼 승인 카드");
    assert.equal(state.request?.pairs, undefined, "꺼져 있으면 상품 · 합계 쌍을 만들지 않는다(예전 이름–값 = 채운 칸)");
    const core = read("scripts/agent-runner/remote/core.ts"), main = read("scripts/agent-runner/remote/main.ts"), readme = read("ops/agent-runner/README.md");
    assert.match(core, /this\.deps\.paymentGuard \? \{ payment: true \}/);
    assert.match(main, /readPaymentSwitch\(env\) \? \{ paymentGuard: true \}/);
    assert.match(readme, /AGENT_PAYMENT_GUARD=1/);
  });

  await rule("8) 결제 뒤 증거는 넘기기 직전 화면에 없던 완료 글 · 확인 번호만 — 결제 전 '결제 완료 후 취소 불가' · 미리 매긴 주문번호는 아니다 · 오류 글만으로 '안 됨'이 아니다", async () => {
    const before = { text: "주문서\n주문번호: ORD-20261205-01\n상품: 아메리카노 2잔\n합계 25,000원\n결제 완료 후 취소 불가", url: CHECKOUT };
    assert.equal(readPaymentScreen(obs("결제 완료 후 취소 불가")).completed, false, "조건 · 안내 말은 완료가 아니다");
    assert.equal(readPaymentScreen(obs("주문 완료 시 문자를 보내 드려요")).completed, false);
    assert.deepEqual(freshProof(before, before), { completed: false, confirmation: null }, "넘기기 전 그대로인 화면에는 증거가 없다");
    assert.deepEqual(freshProof(before, { text: `${before.text}\n잠시만 기다려 주세요`, url: CHECKOUT }), { completed: false, confirmation: null }, "원래 있던 줄 · 번호는 증거가 아니다");
    assert.deepEqual(freshProof(before, { text: "결제가 완료되었습니다\n주문번호: ORD-20261205-01", url: DONE }), { completed: true, confirmation: null }, "새 완료 글은 증거 — 미리 매긴 번호는 확인 번호가 아니다");
    assert.deepEqual(freshProof(before, { text: `${before.text}\n승인번호: 77881234`, url: CHECKOUT }), { completed: false, confirmation: "77881234" }, "새 번호는 증거");

    const start = () => { const guard = new PaymentGuard("커피 사기"); const ask = guard.decide(readPaymentScreen(obs(before.text))); if (ask.kind !== "ask") throw new Error("처음은 묻는다"); guard.agree(ask.snapshot); guard.handed(ask.snapshot, before); return guard; };
    const same = start();
    assert.deepEqual(same.afterHandback(before), { kind: "unknown" }, "결제 전에 있던 '결제 완료' · '주문번호'로 결제됐다고 하지 않는다");
    assert.equal(same.decide(readPaymentScreen(obs(before.text))).kind, "check_first");
    assert.equal(same.watch({ text: `${before.text}\n`, url: CHECKOUT }), null, "지켜보는 동안에도 원래 있던 글은 증거가 아니다");

    const error = start();
    const after = error.afterHandback({ text: `결제 오류가 발생했습니다\n${before.text}`, url: CHECKOUT });
    assert.equal(after.kind, "error");
    assert.equal(error.state, "unknown", "오류 글만으로 '결제 안 됨'이 아니다 — 모름");
    assert.equal(error.decide(readPaymentScreen(obs(before.text))).kind, "check_first", "오류 뒤 결제 버튼을 바로 다시 넘기지 않는다(두 번 결제 막기)");
    assert.equal(error.watch({ text: "주문 내역이 없습니다", url: ORDERS }), "cleared");
    assert.equal(error.decide(readPaymentScreen(obs(before.text))).kind, "hand", "내역 없음을 본 뒤에만 다시");

    // 엔진: 결제 화면에 미리 '주문번호 · 결제 완료 후 취소 불가'가 있고 손님이 결제하지 않고 돌려줬다 → 확인 번호로 끝내지 않는다
    const web = new FakeWeb({ [CHECKOUT]: { text: before.text, elements: [{ label: "결제하기", to: DONE }] }, [DONE]: { text: "결제 완료\n주문번호: A1B2C3" } });
    const clickPay: Brain = { async next(input) { if (input.observation.url === "about:blank") return { kind: "navigate", url: CHECKOUT }; if (input.observation.url === DONE) return { kind: "done", summary: "주문했어요" }; return { kind: "click", ...web.spot("결제하기") } as AgentAction; } };
    const run = runOf(web, "카페에서 커피 사기", true, clickPay);
    const card = (await run.start()).request!;
    await run.answer(card.id, { action: "approve" });
    await run.answer(run.state.request!.id, { action: "done" });
    const state = run.state;
    assert.notEqual(state.status, "done", "결제 증거 없이 끝내지 않는다");
    assert.notEqual(state.result?.value, "ORD-20261205-01");
    assert.ok(state.steps.some((step) => step.text === PAYMENT_CHECK_FIRST));
    assert.equal(state.requests!.filter((item) => item.kind === "browser").length, 1, "결제 화면을 두 번 넘기지 않았다");
  });

  if (failures.length) { console.log(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\n결제 지킴이 규칙 모두 통과");
}
void main();
