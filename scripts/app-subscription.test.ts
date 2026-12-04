import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { IAP_SUB_ENABLED_ENV, IAP_SUB_PRODUCTS_ENV, subEnabled, subProductByStoreId, subProducts } from "../lib/payments/subscription-config";
import { activeEntitlement, memorySubStore, removeSubscriptionRows } from "../lib/payments/subscription-store";
import { completeSubscription, googleOriginalId, googleStatus, startSubscription, subscriptionState, type SubDeps } from "../lib/payments/subscription-service";
import { appAccountTokenFor } from "../lib/payments/apple-iap";
import { verifyGoogleSubscription } from "../lib/payments/google-play-iap";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";

/*
 * 앱 구독 시험(2026-12-05) — 실제 스토어 · 실제 DB · 실제 결제 없이(영수증 확인은 주입, 구글 길은 가짜 fetch).
 *  1) 상품은 설정(IAP_SUB_PRODUCTS) — 틀린 줄 · 겹치는 id 는 버린다, 없으면 빈 목록
 *  2) 스위치(IAP_SUB_ENABLED, 기본 꺼짐) · 운영자만 — 그 밖은 없는 길(404)
 *  3) 시작: 자동 갱신 안내 동의 필수 · 이미 이용 중이면 막음 · 구매자 표시 = 계정마다 같은 UUID
 *  4) 완료: 아이폰 구독 거래만(Auto-Renewable Subscription · 만료 시각) · 안드로이드 subscriptionsv2 상태 표 · 반영 뒤 확인(acknowledge) · 다른 계정 구독 막음
 *  5) 탈퇴하면 구독 줄을 지운다 · 운영 준비 점검(IAP_SUB_ENABLED 일 때만)
 */
const PRODUCTS = JSON.stringify([
  { id: "monthly", label: "월 구독", apple: "oneulstart.sub.monthly", google: "oneul_sub", googleBasePlan: "monthly", period: "P1M", priceLabel: "월 9,900원", perks: ["대화 더 많이"], grants: { talkCredits: 300 } },
  { id: "monthly", label: "겹침", apple: "x.y", google: "z", googleBasePlan: "a", period: "P1M" },
  { id: "BAD ID", label: "틀림", apple: "a", google: "b", googleBasePlan: "c", period: "P1M" },
  { id: "yearly", label: "연 구독", apple: "oneulstart.sub.yearly", google: "oneul_sub", googleBasePlan: "yearly", period: "P1Y" },
]);
const USER = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
const op = { userId: USER, email: "op@example.com" };
const NOW = Date.parse("2026-12-05T00:00:00Z");

function deps(over: Partial<SubDeps> = {}) {
  const store = memorySubStore();
  const acks: string[] = [];
  const base: SubDeps = {
    enabled: true, isOperator: (email) => email === "op@example.com", store, products: subProducts({ [IAP_SUB_PRODUCTS_ENV]: PRODUCTS }), now: () => NOW,
    verifyApple: (jws, expect) => {
      assert.equal(expect.appAccountToken, appAccountTokenFor(USER), "구매자 표시를 확인한다");
      const [productId, type, expires] = jws.split("|");
      return { transactionId: "t2", originalTransactionId: "t1", bundleId: expect.bundleId, productId, type, environment: "Sandbox", purchaseDate: NOW, expiresDate: Number(expires) };
    },
    verifyGoogle: async (input) => ({ token: "access", subscriptionState: input.purchaseToken.startsWith("pending") ? "SUBSCRIPTION_STATE_PENDING" : "SUBSCRIPTION_STATE_ACTIVE", acknowledgementState: "ACKNOWLEDGEMENT_STATE_PENDING", lineItems: [{ productId: "oneul_sub", expiryTime: "2027-01-05T00:00:00Z", autoRenewingPlan: { autoRenewEnabled: true } }] }),
    acknowledgeGoogle: async (input) => { acks.push(input.subscriptionId); },
    ...over,
  };
  return { deps: base, store, acks };
}

