import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { assertNoSecrets } from "./lib/no-secrets";

/*
 * 보상형 펀딩 울타리(코드 검색 · 문 · 나이스페이 포트 모양) — 실제 나이스페이 0(가짜 fetch) · 실제 돈 0 · DB 0.
 *   1) 스위치(FUNDING_REAL_ENABLED) 꺼짐 = 모든 펀딩 길 404 · 모든 화면이 맨 먼저 notFound
 *   2) 오늘창업 계좌로 받는 길 없음 — 펀딩 코드에 계좌이체 · 가상계좌 · 입금 길이 없고, 창업자에게 돈을 보내는 호출은 지급 포트(requestPayout) 하나뿐(service.ts)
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
const FUNDING_CODE = [...walk("lib/funding", /\.tsx?$/), ...walk("app/api/funding", /\.ts$/), ...walk("app/api/admin/funding", /\.ts$/), ...walk("app/plan/funding", /\.tsx?$/)];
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

  // 2) 오늘창업 계좌로 받는 길 없음
  const MONEY_IN = /manual-transfer|manualTransfer|vbank|virtual-?account|depositor|bankAccount|account_?number|계좌번호|입금 계좌/i;
  for (const file of FUNDING_CODE) assert.ok(!MONEY_IN.test(code(read(file))), `${file}: 계좌이체 · 가상계좌 · 입금 길이 없다`);
  const payoutCallers = FUNDING_CODE.filter((file) => /\.requestPayout\(/.test(code(read(file))));
  assert.deepEqual(payoutCallers, ["lib/funding/service.ts"], "창업자에게 돈을 보내는 호출은 서비스의 지급 포트 하나");
  assert.ok(/deps\.payout\.requestPayout\(/.test(read("lib/funding/service.ts")), "지급은 deps.payout(나이스페이 지급대행 포트)으로만");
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
  const TABLES = ["funding_campaigns", "funding_rewards", "funding_pledges", "funding_billkeys", "funding_payouts", "funding_events"];
  for (const table of TABLES) {
    assert.ok(sql.includes(`create table if not exists public.${table}`), `${table}: 반복 실행 안전`);
    assert.ok(sql.includes(`alter table public.${table} enable row level security`), `${table}: RLS`);
  }
  assert.ok(/revoke all on public\.funding_campaigns[^;]*from public, anon, authenticated/.test(sql) && /grant all on public\.funding_campaigns[^;]*to service_role/.test(sql), "서비스 역할만");
  const columns = [...sql.matchAll(/^\s{2}([a-z_]+)\s+(?:text|integer|uuid|jsonb|date|timestamptz|bigint)/gm)].map((m) => m[1]);
  for (const bad of ["bid", "billkey", "billing_key", "card_number", "card_no", "card_num", "account_number"]) assert.ok(!columns.includes(bad), `평문 칸 ${bad} 없음`);
  assert.ok(/funding_billkeys[\s\S]*ciphertext text not null/.test(sql), "빌링키는 봉투(ciphertext)로만");
  assert.ok(/gross = fee \+ net/.test(sql), "지급 = 수수료 + 지급액 check");
  assert.ok(/claimed <= quantity/.test(sql), "수량 초과는 표도 막는다");
  const { MIGRATION_CHECKS } = await import("../lib/schema-readiness");
  const check = MIGRATION_CHECKS.find((row) => row.file === migration);
  assert.ok(check && TABLES.every((table) => check.tables?.includes(table)) && check.onlyWhen?.env === "FUNDING_REAL_ENABLED", "운영 상태 목록 · 스위치가 켜질 때만 필요");
  const { FEATURE_SWITCHES } = await import("../ops/feature-switches");
  assert.equal(FEATURE_SWITCHES.find((row) => row.env === "FUNDING_REAL_ENABLED")?.state, "contract", "스위치는 contract(계약 · 약관 · 변호사 먼저) — 운영에서 꺼짐");
  const vars = (JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, "")) as { vars: Record<string, string> }).vars;
  assert.ok(!vars.FUNDING_REAL_ENABLED && !vars.FUNDING_FEE_RATE_BPS, "운영 설정에서 켜지 않았다 · 수수료율을 지어 넣지 않았다");
  assert.ok(/await removeFundingRowsFor\(ownerHash\)/.test(code(read("lib/account-delete.ts"))), "회원 탈퇴가 펀딩 줄을 지운다");
  assert.ok(!/\bfrom\s+"[^"]*platform-legal/.test(FUNDING_CODE.map((file) => read(file)).join("\n")), "약관 코드(lib/platform-legal)를 건드리지 않는다 — 약관은 docs 초안");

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
