import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 오픈 전 결제 안전(fix/pay-guards).
 *  - 지운 문서·남의 문서 번호로는 결제를 시작하지 않는다(purchase-rules planNotInMyList)
 *  - 무료가 된 사업계획서(2026-12-27)는 카드 · 앱 어느 길로도 새로 결제되지 않고, 이미 낸 영수증만 예전 값 · 예전 약관 판으로 끝맺는다
 *  - 결제한 문서라도 서버에 저장된 내 문서가 아니면 AI 생성을 하지 않고, 저장되지 않은 첫 생성도 다음부터는 '다시 생성'으로 센다
 *  - 운영에서 애플 시험 결제(Sandbox)는 허용 목록 계정에만 권한을 준다
 * DB 는 메모리 저장소와 가짜 Supabase(fixture.invalid)만 쓴다. 바깥 네트워크·AI 호출 없음.
 */

const plan = (id: string) => ({ id, title: id, planType: "간단 · 사업계획서", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z", sections: {}, answers: {} });
const business = { name: "", description: "", role: "", industry: "", region: "", stage: "" };

async function purchaseRules() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  const { savePlanState, deletePlanById } = await import("../lib/plan-builder/plan-server-store");
  const { planNotInMyList } = await import("../lib/payments/purchase-rules");
  const me = { userId: "user-guards", hash: "owner-guards" };
  await savePlanState(me.hash, { business, plans: [plan("plan-live"), plan("plan-gone")], activePlanId: "plan-live" });
  await savePlanState("owner-other", { business, plans: [plan("plan-other")], activePlanId: "plan-other" });
  await deletePlanById(me.hash, "plan-gone");

  for (const planId of ["plan-gone", "plan-other", "plan-never"]) {
    const blocked = await planNotInMyList(planId, me.hash);
    assert.equal(blocked?.status, 404, `${planId} is refused before any purchase`);
    assert.equal((await blocked!.json()).error, "not_found");
  }
  // 다시 생성 10회 · AI 수정 토큰은 판매를 마쳤다(2026-11-30) — 결제 준비가 계획서 결제로 바꾸지 않고 거절한다
  assert.doesNotMatch(readFileSync(new URL("../lib/payments/purchase-rules.ts", import.meta.url), "utf8"), /"regen"/);
  assert.equal(await planNotInMyList("plan-live", me.hash), null);
  assert.equal((await planNotInMyList("plan-gone", me.hash))?.status, 404);

  // 카드 결제 준비 — 계획서(상품 이름이 없는 옛 화면 포함)는 로그인 · 문서 확인보다 앞에서 닫힌다
  const prepare = readFileSync(new URL("../app/api/payments/plan/prepare/route.ts", import.meta.url), "utf8");
  const { POST: prepareOrder } = await import("../app/api/payments/plan/prepare/route");
  const terms = { service: true, privacy: true, aiLimitations: true, refund: true, digitalSupply: true, personalizedDigitalNoRefund: true };
  for (const product of ["plan", undefined, "bundle", "homepage", "regen", "tokens"]) {
    const closed = await prepareOrder(new Request("https://oneulstart.com/api/payments/plan/prepare", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ planId: "plan-live", planType: "간단 · 사업계획서", product, terms }) }));
    assert.equal(closed.status, 410, `${product ?? "상품 이름 없음"}: 판매를 마친 상품은 결제가 열리지 않는다`);
    assert.equal((await closed.json()).error, "product_closed");
  }
  assert.ok(prepare.indexOf("planNotInMyList(planId, identity.hash)") > 0 && prepare.indexOf("planNotInMyList(planId, identity.hash)") < prepare.indexOf("createPlanOrder({"), "도메인 결제는 내 문서인지 먼저 본 뒤 주문을 만든다");
  // 판매를 마친 상품을 예전 링크로 보내도 49,000원 계획서 결제로 바뀌지 않고 거절된다(2026-11-30)
  assert.match(prepare, /body\.product === "regen" \|\| body\.product === "tokens"\) return NextResponse\.json\(\{ error: "product_closed"/);
  const iapProducts = await import("../lib/payments/iap-products");
  for (const gone of ["IAP_PRODUCT_IDS", "iapProduct", "iapProductFromStoreId"]) assert.equal(gone in iapProducts, false, `${gone}: 앱에서 새로 파는 상품 표가 없다(계획서 무료 2026-12-27)`);
  // 판매를 마친 묶음 · 홈페이지: 새 결제는 시작하지 않지만, 이미 결제된 영수증의 완료는 예전 값으로 기록한다(독립 검토 2026-12-05)
  const { iapCompletionProduct, iapCompletionStoreId } = await import("../lib/payments/iap-products");
  const { iapOrderAmount } = await import("../lib/payments/iap-orders");
  const { LEGACY_BUNDLE_IAP_AMOUNT, LEGACY_HOMEPAGE_IAP_AMOUNT, PACKAGE_AMOUNT } = await import("../lib/payments/domain");
  assert.equal(iapCompletionProduct("plan"), "plan", "무료가 되기 전에 낸 계획서 영수증은 끝맺는다"); assert.equal(iapCompletionStoreId("plan"), "oneulstart.plan");
  assert.equal(iapCompletionProduct("bundle"), "bundle"); assert.equal(iapCompletionProduct("homepage"), "homepage"); assert.equal(iapCompletionProduct("regen"), null);
  assert.equal(iapCompletionStoreId("bundle"), "oneulstart.bundle"); assert.equal(iapCompletionStoreId("homepage"), "oneulstart.homepage");
  assert.equal(iapOrderAmount("bundle"), LEGACY_BUNDLE_IAP_AMOUNT); assert.equal(iapOrderAmount("homepage"), LEGACY_HOMEPAGE_IAP_AMOUNT); assert.equal(iapOrderAmount("plan"), PACKAGE_AMOUNT);
  const { orderProductFromStoreId } = iapProducts;
  for (const [storeId, product] of [["oneulstart.plan", "plan"], ["oneulstart.bundle", "bundle"], ["oneulstart.homepage", "homepage"], ["oneulstart.regen10", "regen"]] as const) assert.equal(orderProductFromStoreId(storeId), product, `${storeId}: 스토어 환불 알림이 예전 주문을 찾는다`);
  // 예전 영수증의 약관 판 — 새 판(2026-12-05)이 아니라 결제 당시 판, 모르면 예전 판 표시
  const { iapTermsVersion } = await import("../lib/payments/iap-orders");
  const { TERMS_VERSION, PLAN_LAST_SOLD_TERMS_VERSION, PREVIOUS_TERMS_VERSION, LEGACY_IAP_TERMS_MARKER } = await import("../lib/payments/domain");
  assert.equal(iapTermsVersion("plan", null), PLAN_LAST_SOLD_TERMS_VERSION);
  assert.notEqual(iapTermsVersion("plan", Date.now()), TERMS_VERSION, "계획서를 팔지 않는 새 약관 판을 계획서 영수증에 적지 않는다");
  assert.equal(iapTermsVersion("bundle", Date.parse("2026-12-01T00:00:00Z")), PREVIOUS_TERMS_VERSION);
  assert.equal(iapTermsVersion("homepage", Date.parse("2026-11-20T00:00:00Z")), LEGACY_IAP_TERMS_MARKER);
  assert.equal(iapTermsVersion("homepage", null), LEGACY_IAP_TERMS_MARKER);
  assert.notEqual(iapTermsVersion("bundle", Date.now()), TERMS_VERSION, "판매를 마친 상품을 새 약관 판으로 적지 않는다");
  const iapComplete = readFileSync(new URL("../app/api/payments/iap/complete/route.ts", import.meta.url), "utf8");
  assert.match(iapComplete, /const product = iapCompletionProduct\(body\.product\)/, "완료는 예전 영수증도 받는다");
  assert.equal(iapComplete.match(/purchasedAt: /g)?.length, 2, "아이폰 · 안드로이드 모두 스토어 결제 시각을 넘긴다");
  assert.match(iapComplete, /verifyAppleTransaction\(body\.jws, \{ bundleId: APP_BUNDLE_ID, productId,/, "영수증의 상품 ID 를 그 상품으로 확인한다");
  assert.doesNotMatch(readFileSync(new URL("../app/api/payments/iap/start/route.ts", import.meta.url), "utf8"), /iapCompletionProduct/, "앱 결제 시작은 닫혀 있다");
  assert.match(prepare, /const missing = await planNotInMyList\(planId, identity\.hash\);\n\s*if \(missing\) return missing;/, "모든 상품이 같은 확인을 지난다");
  const { POST: startInApp } = await import("../app/api/payments/iap/start/route");
  assert.equal((await startInApp()).status, 410, "앱 결제 시작은 누구에게나 닫혀 있다");
}

async function iapSandbox() {
  const { iapEnvironmentAllowed, sandboxPurchaseAllowed, recordIapPurchase } = await import("../lib/payments/iap-orders");
  const before = { allowed: process.env.IAP_SANDBOX_ALLOWED_EMAILS, preview: process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS };
  try {
    process.env.IAP_SANDBOX_ALLOWED_EMAILS = " Reviewer@Example.test , qa@example.test";
    process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS = "operator@example.test";
    assert.equal(sandboxPurchaseAllowed("reviewer@example.test"), true, "App Review demo account from the env list");
    assert.equal(sandboxPurchaseAllowed("QA@example.test"), true);
    assert.equal(sandboxPurchaseAllowed("operator@example.test"), true, "operator test accounts");
    assert.equal(sandboxPurchaseAllowed("someone@example.test"), false);
    assert.equal(sandboxPurchaseAllowed(null), false);
    assert.equal(sandboxPurchaseAllowed(""), false);

    const ios = (environment: string, email: string | null) => ({ platform: "ios" as const, environment, email });
    // 운영
    assert.equal(iapEnvironmentAllowed(ios("Production", "someone@example.test"), true), true, "real App Store purchases always count");
    assert.equal(iapEnvironmentAllowed(ios("Sandbox", "someone@example.test"), true), false, "TestFlight/sandbox does not unlock paid features in production");
    assert.equal(iapEnvironmentAllowed(ios("Sandbox", null), true), false);
    assert.equal(iapEnvironmentAllowed(ios("Xcode", "someone@example.test"), true), false);
    assert.equal(iapEnvironmentAllowed(ios("Sandbox", "reviewer@example.test"), true), true, "App Review can still buy in sandbox");
    assert.equal(iapEnvironmentAllowed({ platform: "android", environment: "Test", email: "someone@example.test" }, true), true, "Google license testers unchanged");
    // 스테이징·개발은 막지 않는다
    assert.equal(iapEnvironmentAllowed(ios("Sandbox", "someone@example.test"), false), true);

    // 운영으로 판정되면 기록 전에 거절한다(주문을 done 으로 남기지 않는다)
    const savedAppEnv = process.env.APP_ENV;
    process.env.APP_ENV = "production";
    try {
      await assert.rejects(() => recordIapPurchase({ platform: "ios", storeTransactionId: "2000000000000001", product: "plan", planId: "plan-live", planType: "간단 · 사업계획서", userId: "user-guards", guestTokenHash: "owner-guards", email: "someone@example.test", environment: "Sandbox", raw: {} }),
        (error: unknown) => error instanceof Error && (error as { code?: string }).code === "IAP_SANDBOX_NOT_ALLOWED" && (error as { status?: number }).status === 403);
    } finally {
      if (savedAppEnv === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = savedAppEnv;
    }
  } finally {
    if (before.allowed === undefined) delete process.env.IAP_SANDBOX_ALLOWED_EMAILS; else process.env.IAP_SANDBOX_ALLOWED_EMAILS = before.allowed;
    if (before.preview === undefined) delete process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS; else process.env.HOMEPAGE_EDITOR_PREVIEW_EMAILS = before.preview;
  }
}

async function firstGenerationLedger() {
  Object.assign(process.env, { PERSISTENCE_MODE: "supabase", SUPABASE_URL: "https://fixture.invalid", SUPABASE_SERVICE_ROLE_KEY: "fixture-only" });
  const rows: Array<{ plan_id: string; owner_hash: string; section_key: string; ok: boolean }> = [];
  let failReads = false;
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    assert.equal(url.hostname, "fixture.invalid", "No real database requests");
    if (url.pathname === "/rest/v1/plan_regenerations") {
      if (init?.method === "POST") { rows.push(JSON.parse(String(init.body))); return new Response(null, { status: 201 }); }
      if (failReads) return Response.json({ message: "fixture outage" }, { status: 503 });
      const matching = rows.filter(row => [...url.searchParams].every(([key, value]) => !value.startsWith("eq.") || String(row[key as keyof typeof row]) === value.slice(3)));
      if (init?.method === "HEAD") return new Response(null, { status: 200, headers: { "content-range": `0-0/${matching.length}` } });
      return Response.json(matching.map((_, index) => ({ id: index + 1 })));
    }
    if (url.pathname === "/rest/v1/plan_regen_packs") return Response.json([]);
    if (url.pathname === "/rest/v1/payment_orders") return Response.json([{ terms_version: "fixture-legacy" }]);
    throw new Error(`Unexpected fixture path ${url.pathname}`);
  };
  try {
    const { firstGenerationRecorded, recordFirstGeneration, FIRST_GENERATION_PREFIX } = await import("../lib/plan-builder/first-generation");
    assert.equal(await firstGenerationRecorded("plan-live", "market/customers"), false, "nothing generated yet");
    await recordFirstGeneration("plan-live", "owner-guards", "market/customers");
    assert.deepEqual(rows, [{ plan_id: "plan-live", owner_hash: "owner-guards", section_key: `${FIRST_GENERATION_PREFIX}market/customers`, ok: false }]);
    assert.equal(await firstGenerationRecorded("plan-live", "market/customers"), true, "an unsaved first generation is remembered");
    assert.equal(await firstGenerationRecorded("plan-live", "market/competition"), false, "per section");
    assert.equal(await firstGenerationRecorded("plan-other", "market/customers"), false, "per document");
    failReads = true;
    assert.equal(await firstGenerationRecorded("plan-live", "market/customers"), null, "an unreadable ledger is reported, not treated as a first generation");
  } finally {
    globalThis.fetch = original;
  }
}

function generateRouteWiring() {
  const route = readFileSync(new URL("../app/api/plan/generate/route.ts", import.meta.url), "utf8");
  const guard = route.indexOf('error: "plan_not_found"');
  assert(guard > 0, "generation refuses documents that are not saved on the server for this owner");
  assert.match(route, /if \(!body\.planId \|\| !savedPlan\)/, "no planId or a deleted/foreign planId is refused");
  for (const call of ["generateSection(config", "streamSection(", "generateAndSaveSection("]) {
    assert(route.indexOf(call) > guard, `${call} runs only after the saved-document check`);
  }
  assert.match(route, /firstGenerationRecorded\(savedPlan\.id, sectionKey\)/, "unsaved first generations are looked up");
  assert.match(route, /if \(existing\?\.markdown \|\| firstServed\) return NextResponse\.json\(\{ error: REWRITE_CLOSED_CODE/, "a written or repeated unsaved section is never generated again (2026-11-30)");
  assert.equal(route.match(/await markFirstGeneration\(\)/g)?.length, 2, "both streaming and plain paths remember the first AI generation");
  assert.doesNotMatch(route, /regen|quota/i, "no regeneration count is read or sold");
}

async function main() {
  await purchaseRules();
  await iapSandbox();
  generateRouteWiring();
  await firstGenerationLedger();
  console.log("pay guards: deleted/foreign documents cannot be bought, sandbox receipts gated in production, unsaved first generations counted, generation requires a saved document");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
