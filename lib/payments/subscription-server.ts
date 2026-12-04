import { NextResponse } from "next/server";
import { isEditorPreviewAccount } from "../landing/editor-preview";
import { getServerSupabase } from "../persistence";
import { subEnabled, subProducts } from "./subscription-config";
import { supabaseSubStore, type SubscriptionStore } from "./subscription-store";
import type { SubDeps, SubReply } from "./subscription-service";

/* 앱 구독 길(app/api/payments/iap/subscription*)이 쓰는 서버 준비물 — 스위치 · 운영자 판정 · 운영 DB 저장소 · 설정 상품 */
export function subscriptionStoreFromEnv(): SubscriptionStore | null {
  const db = getServerSupabase();
  return db ? supabaseSubStore(db) : null;
}
export function subDeps(): SubDeps {
  return { enabled: subEnabled(), isOperator: (email) => isEditorPreviewAccount(email), store: subscriptionStoreFromEnv(), products: subProducts(), now: () => Date.now() };
}
export function subJson(reply: SubReply) {
  return NextResponse.json(reply.body, { status: reply.status, headers: { "Cache-Control": "no-store" } });
}
