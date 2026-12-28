/*
 * 규칙 시험 — 홈페이지 대신 만들기(99,000원 한 번) · 한 달 관리(19,000원). 2026-12-28 사장님 "이 값으로 시작". 실제 AI 0 · 실제 결제 0 · 운영 DB 0(메모리).
 *  ① 파는 날 전에는 서버가 팔지 않고, 화면에도 값이 나오지 않는다 · 시행일 = 파는 날 = 약관 판
 *  ② 단계 — 결제됨 → 만드는 중 → 확인 → (고쳐 주세요 ↺) → 공개. 건너뛰거나 되돌아가지 못하고 고치기는 횟수까지만
 *  ③ 환불 셈 = 약관 글 = 결제 화면 글(공개 전 전액 · 공개 뒤 주소 몫 · 관리는 남은 고치기만큼)
 *  ④ 운영자가 손님 초안을 여는 문은 결제됐고(환불 안 함) 할 일이 있는 주문에서만 열린다
 *  ⑤ 만드는 중에는 공개할 수 없다 · 공개 전에 환불하면 맡기기 전 모습으로
 *  ⑥ 손님 화면으로 나가는 값에 명의자 정보 · 주문 원본이 없다 · 남의 주문은 못 만진다
 *  ⑦ 한 달 관리의 기간은 이어지고, 끝나기 7일 전부터만 더 산다
 *  ⑧ 검색 등록 — 확인 글자만 받고(태그째 붙여도), 손님 주소는 자기 주소만 말한다
 *  ⑨ 앱 안에서는 값 · 사는 길이 없다
 *  ⑩ 파는 상품의 결제 문자는 문자 서버가 아는 이름으로 간다(모르는 이름이면 문자가 통째로 거절된다)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.PERSISTENCE_MODE = "demo-memory";
for (const key of ["SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SYNTHETIC_AUTH", "RESEND_API_KEY"]) delete process.env[key];

const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 4).join("\n     ") : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const price = await import("../lib/payments/domain");
  const work = await import("../lib/landing/homepage-work");
  const orders = await import("../lib/payments/homepage-work-orders");
  const legal = await import("../lib/platform-legal/domain");
  const { NEW_CUSTOMER_OFFERS } = await import("../lib/marketing/new-customer-offers");
  const { createProject, findProjectIdByPlan } = await import("../lib/project-repository");
  const { getLandingForProject, saveLandingDraft } = await import("../lib/landing/repository");
  const { landingDraftFromPlan } = await import("../lib/landing/from-plan");
  const { customerSiteHost } = await import("../lib/landing/customer-host");
  const { summarizeDomainOrders } = await import("../lib/payments/plan-orders");
  const step = (kind: "make" | "care", from: ReturnType<typeof work.readHomepageWork>, ...actions: Parameters<typeof work.stepHomepageWork>[2][]) => actions.reduce((current, action) => {
    const next = work.stepHomepageWork(kind, current, action);
    assert.ok("work" in next, `${action.type}: ${"error" in next ? next.error : ""}`);
    return next.work;
  }, from);
  const blocked = (kind: "make" | "care", from: ReturnType<typeof work.readHomepageWork>, action: Parameters<typeof work.stepHomepageWork>[2]) => { const next = work.stepHomepageWork(kind, from, action); return "error" in next ? next.error : null; };
  const fix = { type: "fix", text: "첫 화면 사진을 바꿔 주세요" } as const, start = { type: "start" } as const, done = { type: "done" } as const, approve = { type: "approve" } as const;
  const empty = work.readHomepageWork({});

  await rule("① 파는 날 — 한국 0시부터 · 시행일 · 약관 판 · 판매 목록이 같은 날 · 그 전에는 서버가 거절", async () => {
    const from = price.HOMEPAGE_WORK_SALE_FROM, at = Date.parse(`${from}T00:00:00+09:00`);
    assert.equal(work.homepageWorkOnSale(at - 1), false); assert.equal(work.homepageWorkOnSale(at), true);
    assert.equal(legal.defaultPlatformLegalSettings.policyEffectiveDate, from); assert.ok(price.TERMS_VERSION.startsWith(from));
    assert.equal(NEW_CUSTOMER_OFFERS["homepage-make"].from, from); assert.equal(NEW_CUSTOMER_OFFERS["homepage-care"].from, from);
    assert.equal(orders.homepageWorkView([], false).offer, false, "열기 전에는 화면에 맡기기가 없다");
    assert.equal(orders.homepageWorkView([], true).offer, true);
    if (!work.homepageWorkOnSale()) assert.equal((await orders.homepageWorkSaleBlock("make", "u", "h", "p"))?.error, "not_open_yet");
    assert.match(read("app/api/payments/plan/prepare/route.ts"), /const block = await homepageWorkSaleBlock\(homepageWork, identity\.userId, identity\.hash, planId\);\s*if \(block\) return/, "결제 준비가 파는 날 · 살 수 있는지를 서버에서 본다");
    assert.match(read("app/plan/pay/PlanCheckout.tsx"), /const isMake = homepageWork && /, "결제 화면은 서버가 연 때만 값을 보인다");
  });

  await rule("② 단계 — 차례대로만 · 고치기는 횟수까지 · 공개 뒤에는 만들기 주문으로 못 고친다", () => {
    assert.equal(work.homepageMakeState(empty), "paid");
    for (const action of [done, approve, fix]) assert.ok(blocked("make", empty, action), `시작 전 ${action.type}`);
    const making = step("make", empty, start); assert.equal(work.homepageMakeState(making), "making");
    assert.equal(blocked("make", making, start), "ALREADY_STARTED"); assert.equal(blocked("make", making, approve), "NOT_READY"); assert.equal(blocked("make", making, fix), "NOT_READY");
    let ready = step("make", making, done); assert.equal(work.homepageMakeState(ready), "ready");
    assert.equal(blocked("make", ready, { type: "fix", text: "음" }), "FIX_TEXT");
    for (let count = 0; count < price.HOMEPAGE_MAKE_FIX_COUNT; count++) {
      const asked = step("make", ready, fix); assert.equal(work.homepageMakeState(asked), "making", "고쳐 달라면 다시 만드는 중"); assert.equal(blocked("make", asked, approve), "NOT_READY");
      ready = step("make", asked, done); assert.equal(work.homepageMakeState(ready), "ready");
    }
    assert.equal(blocked("make", ready, fix), "NO_FIX_LEFT");
    const approved = step("make", ready, approve); assert.equal(work.homepageMakeState(approved), "approved");
    for (const action of [start, done, approve, fix]) assert.equal(blocked("make", approved, action), "ALREADY_APPROVED", action.type);
    let care = empty; for (let count = 0; count < price.HOMEPAGE_CARE_FIX_COUNT; count++) care = step("care", care, fix, done);
    assert.equal(blocked("care", care, fix), "NO_FIX_LEFT"); assert.equal(blocked("care", empty, done), "NOTHING_TO_FIX");
  });

  await rule("③ 환불 셈 = 약관 · 환불 기준 · 결제 화면", () => {
    const amount = price.HOMEPAGE_MAKE_PRODUCT_AMOUNT, now = Date.parse("2027-03-01T00:00:00Z"), DAY = 86_400_000;
    const ready = step("make", empty, start, done), approved = step("make", ready, approve);
    for (const before of [empty, step("make", empty, start), ready]) assert.equal(work.homepageMakeRefund(amount, before, null, now).suggested, amount, "공개 전 전액");
    assert.equal(work.homepageMakeRefund(amount, approved, null, now).suggested, price.HOMEPAGE_MAKE_ADDRESS_AMOUNT, "공개 뒤 · 주소 전 — 주소 몫");
    const after = (days: number) => work.homepageMakeRefund(amount, approved, { registeredAt: new Date(now - days * DAY).toISOString() }, now).suggested;
    assert.equal(after(1), Math.floor(price.DOMAIN_PRODUCT_AMOUNT * 11 / 12)); assert.equal(after(89), Math.floor(price.DOMAIN_PRODUCT_AMOUNT * 9 / 12)); assert.equal(after(400), 0);
    const until = new Date(now + DAY).toISOString(), care = price.HOMEPAGE_CARE_PRODUCT_AMOUNT, once = step("care", empty, fix, done), twice = step("care", once, fix, done);
    assert.deepEqual([empty, once, twice].map(item => work.homepageCareRefund(care, item, until, now).suggested), [care, care / 2, 0]);
    assert.equal(work.homepageCareRefund(care, empty, new Date(now).toISOString(), now).suggested, 0, "기간이 끝나면 없음");
    const won = (value: number) => `${value.toLocaleString("ko-KR")}원`;
    for (const type of ["terms", "refund"] as const) {
      const text = JSON.stringify(legal.createLegalDocument(type, legal.defaultPlatformLegalSettings));
      for (const line of [`${price.HOMEPAGE_MAKE_PRODUCT_NAME}: 공개하기 전에 요청하면 전액 환불`, `주소 몫 ${won(price.HOMEPAGE_MAKE_ADDRESS_AMOUNT)}`, `연결·호스팅 몫(${won(price.DOMAIN_PRODUCT_AMOUNT)})`, "쓰지 않은 고치기만큼 환불"]) assert.ok(text.includes(line), `${type}: ${line}`);
    }
    const terms = JSON.stringify(legal.createLegalDocument("terms", legal.defaultPlatformLegalSettings));
    for (const line of [`${price.HOMEPAGE_MAKE_PRODUCT_NAME}: ${won(amount)}`, `${price.HOMEPAGE_CARE_PRODUCT_NAME}: ${won(care)}`, "자동 결제 없음", `시행일 ${price.HOMEPAGE_WORK_SALE_FROM}: ${price.HOMEPAGE_MAKE_PRODUCT_NAME}`, "시행일 2027-01-05: 사업계획서를 무료로"]) assert.ok(terms.includes(line), line);
    const checkout = read("app/plan/pay/PlanCheckout.tsx");
    for (const line of ["공개하기 전에는 전액 환불하고", "주소 몫 {HOMEPAGE_MAKE_ADDRESS_AMOUNT.", "쓰지 않은 고치기만큼 환불합니다"]) assert.ok(checkout.includes(line), `결제 화면: ${line}`);
  });

  /* ── 실제 서버 함수로(메모리) ── */
  const owner = "rule-owner", hash = "rule-hash", planId = "rule-plan";
  const project = await createProject({ opportunity: { title: "반찬가게", planId, source: "rule" }, founderProfile: {}, paymentStatus: "paid" } as never, hash as never) as { id: string };
  const base = landingDraftFromPlan({ planTitle: "퇴근길 반찬", business: { industry: "반찬" }, answers: {} } as never);
  const seed = (id: string, kind: "make" | "care", extra: Record<string, unknown> = {}, paidAt = new Date().toISOString()) => orders.seedHomepageWorkRow({
    order_id: id, order_name: kind === "make" ? price.HOMEPAGE_MAKE_PRODUCT_NAME : price.HOMEPAGE_CARE_PRODUCT_NAME, status: "done", amount: kind === "make" ? price.HOMEPAGE_MAKE_PRODUCT_AMOUNT : price.HOMEPAGE_CARE_PRODUCT_AMOUNT,
    owner_id: owner, guest_token_hash: hash, customer_email: "owner@example.invalid", opportunity: { planId, noticePhone: "01000000000", work: { wish: "메뉴를 크게" } }, confirmed_at: paidAt, created_at: paidAt, updated_at: paidAt, ...extra,
  });
  const codeOf = async (run: () => Promise<unknown>) => { try { await run(); return null; } catch (error) { return (error as { code?: string }).code ?? String(error); } };

  await rule("④ · ⑤ 운영자의 문 · 공개 막기 · 공개 전 환불은 맡기기 전 모습으로", async () => {
    assert.equal(await findProjectIdByPlan(planId, hash), project.id, "시험용 사업");
    await saveLandingDraft(project.id, hash, base, { expectedUpdatedAt: null });
    seed("make-1", "make");
    assert.equal(await codeOf(() => orders.openHomepageDraft("make-1")), "DOOR_CLOSED", "시작 전에는 안 열린다");
    assert.equal(await orders.homepageBeingMade(owner, planId), false);
    await orders.startHomepageMake("make-1");
    assert.equal(await orders.homepageBeingMade(owner, planId), true, "만드는 중 — 공개 라우트가 막는다");
    const { site } = await orders.openHomepageDraft("make-1");
    const saved = await orders.saveHomepageDraft("make-1", { ...site.draft, headline: "담당자가 다듬은 제목" }, site.updatedAt);
    assert.equal(saved.draft.headline, "담당자가 다듬은 제목");
    assert.equal(await orders.approveHomepageMake(owner, planId), null, "다 만들기 전 공개는 완성이 아니다");
    await orders.stepHomepageOrder("make-1", { type: "done" });
    assert.equal(await codeOf(() => orders.openHomepageDraft("make-1")), "DOOR_CLOSED", "손님이 확인하는 동안 닫힌다");
    await orders.restoreHomepageBefore("make-1");
    assert.equal((await getLandingForProject(project.id, hash))?.draft.headline, base.headline, "맡기기 전 모습");
    seed("make-1", "make", { status: "canceled" });
    assert.equal(await codeOf(() => orders.openHomepageDraft("make-1")), "NOT_FOUND", "환불한 주문은 열리지 않는다");
    assert.match(read("app/api/projects/[projectId]/landing/publish/route.ts"), /await homepageBeingMade\(identity\.userId, planId\)\) \{\s*return[\s\S]{0,200}?status: 409[\s\S]{0,60}?\}\s*const site = await publishLanding\(/, "공개하기 전에 막는다");
    assert.ok(read("app/api/admin/payments/homepage-work/route.ts").match(/const unauthorized = await authorize\(\);\s*if \(unauthorized\) return unauthorized;/g)?.length === 3, "처리함 길 셋 모두 관리자 로그인");
  });

  await rule("⑥ 공개 뒤 주소 — 명의자 정보는 화면으로 안 나가고, 남의 주문은 못 만지고, 한 번 정하면 운영자가 비울 때까지 그대로", async () => {
    seed("make-1", "make", { opportunity: { planId, noticePhone: "01000000000", work: { startedAt: "2027-01-13T00:00:00Z", readyAt: "2027-01-14T00:00:00Z" } } });
    const who = { name: "홍길동", phone: "01000000000", postalCode: "03900", address: "서울 어딘가", addressDetail: "" };
    assert.equal(await codeOf(() => orders.askHomepageAddress(owner, planId, "mybrand.kr", who)), "NOT_APPROVED", "공개 전에는 주소를 안 받는다");
    assert.equal(await codeOf(() => orders.askHomepageFix("someone-else", planId, fix.text)), "NOT_FOUND");
    assert.equal(await orders.approveHomepageMake("someone-else", planId), null);
    assert.ok(await orders.approveHomepageMake(owner, planId));
    await orders.askHomepageAddress(owner, planId, "mybrand.kr", who);
    assert.notEqual(await codeOf(() => orders.askHomepageAddress(owner, planId, "other.kr", who)), null, "두 번 못 정한다");
    const shown = JSON.stringify(orders.homepageWorkView(await orders.listHomepageWork({ ownerId: owner, planId }), true));
    assert.ok(shown.includes("mybrand.kr")); for (const secret of [who.name, who.phone, who.address, "owner@example.invalid", hash, "make-1"]) assert.ok(!shown.includes(secret), `화면으로 나갔다: ${secret}`);
    await orders.clearHomepageAddress("make-1");
    assert.equal((await orders.listHomepageWork({ orderId: "make-1" }))[0].address, null);
    /* 주소 1년은 결제일이 아니라 등록한 날부터 */
    const term = summarizeDomainOrders([{ order_name: price.HOMEPAGE_MAKE_PRODUCT_NAME, confirmed_at: "2027-01-12T00:00:00Z", created_at: "2027-01-12T00:00:00Z", order_id: "x", opportunity: { planId, work: { approvedAt: "2027-02-01T00:00:00Z" }, domainRequest: { domain: "mybrand.kr", status: "registered", registeredAt: "2027-02-10T00:00:00Z" } } }], planId, Date.parse("2027-03-01T00:00:00Z"));
    assert.equal(term.expiresAt?.slice(0, 10), "2028-02-10");
  });

  await rule("⑦ 한 달 관리 — 공개한 뒤에만 · 이어 붙고 · 끝나기 7일 전부터 더 산다", async () => {
    const terms = work.homepageCareTerms([{ paidAt: "2027-02-25T00:00:00Z" }, { paidAt: "2027-02-01T00:00:00Z" }]);
    assert.deepEqual(terms.map(term => [term.from.slice(0, 10), term.until.slice(0, 10)]), [["2027-02-01", "2027-03-03"], ["2027-03-03", "2027-04-02"]]);
    const one = work.homepageCareTerms([{ paidAt: "2027-02-01T00:00:00Z" }]);
    assert.equal(work.careRenewable(one, Date.parse("2027-02-20T00:00:00Z")), false); assert.equal(work.careRenewable(one, Date.parse("2027-02-25T00:00:00Z")), true);
    seed("care-1", "care");
    const all = await orders.listHomepageWork({ ownerId: owner, planId }), view = orders.homepageWorkView(all, true);
    assert.equal(view.careOffer, false, "막 산 기간에는 또 안 판다"); assert.equal(view.care?.fixesLeft, price.HOMEPAGE_CARE_FIX_COUNT); assert.equal(view.offer, false);
    assert.equal(orders.homepageWorkView(all.filter(order => order.kind === "make"), true).careOffer, true);
    await orders.askHomepageFix(owner, planId, fix.text);
    assert.equal(orders.homepageDoorOpen((await orders.listHomepageWork({ orderId: "care-1" }))[0]), true, "고칠 일이 있을 때만 열린다");
    await orders.stepHomepageOrder("care-1", { type: "done" });
    assert.equal(orders.homepageDoorOpen((await orders.listHomepageWork({ orderId: "care-1" }))[0]), false);
  });

  await rule("⑧ 검색 등록 — 확인 글자만 · 손님 주소는 자기 주소만", async () => {
    assert.equal(work.searchToken(`<meta name="naver-site-verification" content="abc123DEF456ghi" />`), "abc123DEF456ghi"); assert.equal(work.searchToken("abc123DEF456ghi"), "abc123DEF456ghi");
    for (const bad of ["", "짧다", `"><script>alert(1)</script>`, `<meta content="x y z 1234567">`]) assert.equal(work.searchToken(bad), "", bad);
    assert.equal(blocked("make", step("make", empty, start, done), { type: "search", host: "www.mybrand.kr", naver: "", google: "", finished: false }), "NOT_APPROVED");
    await orders.stepHomepageOrder("make-1", { type: "search", host: "www.mybrand.kr", naver: "naverToken12345", google: "googleToken12345", finished: true });
    assert.equal((await orders.homepageSearchTags("www.mybrand.kr"))?.naver, "naverToken12345"); assert.equal(await orders.homepageSearchTags("www.other.kr"), null);
    assert.equal(customerSiteHost("www.mybrand.kr"), "www.mybrand.kr"); assert.equal(customerSiteHost("www.mybrand.co.kr:443"), "www.mybrand.co.kr");
    for (const ours of ["oneulstart.com", "www.oneulstart.com", "localhost:3000", "", null, "www.x"]) assert.equal(customerSiteHost(ours), null, String(ours));
  });

  await rule("⑨ 앱 안에서는 값 · 사는 길을 보이지 않는다(App Store 3.1.1) · 결제 화면으로 가는 단추는 웹에서만", () => {
    const card = read("components/homepage-work-card.tsx");
    assert.match(card, /return view\?\.offer && !inApp \? /); assert.match(card, /view\.careOffer && !inApp \? <>/);
    const sheet = card.slice(card.indexOf("export function HomepageWorkOffer"));
    assert.equal((sheet.match(/href=\{`\/plan\/pay\?product=homepage-(?:make|care)&/g) ?? []).length, 2);
    assert.match(read("components/homepage-kit-panel.tsx"), /homepageWorkFold\(work\.view, inApp, t\)/);
  });

  await rule("⑩ 파는 상품은 모두 문자 서버가 아는 이름으로 간다 — 결제 화면이 약속한 '결제 완료 문자'", async () => {
    const { sendRelayV4, stableEventId } = await import("../lib/notify/customer-sms");
    const { SELLABLE_PRODUCTS } = await import("../lib/payments/plan-orders");
    const table = /^PRODUCTS = \{([\s\S]*?)\}$/m.exec(read("ops/owner-sms/relay.py"))?.[1] ?? "", known = [...table.matchAll(/"([a-z-]+)":/g)].map(match => match[1]);
    assert.ok(known.includes("domain"), "문자 서버의 상품 표를 읽는다");
    for (const product of SELLABLE_PRODUCTS) {
      let sent: { params?: { product?: string; orderId?: string } } = {};
      await sendRelayV4({ endpoint: "https://relay.example.invalid", secret: "x".repeat(40), mode: "test" } as never, { eventId: await stableEventId(product), eventType: "payment-receipt", recipient: "01000000000", params: { product, orderId: "PB-1" } }, (async (_url: unknown, init?: RequestInit) => { sent = JSON.parse(String(init?.body)); return Response.json({}); }) as typeof fetch);
      assert.ok(known.includes(sent.params?.product ?? ""), `${product} → ${sent.params?.product}`); assert.equal(sent.params?.orderId, "PB-1");
    }
  });

  if (failures.length) { console.log(`${failures.length}개 규칙이 지켜지지 않아요`); process.exit(1); }
  console.log("홈페이지 대신 만들기 규칙 통과");
}
void main();
