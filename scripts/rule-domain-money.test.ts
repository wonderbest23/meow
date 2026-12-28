import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { RegistrarConfig } from "../lib/landing/registrar-config";

/*
 * 도메인 등록은 되돌릴 수 없는 돈이고, 손님이 이미 값을 낸 일이다(2026-12-29 독립 대조에서 찾은 구멍들).
 *   가 환불 답을 기다리는 주문은 등록하지 않는다 · 환불 요청을 읽지 못해도 등록하지 않는다
 *   나 환불 요청이 거절되면 등록이 이어진다 · 돈을 낸 등록이 아무도 모르게 멈추지 않는다(다시 시작하거나 운영자에게 한 번 넘긴다)
 *   다 결제 복귀 · 결과 확인 · 5분 실행이 한꺼번에 와도 같은 도메인을 한 번만 산다
 *   라 환불 답을 기다리는 동안 다 만든 홈페이지를 공개하지 못한다 — 요청한 때로 세어 전액인데 만든 것까지 남는다
 * 글자가 아니라 가짜 DB · 가짜 등록업체로 실제 길을 돌려 본다.
 */
process.env.PERSISTENCE_MODE = "supabase";
process.env.SUPABASE_URL = "https://fake.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-key";

type Row = Record<string, unknown>;
const HOUR = 3_600_000, DAY = 24 * HOUR;
const db: { payment_orders: Row[]; refund_requests: Row[] } = { payment_orders: [], refund_requests: [] };
let refundsDown: null | { status: number; code: string } = null;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** 표 두 개만 아는 가짜 DB — eq · neq · in · gte 를 실제로 거른다 */
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const request = new Request(input, init), url = new URL(request.url);
  assert.equal(url.host, "fake.test", `가짜 DB 밖으로 나갔다: ${url.host}`);
  /* 바꿀 내용을 먼저 다 읽는다 — 아래 거름과 쓰기가 한 번에 끝나야 진짜 DB 처럼 한쪽만 통과한다 */
  const patch = request.method === "PATCH" ? await request.json() as Row : null;
  const table = url.pathname.split("/").pop() as keyof typeof db;
  if (table === "refund_requests" && refundsDown) return json({ code: refundsDown.code, message: "down" }, refundsDown.status);
  if (!db[table]) return json({ code: "PGRST205", message: table }, 404);
  const match = (row: Row) => [...url.searchParams].every(([key, value]) => {
    if (["select", "limit", "order"].includes(key)) return true;
    const cell = String(row[key]), [, op, want] = value.match(/^(eq|neq|gte|in)\.([\s\S]*)$/) ?? assert.fail(`모르는 거름: ${key}=${value}`);
    if (op === "eq") return cell === want;
    if (op === "neq") return cell !== want;
    if (op === "gte") return cell >= want!;
    return want!.slice(1, -1).split(",").map(one => one.replace(/^"|"$/g, "")).includes(cell);
  });
  const rows = db[table].filter(match);
  if (patch) for (const row of rows) Object.assign(row, structuredClone(patch));
  else assert.equal(request.method, "GET", `가짜 DB 가 모르는 일: ${request.method}`);
  if (request.headers.get("accept")?.includes("vnd.pgrst.object")) return rows.length ? json(rows[0]) : json({ code: "PGRST116", details: "The result contains 0 rows", message: "0 rows" }, 406);
  return json(structuredClone(rows));
}) as typeof fetch;

const config: RegistrarConfig = { token: "t", accountId: "a".repeat(32) };
let bought = 0;
/** 가짜 등록업체 — 살 수 있다고 답하고, 등록 요청을 센다 */
const shop = (async (input: string | URL | Request) => {
  const url = String(input);
  if (url.endsWith("/domain-check")) return json({ success: true, result: { domains: [{ name: "flora.com", registrable: true, tier: "standard", pricing: { currency: "USD", registration_cost: "10" } }] } });
  if (url.endsWith("/registrations")) { bought++; return json({ result: { state: "in_progress" } }, 202); }
  return json({ result: { state: "in_progress" } });
}) as typeof fetch;

