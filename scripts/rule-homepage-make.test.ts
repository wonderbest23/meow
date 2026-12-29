/*
 * 규칙 시험 — 홈페이지 제작(99,000원 한 번) · 홈페이지 관리(19,000원). 2026-12-28 사장님 "이 값으로 시작". 실제 AI 0 · 실제 결제 0 · 운영 DB 0(메모리).
 *  ① 파는 날 전에는 서버가 팔지 않고, 화면에도 값이 나오지 않는다 · 시행일 = 파는 날 = 약관 판
 *  ② 단계 — 결제됨 → 만드는 중 → 확인 → (고쳐 주세요 ↺) → 공개. 건너뛰거나 되돌아가지 못하고 고치기는 횟수까지만
 *  ③ 환불 셈 = 약관 글 = 결제 화면 글(공개 전 전액 · 공개 뒤 주소 몫 · 관리는 남은 고치기만큼)
 *  ④ 운영자가 손님 초안을 여는 문은 결제됐고(환불 안 함) 할 일이 있는 주문에서만 열린다
 *  ⑤ 만드는 중에는 공개할 수 없다 · 공개 전에 환불하면 맡기기 전 모습으로
 *  ⑥ 손님 화면으로 나가는 값에 명의자 정보 · 주문 원본이 없다 · 남의 주문은 못 만진다
 *  ⑦ 홈페이지 관리의 기간은 이어지고, 끝나기 7일 전부터만 더 산다
 *  ⑧ 검색 등록 — 확인 글자만 받고(태그째 붙여도), 손님 주소는 자기 주소만 말한다
 *  ⑨ 앱 안에서는 값 · 사는 길이 없다
 *  ⑪ 공개 뒤 주소 몫만 돌려준 주문 — 만든 홈페이지와 홈페이지 관리는 남고, 주소와 다시 팔기만 닫힌다
 *  ⑫ 돈을 두 번 받지 않고, 동시에 눌러도 한쪽 기록이 사라지지 않고, 공개 기록이 실패해도 다시 맞춘다
 *  ⑬ 고객센터 답 · 상담 도우미의 가격은 파는 날에 저절로 바뀐다(앱에서는 언제나 값이 없다)
 *  ⑭ 제작 기간(결제 후 며칠 이내)은 lib/payments/domain.ts 한 값 — 결제 화면 · 약관 · 환불 기준 · 고객센터 답 · 처리함의 마감일이 같이 읽는다(2026-12-29 사장님 "7일로 넣어")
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
  const { getLandingForProject, publishLanding, saveLandingDraft } = await import("../lib/landing/repository");
  const { readDomainRequest, validateRegistrant } = await import("../lib/landing/domain-purchase");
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
    assert.match(read("app/plan/pay/page.tsx"), /homepageWork=\{homepageWorkOpen\(\)\}/, "결제 화면에 넘기는 값도 서버가 정한 파는 날");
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
    const basis = read("lib/payments/refund-basis.ts");
    assert.match(basis, /const asked = Date\.parse\(request\.createdAt\) \|\| now;/); assert.ok(basis.includes("homepageMakeRefund(order.amount, work, address, asked)") && basis.includes("homepageCareRefund(order.amount, work, term.until, asked)"), "운영자가 늦게 처리해도 요청한 때로 센다");
    assert.equal(work.homepageMakeRefund(amount, approved, null, now).suggested, price.HOMEPAGE_MAKE_ADDRESS_AMOUNT, "공개 뒤 · 주소 전 — 주소 몫");
    /* 요청한 때로 센다 — 요청 뒤에 공개 · 등록돼도 줄지 않는다(2026-12-29) */
    assert.equal(work.homepageMakeRefund(amount, { ...approved, approvedAt: new Date(now + DAY).toISOString() }, { registeredAt: new Date(now + 2 * DAY).toISOString() }, now).suggested, amount, "요청할 때 공개 전이면 전액");
    assert.equal(work.homepageMakeRefund(amount, approved, { registeredAt: new Date(now + DAY).toISOString() }, now).suggested, price.HOMEPAGE_MAKE_ADDRESS_AMOUNT, "요청할 때 도메인 등록 전이면 도메인 비용");
    const after = (days: number) => work.homepageMakeRefund(amount, approved, { registeredAt: new Date(now - days * DAY).toISOString() }, now).suggested;
    for (const days of [0, 1, 6, 7]) assert.equal(after(days), price.DOMAIN_PRODUCT_AMOUNT, `등록 뒤 ${days}일 — 7일 이내라 그 몫 전액(약관의 도메인 연결·호스팅 기준)`); assert.equal(after(7 + 1 / 86_400), Math.floor(price.DOMAIN_PRODUCT_AMOUNT * 11 / 12), "7일이 지나면 남은 달만큼"); assert.equal(after(8), Math.floor(price.DOMAIN_PRODUCT_AMOUNT * 11 / 12)); assert.equal(after(89), Math.floor(price.DOMAIN_PRODUCT_AMOUNT * 9 / 12)); assert.equal(after(400), 0);
    const until = new Date(now + DAY).toISOString(), care = price.HOMEPAGE_CARE_PRODUCT_AMOUNT, once = step("care", empty, fix, done), twice = step("care", once, fix, done);
    assert.deepEqual([empty, once, twice].map(item => work.homepageCareRefund(care, item, until, now).suggested), [care, care / 2, 0]);
    assert.equal(work.homepageCareRefund(care, empty, new Date(now).toISOString(), now).suggested, 0, "기간이 끝나면 없음");
    const won = (value: number) => `${value.toLocaleString("ko-KR")}원`;
    for (const type of ["terms", "refund"] as const) {
      const text = JSON.stringify(legal.createLegalDocument(type, legal.defaultPlatformLegalSettings));
      for (const line of [`${price.HOMEPAGE_MAKE_PRODUCT_NAME}: 공개하기 전에 요청하면 전액 환불`, `도메인 비용 ${won(price.HOMEPAGE_MAKE_ADDRESS_AMOUNT)}`, `연결·호스팅 비용(${won(price.DOMAIN_PRODUCT_AMOUNT)})`, "사용하지 않은 수정 횟수만큼 환불"]) assert.ok(text.includes(line), `${type}: ${line}`);
    }
    const terms = JSON.stringify(legal.createLegalDocument("terms", legal.defaultPlatformLegalSettings));
    for (const line of [`${price.HOMEPAGE_MAKE_PRODUCT_NAME}: ${won(amount)}`, `${price.HOMEPAGE_CARE_PRODUCT_NAME}: ${won(care)}`, "자동 결제 없음", `시행일 ${price.HOMEPAGE_WORK_SALE_FROM}: ${price.HOMEPAGE_MAKE_PRODUCT_NAME}`, "시행일 2027-01-05: 사업계획서를 무료로"]) assert.ok(terms.includes(line), line);
    const checkout = read("app/plan/pay/PlanCheckout.tsx");
    /* 결제 화면은 결제 전에 알아야 하는 한도(전액 · 공개 뒤 제한 · 주소 몫 값)만 짧게 적고, 전문은 그 줄이 여는 환불 기준(/refund — 위에서 본 약관 글)이 맡는다(2026-12-28 사장님 "설명을 주구장창") */
    for (const line of ["공개 전 전액 환불 · 공개 후 ${HOMEPAGE_MAKE_ADDRESS_AMOUNT.toLocaleString(\"ko-KR\")}원 환불", "도메인 등록 후 최대 ${DOMAIN_PRODUCT_AMOUNT.toLocaleString(\"ko-KR\")}원 환불", "사용하지 않은 수정 횟수만큼 환불해요. ${HOMEPAGE_CARE_DAYS}일이 지나면 환불하지 않아요."]) assert.ok(checkout.includes(line), `결제 화면: ${line}`);
    assert.match(checkout, /key: "refund", label: "취소·환불 기준 동의", href: "\/refund", note: REFUND\[product\]/, "결제 화면: 한도와 전문 링크가 동의 줄 하나에 있다");
    assert.match(checkout, /personalizedDigitalNoRefund: Boolean\(next\.refund\)/, "결제 화면: 그 줄 하나로 환불 제한 확인까지 받는다(서버는 둘 다 본다)");
  });

  /* ── 실제 서버 함수로(메모리) ── */
  const owner = "rule-owner", hash = "rule-hash", planId = "rule-plan";
  const project = await createProject({ opportunity: { title: "반찬가게", planId, source: "rule" }, founderProfile: {}, paymentStatus: "paid" } as never, hash as never) as { id: string };
  const base = landingDraftFromPlan({ planTitle: "퇴근길 반찬", business: { industry: "반찬" }, answers: {}, contactEmail: "shop@example.invalid" } as never);
  const seed = (id: string, kind: "make" | "care", extra: Record<string, unknown> = {}, paidAt = new Date().toISOString()) => orders.seedHomepageWorkRow({
    order_id: id, order_name: kind === "make" ? price.HOMEPAGE_MAKE_PRODUCT_NAME : price.HOMEPAGE_CARE_PRODUCT_NAME, status: "done", amount: kind === "make" ? price.HOMEPAGE_MAKE_PRODUCT_AMOUNT : price.HOMEPAGE_CARE_PRODUCT_AMOUNT,
    owner_id: owner, guest_token_hash: hash, customer_email: "owner@example.invalid", opportunity: { planId, noticePhone: "01000000000", work: { wish: "메뉴를 크게" } }, confirmed_at: paidAt, created_at: paidAt, updated_at: paidAt, ...extra,
  });
  /** 파는 날이 지난 것으로 보고 부른다 */
  const onSale = async <T,>(run: () => Promise<T>): Promise<T> => { const real = Date.now, shift = Math.max(0, Date.parse(`${price.HOMEPAGE_WORK_SALE_FROM}T12:00:00+09:00`) - real()); Date.now = () => real() + shift; try { return await run(); } finally { Date.now = real; } };
  const saleBlock = (kind: "make" | "care") => onSale(async () => (await orders.homepageWorkSaleBlock(kind, owner, hash, planId))?.error ?? null);
  const codeOf = async (run: () => Promise<unknown>) => { try { await run(); return null; } catch (error) { return (error as { code?: string }).code ?? String(error); } };

  await rule("④ · ⑤ 운영자의 문 · 공개 막기 · 공개 전 환불은 맡기기 전 모습으로", async () => {
    assert.equal(await findProjectIdByPlan(planId, hash), project.id, "시험용 사업");
    await saveLandingDraft(project.id, hash, base, { expectedUpdatedAt: null });
    assert.equal(await saleBlock("make"), null, "맡긴 적 없으면 살 수 있다"); assert.equal(await saleBlock("care"), "make_first");
    seed("make-1", "make");
    assert.equal(await saleBlock("make"), "already_paid", "이미 맡긴 사업에 또 팔지 않는다"); assert.equal(await saleBlock("care"), "make_first", "공개하기 전에는 관리를 팔지 않는다");
    assert.equal(await codeOf(() => orders.openHomepageDraft("make-1")), "DOOR_CLOSED", "시작 전에는 안 열린다");
    assert.equal(await orders.homepagePublishBlock(owner, planId), null);
    await orders.startHomepageMake("make-1");
    assert.equal(await orders.homepagePublishBlock(owner, planId), "HOMEPAGE_BEING_MADE", "만드는 중 — 공개 라우트가 막는다");
    const { site } = await orders.openHomepageDraft("make-1");
    const saved = await orders.saveHomepageDraft("make-1", { ...site.draft, headline: "담당자가 다듬은 제목" }, site.updatedAt);
    assert.equal(saved.draft.headline, "담당자가 다듬은 제목");
    assert.equal(await orders.approveHomepageMake(owner, planId), null, "다 만들기 전 공개는 완성이 아니다");
    await orders.stepHomepageOrder("make-1", { type: "done" });
    assert.equal(await codeOf(() => orders.openHomepageDraft("make-1")), "DOOR_CLOSED", "손님이 확인하는 동안 닫힌다");
    await orders.restoreHomepageBefore("make-1");
    assert.equal((await getLandingForProject(project.id, hash))?.draft.headline, base.headline, "맡기기 전 모습");
    /* 공개한 뒤의 환불은 손님이 쓰고 있는 홈페이지를 되돌리지 않는다 */
    const kept = (await getLandingForProject(project.id, hash))!;
    await saveLandingDraft(project.id, hash, { ...kept.draft, headline: "공개한 제목" }, { expectedUpdatedAt: kept.updatedAt });
    await orders.approveHomepageMake(owner, planId); await orders.restoreHomepageBefore("make-1");
    assert.equal((await getLandingForProject(project.id, hash))?.draft.headline, "공개한 제목", "공개 뒤에는 되돌리지 않는다");
    assert.match(read("lib/payments/refund-effects.ts"), /if \(product === "homepage-make"\) await attempt\([^;]*restoreHomepageBefore\(order\.orderId\)\)/, "환불하면 되돌리기를 부른다");
    seed("make-1", "make", { status: "canceled" });
    assert.equal(await codeOf(() => orders.openHomepageDraft("make-1")), "NOT_FOUND", "환불한 주문은 열리지 않는다");
    assert.match(read("app/api/projects/[projectId]/landing/publish/route.ts"), /await homepagePublishBlock\(identity\.userId, planId\) : null;\s*if \(block\) return [^;]*status: 409 \}\);\s*const site = await publishLanding\(/, "공개하기 전에 막는다");
    assert.ok(read("app/api/admin/payments/homepage-work/route.ts").match(/const unauthorized = await authorize\(\);\s*if \(unauthorized\) return unauthorized;/g)?.length === 3, "처리함 길 셋 모두 관리자 로그인");
  });

  await rule("⑥ 공개 뒤 주소 — 명의자 정보는 화면으로 안 나가고, 남의 주문은 못 만지고, 한 번 정하면 운영자가 비울 때까지 그대로", async () => {
    seed("make-1", "make", { opportunity: { planId, noticePhone: "01000000000", work: { startedAt: "2027-01-13T00:00:00Z", readyAt: "2027-01-14T00:00:00Z" } } });
    const who = { name: "홍길동", phone: "01000000000", postalCode: "03900", address: "서울특별시 마포구 월드컵로 12", addressDetail: "2층 201호" };
    assert.ok(validateRegistrant(who).ok, "시험용 명의자는 실제로 받는 모양이어야 한다 — 아니면 저장이 안 돼 새는지도 볼 수 없다");
    assert.equal(await codeOf(() => orders.askHomepageAddress(owner, planId, "mybrand.kr", who)), "NOT_APPROVED", "공개 전에는 주소를 안 받는다");
    assert.equal(await codeOf(() => orders.askHomepageFix("someone-else", planId, fix.text)), "NOT_FOUND");
    assert.equal(await orders.approveHomepageMake("someone-else", planId), null);
    assert.ok(await orders.approveHomepageMake(owner, planId));
    await orders.askHomepageAddress(owner, planId, "mybrand.kr", who);
    assert.notEqual(await codeOf(() => orders.askHomepageAddress(owner, planId, "other.kr", who)), null, "두 번 못 정한다");
    assert.equal((await orders.listHomepageWork({ orderId: "make-1" }))[0].address?.registrant?.address, who.address, "주문에는 명의자가 남는다(등록에 쓴다)");
    const kept = (await orders.listHomepageWork({ orderId: "make-1" }))[0].address!;
    assert.equal(kept.agreed?.to, "kr", "명의자 정보를 어느 등록기관에 전하기로 했는지 주문에 남는다"); assert.ok(Date.parse(kept.agreed!.at) > 0, "동의한 때가 남는다");
    assert.doesNotMatch(read("app/api/payments/plan/prepare/route.ts"), /registrantConsent/, "결제 길은 이 동의를 따로 확인하지 않으니 받았다고 적지 않는다");
    assert.deepEqual(readDomainRequest(JSON.parse(JSON.stringify(kept)))?.agreed, kept.agreed, "등록을 마치며 다시 적어도 동의 기록은 그대로");
    const shown = JSON.stringify(await orders.homepageWorkViewFor(owner, hash, planId));
    assert.ok(shown.includes("mybrand.kr")); for (const secret of [who.name, who.phone, who.address, who.addressDetail, who.postalCode, "owner@example.invalid", hash, "make-1"]) assert.ok(!shown.includes(secret), `화면으로 나갔다: ${secret}`);
    assert.equal((await orders.homepageWorkViewFor("someone-else", hash, planId)).make, null, "남에게는 내 주문이 안 보인다");
    const api = read("app/api/plan/homepage-work/route.ts");
    assert.match(api, /await homepageWorkViewFor\(ownerId, ownerHash, planId\)/); assert.equal((api.match(/await view\((?:identity\.userId, identity\.hash|userId, hash), planId\)/g) ?? []).length, 3, "로그인한 사람의 것만 읽는다");
    /* 동의 없이는 넘기지도 켜지도 않는다 */
    assert.match(api, /if \(body\.agreed !== true\) return reply\("CONSENT_REQUIRED", 400\);/, "등록기관에 넘기는 동의"); assert.match(api, /if \(body\.alerts === true\) await setHomepageAlertPhone\(/, "문의 문자는 고른 때만");
    assert.match(read("app/api/payments/plan/prepare/route.ts"), /if \(product === "homepage-make" && !noticePhone\) \{\s*return/, "연락받을 번호 없이는 팔지 않는다");
    assert.match(read("app/api/projects/[projectId]/landing/publish/route.ts"), /const site = await publishLanding\([\s\S]{0,120}?await approveHomepageMake\(identity\.userId, planId\)/, "공개하면 완성으로 적는다");
    /* 도메인 처리함의 환불은 제작비까지 돌려주지 않고, 환불한 주소는 다음 해 우리 돈으로 갱신되지 않는다 */
    assert.match(read("app/api/admin/payments/domain-orders/route.ts"), /if \(order\.homepageMake\) return[\s\S]{0,200}?status: 409[\s\S]{0,20}?;\s*await refundOrderByAdmin\(/);
    const effects = read("lib/payments/refund-effects.ts");
    for (const [body, what] of [["const domain = readDomainRequest", "자동 갱신 끄기"], ['await attempt("도메인 연결 종료"', "연결 끊기"]]) {
      const lines = effects.split("\n"), at = lines.findIndex(line => line.trim().startsWith(body));
      assert.ok(at > 0 && lines[at - 1].trim().startsWith("if (") && lines[at - 1].includes('product === "homepage-make"'), what);
    }
    /* 자동 등록이 도는 동안에는 운영자도 비우지 못한다 — 등록은 되고 기록만 사라지지 않게 */
    const [asked] = await orders.listHomepageWork({ orderId: "make-1" });
    for (const state of ["checking", "in_progress"]) {
      orders.seedHomepageWorkRow({ ...asked.row, opportunity: { ...asked.row.opportunity, domainRequest: { ...(asked.row.opportunity!.domainRequest as object), auto: { state, at: "2027-02-01T00:00:00Z" } } } });
      assert.equal(await codeOf(() => orders.clearHomepageAddress("make-1")), "ADDRESS_BUSY", state);
    }
    orders.seedHomepageWorkRow({ ...asked.row, opportunity: { ...asked.row.opportunity, domainRequest: { ...(asked.row.opportunity!.domainRequest as object), status: "registered", registeredAt: "2027-02-10T00:00:00Z" } } });
    assert.equal(await codeOf(() => orders.clearHomepageAddress("make-1")), "NOT_FOUND", "등록을 마친 주소는 비우지 않는다");
    orders.seedHomepageWorkRow(asked.row);
    await orders.clearHomepageAddress("make-1");
    assert.equal((await orders.listHomepageWork({ orderId: "make-1" }))[0].address, null);
    /* 주소 1년은 결제일이 아니라 등록한 날부터 */
    const term = summarizeDomainOrders([{ order_name: price.HOMEPAGE_MAKE_PRODUCT_NAME, confirmed_at: "2027-01-12T00:00:00Z", created_at: "2027-01-12T00:00:00Z", order_id: "x", opportunity: { planId, work: { approvedAt: "2027-02-01T00:00:00Z" }, domainRequest: { domain: "mybrand.kr", status: "registered", registeredAt: "2027-02-10T00:00:00Z" } } }], planId, Date.parse("2027-03-01T00:00:00Z"));
    assert.equal(term.expiresAt?.slice(0, 10), "2028-02-10");
  });

  await rule("⑪ 공개 뒤 주소 몫만 환불 — 만든 홈페이지 · 홈페이지 관리는 남고 다시 팔지 않는다 · 공개 전이거나 관리의 일부 환불은 닫힌다", async () => {
    const [made] = await orders.listHomepageWork({ orderId: "make-1" }), address = { domain: "mybrand.kr", status: "registered", registeredAt: "2027-02-10T00:00:00Z" };
    for (const domainRequest of [undefined, address]) {
      orders.seedHomepageWorkRow({ ...made.row, status: "partial_canceled", opportunity: { ...made.row.opportunity, ...(domainRequest ? { domainRequest } : {}) } });
      const view = await orders.homepageWorkViewFor(owner, hash, planId);
      assert.equal(view.offer, false, "완성한 손님에게 또 팔지 않는다"); assert.equal(view.make?.state, "approved");
      assert.equal(view.make?.addressOpen, false, "돌려준 주소를 다시 받지 않는다"); assert.equal(view.make?.address, null);
      assert.equal(await saleBlock("make"), "already_paid"); assert.equal(await saleBlock("care"), null, "홈페이지 관리는 살 수 있다");
      assert.notEqual(await codeOf(() => orders.askHomepageAddress(owner, planId, "mybrand.kr", { name: "홍길동", phone: "01000000000", postalCode: "03900", address: "서울특별시 마포구 월드컵로 12", addressDetail: "" })), null);
      assert.equal(await codeOf(() => orders.stepHomepageOrder("make-1", { type: "search", host: "www.mybrand.kr", naver: "", google: "", finished: false })), "NOT_FOUND");
      assert.equal((await orders.listHomepageWork()).filter(order => order.orderId === "make-1").length, 1, "처리함에 남는다");
    }
    orders.seedHomepageWorkRow({ ...made.row, status: "partial_canceled", opportunity: { planId, work: { startedAt: "2027-01-13T00:00:00Z" } } });
    assert.equal((await orders.homepageWorkViewFor(owner, hash, planId)).make, null, "공개 전의 일부 환불은 닫힌 주문");
    orders.seedHomepageWorkRow(made.row);
    seed("care-half", "care", { status: "partial_canceled" });
    assert.equal((await orders.homepageWorkViewFor(owner, hash, planId)).care, null);
    /* 환불 실행이 정말 이 상태로 바꾸는지 — 이름이 달라지면 위 시험이 헛돈다 */
    assert.match(read("lib/payments/refund-execution.ts"), /status: full \? "refunded" : "partial_canceled"/);
  });

  await rule("⑫ 두 번 받지 않기 · 동시에 누르기 · 공개 기록 다시 맞추기", async () => {
    assert.ok(await orders.homepageWorkPaidTwice("make", owner, planId), "이미 맡겼으면 카드 승인 앞에서 멈춘다"); assert.equal(await orders.homepageWorkPaidTwice("make", owner, "other-plan"), null);
    assert.equal(await orders.homepageWorkPaidTwice("care", owner, planId), null);
    seed("care-0", "care"); assert.ok(await orders.homepageWorkPaidTwice("care", owner, planId), "막 산 관리도 두 번 받지 않는다");
    assert.match(read("lib/payments/nicepay-reconciliation.ts"), /const twice = await homepageWorkPaidTwice\([^;]+;\s*if \(twice\) return \{ status: "fail", reason: twice \};\s*\}\s*const claim = await db\.rpc\("claim_nicepay_plan_order"/, "승인을 맡기(claim) 앞에서 본다 — 카드에서 돈이 나가기 전");
    /* 두 요청이 같은 때에 읽고 쓴다 — 읽은 때를 안 보면 하나가 사라진다 */
    await Promise.all([orders.askHomepageFix(owner, planId, "첫째로 고칠 곳이에요"), orders.askHomepageFix(owner, planId, "둘째로 고칠 곳이에요")]);
    assert.deepEqual((await orders.listHomepageWork({ orderId: "care-0" }))[0].work.fixes.map(item => item.text).sort(), ["둘째로 고칠 곳이에요", "첫째로 고칠 곳이에요"]);
    seed("care-0", "care", { status: "refunded" });
    /* 공개는 됐는데 완성으로 적지 못한 주문 */
    const [made] = await orders.listHomepageWork({ orderId: "make-1" });
    const pending = (readyAt: string) => orders.seedHomepageWorkRow({ ...made.row, opportunity: { planId, work: { startedAt: "2020-01-01T00:00:00Z", readyAt } } });
    pending("2020-01-02T00:00:00Z");
    assert.equal((await orders.homepageWorkViewFor(owner, hash, planId)).make?.state, "ready", "공개한 적이 없으면 그대로 확인 중");
    const site = await publishLanding(project.id, hash, (await getLandingForProject(project.id, hash))!.updatedAt);
    assert.equal(site.status, "published");
    pending("2099-01-01T00:00:00Z"); assert.equal((await orders.homepageWorkViewFor(owner, hash, planId)).make?.state, "ready", "맡기기 전에 공개해 둔 것은 완성이 아니다");
    pending("2020-01-02T00:00:00Z"); assert.equal((await orders.homepageWorkViewFor(owner, hash, planId)).make?.state, "approved", "다 만든 뒤 공개한 판이 있으면 완성으로 적는다");
    orders.seedHomepageWorkRow(made.row);
    /* 자동 등록 확인은 결제한 때가 아니라 마지막으로 바뀐 때로 — 주소를 늦게 정해도 빠지지 않는다 */
    const registrar = read("lib/landing/domain-registrar.ts");
    assert.equal((registrar.match(/\.gte\("updated_at", since\)/g) ?? []).length, 2); assert.ok(!registrar.includes('.gte("created_at"'));
    assert.match(registrar, /return !request \|\| request\.auto \|\| request\.domain !== domain \? null :/, "비운 주소 · 이미 맡은 주소의 등록을 맡지 않는다(쓰기 직전에 다시 읽은 값으로 — rule-order-record)");
  });

  await rule("⑦ 홈페이지 관리 — 공개한 뒤에만 · 이어 붙고 · 끝나기 7일 전부터 더 산다", async () => {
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

  await rule("⑬ 고객센터 답과 상담 도우미의 가격은 파는 날에 저절로 맞는다 — 전에는 말하지 않고, 뒤에는 '도메인 연결 하나'라고 하지 않고, 앱에서는 언제나 값이 없다", async () => {
    const { faqAnswer, supportFaqCategories, supportKnowledgeText } = await import("../lib/support-chat/faq");
    const items = supportFaqCategories.flatMap((category) => category.items), won = (value: number) => `${value.toLocaleString("ko-KR")}원`;
    const prices = [won(price.HOMEPAGE_MAKE_PRODUCT_AMOUNT), won(price.HOMEPAGE_CARE_PRODUCT_AMOUNT)], say = (inApp: boolean, onSale: boolean) => [...items.map((item) => faqAnswer(item, inApp, onSale)), supportKnowledgeText("가격", { inApp, onSale })].join("\n");
    for (const value of prices) {
      assert.equal(say(false, false).includes(value), false, `파는 날 전에 ${value}을 말한다`);
      assert.equal(faqAnswer(items.find((item) => item.id === "pay-price")!, false, true).includes(value) && supportKnowledgeText("가격", { onSale: true }).includes(value), true, `파는 날 뒤에 ${value}을 말하지 않는다`);
      for (const onSale of [false, true]) assert.equal(say(true, onSale).includes(value), false, `앱에서 ${value}을 말한다`);
    }
    assert.doesNotMatch(say(false, true), /도메인 연결 하나|연결하는 것 하나|파는 상품이 없|대신 사 드리지는 않아요/, "파는 날 뒤에 틀린 말");
    // 기본값은 오늘이 파는 날을 지났는지다(부르는 곳이 날을 넘기지 않아도 맞는다)
    assert.equal(faqAnswer(items.find((item) => item.id === "pay-price")!, false), faqAnswer(items.find((item) => item.id === "pay-price")!, false, work.homepageWorkOnSale()));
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

  await rule("⑭ 제작 기간은 한 값 — 결제 화면 · 약관 · 환불 기준 · 고객센터 답 · 처리함 마감일이 같다", async () => {
    const days = price.HOMEPAGE_MAKE_DAYS;
    assert.ok(Number.isInteger(days) && days > 0, "제작 기간 값");
    /* 손님이 읽는 글 — 값을 손으로 적지 않는다(값을 바꾸면 네 곳이 같이 바뀐다) */
    assert.match(read("app/plan/pay/PlanCheckout.tsx"), /\["제작 기간", `결제 후 \$\{HOMEPAGE_MAKE_DAYS\}일 이내`\]/, "결제 화면: 제작 기간 줄");
    /* 며칠 걸리는 상품에 '즉시 제공'을 확인하라고 하지 않는다 — 제공이 시작되는 때를 말하는 동의 줄도 상품에 맞춘다 */
    assert.match(read("app/plan/pay/PlanCheckout.tsx"), /key: "digitalSupply", label: isMake \? t\("homepage\.work\.make\.agree"\) : "결제 즉시 제공 시작 확인"/, "결제 화면: 제공 시작 확인 줄");
    const { ko } = await import("../lib/i18n/messages/ko"); assert.ok(/제작/.test(ko["homepage.work.make.agree"]) && !/즉시/.test(ko["homepage.work.make.agree"]), "제공 시작 확인 줄은 제작이 시작된다는 말이다");
    const promise = `결제일부터 ${days}일 이내에 홈페이지를 완성`, web = legal.defaultPlatformLegalSettings;
    for (const type of ["terms", "refund", "business"] as const) assert.ok(JSON.stringify(legal.createLegalDocument(type, web)).includes(promise), `${type}: 제작 기간`);
    const eight = legal.createLegalDocument("terms", web).sections.find((section) => section.title.startsWith("8. "))!;
    assert.ok(eight.items?.some((item) => item.includes(promise) && item.includes("결제일은 세지 않") && item.includes("수정에 걸리는 기간")), "약관 8조: 어디서부터 무엇까지 세는지");
    /* 약관에서 '제작이 완료'는 손님이 공개한 때다 — 기간 약속은 '완성'이라고 써서 같은 말이 두 뜻이 되지 않게 */
    assert.ok(eight.items!.some((item) => item.includes("공개하면 제작이 완료된 것으로")) && !eight.items!.some((item) => item.includes("일 이내에") && item.includes("제작을 완료")), "약관 8조: 완료라는 말은 하나의 뜻");
    for (const type of ["terms", "refund", "business"] as const) assert.ok(!JSON.stringify(legal.createLegalDocument(type, web, { inApp: true })).includes("홈페이지 제작은 결제가"), `${type}: 앱 안 글의 제공 시기에는 앱에서 팔지 않는 상품이 없다`);
    const { faqAnswer, supportFaqCategories, supportKnowledgeText } = await import("../lib/support-chat/faq");
    const answers = (inApp: boolean, onSale: boolean) => [...supportFaqCategories.flatMap((category) => category.items).map((item) => faqAnswer(item, inApp, onSale)), supportKnowledgeText("제작", { inApp, onSale })].join("\n"), said = `결제일부터 ${days}일 이내`;
    assert.ok(answers(false, true).includes(said) && supportKnowledgeText("제작", { onSale: true }).includes(said), "고객센터 · 상담 도우미: 제작 기간");
    assert.ok(!answers(false, false).includes(said) && !answers(true, true).includes(said), "파는 날 전 · 앱 안에서는 말하지 않는다");
    /* 마감일 — 한국 날짜로 결제일 다음 날부터 세어 그날이 끝날 때까지 */
    const due = (at: string) => new Date(work.homepageMakeDue(at)).getTime(), end = Date.parse("2027-01-12T00:00:00+09:00") + (days + 1) * 86_400_000;
    for (const at of ["2027-01-12T00:00:00+09:00", "2027-01-12T08:59:00+09:00", "2027-01-12T09:00:00+09:00", "2027-01-12T23:59:59+09:00"]) assert.equal(due(at), end - 1, `${at} 결제`);
    const paidAt = "2027-01-12T10:00:00+09:00", ready = step("make", empty, start, done);
    for (const undone of [empty, step("make", empty, start)]) { assert.equal(work.homepageMakeLate(paidAt, undone, end - 1), false, "마감일 안"); assert.equal(work.homepageMakeLate(paidAt, undone, end), true, "마감일이 지남"); }
    for (const kept of [ready, step("make", ready, fix), step("make", ready, approve)]) assert.equal(work.homepageMakeLate(paidAt, kept, end), false, "한 번 완성했으면 지킨 것 — 수정은 기간 밖");
    const admin = read("app/admin/makes/page.tsx");
    assert.ok(admin.includes("homepageMakeDue(order.paidAt)") && admin.includes("homepageMakeLate(order.paidAt, order.work)"), "처리함: 마감일과 늦음을 같은 셈으로 보인다");
    assert.match(read("app/api/admin/payments/homepage-work/route.ts"), /waiting\(a\) - waiting\(b\) \|\| \(waiting\(a\) \? 0 : Date\.parse\(a\.paidAt\) - Date\.parse\(b\.paidAt\)\)/, "처리함: 할 일은 마감이 가까운 것부터");
  });

  if (failures.length) { console.log(`${failures.length}개 규칙이 지켜지지 않아요`); process.exit(1); }
  console.log("홈페이지 제작 규칙 통과");
}
void main();