async function main() {
  // 1) 설정
  const products = subProducts({ [IAP_SUB_PRODUCTS_ENV]: PRODUCTS });
  assert.deepEqual(products.map((product) => product.id), ["monthly", "yearly"], "틀린 줄 · 겹치는 id 는 버린다(같은 구독 id 의 다른 기본 요금제는 된다)");
  assert.deepEqual(products[0].grants, { talkCredits: 300 }, "대화 이용권과 맞출 자리");
  assert.deepEqual(subProducts({}), []);
  assert.deepEqual(subProducts({ [IAP_SUB_PRODUCTS_ENV]: "{깨짐" }), []);
  assert.equal(subProductByStoreId("ios", "oneulstart.sub.yearly", { [IAP_SUB_PRODUCTS_ENV]: PRODUCTS })?.id, "yearly");
  assert.equal(subProductByStoreId("ios", "oneulstart.plan", { [IAP_SUB_PRODUCTS_ENV]: PRODUCTS }), null, "한 번 사는 상품은 구독이 아니다");
  assert.equal(subEnabled({}), false, "기본 꺼짐");
  assert.equal(subEnabled({ [IAP_SUB_ENABLED_ENV]: "1" }), true);

  // 2) 스위치 · 운영자
  assert.equal((await subscriptionState(op, deps({ enabled: false }).deps)).status, 404);
  assert.equal((await subscriptionState({ userId: OTHER, email: "guest@example.com" }, deps().deps)).status, 404);
  assert.equal((await subscriptionState(null, deps().deps)).status, 401);

  // 3) 시작
  {
    const { deps: d, store } = deps();
    assert.equal((await startSubscription(op, { product: "monthly" }, d)).status, 400, "자동 갱신 안내 동의 필수");
    assert.equal((await startSubscription(op, { product: "nope", terms: true }, d)).status, 400);
    const started = await startSubscription(op, { product: "monthly", terms: true }, d);
    assert.equal(started.status, 200);
    assert.equal(started.body.appAccountToken, appAccountTokenFor(USER));
    assert.equal(started.body.googleBasePlan, "monthly", "안드로이드 구독은 기본 요금제가 꼭 있다");
    await store.save({ platform: "ios", originalId: "x", userId: USER, productId: "monthly", storeProduct: "oneulstart.sub.monthly", status: "active", expiresAt: "2027-01-01T00:00:00Z", autoRenew: true, environment: "Sandbox", updatedAt: "" });
    assert.equal((await startSubscription(op, { product: "yearly", terms: true }, d)).status, 409, "이미 이용 중이면 다시 사지 않는다");
  }

  // 4) 완료 — 아이폰
  {
    const { deps: d, store } = deps();
    const expires = Date.parse("2027-01-05T00:00:00Z");
    assert.equal((await completeSubscription(op, { platform: "ios", jws: `oneulstart.plan|Consumable|0` }, d)).status, 400, "구독 거래가 아니면 막는다");
    assert.equal((await completeSubscription(op, { platform: "ios", jws: `oneulstart.sub.monthly|Auto-Renewable Subscription|0` }, d)).status, 400, "만료 시각이 없으면 막는다");
    const done = await completeSubscription(op, { platform: "ios", jws: `oneulstart.sub.monthly|Auto-Renewable Subscription|${expires}` }, d);
    assert.equal(done.status, 200);
    assert.equal(done.body.finish, "t2", "반영 뒤 앱이 마무리할 거래");
    assert.equal(store.rows[0].originalId, "t1", "갱신해도 같은 원래 거래 번호로 한 줄");
    assert.ok(activeEntitlement(store.rows, NOW));
    assert.equal(activeEntitlement(store.rows, expires + 1), null, "만료 뒤에는 이용 끝");
    const stolen = await completeSubscription({ userId: OTHER, email: "op@example.com" }, { platform: "ios", jws: `oneulstart.sub.monthly|Auto-Renewable Subscription|${expires}` }, { ...d, verifyApple: (jws, expect) => ({ ...d.verifyApple!(jws, { ...expect, appAccountToken: appAccountTokenFor(USER) }) }) });
    assert.equal(stolen.status, 409, "다른 계정에 연결된 구독은 가져오지 못한다");
    const state = await subscriptionState(op, d);
    assert.equal((state.body.current as { label: string }).label, "월 구독");
  }

  // 4) 완료 — 안드로이드
  {
    const { deps: d, store, acks } = deps();
    const done = await completeSubscription(op, { platform: "android", purchaseToken: "tok-1" }, d);
    assert.equal(done.status, 200);
    assert.equal(store.rows[0].originalId, googleOriginalId("tok-1"));
    assert.ok(!JSON.stringify(store.rows).includes("tok-1"), "구매 토큰 자체는 적지 않는다");
    assert.deepEqual(acks, ["oneul_sub"], "반영 뒤 확인 처리");
    await completeSubscription(op, { platform: "android", purchaseToken: "pending-1" }, d);
    assert.equal(acks.length, 1, "대기 중 결제는 확인하지 않는다");
    assert.equal(googleStatus("SUBSCRIPTION_STATE_IN_GRACE_PERIOD"), "grace");
    assert.equal(googleStatus("SUBSCRIPTION_STATE_CANCELED"), "active", "해지해도 만료까지 이용");
    assert.equal(googleStatus("SUBSCRIPTION_STATE_ON_HOLD"), "retry");
    assert.equal(googleStatus("SUBSCRIPTION_STATE_EXPIRED"), "expired");
  }

  // 구글 subscriptionsv2 길 모양(가짜 fetch · 시험 열쇠)
  {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: "svc@example.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
    const urls: string[] = [];
    const fetcher = (async (url: string) => {
      urls.push(String(url));
      if (String(url).includes("oauth2")) return Response.json({ access_token: "a" });
      return Response.json({ subscriptionState: "SUBSCRIPTION_STATE_ACTIVE", externalAccountIdentifiers: { obfuscatedExternalAccountId: "acc" }, lineItems: [{ productId: "oneul_sub" }] });
    }) as unknown as typeof fetch;
    const sub = await verifyGoogleSubscription({ packageName: "com.oneulstart.app", purchaseToken: "tok", accountId: "acc" }, fetcher);
    assert.equal(sub.subscriptionState, "SUBSCRIPTION_STATE_ACTIVE");
    assert.ok(urls[1].includes("/purchases/subscriptionsv2/tokens/tok"), "subscriptionsv2 길");
    await assert.rejects(verifyGoogleSubscription({ packageName: "com.oneulstart.app", purchaseToken: "tok", accountId: "other" }, fetcher), /다른 계정/);
    delete process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON;
  }

  // 5) 탈퇴 · 운영 준비 · 연결
  {
    let deleted = "";
    const fakeDb = { from: (table: string) => ({ delete: () => ({ eq: async (key: string, value: string) => { deleted = `${table}:${key}=${value}`; return { error: null, count: 1 }; } }) }) };
    assert.equal(await removeSubscriptionRows(fakeDb as never, USER), 1);
    assert.equal(deleted, `app_subscriptions:user_id=${USER}`);
    const missing = { from: () => ({ delete: () => ({ eq: async () => ({ error: { code: "PGRST205" }, count: null }) }) }) };
    assert.equal(await removeSubscriptionRows(missing as never, USER), 0, "표가 없으면(운영 적용 전) 0");
    assert.match(readFileSync("lib/account-delete.ts", "utf8"), /removeSubscriptionRows\(supabase, userId\)/, "회원 탈퇴가 구독 줄을 지운다");
    const check = MIGRATION_CHECKS.find((item) => item.file === "20261207150200_app_subscriptions.sql");
    assert.ok(check && JSON.stringify(check).includes("app_subscriptions") && JSON.stringify(check).includes(IAP_SUB_ENABLED_ENV), "운영 준비 점검(IAP_SUB_ENABLED 일 때만)");
    const sql = readFileSync("supabase/migrations/20261207150200_app_subscriptions.sql", "utf8");
    assert.match(sql, /enable row level security/);
    assert.match(sql, /on delete cascade/);
    for (const file of ["app/api/payments/iap/subscription/route.ts", "app/api/payments/iap/subscription/complete/route.ts", "app/plan/pay/subscription/page.tsx", "app/plan/pay/subscription/SubscriptionSheet.tsx"]) assert.ok(existsSync(file), file);
    const native = readFileSync("lib/native-app.ts", "utf8");
    assert.match(native, /productType: "subs", planIdentifier/, "구독은 상품 종류 subs · 안드로이드 기본 요금제");
    const sheet = readFileSync("app/plan/pay/subscription/SubscriptionSheet.tsx", "utf8");
    for (const must of ["구매 복원", "구독 관리", "자동 갱신", "이용약관", "개인정보 처리방침"]) assert.ok(sheet.includes(must), `시트에 '${must}'(스토어 심사 — 자동 갱신 구독 안내)`);
    assert.match(readFileSync("lib/payments/apple-notifications.ts", "utf8"), /appleSubscriptionNotice/, "App Store 서버 알림이 구독 줄을 고친다");
    for (const file of ["lib/payments/subscription-service.ts", "lib/payments/subscription-config.ts", "app/plan/pay/subscription/SubscriptionSheet.tsx"]) assert.ok(!/실측 대기|근거 없음|못 함|안 됨/.test(readFileSync(file, "utf8")), `${file}: 끝나지 않은 말 없음`);
  }
  console.log("app subscription: ok (설정 상품 · 스위치 · 운영자 · 아이폰/안드로이드 확인 · 알림 갱신 · 탈퇴)");
}
main().catch((error) => { console.error(error); process.exit(1); });
