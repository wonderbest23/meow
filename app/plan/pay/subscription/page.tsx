import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { talkPageGate } from "../../../../lib/talk/server";
import { subEnabled } from "../../../../lib/payments/subscription-config";
import { SubscriptionSheet } from "./SubscriptionSheet";

export const metadata: Metadata = { title: "구독 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 앱 구독 화면 — 대입: 참고 앱 요금제 시트(23 문서 C-11) 모양 + 우리 결제 화면(PlanCheckout)의 앱 결제 순서.
 * IAP_SUB_ENABLED + 운영자일 때만 열린다(그 밖은 없는 화면). 상품 · 가격은 설정(IAP_SUB_PRODUCTS) — 사장님 차례.
 */
export default async function SubscriptionPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="구독" next="/plan/pay/subscription" />; notFound(); }
  if (!gate.operator || !subEnabled()) notFound();
  return <SubscriptionSheet />;
}
