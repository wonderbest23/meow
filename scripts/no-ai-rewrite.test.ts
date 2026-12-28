/*
 * 쓰기 시작한 사업계획서는 AI로 다시 쓰지 않는다(2026-12-27 무료가 된 뒤에도 그대로 — 대표 결정 2026-11-30: "수정 자체를 없애자 … 직접 고치기는 남기자").
 * 없앤 것(대화로 고치기 → 바꾼 값 카드 → 계획서에 반영하기, 다시 생성 횟수 · 10회 추가 상품, AI 수정 토큰 판매)이 다시 생기지 않게 지킨다.
 * 남긴 것(글자 직접 고치기, 내려받기, 쓰기 전 답 고치기)이 이어져 있는지도 본다. 서버 동작은 business-intake-prepare · business-intake-service ·
 * section-save-race · pay-guards 가 본다 — 여기는 연결(소스)과 손님이 읽는 글이다.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SELLABLE_PRODUCTS, sellableProduct } from "../lib/payments/plan-orders";
import { reorderTarget } from "../lib/payments/reorder";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
let passed = 0;
const ok = (fn: () => void) => { fn(); passed += 1; };

// 1 — 다시 생성 횟수를 세고 파는 코드가 없다(운영 DB 표 plan_regen_packs · plan_regenerations 는 지우지 않고 쓰지만 않는다)
ok(() => {
  for (const gone of ["lib/plan-builder/regen-quota.ts", "lib/plan-builder/regen-store.ts", "lib/plan-builder/free-reflect.ts", "app/api/plan/regen-quota/route.ts"]) assert.equal(existsSync(new URL(`../${gone}`, import.meta.url)), false, `${gone} is gone`);
  assert.deepEqual([...SELLABLE_PRODUCTS], ["domain", "domain-purchase", "homepage-make", "homepage-care"]); // 홈페이지 제작 · 홈페이지 관리(2026-12-28) · 홈페이지 무료 · 묶음 판매 종료(2026-12-05) · 사업계획서 무료(2026-12-27)
  assert.equal(sellableProduct("regen"), null); assert.equal(sellableProduct("tokens"), null);
  // 예전 계좌이체 주문을 다시 주문하는 길도 판매를 마친 상품으로 보내지 않는다
  assert.equal(reorderTarget({ planId: "p", planType: "t", product: "regen" }), null);
  assert.equal(reorderTarget({ planId: "p", planType: "t", product: "plan" }), null);
  assert.deepEqual(reorderTarget({ planId: "p", planType: "t", product: "domain" }), { planId: "p", planType: "t", product: "domain" });
});

// 2 — 손님 화면에 다시 쓰기 · 횟수 · 추가 구매 길이 없다
ok(() => {
  const screens = ["app/plan/chat/BusinessIntake.tsx", "app/plan/chat/intake-ui/IntakePanels.tsx", "app/plan/document/DocumentWorkspace.tsx", "app/plan/document/FactEdit.tsx", "app/plan/pay/PlanCheckout.tsx", "app/plan/pay/result/PlanPayResult.tsx", "components/home-prompt-sections.tsx", "components/home-service-overview.tsx"];
  for (const file of screens) {
    const source = read(file);
    assert.doesNotMatch(source, /product=regen|product: "regen"|product=tokens|regen-quota|REGEN_|RewriteConfirm|RewriteCost/, `${file} has no regeneration purchase or rewrite confirm`);
    assert.doesNotMatch(source, /다시 생성 [0-9{]|다시 생성 횟수|무료 반영|바뀐 내용으로 다시 쓸까요/, `${file} promises no regeneration`);
  }
  assert.doesNotMatch(read("lib/support-chat/faq.ts"), /REGEN_|다시 생성은 사업계획서마다/, "the support answers do not sell regeneration");
});

// 3 — 쓴 계획서: 작업실 대화는 질문(help)만, 계획서 칸 '직접 고치기'는 글자 편집기
ok(() => {
  const intake = read("app/plan/chat/BusinessIntake.tsx");
  assert.match(intake, /const rewriteClosed = !!plan\?\.hasDocuments;/);
  assert.match(intake, /if \(rewriteClosed\) \{ follow\.current = true; void send\(\{ action: "help"/, "a chapter request on a paid plan is answered as a question");
  assert.match(intake, /data\?\.code === "paid_locked" \|\| data\?\.code === "rewrite_closed"/, "the server refusal is one line, not a conflict lock");
  const workspace = read("app/plan/document/DocumentWorkspace.tsx");
  assert.match(workspace, /const factEditable = factEditAllowed\(factGate\);/); // 결제 여부를 모를 때도 꺼짐(walkthrough-fixes-3)
  assert.match(workspace, /const directEdit = \(\) => \{ if \(factEditable\) \{ setFactMode\(true\); \} else setEditing\(true\); \};/, "paid plans open the text editor");
  assert.match(workspace, /\{props\.notice && !props\.paid && /, "no 'answers changed' notice on a paid plan");
  assert.match(read("app/plan/document/PlanDocumentBody.tsx"), /paid=\{!isSample && access\?\.paid === true\}/);
});

// 4 — 서버: 전체를 쓰기 시작한 뒤 답을 바꾸는 명령은 막고(paid_locked), 이미 쓴 항목은 다시 쓰지 않는다(rewrite_closed · REWRITE_CLOSED)
ok(() => {
  assert.match(read("lib/plan-builder/intake-http.ts"), /isPaid: async plan => \(await resolvePlanAccess\(plan\.planType, plan\.id\)\)\.paid/);
  assert.match(read("lib/plan-builder/intake-service.ts"), /PAID_LOCKED_ACTIONS\.has\(command\.action\) && paidWritingStarted\(plan, PREVIEW_SECTION_COUNT\) && await options\.isPaid\(plan\)\) throw new IntakeError\("paid_locked"/);
  assert.match(read("lib/plan-builder/section-service.ts"), /if \(existing\?\.markdown && revision != null && !rewriteAllowed\(plan\.answers\.__coach_generation, revision\)\) return \{ ok: true, skipped: "REWRITE_CLOSED" \};/);
  const chat = read("app/api/plan/chat/route.ts");
  assert.doesNotMatch(chat, /resolveRegenQuota|regen_short|freeReflectsLeft/);
  assert.match(chat, /return json\(\{ code: REWRITE_CLOSED_CODE, message: REWRITE_CLOSED_MESSAGE \}, 409\)/);
});

// 5 — 무료가 된 뒤(2026-12-27)에는 결제 화면이 계획서를 다루지 않는다 — 답 확인은 대화의 사업 방향 요약에서 한다. 판매를 마친 상품 링크는 사업 화면으로
ok(() => {
  const checkout = read("app/plan/pay/PlanCheckout.tsx");
  assert.doesNotMatch(checkout, /AnswerCheck|product === "plan"/);
  assert.match(checkout, /const closedProduct = !isDomain && !isDomainPurchase && !isMake && !isCare;/);
  assert.match(checkout, /if \(closedProduct\) router\.replace\(laterHref\);/);
  assert.equal(existsSync(new URL("../app/plan/pay/AnswerCheck.tsx", import.meta.url)), false);
});

// 6 — 내려받기(Word·PDF · PPT)는 아직 안 쓴 항목이 있을 때만 막는다. 바꾼 답이 안 들어간 예전 항목은 맞출 길이 없어 막으면 영영 못 받는다
ok(() => {
  assert.match(read("app/api/plan/document/route.ts"), /if \(!summary && snapshot\.missing\.length\) return Response\.json/);
  assert.doesNotMatch(read("app/api/plan/document/route.ts"), /snapshot\.stale\.length/);
  const deckRoute = read("app/api/plan/deck/route.ts");
  assert.match(deckRoute, /if \(snapshot\.missing\.length\) \{/); assert.doesNotMatch(deckRoute, /snapshot\.stale\.length/);
  assert.equal(deckRoute.match(/allowOutdated: true/g)?.length, 3);
  assert.equal(read("lib/plan-builder/deck-job.ts").match(/allowOutdated: true/g)?.length, 2);
});

console.log(`no-ai-rewrite: ${passed} checks passed`);
