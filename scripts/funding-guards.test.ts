import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { assertNoSecrets } from "./lib/no-secrets";

/*
 * 보상형 펀딩 울타리(코드 검색 · 문 · 나이스페이 포트 모양) — 실제 나이스페이 0(가짜 fetch) · 실제 돈 0 · DB 0.
 *   1) 스위치(FUNDING_REAL_ENABLED) 꺼짐 = 모든 펀딩 길 404 · 모든 화면이 맨 먼저 notFound
 *   2) 손님 돈을 받는 길은 카드 결제창 하나 — 계좌이체 · 가상계좌 · 입금 길이 없다. 계좌 낱말은 창업자 정산 계좌(돈을 보낼 곳)를 다루는 정해진 파일에만.
 *      직접 판매 지급은 운영자 직접 이체 기록(recordTransfer — 금액 대조), 중개형만 지급 포트(requestPayout — service.ts 하나, 결제 조회 뒤)
 *   2b) 바로 결제(기본)는 빌링 끝점(/v1/subscribe/…)을 한 번도 부르지 않는다 — 실제 나이스페이 포트 + 가짜 fetch 로 참여 → 미달 마감까지 돌려 본다
 *   2c) 직접 판매 화면 글에 중개자 문구('통신판매중개자' · '당사자가 아닙니다' · '우리 계좌를 거치지 않습니다')가 없다 · 파는 곳 정보는 사업자 정보 표를 읽기만
 *   2d) 사업 구경(찾아보기)에는 실제 모집 띠 부품 한 줄만 — 스위치가 꺼져 있으면(모집 없음) 띠가 아무것도 그리지 않는다
 *   3) 나이스페이 포트는 지금 결제 코드의 서명 · 환경 구분만 거친다 — 펀딩 코드에 fetch · 주소 글자 없음 · 운영에서 sandbox 면 호출 0번
 *   4) 문서에서 확인한 끝점 · 칸 · 서명 규칙 그대로(빌키확정 · 빌키승인 · 빌키삭제 · 망취소) — 응답 서명이 틀리면 받지 않는다
 *   5) 지급대행은 계약 전 — 실제 포트는 돈을 움직이지 않고 '계약 전'(fetch 0번)
 *   6) 표: RLS · 서비스 역할만 · 빌링키 평문 칸 없음 · 지급 = 수수료 + 지급액 check · 운영 상태 목록 · 탈퇴가 펀딩 줄을 지운다 · 스위치 표 contract
 *   7) 기록 · 로그에 빌링키 · 카드 정보 없음(console 은 오류 코드 앞부분 한 줄뿐)
 */
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
function walk(dir: string, match: RegExp): string[] {
  if (!existsSync(join(ROOT, dir))) return [];
  const out: string[] = [];
  for (const name of readdirSync(join(ROOT, dir))) {
    const path = `${dir}/${name}`;
    if (statSync(join(ROOT, path)).isDirectory()) out.push(...walk(path, match));
    else if (match.test(name)) out.push(path);
  }
  return out;
}
const FUNDING_CODE = [...walk("lib/funding", /\.tsx?$/), ...walk("app/api/funding", /\.ts$/), ...walk("app/api/admin/funding", /\.ts$/), ...walk("app/plan/funding", /\.tsx?$/), ...walk("app/admin/funding", /\.tsx?$/)];
const ROUTES = [...walk("app/api/funding", /^route\.ts$/), ...walk("app/api/admin/funding", /^route\.ts$/)];
const PAGES = walk("app/plan/funding", /^page\.tsx$/);

