import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { changeOrderRecord, type OrderRecord } from "../lib/payments/order-record";

/*
 * 결제된 주문의 기록은 겹쳐 써도 사라지지 않는다(2026-12-29) — 도메인 등록이 바깥 답을 기다리는 사이 손님이 남긴 수정 요청이
 * 읽어 둔 옛 값으로 덮일 수 있었다. 기록을 고치는 길은 모두 '읽은 때가 그대로일 때만' 쓴다.
 */
const root = new URL("../", import.meta.url).pathname;
type Row = { opportunity: OrderRecord; updated_at: string; status: string };
/** payment_orders 한 줄만 있는 가짜 — between 은 읽고 쓰는 사이에 다른 사람이 고친 것 */
function client(row: Row, between: Array<() => void> = []) {
  const query = (patch?: Partial<Row>) => {
    const want: Record<string, unknown> = {};
    const ok = () => Object.entries(want).every(([key, value]) => key === "order_id" || (row as Record<string, unknown>)[key] === value);
    const chain = {
      select: () => (patch ? Promise.resolve(ok() ? (Object.assign(row, patch), { data: [{ order_id: "a" }], error: null }) : { data: [], error: null }) : chain),
      eq: (key: string, value: unknown) => { want[key] = value; return chain; },
      maybeSingle: async () => { const data = ok() ? structuredClone(row) : null; between.shift()?.(); return { data, error: null }; },
    };
    return chain;
  };
  return { from: () => ({ select: () => query(), update: (patch: Partial<Row>) => query(patch) }) } as unknown as Parameters<typeof changeOrderRecord>[0];
}
const start = (): Row => ({ opportunity: { domainRequest: { domain: "flora.com" }, work: { stage: "ready" } }, updated_at: "2027-01-20T00:00:00.000Z", status: "done" });
const auto = (record: OrderRecord) => ({ ...record, domainRequest: { ...(record.domainRequest as object), auto: { state: "succeeded" } } });

void (async () => {
const row = start();
const edit = () => { row.opportunity = { ...row.opportunity, work: { stage: "revise", note: "전화번호를 크게" } }; row.updated_at = "2027-01-20T00:00:03.000Z"; };
await changeOrderRecord(client(row, [edit]), "a", auto);
assert.deepEqual(row.opportunity, { domainRequest: { domain: "flora.com", auto: { state: "succeeded" } }, work: { stage: "revise", note: "전화번호를 크게" } }, "그 사이 남긴 수정 요청이 남고 등록 상태도 적힌다");
assert.equal(row.updated_at > "2027-01-20T00:00:03.000Z", true, "고친 때가 앞으로만 간다");

const same = start(), before = structuredClone(same);
assert.equal(await changeOrderRecord(client(same), "a", () => null), null); assert.deepEqual(same, before, "고칠 것이 없으면 쓰지 않는다");
const refunded = { ...start(), status: "refunded" }, kept = structuredClone(refunded);
assert.equal(await changeOrderRecord(client(refunded), "a", auto), null); assert.deepEqual(refunded, kept, "환불한 주문은 고치지 않는다");
const busy = start(); let turn = 0;
const always = Array.from({ length: 9 }, () => () => { busy.updated_at = `2027-01-20T00:01:0${turn++}.000Z`; });
await assert.rejects(changeOrderRecord(client(busy, always), "a", auto), /ORDER_RECORD_BUSY/, "끝내 못 쓰면 조용히 넘어가지 않는다");

/* 기록 칸을 직접 덮어쓰는 길이 새로 생기지 않는다 — 읽은 때를 견주는 한 곳(order-record)과, 계정을 지우는 길 · 묶음 환불 표시만 */
const files = (dir: string): string[] => readdirSync(join(root, dir), { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(`${dir}/${entry.name}`) : /\.ts$/.test(entry.name) ? [`${dir}/${entry.name}`] : []);
const direct = [...files("lib"), ...files("app/api")].filter(path => {
  const text = readFileSync(join(root, path), "utf8");
  return text.includes("payment_orders") && /\.update\((?:(?!\)\s*\n?\s*\.eq)[\s\S]){0,260}?\bopportunity\b/.test(text);
}).sort();
assert.deepEqual(direct, ["lib/account-delete.ts", "lib/payments/order-record.ts", "lib/payments/refund-execution.ts"], "주문 기록은 lib/payments/order-record.ts 로 고친다");
/* 환불을 요청한 주문의 도메인은 저절로 등록하지 않는다 — 등록은 되돌릴 수 없는 돈이다(2026-12-29). 맡은 표시(claimAuto)보다 먼저 본다 */
const registrar = readFileSync(join(root, "lib/landing/domain-registrar.ts"), "utf8"), begin = registrar.slice(registrar.indexOf("export async function startAutoRegistration"), registrar.indexOf("export async function pollAutoRegistrations"));
const asked = begin.indexOf("if (await refundAsked(orderId)) return { started: false");
assert.equal(asked > 0 && asked < begin.indexOf("claimAuto(") && asked < begin.indexOf("setAutoRenew(") && asked < begin.indexOf("registerDomain("), true, "환불 요청을 먼저 확인하고 등록 · 자동 갱신을 시작한다");
console.log("rule-order-record: 통과");
})();