void (async () => {
  const { startAutoRegistration, pollAutoRegistrations, readAuto } = await import("../lib/landing/domain-registrar");
  const { DOMAIN_REGISTERING_PRODUCT_NAMES, HOMEPAGE_MAKE_PRODUCT_NAME } = await import("../lib/payments/domain");
  const deps = { config, fetcher: shop };
  const errors = console.error, warns = console.warn;
  console.error = () => {}; console.warn = () => {};
  /** 주소를 정한 지 ago 가 지난 결제된 주문 하나와 환불 요청들 */
  const set = (name: string, ago: number, refunds: string[] = []) => {
    const at = new Date(Date.now() - ago).toISOString();
    db.payment_orders = [{ order_id: "a", order_name: name, status: "done", amount: 99_000, customer_email: "owner@example.com", created_at: at, updated_at: new Date().toISOString(),
      opportunity: { domainRequest: { domain: "flora.com", status: "requested", requestedAt: at, registrant: { name: "홍길동", phone: "01012345678", postalCode: "04100", address: "서울 마포구 백범로 1", addressDetail: "2층" } } } }];
    db.refund_requests = refunds.map((status, index) => ({ id: `r${index}`, order_id: "a", status }));
    refundsDown = null; bought = 0;
  };
  const auto = () => readAuto(db.payment_orders[0]!.opportunity as Row)?.state ?? null;

  for (const name of DOMAIN_REGISTERING_PRODUCT_NAMES) {
    set(name, HOUR); assert.equal((await startAutoRegistration("a", deps)).started, true, `${name}: 환불 요청이 없으면 등록한다`); assert.equal(bought, 1);
    // 가 — 답을 기다리는 환불 요청(접수 · 처리 중)
    for (const status of ["received", "processing", "done"]) for (const ago of [HOUR, 3 * DAY]) {
      set(name, ago, ["rejected", status]);
      assert.equal((await startAutoRegistration("a", deps)).reason, "REFUND_ASKED", `${name} · ${status}`);
      await pollAutoRegistrations(deps);
      assert.deepEqual([bought, auto()], [0, null], `${name}: 환불 요청(${status})이 있는 주문을 등록하거나 손댔다`);
    }
    for (const down of [{ status: 500, code: "XX000" }, { status: 404, code: "PGRST205" }]) for (const ago of [HOUR, 3 * DAY]) {
      set(name, ago); refundsDown = down;
      assert.equal((await startAutoRegistration("a", deps)).started, false);
      await pollAutoRegistrations(deps);
      assert.deepEqual([bought, auto()], [0, null], `${name}: 환불 요청을 읽지 못했는데(${down.code}) 등록했다`);
    }
    // 나 — 거절되면 며칠이 지났어도 이어서 등록한다
    set(name, 3 * DAY, ["rejected"]);
    assert.equal((await startAutoRegistration("a", deps)).started, true, `${name}: 거절된 요청이 등록을 막는다`); assert.equal(bought, 1);
    set(name, HOUR, ["rejected"]); await pollAutoRegistrations(deps); assert.equal(bought, 1, `${name}: 시작을 놓친 주문을 5분 실행이 이어받지 않는다`);
    // 이틀이 지나도록 시작하지 못한 주문은 말없이 건너뛰지 않고 운영자에게 한 번 넘긴다
    for (const refunds of [[], ["rejected"]]) {
      set(name, 3 * DAY, refunds);
      assert.equal((await pollAutoRegistrations(deps)).manual, 1, `${name}: 돈을 낸 등록이 아무도 모르게 멈췄다`);
      assert.deepEqual([bought, auto()], [0, "manual"]);
      assert.equal((await pollAutoRegistrations(deps)).manual, 0, `${name}: 같은 주문을 되풀이해 알린다`);
    }
    set(name, 60_000); await pollAutoRegistrations(deps); assert.deepEqual([bought, auto()], [0, null], `${name}: 막 결제한 주문은 결제 길이 맡는다`);
    // 다 — 한꺼번에 와도 한 번만
    set(name, HOUR); await Promise.all([startAutoRegistration("a", deps), startAutoRegistration("a", deps), pollAutoRegistrations(deps), startAutoRegistration("a", deps)]);
    assert.equal(bought, 1, `${name}: 같은 도메인을 ${bought}번 샀다`);
  }
  // 라 — 공개 막기(app/api/projects/[projectId]/landing/publish 가 부르는 한 곳)
  const { homepagePublishBlock } = await import("../lib/payments/homepage-work-orders");
  const make = (work: Row, refunds: string[]) => {
    set(HOMEPAGE_MAKE_PRODUCT_NAME, HOUR, refunds);
    Object.assign(db.payment_orders[0]!, { owner_id: "o", opportunity: { planId: "p", work } });
    return homepagePublishBlock("o", "p");
  };
  const ready = { startedAt: "2027-01-13T00:00:00Z", readyAt: "2027-01-14T00:00:00Z" };
  assert.equal(await make(ready, ["received"]), "HOMEPAGE_REFUND_ASKED", "환불 답을 기다리는 동안 공개된다");
  assert.equal(await make(ready, []), null); assert.equal(await make(ready, ["rejected"]), null, "거절되면 다시 공개할 수 있다");
  assert.equal(await make({}, ["received"]), null, "시작 전이면 손님이 만든 것 — 막지 않는다");
  assert.equal(await make({ ...ready, approvedAt: "2027-01-15T00:00:00Z" }, ["received"]), null, "이미 공개한 홈페이지를 고쳐 올리는 것은 막지 않는다");
  console.error = errors; console.warn = warns;

  // 거절 단추가 멈춰 둔 등록을 다시 시작한다
  const route = readFileSync(new URL("../app/api/admin/refunds/route.ts", import.meta.url), "utf8");
  assert.match(route, /const rejected = await rejectRefundRequest\([^)]*\);[\s\S]{0,160}?scheduleDomainAutoRegistration\(rejected\.orderId\)/, "환불 요청을 거절한 뒤 등록을 이어서 시작한다");
  console.log("rule-domain-money: 통과");
})().catch(error => { console.log(error); process.exit(1); });
