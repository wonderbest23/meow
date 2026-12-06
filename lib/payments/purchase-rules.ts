import { NextResponse } from "next/server";
import { loadPlanState } from "../plan-builder/plan-server-store";
import { paidPlanEntitlement } from "./plan-orders";

/** 지금 내 목록에 있는(내 소유 · 지우지 않은) 문서가 아니면 화면에 보일 응답, 맞으면 null */
export async function planNotInMyList(planId: string, ownerHash: string): Promise<NextResponse | null> {
  const state = await loadPlanState(ownerHash);
  if (state.plans.some((p) => p.id === planId)) return null;
  return NextResponse.json({ error: "not_found", message: "이 문서를 찾을 수 없습니다. 내 사업 목록에 있는 문서만 결제할 수 있어요." }, { status: 404 });
}

/*
 * 계획서를 지금 살 수 있는지 — 웹 카드 결제(prepare)와 앱 인앱결제(iap)가 같은 규칙을 쓴다.
 * 묶음 · 홈페이지 단독 상품은 2026-12-05 판매를 마쳤다(홈페이지는 무료). 살 수 없으면 화면에 보일 응답을, 살 수 있으면 null 을 돌려준다.
 */
export async function purchaseBlocked(product: "plan", planId: string, identity: { userId: string; hash: string }): Promise<NextResponse | null> {
  /*
   * 먼저 지금 내 목록에 있는 문서인지 본다(내 소유 · 지우지 않은 문서).
   * 예전엔 '이미 산 것인지'만 봐서, 지운 문서나 남의 문서 번호로도 결제가 열렸다.
   * 앱 결제 완료(app/api/payments/iap/complete)가 하던 확인과 같다. loadPlanState 는 지운 문서를 빼고 돌려준다.
   */
  void product;
  const missing = await planNotInMyList(planId, identity.hash);
  if (missing) return missing;
  const ent = await paidPlanEntitlement(identity.userId);
  if (ent.allAccess || ent.planIds.has(planId)) {
    return NextResponse.json({ error: "already_paid", message: "이미 이 사업계획서는 열려 있습니다." }, { status: 409 });
  }
  return null;
}
