import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { testPlanPrice } from "../lib/payments/test-price";

/* 운영 실제 결제 시험용 임시 가격 — 정해 둔 시험 계정에만, 세 값이 다 있고 끝나는 날 전일 때만 */
const now = new Date("2026-11-29T03:00:00Z"); // 한국 2026-11-29 12:00
const env = { PLAN_TEST_PRICE_EMAILS: "tester+review@example.com, other@example.com", PLAN_TEST_PRICE_KRW: "100", PLAN_TEST_PRICE_UNTIL: "2026-12-06" };

assert.equal(testPlanPrice("tester+review@example.com", env, now), 100, "시험 계정은 100원");
assert.equal(testPlanPrice(" Tester+Review@Example.com ", env, now), 100, "대소문자 · 공백 무시");
assert.equal(testPlanPrice("owner@example.com", env, now), null, "다른 계정은 그대로");
assert.equal(testPlanPrice(null, env, now), null, "로그인 안 했으면 그대로");
// 하나라도 없으면 꺼짐
assert.equal(testPlanPrice("tester+review@example.com", { ...env, PLAN_TEST_PRICE_EMAILS: "" }, now), null);
assert.equal(testPlanPrice("tester+review@example.com", { ...env, PLAN_TEST_PRICE_KRW: undefined }, now), null);
assert.equal(testPlanPrice("tester+review@example.com", { ...env, PLAN_TEST_PRICE_UNTIL: undefined }, now), null);
assert.equal(testPlanPrice("tester+review@example.com", {}, now), null, "기본은 꺼짐");
// 값은 100~1,000 정수만
for (const bad of ["10", "99", "1001", "49000", "100.5", "abc", "-100"]) assert.equal(testPlanPrice("tester+review@example.com", { ...env, PLAN_TEST_PRICE_KRW: bad }, now), null, bad);
assert.equal(testPlanPrice("tester+review@example.com", { ...env, PLAN_TEST_PRICE_KRW: "1000" }, now), 1000);
// 끝나는 날: 그날까지 · 지나면 꺼짐 · 14일 넘게 남게 적으면 켜지지 않음 · 모양이 틀리면 꺼짐
assert.equal(testPlanPrice("tester+review@example.com", { ...env, PLAN_TEST_PRICE_UNTIL: "2026-11-29" }, now), 100, "끝나는 날 당일은 켜짐");
assert.equal(testPlanPrice("tester+review@example.com", { ...env, PLAN_TEST_PRICE_UNTIL: "2026-11-28" }, now), null, "지난 날이면 꺼짐");
assert.equal(testPlanPrice("tester+review@example.com", { ...env, PLAN_TEST_PRICE_UNTIL: "2026-12-14" }, now), null, "15일 뒤로 적으면 켜지지 않음");
assert.equal(testPlanPrice("tester+review@example.com", { ...env, PLAN_TEST_PRICE_UNTIL: "12/06" }, now), null);

// 연결 — 주문 금액(서버)과 결제 화면 값이 같은 함수를 쓴다. 계획서만
const orders = readFileSync(new URL("../lib/payments/plan-orders.ts", import.meta.url), "utf8");
assert.match(orders, /amount: \(product === "plan" \? testPlanPrice\(input\.customerEmail\) : null\) \?\? productAmount\(product, input\.planType\),/, "주문 금액: 계획서 + 시험 계정만");
const access = readFileSync(new URL("../lib/plan-builder/access.ts", import.meta.url), "utf8");
assert.match(access, /const shownPrice = testPlanPrice\(user\.email\) \?\? price;/);
assert.match(access, /price: shownPrice,/, "결제 화면에 보이는 값");
const prepare = readFileSync(new URL("../app/api/payments/plan/prepare/route.ts", import.meta.url), "utf8");
assert.match(prepare, /customerEmail: identity\.email,/, "이메일은 서버 로그인 정보에서(화면이 보낸 값 아님)");
// 이메일을 저장소에 적지 않는다
assert.ok(!/@gmail\.com/.test(readFileSync(new URL("../lib/payments/test-price.ts", import.meta.url), "utf8")));

console.log("test price: only listed accounts, only plan, 100–1,000 KRW, auto-off after the end date (max 14 days)");
