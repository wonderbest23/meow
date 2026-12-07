import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeviceAccountClaim } from "../../../../../components/device-account-claim";
import { planOwnerKey } from "../../../../../lib/plan-builder/account-linking";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { showcaseRealPaySlot } from "../../../../../lib/explore/showcase-config";
import { createMockShowcaseRepository, memoryShowcaseStorage } from "../../../../../lib/explore/showcase-store";
import { talkPageGate } from "../../../../../lib/talk/server";
import ShowcaseDetail, { SHOWCASE_DETAIL_TITLE } from "./ShowcaseDetail";

export const metadata: Metadata = { title: "사업 구경 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 사업 구경 상세(목업) — 둘러보기와 같은 문(lib/talk/gate.ts). 표에 없는 사업이면 404.
 * 사업은 저장소(lib/explore/showcase-store.ts)로 읽는다 — 서버는 반응을 읽지 않으므로 빈 메모리 저장소로 사업만 찾는다(반응은 화면이 이 기기에서 읽는다).
 */
export default async function ShowcaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await talkPageGate();
  const { id } = await params;
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={SHOWCASE_DETAIL_TITLE} next={`/plan/explore/showcase/${encodeURIComponent(id)}`} />; notFound(); }
  const business = await createMockShowcaseRepository(memoryShowcaseStorage()).get(id);
  if (!business) notFound();
  // 실제 결제 자리(눌리지 않는 '준비 중') — 운영자 + SHOWCASE_REAL_PAY_SLOT 일 때만. 기본 꺼짐
  return <><DeviceAccountClaim account={planOwnerKey(gate.identity.ownerHash)} /><ShowcaseDetail business={business} realSlot={gate.operator && showcaseRealPaySlot()} /></>;
}
