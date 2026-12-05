/*
 * 규칙 시험 — 홈페이지 무료(2026-12-05) 뒤에도 지켜야 할 관문을 '동작'으로 확인한다(독립 검토 3차: 코드를 일부러 망가뜨려도 통과하던 빈틈).
 *  a) 돈 드는 사업 AI 라우트 관문(lib/project-ai-access.ts)은 무료 계정에 열리지 않는다 — 계획서 결제 · 예전 홈페이지 주문 · 미리보기 계정만
 *  b) 앱 결제 완료의 결제 시각은 스토어가 확인해 준 값만 — 손님이 보낸 시각은 쓰지 않는다
 *  c) 사진 하루 상한 — 무료 계정은 30장 · 50MB 를 넘으면 막힌다(결제 계정은 더 넉넉)
 *  d) 홈페이지 고치기 권한은 무료지만 로그인은 필요하다
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { projectPlanEntitlement, requireProjectAiAccess, type PlanEntitlementDeps } from "../lib/project-ai-access";
import { checkLandingEditAccess } from "../lib/landing/plan-entitlement";
import { memoryDailyUsageStore, reserveUploadSlot, UPLOAD_DAILY_CAPS } from "../lib/daily-usage";
import type { ProjectRecord } from "../lib/service-domain";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  // a) 사업 AI 관문
  const deps = (planIds: string[], homepage: string[] = []): PlanEntitlementDeps => ({
    paidPlanEntitlement: async () => ({ allAccess: false, planIds: new Set(planIds) }),
    paidHomepagePlanIds: async () => new Set(homepage),
  });
  assert.equal(await projectPlanEntitlement("plan-1", "user-free", "free@example.com", deps([])), "payment_required", "무료 계정은 열지 않는다");
  assert.equal(await projectPlanEntitlement("plan-1", null, null, deps(["plan-1"])), "login_required");
  assert.equal(await projectPlanEntitlement("plan-1", "user-paid", null, deps(["plan-1"])), "ok", "계획서를 결제한 사업");
  assert.equal(await projectPlanEntitlement("plan-1", "user-paid", null, deps(["plan-2"])), "payment_required", "다른 사업 결제로는 안 열린다");
  assert.equal(await projectPlanEntitlement("plan-1", "user-old", null, deps([], ["plan-1"])), "ok", "예전 홈페이지 주문");
  const project = { opportunity: { source: "plan-builder", planId: "plan-1" }, paymentStatus: "paid" } as unknown as ProjectRecord;
  const blocked = await requireProjectAiAccess(new Request("https://example.com/api"), project, { hash: "h", userId: "user-free", email: "free@example.com" }, deps([]));
  assert.equal(blocked?.status, 402, "그릇이 paid 여도 무료 계정은 402");
  assert.equal((await blocked!.json()).error.code, "PROJECT_PAYMENT_REQUIRED");
  assert.doesNotMatch(read("lib/project-ai-access.ts"), /checkLandingEditAccess/, "홈페이지(무료) 권한을 빌려 쓰지 않는다");

  // b) 결제 시각은 스토어 확인 값만
  const complete = read("app/api/payments/iap/complete/route.ts");
  assert.match(complete, /purchasedAt: transaction\.purchaseDate,/, "아이폰: 서명 확인한 거래의 시각");
  assert.match(complete, /purchasedAt: purchase\.purchaseTimeMillis \? Number\(purchase\.purchaseTimeMillis\) : null,/, "안드로이드: 구글 서버가 돌려준 시각");
  const bodyType = complete.match(/const body = \(await request\.json\(\)[^;]*as \{([^}]*)\}/)?.[1] ?? "";
  assert.ok(bodyType && !/purchase(d)?(At|Time|Date)|time/i.test(bodyType), `손님이 보낸 본문에서 결제 시각을 읽지 않는다: ${bodyType}`);
  assert.ok(!/body\.(purchasedAt|purchaseTime|purchaseDate)/.test(complete));
  assert.equal(complete.match(/purchasedAt: /g)?.length, 2);

  // c) 사진 하루 상한
  const store = memoryDailyUsageStore();
  const free = UPLOAD_DAILY_CAPS.free;
  for (let i = 0; i < free.count; i++) assert.equal((await reserveUploadSlot("user-free", false, 1024, { store })).ok, true);
  const over = await reserveUploadSlot("user-free", false, 1024, { store });
  assert.deepEqual(over, { ok: false, reason: "limit" }, "무료 계정 31번째 사진은 막힌다");
  assert.equal((await reserveUploadSlot("user-paid", true, 1024, { store })).ok, true);
  const bytesStore = memoryDailyUsageStore();
  let accepted = 0;
  while ((await reserveUploadSlot("user-big", false, 5 * 1024 * 1024, { store: bytesStore })).ok) accepted++;
  assert.equal(accepted, Math.floor(free.bytes / (5 * 1024 * 1024)), "무료 계정 하루 바이트 합");
  assert.ok(accepted < free.count);

  // d) 홈페이지 고치기 — 무료, 그러나 로그인 필요
  const planProject = async () => ({ opportunity: { source: "plan-builder", planId: "plan-1" } }) as unknown as ProjectRecord;
  assert.equal(await checkLandingEditAccess("p1", "hash", null, null, planProject), "login_required", "로그인 안 하면 고칠 수 없다");
  assert.equal(await checkLandingEditAccess("p1", "hash", "user-free", "free@example.com", planProject), "ok", "로그인한 무료 계정은 고칠 수 있다");
  assert.equal(await checkLandingEditAccess("p1", "hash", "user-free", null, async () => null), "not_found");
  assert.equal(await checkLandingEditAccess("p1", "hash", "user-free", null, async () => ({ opportunity: { source: "plan-builder" } }) as unknown as ProjectRecord), "not_found", "사업이 없는 그릇은 열지 않는다");

  console.log("free-homepage-gates: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
