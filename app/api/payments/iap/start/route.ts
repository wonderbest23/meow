import { NextResponse } from "next/server";

export const runtime = "nodejs";

/*
 * 앱 인앱결제 시작 — 닫혀 있다. 앱에서 팔던 사업계획서가 2026-12-27 무료가 되어 앱에서 파는 상품이 없다(lib/payments/iap-products.ts).
 * 예전 화면을 열어 둔 앱이 부르면 스토어 결제창을 띄우지 않고 무료라고 알린다. 이미 결제한 영수증은 /api/payments/iap/complete 가 받는다.
 */
export async function POST() {
  return NextResponse.json({ error: "product_closed", message: "사업계획서는 이제 무료예요. 결제 없이 대화에서 바로 만들 수 있어요." }, { status: 410, headers: { "Cache-Control": "private, no-store" } });
}
