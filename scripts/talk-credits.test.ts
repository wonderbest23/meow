import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { creditConfig, creditsEnabled, DEFAULT_CREDIT_SETTINGS } from "../lib/credits/config";
import { creditWindow } from "../lib/credits/period";
import { admitTurn, creditState, creditsFor, planCharge, type CreditEntry } from "../lib/credits/ledger";
import { autoUsedLine, exhaustedLine, ticketUsedLine, balanceAutoLine } from "../lib/credits/copy";
import { memoryCreditStore } from "../lib/credits/store";
import { creditMeter } from "../lib/credits/meter";
import { summarizeCreditOrders, creditProducts, creditOrderName } from "../lib/credits/orders";
import { creditHeads } from "../lib/credits/heads";
import { collectTurnCost } from "../lib/credits/turn-cost";
import { admitTalkTurn, type TalkAdmissionDeps } from "../lib/talk/service";

/*
 * 대화 크레딧 — 참고 앱 크레딧 구조(앱 코드 사실: vocabulary.json sources.heads.credits · plans · consumables · storekit,
 * 문구 클래스 t73 · lq2 · ju7 — 저장소 밖 명세 05 §2 · B · R-USE)를 우리 계량기로. 실제 AI 0 · 실제 결제 0.
 *   R1 크레딧은 음수가 되지 않는다(남음 · 잔액 · 쿠폰 모두 0 아래로 내려가지 않는다 — 넘친 몫은 absorbed 로 기록만)
 *   R2 같은 차례는 두 번 깎지 않는다(차례 열쇠 하나 = 장부 한 줄, 동시에 두 번 와도 한 줄)
 *   R3 자동 사용은 기본 꺼짐(쿠폰 · 충전 잔액 모두) — 설정이 없으면 다 쓴 뒤 멈춘다
 *   R4 다 쓰면 AI 를 부르지 않는다(문 앞에서 429, 문구는 기간 낱말 + 다시 차는 때)
 *   R5 쓰는 순서: 기본 한도 → (켜 두면) 쿠폰 → (켜 두면) 충전 잔액. 자동으로 쓰면 알림 한 줄
 *   R6 기간 창: 하루는 한국 시각 새벽 4시에 다시 찬다(참고 앱 실측) · 주 · 달도 같은 시각
 *   R7 스위치 TALK_CREDITS_ENABLED 기본 꺼짐 · 운영자만 · 숫자를 안 정하면(설정 대기) 계량기는 돌지 않는다
 *   R8 가격 · 한도 숫자는 코드에 없다(설정값) — 결제 상품은 값이 있을 때만 팔린다
 *   R9 결제 주문에서 요금제 · 충전 · 쿠폰을 읽는다(환불된 주문은 빠진다) — 계획서 주문은 건드리지 않는다
 *   R10 진행 중인 일의 결과 차례(report)는 다 써도 막지 않는다(R-USE-3)
 *   R11 끊긴 차례는 깎지 않는다(R-USE-5)
 *   R12 손님 화면에 원가(원 · 토큰)를 보이지 않는다(R-USE-1)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
const ENV = { TALK_CREDITS_ENABLED: "1", TALK_CREDIT_KRW: "1", TALK_CREDITS_FREE: "100", TALK_CREDITS_PLUS: "300", TALK_CREDITS_MAX: "900" };
const config = creditConfig(ENV)!;
const NOW = new Date("2026-12-05T03:00:00Z"); // 한국 12:00
const window = creditWindow(NOW, "day", 4);

await rule("R7 스위치 기본 꺼짐 · 숫자 없으면 설정 대기", () => {
  assert.equal(creditsEnabled({}), false);
  assert.equal(creditsEnabled({ TALK_CREDITS_ENABLED: "0" }), false);
  assert.equal(creditConfig({ TALK_CREDITS_ENABLED: "1" }), null, "1크레딧 원가 · 한도가 비어 있으면 계량기를 돌리지 않는다");
  assert.equal(creditConfig({ TALK_CREDITS_ENABLED: "1", TALK_CREDIT_KRW: "1" }), null, "무료 한도가 비어 있으면 설정 대기");
  assert.ok(config);
  assert.equal(config.period, "day"); assert.equal(config.resetHour, 4); assert.equal(config.ticketFractionPct, 100);
});

await rule("R6 하루 창은 한국 새벽 4시 · 주 · 달도 같은 시각", () => {
  assert.equal(window.start.toISOString(), "2026-12-04T19:00:00.000Z");
  assert.equal(window.resetAt.toISOString(), "2026-12-05T19:00:00.000Z");
  const early = creditWindow(new Date("2026-12-04T18:30:00Z"), "day", 4); // 한국 03:30 → 전날 창
  assert.equal(early.start.toISOString(), "2026-12-03T19:00:00.000Z");
  const week = creditWindow(NOW, "week", 4);
  assert.equal(week.start.toISOString(), "2026-11-29T19:00:00.000Z"); // 11-30(월) 04:00 KST
  const month = creditWindow(NOW, "month", 4);
  assert.equal(month.start.toISOString(), "2026-11-30T19:00:00.000Z"); assert.equal(month.resetAt.toISOString(), "2026-12-31T19:00:00.000Z");
});

const base = (entries: CreditEntry[], over: Partial<Parameters<typeof creditState>[0]> = {}) => creditState({ entries, paid: { balance: 0, tickets: {} }, now: NOW, config, plan: "free", ...over });

await rule("R1 남음 · 잔액 · 쿠폰은 0 아래로 내려가지 않는다", () => {
  const spent: CreditEntry = { seq: 1, key: "turn:a", kind: "turn", windowStart: window.start.toISOString(), allowance: 150, balance: 40, absorbed: 0, tickets: 3, ticketKind: "reset", ticketCredits: 0 };
  const state = base([spent], { paid: { balance: 10, tickets: {} } });
  assert.equal(state.remaining, 0); assert.equal(state.balance, 0); assert.equal(state.tickets, 0);
  const charge = planCharge(state, DEFAULT_CREDIT_SETTINGS, 25);
  assert.equal(charge.entry.allowance, 0); assert.equal(charge.entry.balance, 0); assert.equal(charge.entry.absorbed, 25);
  for (const value of [charge.entry.allowance, charge.entry.balance, charge.entry.absorbed, charge.entry.tickets]) assert.ok(value >= 0);
  assert.equal(creditsFor(-5, 1), 0); assert.equal(creditsFor(12.1, 1), 13); assert.equal(creditsFor(Number.NaN, 1), 0);
});

await rule("R3 자동 사용 기본 꺼짐 — 쿠폰 · 잔액이 있어도 다 쓰면 멈춘다", () => {
  assert.equal(DEFAULT_CREDIT_SETTINGS.ticketAutoUse, false); assert.equal(DEFAULT_CREDIT_SETTINGS.creditAutoUse, false);
  const used: CreditEntry = { seq: 1, key: "turn:a", kind: "turn", windowStart: window.start.toISOString(), allowance: 100, balance: 0, absorbed: 0, tickets: 0, ticketCredits: 0 };
  const state = base([used], { paid: { balance: 500, tickets: { reset: 2 } } });
  assert.equal(admitTurn(state, DEFAULT_CREDIT_SETTINGS).ok, false);
  const charge = planCharge(state, DEFAULT_CREDIT_SETTINGS, 10);
  assert.equal(charge.entry.tickets, 0); assert.equal(charge.entry.balance, 0); assert.equal(charge.notices.length, 0);
  assert.match(read("supabase/migrations/20261204152203_talk_credits.sql"), /ticket_auto_use boolean not null default false/);
  assert.match(read("supabase/migrations/20261204152203_talk_credits.sql"), /credit_auto_use boolean not null default false/);
});

await rule("R5 쓰는 순서: 기본 → 쿠폰(켜 둠) → 잔액(켜 둠), 자동으로 쓰면 알림 한 줄", () => {
  const used: CreditEntry = { seq: 1, key: "turn:a", kind: "turn", windowStart: window.start.toISOString(), allowance: 95, balance: 0, absorbed: 0, tickets: 0, ticketCredits: 0 };
  const settings = { ...DEFAULT_CREDIT_SETTINGS, ticketAutoUse: true, creditAutoUse: true };
  const state = base([used], { paid: { balance: 500, tickets: { reset: 1 } } });
  const charge = planCharge(state, settings, 20);
  assert.equal(charge.entry.allowance, 20); assert.equal(charge.entry.tickets, 1); assert.equal(charge.entry.ticketCredits, 100); assert.equal(charge.entry.balance, 0);
  assert.deepEqual(charge.notices.map((n) => n.code), ["credit_ticket_auto_used"]);
  const creditFirst = planCharge(state, { ...settings, autoUseOrder: "credit_first" }, 20);
  assert.equal(creditFirst.entry.tickets, 0); assert.equal(creditFirst.entry.balance, 15); assert.equal(creditFirst.entry.allowance, 5);
  assert.deepEqual(creditFirst.notices.map((n) => n.code), ["credit_balance_auto_used"]);
  const noTicket = planCharge(base([used], { paid: { balance: 500, tickets: {} } }), settings, 20);
  assert.equal(noTicket.entry.balance, 15);
});

await rule("R4/R6 문구: 앱 코드 문장 구조 그대로 · 기간 낱말 · 지난 시각 안 말함", () => {
  assert.equal(exhaustedLine("day", window.resetAt, NOW), "오늘 크레딧을 다 썼어요. 내일 오전 4시에 다시 채워져요.");
  assert.equal(exhaustedLine("week", new Date("2026-12-07T19:00:00Z"), NOW), "이번 주 크레딧을 다 썼어요. 12월 8일 오전 4시에 다시 채워져요.");
  assert.equal(exhaustedLine("day", new Date(NOW.getTime() - 1000), NOW), "오늘 크레딧을 다 썼어요. 내일 다시 채워져요.");
  assert.equal(autoUsedLine("day", "초기화 쿠폰"), "일일 한도에 도달해 초기화 쿠폰 1장을 자동으로 사용했어요");
  assert.equal(autoUsedLine("month", "초기화 쿠폰"), "이번 달 한도에 도달해 초기화 쿠폰 1장을 자동으로 사용했어요");
  assert.equal(ticketUsedLine("초기화 쿠폰"), "초기화 쿠폰 1장을 사용했어요");
  assert.equal(balanceAutoLine(), "일일 한도에 도달해 크레딧을 자동으로 사용하고 있어요.");
});

await rule("R2 같은 차례는 두 번 깎지 않는다 · 동시에 와도 한 줄", async () => {
  const store = memoryCreditStore();
  const meter = creditMeter({ store, config, orders: async () => ({ balance: 0, tickets: {}, plan: "free" }), now: () => NOW });
  const [a, b] = await Promise.all([meter.charge("u1", "turn:m1", 30), meter.charge("u1", "turn:m1", 30)]);
  assert.deepEqual([a.status, b.status].sort(), ["charged", "duplicate"]);
  const again = await meter.charge("u1", "turn:m1", 30);
  assert.equal(again.status, "duplicate");
  const state = await meter.state("u1");
  assert.equal(state?.state.used, 30); assert.equal(state?.state.remaining, 70);
  // 다른 차례 둘이 동시에 와도 번호(seq)가 겹치지 않고 둘 다 남는다
  await Promise.all([meter.charge("u1", "turn:m2", 10), meter.charge("u1", "turn:m3", 10)]);
  assert.equal((await meter.state("u1"))?.state.used, 50);
});

await rule("R4 다 쓰면 AI 를 부르지 않는다 — 문 앞에서 429 · 말 횟수도 세지 않는다", async () => {
  let counted = 0;
  const deps: TalkAdmissionDeps = { env: { TALK_ENABLED: "1" }, isOperator: () => true, modelReady: () => true, planCapReached: async () => false, countDailyTurn: async () => { counted += 1; return true; },
    creditGate: async () => ({ ok: false, line: "오늘 크레딧을 다 썼어요. 내일 오전 4시에 다시 채워져요." }) };
  const refused = await admitTalkTurn({ userId: "u1", email: "op@x", ownerHash: "h" }, { message: "안녕" }, deps);
  assert.equal(refused.ok, false);
  if (!refused.ok) { assert.equal(refused.status, 429); assert.equal(refused.code, "TALK_CREDITS_EXHAUSTED"); assert.match(refused.message, /크레딧을 다 썼어요/); }
  assert.equal(counted, 0);
  const meter = creditMeter({ store: memoryCreditStore(), config, orders: async () => ({ balance: 0, tickets: {}, plan: "free" }), now: () => NOW });
  await meter.charge("u2", "turn:x", 100);
  const gate = await meter.gate("u2");
  assert.equal(gate?.ok, false);
});

await rule("R10 결과 차례(report)는 다 써도 막지 않는다", async () => {
  const deps: TalkAdmissionDeps = { env: { TALK_ENABLED: "1" }, isOperator: () => true, modelReady: () => true, planCapReached: async () => false, countDailyTurn: async () => true,
    creditGate: async () => ({ ok: false, line: "다 씀" }) };
  const report = await admitTalkTurn({ userId: "u1", email: "op@x", ownerHash: "h" }, { message: "결과", report: { runId: "run_1" } }, deps);
  assert.equal(report.ok, true);
});

await rule("R11 끊긴 차례는 깎지 않는다 · route 가 turnWasCut 뒤에만 charge", () => {
  const route = read("app/api/talk/route.ts");
  assert.match(route, /chargeTalkTurn\(/);
  assert.match(route, /cutTurn \? 0 :/);
});

await rule("R9 결제 주문에서 요금제 · 충전 · 쿠폰을 읽는다 — 환불 · 다른 상품은 빠진다", () => {
  const day = 86_400_000;
  const rows = [
    { status: "done", confirmed_at: new Date(NOW.getTime() - 3 * day).toISOString(), opportunity: { product: "talk-credits", credit: { kind: "plan", plan: "plus", days: 30 } } },
    { status: "done", confirmed_at: new Date(NOW.getTime() - 40 * day).toISOString(), opportunity: { product: "talk-credits", credit: { kind: "plan", plan: "max", days: 30 } } },
    { status: "done", confirmed_at: NOW.toISOString(), opportunity: { product: "talk-credits", credit: { kind: "topup", credits: 3000 } } },
    { status: "refunded", confirmed_at: NOW.toISOString(), opportunity: { product: "talk-credits", credit: { kind: "topup", credits: 9999 } } },
    { status: "done", confirmed_at: NOW.toISOString(), opportunity: { product: "talk-credits", credit: { kind: "ticket", tickets: 2 } } },
    { status: "done", confirmed_at: NOW.toISOString(), opportunity: { product: "plan", planId: "p1" } },
  ];
  const paid = summarizeCreditOrders(rows, NOW);
  assert.equal(paid.plan, "plus"); assert.equal(paid.balance, 3000); assert.deepEqual(paid.tickets, { reset: 2 });
  assert.ok(!creditOrderName({ kind: "topup", credits: 1 }).includes("사업계획서"), "주문 이름이 계획서 권한(PLAN_PRODUCT_NAME)과 겹치면 안 된다");
});

await rule("R8 가격 · 한도 숫자는 코드에 없다 — 값이 있을 때만 판다", () => {
  assert.deepEqual(creditProducts(config).filter((item) => item.price !== null), [], "가격을 안 정하면 팔 것이 없다");
  const priced = creditConfig({ ...ENV, TALK_PRICE_PLUS: "9900", TALK_TOPUP_PACKS: "5000:3000", TALK_TICKET_PRICE: "1000" })!;
  const products = creditProducts(priced).filter((item) => item.price !== null);
  assert.deepEqual(products.map((item) => item.id).sort(), ["plan-plus", "ticket-1", "topup-5000"]);
  const source = ["lib/credits/config.ts", "lib/credits/orders.ts", "lib/credits/ledger.ts"].map(read).join("\n");
  assert.doesNotMatch(source, /9[,_]?900|29[,_]?000|4[,_]?900/, "가격 숫자를 코드에 박지 않는다");
});

await rule("heads: 참고 앱 서버 응답 구조(credits · plans · consumables · storekit) 그대로 · 원가 없음(R12)", async () => {
  const meter = creditMeter({ store: memoryCreditStore(), config, orders: async () => ({ balance: 0, tickets: {}, plan: "free" }), now: () => NOW });
  await meter.charge("u3", "turn:y", 40);
  const loaded = await meter.state("u3");
  const heads = creditHeads(loaded!.state, loaded!.settings, config, NOW);
  for (const key of ["allowance", "remaining", "reset_label", "reset_at_epoch_ms", "period", "allowance_free", "allowance_plus", "balance", "tickets", "tickets_by_kind", "ticket_credits", "ticket_auto_use", "credit_auto_use", "auto_use_order", "ticket_order", "credit_spending", "exhausted"]) assert.ok(key in heads.credits, key);
  for (const key of ["items", "by_id", "max_rank"]) assert.ok(key in heads.plans, key);
  for (const key of ["items", "by_id", "rewards"]) assert.ok(key in heads.consumables, key);
  assert.ok("catalog" in heads.storekit);
  assert.equal(heads.credits.remaining, 60); assert.equal(heads.credits.period, "day");
  assert.doesNotMatch(JSON.stringify(heads.credits), /cost|krw|토큰|원가/i);
});

await rule("turn-cost: 차례 안 AI 호출 비용만 모은다(요금표 · 캐시 몫)", async () => {
  const { recordLlmUsage } = await import("../lib/llm/usage");
  const total = await collectTurnCost(async () => {
    await recordLlmUsage("talk", "anthropic", true, { inputTokens: 4000, outputTokens: 300, cacheReadTokens: 3000, cacheWriteTokens: 0 }, { model: "claude-sonnet-5-5", elapsedMs: 10 });
  }, { KRW: 1400 });
  // (1000×2 + 3000×0.2 + 300×10)/1e6 달러 × 1400 = 7.84원
  assert.ok(Math.abs(total.krw - 7.84) < 0.01, String(total.krw));
  assert.equal(total.calls, 1);
});

await rule("연결: 마이그레이션 · 준비 상태(꺼져 있으면 선택) · 탈퇴 삭제 · AI 동의 표 · 화면", () => {
  assert.match(read("lib/schema-readiness.ts"), /talk_credits\.sql.*TALK_CREDITS_ENABLED/);
  assert.match(read("lib/account-delete.ts"), /removeTalkCreditRows/);
  assert.match(read("lib/consent/ai-routes.ts"), /\/api\/talk\/credits"/);
  assert.match(read("app/plan/my/My.tsx"), /<CreditUsage credits=\{credits\} \/>/); assert.match(read("app/plan/my/CreditUsage.tsx"), /data-my-usage-row/);
  assert.match(read("app/plan/talk/Talk.tsx"), /"notice"/);
});

}

main().then(() => {
  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\nall talk-credits rules passed");
});
