import { getServerSupabase } from "../persistence";

/**
 * 환불 요청 접수함.
 * 사용자: 결제 완료(done) 주문에 대해 사유와 함께 접수.
 * 어드민: received → processing(카드 취소 중) → done(환불 완료) | rejected(거절).
 * 실제 환급과 상태 변경은 refund-execution.ts 가 맡는다 — 여기는 읽기와 접수만.
 */

export type RefundStatus = "received" | "processing" | "done" | "rejected";

export interface RefundRequest {
  id: string;
  createdAt: string;
  updatedAt: string;
  ownerId: string;
  customerEmail: string;
  orderId: string;
  orderName: string;
  amount: number;
  reason: string;
  status: RefundStatus;
  adminNote: string;
}

function mapRow(row: Record<string, unknown>): RefundRequest {
  return {
    id: String(row.id ?? ""),
    createdAt: String(row.created_at ?? ""),
    updatedAt: String(row.updated_at ?? ""),
    ownerId: String(row.owner_id ?? ""),
    customerEmail: String(row.customer_email ?? ""),
    orderId: String(row.order_id ?? ""),
    orderName: String(row.order_name ?? ""),
    amount: Number(row.amount ?? 0),
    reason: String(row.reason ?? ""),
    status: (String(row.status ?? "received") as RefundStatus),
    adminNote: String(row.admin_note ?? ""),
  };
}

/**
 * 테이블 미생성(마이그레이션 전) 오류인지 — 오류 코드로만 본다. 예전엔 메시지에 표 이름만 있어도(권한·칸 오류 포함)
 * '환불 요청 없음'으로 보여 환불 단추가 다시 나왔다.
 */
function isMissingTable(error: { code?: string; message?: string } | null): boolean {
  return error?.code === "42P01" || error?.code === "PGRST205";
}

export async function listMyRefundRequests(ownerId: string): Promise<RefundRequest[]> {
  const supabase = getServerSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("refund_requests")
    .select("*")
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: false });
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  return (data ?? []).map((row) => mapRow(row));
}

export async function createRefundRequest(input: {
  ownerId: string;
  customerEmail: string;
  orderId: string;
  orderName: string;
  amount: number;
  reason: string;
}): Promise<RefundRequest> {
  const supabase = getServerSupabase();
  if (!supabase) throw new Error("REFUND_STORE_UNAVAILABLE");
  const { data, error } = await supabase
    .from("refund_requests")
    .insert({
      owner_id: input.ownerId,
      customer_email: input.customerEmail,
      order_id: input.orderId,
      order_name: input.orderName,
      amount: input.amount,
      reason: input.reason,
    })
    .select("*")
    .single();
  if (error) {
    if (error.message?.includes("duplicate") || error.code === "23505") throw new Error("REFUND_ALREADY_REQUESTED");
    if (isMissingTable(error)) throw new Error("REFUND_STORE_UNAVAILABLE");
    throw error;
  }
  return mapRow(data as Record<string, unknown>);
}

export async function listAllRefundRequests(): Promise<RefundRequest[]> {
  const supabase = getServerSupabase();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("refund_requests")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  return (data ?? []).map((row) => mapRow(row));
}

export async function getRefundRequest(id: string): Promise<RefundRequest | null> {
  const supabase = getServerSupabase();
  if (!supabase) return null;
  const { data, error } = await supabase.from("refund_requests").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  return data ? mapRow(data as Record<string, unknown>) : null;
}

/** 이 주문에 거절되지 않은 환불 요청이 있는가 — 있으면 되돌릴 수 없는 돈(도메인 등록)을 새로 쓰지 않는다. 읽지 못하면(표가 안 보일 때도) 던진다 — 모르고 쓰지 않게 */
export async function refundAsked(orderId: string): Promise<boolean> {
  const supabase = getServerSupabase();
  if (!supabase) return false;
  const { data, error } = await supabase.from("refund_requests").select("id").eq("order_id", orderId).neq("status", "rejected").limit(1);
  if (error) throw error;
  return Boolean(data?.length);
}

/** 접수 상태(대기) 건수 — 대시보드용. 테이블 없으면 null. */
export async function countPendingRefundRequests(): Promise<number | null> {
  const supabase = getServerSupabase();
  if (!supabase) return null;
  const { count, error } = await supabase
    .from("refund_requests")
    .select("id", { count: "exact", head: true })
    .eq("status", "received");
  if (error || count === null) return null;
  return count;
}
