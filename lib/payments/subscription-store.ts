import type { SupabaseClient } from "@supabase/supabase-js";

/*
 * 앱 구독 이용 권한 저장소 — 메모리(시험) · Supabase(app_subscriptions, 20261207150200). 시험: scripts/app-subscription.test.ts
 * 한 줄 = 스토어 구독 한 건(아이폰 원래 거래 번호 / 안드로이드 구매 토큰 sha256). 갱신 · 만료는 같은 줄을 고친다.
 * 이용 중 = status 가 active · grace(결제 유예 — 애플 · 구글 모두 유예 중에는 이용을 이어 준다) 이고 만료 시각 전.
 */
export type SubStatus = "active" | "grace" | "retry" | "expired" | "revoked" | "pending";
export type Entitlement = {
  platform: "ios" | "android";
  originalId: string;
  userId: string;
  productId: string;
  storeProduct: string;
  status: SubStatus;
  expiresAt: string | null;
  autoRenew: boolean;
  environment: string;
  updatedAt: string;
};
export interface SubscriptionStore {
  save(entitlement: Entitlement): Promise<void>;
  find(platform: Entitlement["platform"], originalId: string): Promise<Entitlement | null>;
  forUser(userId: string): Promise<Entitlement[]>;
}

/** 지금 이용 중인 구독 하나(만료가 가장 늦은 것) — 없으면 null */
export function activeEntitlement(rows: Entitlement[], now: number): Entitlement | null {
  const live = rows.filter((row) => (row.status === "active" || row.status === "grace") && (!row.expiresAt || Date.parse(row.expiresAt) > now));
  return live.sort((a, b) => Date.parse(b.expiresAt ?? "9999") - Date.parse(a.expiresAt ?? "9999"))[0] ?? null;
}

export function memorySubStore(): SubscriptionStore & { rows: Entitlement[] } {
  const rows: Entitlement[] = [];
  return {
    rows,
    async save(entitlement) {
      const at = rows.findIndex((row) => row.platform === entitlement.platform && row.originalId === entitlement.originalId);
      if (at >= 0) rows[at] = { ...entitlement }; else rows.push({ ...entitlement });
    },
    async find(platform, originalId) { const row = rows.find((item) => item.platform === platform && item.originalId === originalId); return row ? { ...row } : null; },
    async forUser(userId) { return rows.filter((row) => row.userId === userId).map((row) => ({ ...row })); },
  };
}

type Row = { platform: "ios" | "android"; original_id: string; user_id: string; product_id: string; store_product: string; status: SubStatus; expires_at: string | null; auto_renew: boolean; environment: string; updated_at: string };
const toEntitlement = (row: Row): Entitlement => ({ platform: row.platform, originalId: row.original_id, userId: row.user_id, productId: row.product_id, storeProduct: row.store_product, status: row.status, expiresAt: row.expires_at, autoRenew: row.auto_renew, environment: row.environment, updatedAt: row.updated_at });
const COLUMNS = "platform,original_id,user_id,product_id,store_product,status,expires_at,auto_renew,environment,updated_at";

export function supabaseSubStore(db: SupabaseClient): SubscriptionStore {
  const check = (error: { message?: string } | null) => { if (error) throw new Error("app_subscriptions 저장소 오류"); };
  return {
    async save(e) {
      const { error } = await db.from("app_subscriptions").upsert({ platform: e.platform, original_id: e.originalId, user_id: e.userId, product_id: e.productId, store_product: e.storeProduct, status: e.status, expires_at: e.expiresAt, auto_renew: e.autoRenew, environment: e.environment, updated_at: e.updatedAt }, { onConflict: "platform,original_id" });
      check(error);
    },
    async find(platform, originalId) {
      const { data, error } = await db.from("app_subscriptions").select(COLUMNS).eq("platform", platform).eq("original_id", originalId).maybeSingle();
      check(error);
      return data ? toEntitlement(data as Row) : null;
    },
    async forUser(userId) {
      const { data, error } = await db.from("app_subscriptions").select(COLUMNS).eq("user_id", userId);
      check(error);
      return ((data ?? []) as Row[]).map(toEntitlement);
    },
  };
}

const MISSING = new Set(["PGRST205", "42P01"]);
/** 회원 탈퇴 — 그 계정의 구독 줄을 지운다(스토어 구독 자체는 손님이 스토어에서 해지 — 화면 안내). 표가 없으면(운영 적용 전) 0 */
export async function removeSubscriptionRows(db: SupabaseClient, userId: string): Promise<number> {
  const { error, count } = await db.from("app_subscriptions").delete({ count: "exact" }).eq("user_id", userId);
  if (error && !MISSING.has(error.code ?? "")) throw new Error("app_subscriptions 삭제 실패");
  return error ? 0 : count ?? 0;
}
