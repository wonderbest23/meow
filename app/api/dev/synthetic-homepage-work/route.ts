// 합성 미리보기 전용(lib/synthetic-preview.ts) — 결제된 '홈페이지 대신 만들기 · 한 달 관리' 주문을 메모리에 심어 손님 화면과 처리함을 눌러 본다. 운영에서는 404(미들웨어·이 조건 둘 다).
import { requireAuthenticatedIdentity } from "../../../../lib/api-auth";
import { seedHomepageWorkRow } from "../../../../lib/payments/homepage-work-orders";
import { HOMEPAGE_CARE_PRODUCT_AMOUNT, HOMEPAGE_CARE_PRODUCT_NAME, HOMEPAGE_MAKE_PRODUCT_AMOUNT, HOMEPAGE_MAKE_PRODUCT_NAME } from "../../../../lib/payments/domain";
import { syntheticPreviewEnabled, syntheticPreviewNotFound } from "../../../../lib/synthetic-preview";

export async function GET(request: Request) {
  if (!syntheticPreviewEnabled()) return syntheticPreviewNotFound();
  const query = new URL(request.url).searchParams, planId = query.get("planId") ?? "", care = query.get("kind") === "care";
  const who = await requireAuthenticatedIdentity();
  const now = new Date().toISOString();
  seedHomepageWorkRow({
    order_id: `syn-${care ? "care" : "make"}-${planId}`, order_name: care ? HOMEPAGE_CARE_PRODUCT_NAME : HOMEPAGE_MAKE_PRODUCT_NAME, status: "done", amount: care ? HOMEPAGE_CARE_PRODUCT_AMOUNT : HOMEPAGE_MAKE_PRODUCT_AMOUNT,
    owner_id: who.userId, guest_token_hash: who.hash, customer_email: null, opportunity: { planId, noticePhone: "01000000000", work: { wish: query.get("wish") ?? "" } }, confirmed_at: now, created_at: now, updated_at: now,
  });
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