async function main() {
  assert.ok(FUNDING_CODE.length >= 15 && ROUTES.length >= 8 && PAGES.length >= 4, `펀딩 파일을 찾았다(코드 ${FUNDING_CODE.length} · 길 ${ROUTES.length} · 화면 ${PAGES.length})`);

  // 1) 스위치 꺼짐 = 404
  delete process.env.FUNDING_REAL_ENABLED;
  for (const file of ROUTES) {
    const mod = await import(join(ROOT, file)) as Record<string, (request: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response>>;
    const methods = ["GET", "POST", "PATCH"].filter((method) => typeof mod[method] === "function");
    assert.ok(methods.length > 0, `${file}: 처리기가 있다`);
    for (const method of methods) {
      const request = new Request("http://localhost/api/x", { method, headers: { origin: "http://localhost", "content-type": "application/json" }, ...(method === "GET" ? {} : { body: "{}" }) });
      const response = await mod[method](request, { params: Promise.resolve({ id: "00000000-0000-4000-8000-000000000001" }) });
      assert.equal(response.status, 404, `${file} ${method}: 스위치가 꺼져 있으면 404`);
    }
  }
  for (const file of PAGES) {
    const body = code(read(file)).split("export default async function")[1] ?? "";
    assert.match(body, /^[^\n]*\)\s*\{\s*const deps = await fundingDeps\(\);\s*if \(!deps\) notFound\(\);/, `${file}: 화면은 맨 먼저 스위치 · 표를 보고 없으면 notFound`);
  }

  // 2) 손님 돈은 카드로만 — 입금 길 없음
  const MONEY_IN = /manual-transfer|manualTransfer|vbank|virtual-?account|depositor|입금 계좌/i;
  for (const file of FUNDING_CODE) assert.ok(!MONEY_IN.test(code(read(file))), `${file}: 계좌이체 · 가상계좌 · 입금 길이 없다`);
  // 계좌 낱말은 창업자 정산 계좌(오늘창업이 공급가를 보낼 곳)를 다루는 파일에만 — 손님에게 계좌를 받는 칸이 아니다
  const ACCOUNT_WORDS = /bankAccount|account_?number|계좌번호/i;
  const ACCOUNT_FILES: Record<string, string> = {
    "lib/funding/billkey-vault.ts": "정산 계좌를 봉인하는 곳(평문 칸 없음)",
    "lib/funding/copy.ts": "만들기 화면의 정산 계좌 칸 이름",
    "app/plan/funding/new/CampaignForm.tsx": "창업자가 정산 계좌를 적는 칸(서버가 봉인 · 다시 보내지 않음)",
  };
  for (const file of FUNDING_CODE) if (ACCOUNT_WORDS.test(code(read(file)))) assert.ok(ACCOUNT_FILES[file], `${file}: 계좌 낱말은 정해진 파일(${Object.keys(ACCOUNT_FILES).join(", ")})에만`);
  for (const file of Object.keys(ACCOUNT_FILES)) assert.ok(existsSync(join(ROOT, file)), `${file}: 허용 표의 파일이 있다(빈 허용 금지)`);
  const payoutCallers = FUNDING_CODE.filter((file) => /\.requestPayout\(/.test(code(read(file))));
  assert.deepEqual(payoutCallers, ["lib/funding/service.ts"], "지급 포트 호출은 서비스 하나");
  assert.ok(/deps\.payout\.requestPayout\(/.test(read("lib/funding/service.ts")), "중개형 지급은 deps.payout(지급대행 포트)으로만");
  const prepare = code(read("lib/funding/service.ts")).split("export async function preparePayout")[1]?.split("\nexport ")[0] ?? "";
  assert.ok(prepare.indexOf("deps.payments.lookup(") > 0 && prepare.indexOf("deps.payments.lookup(") < prepare.indexOf("deps.store.insertPayout(") && prepare.indexOf("deps.store.insertPayout(") < prepare.indexOf("deps.payout.requestPayout("), "지급 줄 · 지급 호출 전에 결제 조회");
  const transfer = code(read("lib/funding/service.ts")).split("export async function recordTransfer")[1]?.split("\nexport ")[0] ?? "";
  assert.ok(/input\.amount !== payout\.amount/.test(transfer) && /updatePayout\(payout\.id, \["ready"\]/.test(transfer), "[이체했어요]는 금액 대조 · 이체 전에서만(한 번)");
  const { manualPayouts } = await import("../lib/funding/ports");
  assert.equal(manualPayouts.kind, "manual");
  const server = code(read("lib/funding/server.ts"));
  assert.ok(/fundingSellerModel\(\) === "direct" \? manualPayouts/.test(server), "직접 판매는 직접 이체 포트(바깥 호출 없음)");
  const pledgeRoute = code(read("app/api/funding/pledges/route.ts"));
  assert.ok(/method: "card"/.test(pledgeRoute) && !/method: "(?!card)/.test(pledgeRoute), "결제창은 카드만(가상계좌 · 계좌이체 없음)");
  const service = code(read("lib/funding/service.ts"));
  const lookupAt = service.indexOf("deps.payments.lookup("), payoutAt = service.indexOf("deps.payout.requestPayout(");
  assert.ok(lookupAt > 0 && lookupAt < payoutAt, "지급 호출 전에 결제 조회가 있다");

  // 3) 포트는 지금 결제 코드만 거친다
  for (const file of walk("lib/funding", /\.ts$/)) {
    const src = code(read(file));
    assert.ok(!/\bfetch\(/.test(src), `${file}: fetch 를 직접 부르지 않는다(나이스페이 호출은 lib/payments/nicepay-client.ts)`);
    assert.ok(!/https?:\/\//.test(src), `${file}: 바깥 주소 글자가 없다(환경 구분은 nicepay-environment)`);
  }
  const calls: Array<{ url: string; method: string; body: Record<string, unknown> }> = [];
  let reply: (url: string, body: Record<string, unknown>) => unknown = () => ({});
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    calls.push({ url, method: init?.method ?? "GET", body });
    const value = reply(url, body);
    if (value instanceof Error) throw value;
    return new Response(JSON.stringify(value), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;

  const ENV = { NODE_ENV: process.env.NODE_ENV, APP_ENV: process.env.APP_ENV, NICEPAY_ENVIRONMENT: process.env.NICEPAY_ENVIRONMENT };
  const setEnv = (patch: Record<string, string | undefined>) => { for (const [key, value] of Object.entries(patch)) { if (value === undefined) delete (process.env as Record<string, string | undefined>)[key]; else (process.env as Record<string, string | undefined>)[key] = value; } };
  const SECRET = "test-secret-not-real";
  setEnv({ NICEPAY_ENVIRONMENT: "sandbox", NICEPAY_SANDBOX_CLIENT_KEY: "S2_test_client", NICEPAY_SANDBOX_SECRET_KEY: SECRET, APP_ENV: "local", NICEPAY_CLIENT_KEY: undefined, NICEPAY_SECRET_KEY: undefined });
  const { nicepayFundingPayments, nicepayPayouts, PAYOUT_RESULT_CODES } = await import("../lib/funding/nicepay-port");
  const sha = (text: string) => createHash("sha256").update(text).digest("hex");

  // 4) 빌키확정
  reply = (url) => url.endsWith("/issue") ? { resultCode: "0000", status: "issued", tid: "T1", bid: "BID_REAL_SHAPE", cardName: "신한", ediDate: "2026-12-08T12:00:00.000+0900", signature: sha(`T1BID_REAL_SHAPE2026-12-08T12:00:00.000+0900${SECRET}`) } : {};
  const issued = await nicepayFundingPayments.issueBillkey({ tid: "T1", orderId: "fcard_x" });
  assert.ok(issued.ok && issued.bid === "BID_REAL_SHAPE" && issued.cardLabel === "신한");
  const issueCall = calls.at(-1)!;
  assert.equal(issueCall.url, "https://sandbox-api.nicepay.co.kr/v1/subscribe/T1/issue");
  assert.equal(issueCall.method, "POST");
  assert.equal(issueCall.body.amount, 0, "빌키확정 amount 는 0");
  assert.equal(issueCall.body.signData, sha(`T10${issueCall.body.ediDate}${SECRET}`), "signData = hex(sha256(tid + amount + ediDate + SecretKey))");
  assert.match(String(issueCall.body.ediDate), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}\+09:00$/, "ediDate 는 ISO 8601 한국 시간");
  reply = () => ({ resultCode: "0000", status: "issued", tid: "T1", bid: "BID_X", ediDate: "e", signature: "0".repeat(64) });
  assert.equal((await nicepayFundingPayments.issueBillkey({ tid: "T1", orderId: "fcard_x" })).ok, false, "응답 서명이 틀리면 빌링키를 받지 않는다");
  let first = true;
  reply = (url) => { if (first) { first = false; return new Error("timeout"); } return url.endsWith("/issue") ? { resultCode: "0000", status: "issued", tid: "T2", bid: "BID_Y", ediDate: "e2", signature: sha(`T2BID_Ye2${SECRET}`) } : {}; };
  calls.length = 0;
  assert.ok((await nicepayFundingPayments.issueBillkey({ tid: "T2", orderId: "fcard_y" })).ok, "응답을 못 받으면 결과 조회로 받는다");
  assert.deepEqual(calls.map((c) => c.method), ["POST", "GET"], "다시 확정하지 않고 조회(GET)만");

  // 빌키승인
  calls.length = 0;
  reply = (url, body) => url.endsWith("/payments") ? { resultCode: "0000", status: "paid", tid: "PAY1", orderId: body.orderId, amount: body.amount, ediDate: "e3", signature: sha(`PAY1${body.amount}e3${SECRET}`), card: { cardName: "국민", cardNum: "536112******1234" } } : {};
  const charged = await nicepayFundingPayments.chargeBillkey({ bid: "BID_REAL_SHAPE", orderId: "fpay_abc", amount: 25_000, goodsName: "컵".repeat(50) });
  assert.ok(charged.ok && charged.tid === "PAY1" && charged.amount === 25_000 && charged.cardLabel === "국민");
  assertNoSecrets(charged, ["536112", "1234"], "결과에 카드 번호를 싣지 않는다");
  const chargeCall = calls.at(-1)!;
  assert.equal(chargeCall.url, "https://sandbox-api.nicepay.co.kr/v1/subscribe/BID_REAL_SHAPE/payments");
  assert.deepEqual(Object.keys(chargeCall.body).sort(), ["amount", "cardQuota", "ediDate", "goodsName", "orderId", "signData", "useShopInterest"].sort(), "문서의 칸만");
  assert.equal(chargeCall.body.cardQuota, "0"); assert.equal(chargeCall.body.useShopInterest, false);
  assert.ok(String(chargeCall.body.goodsName).length <= 40, "상품명 40자");
  assert.equal(chargeCall.body.signData, sha(`fpay_abcBID_REAL_SHAPE${chargeCall.body.ediDate}${SECRET}`), "signData = hex(sha256(orderId + bid + ediDate + SecretKey))");
  reply = (_url, body) => ({ resultCode: "0000", status: "paid", tid: "PAY2", orderId: body.orderId, amount: 1, ediDate: "e" });
  assert.equal((await nicepayFundingPayments.chargeBillkey({ bid: "B", orderId: "fpay_q", amount: 25_000, goodsName: "g" })).ok, false, "승인 금액이 다르면 결제로 보지 않는다");
  reply = (_url, body) => ({ resultCode: "0000", status: "paid", tid: "PAY3", orderId: body.orderId, amount: body.amount, ediDate: "e", signature: "f".repeat(64) });
  const badSig = await nicepayFundingPayments.chargeBillkey({ bid: "B", orderId: "fpay_r", amount: 100, goodsName: "g" });
  assert.ok(!badSig.ok && badSig.unknown, "응답 서명이 틀리면 결제됨으로 보지 않고 사람이 확인");
  // 승인 응답을 못 받음 → 망취소
  calls.length = 0;
  reply = (url) => url.endsWith("/payments") ? new Error("timeout") : url.endsWith("/netcancel") ? { resultCode: "0000" } : {};
  const net = await nicepayFundingPayments.chargeBillkey({ bid: "B", orderId: "fpay_net", amount: 100, goodsName: "g" });
  assert.ok(!net.ok && net.code === "NETCANCELED" && !net.unknown, "망취소가 되면 결제되지 않은 것");
  const netCall = calls.at(-1)!;
  assert.equal(netCall.url, "https://sandbox-api.nicepay.co.kr/v1/payments/netcancel");
  assert.equal(netCall.body.orderId, "fpay_net");
  assert.equal(netCall.body.signData, sha(`fpay_net${netCall.body.ediDate}${SECRET}`), "망취소 signData = hex(sha256(orderId + ediDate + SecretKey))");
  reply = () => new Error("down");
  const lost = await nicepayFundingPayments.chargeBillkey({ bid: "B", orderId: "fpay_lost", amount: 100, goodsName: "g" });
  assert.ok(!lost.ok && lost.unknown, "망취소도 못 하면 '모름'(결제 중에 남김)");
  // 빌키삭제
  calls.length = 0;
  reply = () => ({ resultCode: "0000" });
  assert.ok((await nicepayFundingPayments.expireBillkey({ bid: "BID_Z", orderId: "fexpire_z" })).ok);
  assert.equal(calls[0].url, "https://sandbox-api.nicepay.co.kr/v1/subscribe/BID_Z/expire");
  assert.equal(calls[0].body.signData, sha(`fexpire_zBID_Z${calls[0].body.ediDate}${SECRET}`));
  // 취소는 지금 함수 그대로(전액 — cancelAmt 없음)
  calls.length = 0;
  reply = () => ({ resultCode: "0000" });
  assert.ok((await nicepayFundingPayments.cancel({ tid: "PAY1", amount: 25_000, reason: "미달", cancelOrderId: "fcancel_a" })).ok);
  assert.equal(calls[0].url, "https://sandbox-api.nicepay.co.kr/v1/payments/PAY1/cancel");
  assert.ok(!("cancelAmt" in calls[0].body) && calls[0].body.orderId === "fcancel_a", "전액 취소 · 고정 취소 번호");

  // 2b) 바로 결제는 빌링 끝점을 부르지 않는다 — 실제 포트로 참여 → 마감 전 취소 → 미달 마감
  {
    const { ephemeralKeyRing } = await import("../lib/agent/vault-sealed/crypto");
    const { MemoryFundingStore } = await import("../lib/funding/store");
    const service = await import("../lib/funding/service");
    const { kstDeadlineEnd } = await import("../lib/funding/config");
    let clock = new Date("2026-12-08T03:00:00Z");
    let n = 0;
    const deps = {
      store: new MemoryFundingStore(), payments: nicepayFundingPayments, payout: manualPayouts, ring: await ephemeralKeyRing(), feeBps: 500, mode: "immediate" as const, model: "direct" as const,
      firstPayoutBps: 5000, maxGoal: 5_000_000, operator: { name: "a", representative: "b", bizNo: "1234567890", mailOrderNo: "c", address: "d", contact: "e" },
      now: () => clock, newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
    };
    const canceled = new Set<string>();
    reply = (url, body) => {
      const tid = decodeURIComponent(url.split("/payments/")[1]?.split("/")[0] ?? "");
      if (url.endsWith("/cancel")) { canceled.add(tid); return { resultCode: "0000" }; }
      if (url.includes("/payments/")) return { resultCode: "0000", status: canceled.has(tid) ? "cancelled" : "paid", tid, amount: body.amount ?? 25_000 };
      return {};
    };
    calls.length = 0;
    const { campaign } = await service.createCampaign(deps, "seller", {
      title: "컵", summary: "컵을 미리 주문받아요.", goalAmount: 100_000, deadline: "2026-12-20", withdrawalNote: "",
      seller: { tradeName: "공방", representative: "김", bizNo: "1208147521", address: "서울", contact: "02-000-0000" },
      rewards: [{ name: "컵", price: 25_000, quantity: 10, shipMonth: "2027-03", delayPromise: "전액 환불" }], supplyAgreed: true, payoutAccount: { bank: "은행", number: "110-000-000000", holder: "김" },
    });
    await service.requestReview(deps, "seller", campaign.id);
    await service.approveCampaign(deps, campaign.id);
    const agree = { seller: true, ship: true, charge: true, cancel: true };
    for (const owner of ["a", "b", "c"]) {
      const started = await service.startPledge(deps, owner, { campaignId: campaign.id, rewardId: campaign.rewards[0].id, quantity: 1, agreements: agree });
      assert.equal(started.window.isBill, false, "바로 결제 창(빌링 아님)");
      await service.confirmCard(deps, { orderId: started.window.orderId, tid: `T_${owner}`, amount: started.window.amount });
    }
    await service.cancelPledge(deps, "c", [...deps.store.pledges.values()].find((p) => p.ownerHash === "c")!.id);
    clock = new Date(kstDeadlineEnd("2026-12-20")!.getTime() + 60_000);
    const summary = await service.closeCampaign(deps, campaign.id);
    assert.ok(summary.outcome === "failed" && summary.done, "미달 마감 처리 끝");
    assert.ok(calls.length >= 6, `나이스페이 호출을 거쳤다(${calls.length})`);
    assert.deepEqual(calls.filter((c) => /\/v1\/subscribe/.test(c.url)).map((c) => c.url), [], "바로 결제는 /v1/subscribe 를 한 번도 부르지 않는다");
    assert.ok(calls.every((c) => /^https:\/\/sandbox-api\.nicepay\.co\.kr\/v1\/payments\/T_[abc](\/cancel)?$/.test(c.url)), `끝점은 승인 · 취소뿐: ${calls.map((c) => c.url).join(", ")}`);
    assert.equal([...deps.store.pledges.values()].filter((p) => p.status === "paid").length, 0, "미달 뒤 결제됨 0");
  }

  // 2c) 직접 판매 글에 중개자 문구 없음 · 파는 곳 정보는 읽기만
  {
    const { FUNDING_COPY } = await import("../lib/funding/copy");
    const BROKER_WORDS = /통신판매중개|중개자|중개만|당사자가 아닙|당사자 아님|우리 계좌를 거치지|계좌를 거치지 않/;
    const directText = [
      FUNDING_COPY.who.direct("만드는 곳"), ...FUNDING_COPY.rules("direct", "2027-03", "전액 환불"), FUNDING_COPY.agree.seller, FUNDING_COPY.campaign.seller.direct,
      ...FUNDING_COPY.supply.lines(50), FUNDING_COPY.strip.note, FUNDING_COPY.form.sellerNote, FUNDING_COPY.form.intro, FUNDING_COPY.noCharge("immediate"), FUNDING_COPY.whenCharged("immediate", "2026-12-20"),
    ].join("\n");
    assert.ok(!BROKER_WORDS.test(directText), `직접 판매 글에 중개자 문구가 없다: ${directText.match(BROKER_WORDS)?.[0]}`);
    assert.ok(BROKER_WORDS.test(FUNDING_COPY.who.broker("판매자")), "중개형 글은 따로 있다(나중)");
    assert.ok(/오늘창업이 직접 팔고/.test(FUNDING_COPY.who.direct("x")) && /환불 · 청약철회는 오늘창업이 책임/.test(FUNDING_COPY.who.direct("x")), "직접 판매: 파는 곳 = 오늘창업, 환불 책임 = 오늘창업");
    const screen = code(read("app/plan/funding/[id]/CampaignScreen.tsx"));
    assert.ok(/FUNDING_COPY\.who\[view\.model\]/.test(screen) && /OPERATOR_FIELDS\.map/.test(screen), "모집 화면이 판매 모델에 맞는 글 · 파는 곳(오늘창업) 정보를 보인다");
  }
  const legalImports = FUNDING_CODE.flatMap((file) => [...code(read(file)).matchAll(/import\s+\{([^}]*)\}\s+from\s+"([^"]*platform-legal[^"]*)"/g)].map((m) => ({ file, names: m[1].split(",").map((x) => x.trim()).filter(Boolean), from: m[2] })));
  assert.deepEqual(legalImports.map((row) => row.file).sort(), ["lib/funding/server.ts", "lib/funding/server.ts"], "사업자 정보 표는 server.ts 한 곳에서만 읽는다");
  for (const row of legalImports) for (const name of row.names) assert.ok(["getPlatformLegalSettings", "homeFooterBusiness"].includes(name), `${row.file}: platform-legal 에서 읽기 함수만(${name})`);
  assert.ok(!/savePlatformLegal|upsert|createLegalDocument/.test(FUNDING_CODE.map((file) => code(read(file))).filter((src) => /platform-legal/.test(src)).join("\n").split("\n").filter((line) => /platform-legal/.test(line)).join("\n")), "약관 · 사업자 정보를 쓰지 않는다");

  // 2d) 사업 구경 — 부품 한 줄 · 꺼지면 그리지 않음
  {
    const showcase = read("app/plan/explore/ShowcaseSection.tsx");
    assert.deepEqual(showcase.split("\n").filter((line) => line.includes("FundingRealStrip")).map((line) => line.trim()), ['import FundingRealStrip from "../funding/FundingRealStrip";', "<FundingRealStrip />"], "사업 구경에는 import 한 줄 · 자리 한 줄만");
    assert.ok(!/lib\/funding\//.test(showcase), "사업 구경은 펀딩 코드를 직접 읽지 않는다");
    const strip = code(read("app/plan/funding/FundingRealStrip.tsx"));
    assert.match(strip, /export function FundingStripView\(\{ rows \}: \{ rows: PublicCampaignRow\[\] \| null \}\) \{\s*if \(!rows\?\.length\) return null;/, "모집이 없으면(스위치 꺼짐 → 404 → null · 0건) 아무것도 그리지 않는다 — 사업 구경이 글자 하나까지 그대로");
    assert.match(strip, /response\.ok \? response\.json\(\) : null/, "404(꺼짐)면 띠 자료 없음");
    assert.equal((strip.match(/fetch\(/g) ?? []).length, 1, "펀딩 보기를 열 때 한 번만 묻는다");
  }

  // 5) 지급대행은 계약 전
  calls.length = 0;
  const payout = await nicepayPayouts.requestPayout({ payoutId: "p", campaignId: "c", submallId: "s", amount: 1000 });
  assert.ok(!payout.ok && payout.notContracted, "계약 전 — 돈을 움직이지 않는다");
  assert.ok(!(await nicepayPayouts.registerSubmall({ campaignId: "c", seller: { tradeName: "", representative: "", bizNo: "", address: "", contact: "" } })).ok);
  assert.equal(calls.length, 0, "지급 포트는 지금 바깥을 부르지 않는다");
  assert.ok(/문서 확인 못 함 — 계약 뒤/.test(read("lib/funding/nicepay-port.ts")), "확인 못 한 곳을 정직하게 적는다");
  assert.equal(PAYOUT_RESULT_CODES["1103"].meaning, "중복 지급 요청", "문서의 결과 코드 표");

  // 3) 운영에서 sandbox 면 막힘(지금 규칙 그대로) — 호출 0번
  setEnv({ NODE_ENV: "production", APP_ENV: undefined });
  calls.length = 0;
  reply = () => ({ resultCode: "0000", status: "paid" });
  const blocked = await nicepayFundingPayments.chargeBillkey({ bid: "B", orderId: "fpay_prod", amount: 100, goodsName: "g" });
  assert.equal(blocked.ok, false, "운영 + sandbox 열쇠 = 결제 안 됨");
  assert.equal((await nicepayFundingPayments.issueBillkey({ tid: "T9", orderId: "fcard_p" })).ok, false);
  assert.equal(calls.length, 0, "운영 + sandbox 열쇠면 나이스페이를 부르지 않는다");
  const { nicepayEnvironment } = await import("../lib/payments/nicepay-environment");
  assert.throws(() => nicepayEnvironment({ NICEPAY_ENVIRONMENT: "sandbox", NODE_ENV: "production" }), /NICEPAY_SANDBOX_IN_PRODUCTION/);
  setEnv(ENV);

  // 6) 표 · 등록
  const migration = readdirSync(join(ROOT, "supabase/migrations")).find((name) => /_funding\.sql$/.test(name));
  assert.ok(migration, "펀딩 마이그레이션이 있다");
  const sql = read(`supabase/migrations/${migration}`);
  assert.match(sql.split("\n")[0], /사장님 OK 뒤 적용/, "머리 주석 — 사장님 OK 뒤 적용");
  const TABLES = ["funding_campaigns", "funding_rewards", "funding_pledges", "funding_billkeys", "funding_payout_accounts", "funding_payouts", "funding_events"];
  for (const table of TABLES) {
    assert.ok(sql.includes(`create table if not exists public.${table}`), `${table}: 반복 실행 안전`);
    assert.ok(sql.includes(`alter table public.${table} enable row level security`), `${table}: RLS`);
  }
  assert.ok(/revoke all on public\.funding_campaigns[^;]*from public, anon, authenticated/.test(sql) && /grant all on public\.funding_campaigns[^;]*to service_role/.test(sql), "서비스 역할만");
  const columns = [...sql.matchAll(/^\s{2}([a-z_]+)\s+(?:text|integer|uuid|jsonb|date|timestamptz|bigint)/gm)].map((m) => m[1]);
  for (const bad of ["bid", "billkey", "billing_key", "card_number", "card_no", "card_num", "account_number", "bank_account", "account_no", "bank", "holder"]) assert.ok(!columns.includes(bad), `평문 칸 ${bad} 없음`);
  assert.ok(/funding_billkeys[\s\S]*ciphertext text not null/.test(sql), "빌링키는 봉투(ciphertext)로만");
  assert.ok(/create table if not exists public\.funding_payout_accounts \([^;]*ciphertext text not null/.test(sql), "정산 계좌도 봉투로만");
  assert.ok(/gross = fee \+ net/.test(sql), "지급 = 수수료 + 지급액 check");
  assert.ok(/unique \(campaign_id, stage\)/.test(sql) && /stage in \(1, 2\)/.test(sql), "지급은 단계(1 · 2)마다 한 줄");
  assert.ok(/status <> 'sent' or \(transferred_on is not null and transferred_amount = amount\)/.test(sql), "이체함 = 이체한 날 · 금액이 보낼 금액과 같을 때만(표도 막는다)");
  assert.ok(/'cancel_pending'/.test(sql), "참여 상태에 '확인 필요'");
  assert.ok(/supply_agreed_at timestamptz/.test(sql) && /supply_terms_version text/.test(sql), "공급 약정 동의 판 · 시각");
  assert.ok(/claimed <= quantity/.test(sql), "수량 초과는 표도 막는다");
  const { MIGRATION_CHECKS } = await import("../lib/schema-readiness");
  const check = MIGRATION_CHECKS.find((row) => row.file === migration);
  assert.ok(check && TABLES.every((table) => check.tables?.includes(table)) && check.onlyWhen?.env === "FUNDING_REAL_ENABLED", "운영 상태 목록 · 스위치가 켜질 때만 필요");
  const { FEATURE_SWITCHES } = await import("../ops/feature-switches");
  const fundingSwitch = FEATURE_SWITCHES.find((row) => row.env === "FUNDING_REAL_ENABLED");
  assert.equal(fundingSwitch?.state, "contract", "스위치는 contract — 운영에서 꺼짐");
  assert.equal(fundingSwitch && "why" in fundingSwitch ? fundingSwitch.why : "", "사장님 '병합해' · 수수료율(FUNDING_FEE_RATE_BPS) · 약관 글 넣기 뒤", "켜기 전 할 일");
  const vars = (JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, "")) as { vars: Record<string, string> }).vars;
  assert.ok(!vars.FUNDING_REAL_ENABLED && !vars.FUNDING_FEE_RATE_BPS, "운영 설정에서 켜지 않았다 · 수수료율을 지어 넣지 않았다");
  for (const name of ["FUNDING_CHARGE_MODE", "FUNDING_SELLER_MODEL", "FUNDING_BILLING_CONTRACTED", "FUNDING_PAYOUT_CONTRACTED"]) assert.ok(!vars[name], `${name}: 운영 설정에 없다(기본 = 바로 결제 · 직접 판매)`);
  assert.ok(/await removeFundingRowsFor\(ownerHash\)/.test(code(read("lib/account-delete.ts"))), "회원 탈퇴가 펀딩 줄을 지운다");
  assert.ok(!/펀딩|funding/i.test(walk("lib/platform-legal", /\.ts$/).map((file) => read(file)).join("\n")), "약관 코드(lib/platform-legal)에 펀딩 글을 넣지 않았다 — 약관은 docs 초안");

  // 7) 로그에 빌링키 · 카드 없음
  for (const file of FUNDING_CODE) {
    for (const line of code(read(file)).split("\n").filter((text) => /console\.(log|info|warn|error)/.test(text))) {
      assert.ok(file === "lib/funding/server.ts" && /split\(":"\)\[0\]/.test(line) && !/bid|billkey|card/i.test(line), `${file}: console 은 오류 코드 앞부분 한 줄뿐(${line.trim()})`);
    }
  }
  const store = code(read("lib/funding/store.ts"));
  assert.ok(!/bid|card_number/.test(store.split("async log(")[1]?.split("\n")[1] ?? ""), "사건 기록 줄에 빌링키 칸 없음");

  console.log(`funding-guards: ok (길 ${ROUTES.length} · 화면 ${PAGES.length} · 코드 ${FUNDING_CODE.length})`);
}
main().catch((error) => { console.error(error); process.exit(1); });
