import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { SUPPLY_TERMS_VERSION } from "../../../../lib/funding/domain";
import { campaignView } from "../../../../lib/funding/service";
import { fundingDeps, fundingIdentity } from "../../../../lib/funding/server";
import { FUNDING_COPY } from "../../../../lib/funding/copy";
import CampaignForm, { type FormValue } from "./CampaignForm";

export const metadata: Metadata = { title: FUNDING_COPY.meta.new };
export const dynamic = "force-dynamic";

/* 창업자 — 모집 만들기 · 고치기(?id=, 초안 · 확인 대기만). 스위치가 꺼졌거나 표가 없으면 화면 없음(404) */
export default async function FundingNewPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const deps = await fundingDeps();
  if (!deps) notFound();
  const identity = await fundingIdentity();
  if (!identity) return <TalkSideLogin title={FUNDING_COPY.newTitle} next="/plan/funding/new" />;
  const { id } = await searchParams;
  let initial: FormValue | null = null;
  if (id) {
    const view = await campaignView(deps, id.slice(0, 64), identity.ownerHash);
    if (!view || !view.mine || !["draft", "review"].includes(view.campaign.status)) notFound();
    const c = view.campaign;
    const stored = await deps.store.getCampaign(c.id);
    initial = { id: c.id, title: c.title, summary: c.summary, goalAmount: c.goalAmount, deadline: c.deadline, withdrawalNote: c.withdrawalNote, seller: c.seller, reviewNote: c.reviewNote ?? "",
      supplyAgreed: Boolean(c.supplyAgreedAt && c.supplyTermsVersion === SUPPLY_TERMS_VERSION), hasPayoutAccount: Boolean(stored?.hasPayoutAccount),
      rewards: c.rewards.map((reward) => ({ name: reward.name, price: reward.price, quantity: reward.quantity, shipMonth: reward.shipMonth, delayPromise: reward.delayPromise })) };
  }
  return <CampaignForm initial={initial} limits={{ maxGoal: deps.maxGoal, firstPercent: Math.round(deps.firstPayoutBps / 100), direct: deps.model === "direct" }} />;
}
