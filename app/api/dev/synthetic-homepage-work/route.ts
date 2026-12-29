// 합성 미리보기 전용(lib/synthetic-preview.ts) — 결제된 '홈페이지 제작 · 관리' 주문을 메모리에 심어 손님 화면과 처리함을 눌러 본다. 운영에서는 404(미들웨어·이 조건 둘 다).
//   ?planId=&wish=        제작을 막 맡긴 주문     ?planId=&kind=care   관리를 막 산 주문
//   ?planId=&step=making  담당자가 만드는 중   &ago=9  9일 전에 결제한 주문(마감이 지난 모습)
//   ?planId=&step=ready   다 만들어 손님이 볼 차례   ?planId=&step=published   손님이 공개한 뒤
import { requireAuthenticatedIdentity } from "../../../../lib/api-auth";
import { seedHomepageWorkRow } from "../../../../lib/payments/homepage-work-orders";
import { HOMEPAGE_CARE_PRODUCT_AMOUNT, HOMEPAGE_CARE_PRODUCT_NAME, HOMEPAGE_MAKE_PRODUCT_AMOUNT, HOMEPAGE_MAKE_PRODUCT_NAME } from "../../../../lib/payments/domain";
import { syntheticPreviewEnabled, syntheticPreviewNotFound } from "../../../../lib/synthetic-preview";

export async function GET(request: Request) {
  if (!syntheticPreviewEnabled()) return syntheticPreviewNotFound();
  const query = new URL(request.url).searchParams, planId = query.get("planId") ?? "", care = query.get("kind") === "care", step = query.get("step");
  const who = await requireAuthenticatedIdentity();
  const now = new Date(Date.now() - (Number(query.get("ago")) || 0) * 86_400_000).toISOString();
  const work = { wish: query.get("wish") ?? "", ...(step ? { startedAt: now } : {}), ...(step && step !== "making" ? { readyAt: now } : {}), ...(step === "published" ? { approvedAt: now } : {}) };
  seedHomepageWorkRow({
    order_id: `syn-${care ? "care" : "make"}-${planId}`, order_name: care ? HOMEPAGE_CARE_PRODUCT_NAME : HOMEPAGE_MAKE_PRODUCT_NAME, status: "done", amount: care ? HOMEPAGE_CARE_PRODUCT_AMOUNT : HOMEPAGE_MAKE_PRODUCT_AMOUNT,
    owner_id: who.userId, guest_token_hash: who.hash, customer_email: null, opportunity: { planId, noticePhone: "01000000000", work }, confirmed_at: now, created_at: now, updated_at: now,
  });
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
