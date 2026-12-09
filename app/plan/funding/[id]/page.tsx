import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { campaignView } from "../../../../lib/funding/service";
import { fundingDeps, fundingIdentity } from "../../../../lib/funding/server";
import CampaignScreen from "./CampaignScreen";
import { FUNDING_COPY } from "../../../../lib/funding/copy";

export const metadata: Metadata = { title: FUNDING_COPY.meta.campaign };
export const dynamic = "force-dynamic";

/* 모집 화면 — 스위치(FUNDING_REAL_ENABLED)가 꺼졌거나 표가 없으면 화면 없음(404). 공개 · 끝난 모집과 내 모집만 보인다 */
export default async function FundingCampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const deps = await fundingDeps();
  if (!deps) notFound();
  const { id } = await params;
  const identity = await fundingIdentity();
  if (!identity) return <TalkSideLogin title={FUNDING_COPY.campaignTitle} next={`/plan/funding/${encodeURIComponent(id)}`} />;
  const view = await campaignView(deps, id.slice(0, 64), identity.ownerHash);
  if (!view) notFound();
  return <CampaignScreen view={view} mode={view.campaign.chargeMode ?? deps.mode} />;
}
