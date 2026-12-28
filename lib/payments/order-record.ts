import type { getServerSupabase } from "../persistence";

/*
 * 결제된 주문의 기록(payment_orders.opportunity)을 고치는 한 곳 — 한 주문의 이 칸에 도메인 등록 상태 · 맡긴 일 · 연락처가 함께 들어 있다.
 * 읽어 둔 값을 통째로 다시 쓰면 그 사이 손님이 남긴 수정 요청이나 운영자가 남긴 완료 표시가 사라진다(도메인 등록은 바깥 답을 몇 초씩 기다린다).
 * 그래서 쓰기 직전에 새로 읽고, 읽은 때(updated_at)가 그대로일 때만 쓰고, 바뀌었으면 다시 읽어 고친다. 규칙 시험: scripts/rule-order-record.test.ts
 */
type Client = NonNullable<ReturnType<typeof getServerSupabase>>;
export type OrderRecord = Record<string, unknown>;
const TRIES = 5;

/** change 가 null 을 돌려주면 쓰지 않는다. 쓴 기록을 돌려주고, 결제된 주문이 아니거나 쓰지 않았으면 null */
export async function changeOrderRecord(client: Client, orderId: string, change: (record: OrderRecord) => OrderRecord | null): Promise<OrderRecord | null> {
  for (let turn = 0; turn < TRIES; turn++) {
    const { data, error } = await client.from("payment_orders").select("opportunity, updated_at").eq("order_id", orderId).eq("status", "done").maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const row = data as { opportunity: OrderRecord | null; updated_at: string };
    const next = change(row.opportunity ?? {});
    if (!next) return null;
    const at = new Date(Math.max(Date.now(), Date.parse(row.updated_at) + 1)).toISOString();
    const saved = await client.from("payment_orders").update({ opportunity: next, updated_at: at }).eq("order_id", orderId).eq("status", "done").eq("updated_at", row.updated_at).select("order_id");
    if (saved.error) throw saved.error;
    if (saved.data?.length) return next;
  }
  throw new Error("ORDER_RECORD_BUSY");
}
