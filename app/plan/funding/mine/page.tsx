import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { myPledges } from "../../../../lib/funding/service";
import { fundingDeps, fundingIdentity } from "../../../../lib/funding/server";
import { FUNDING_COPY } from "../../../../lib/funding/copy";
import MyPledges from "./MyPledges";

export const metadata: Metadata = { title: FUNDING_COPY.meta.mine };
export const dynamic = "force-dynamic";

/* 내 참여 — 스위치가 꺼졌거나 표가 없으면 화면 없음(404) */
export default async function FundingMinePage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  const deps = await fundingDeps();
  if (!deps) notFound();
  const identity = await fundingIdentity();
  if (!identity) return <TalkSideLogin title={FUNDING_COPY.mineTitle} next="/plan/funding/mine" />;
  const { result } = await searchParams;
  return <MyPledges initial={await myPledges(deps, identity.ownerHash)} result={result === "ok" || result === "fail" ? result : null} mode={deps.mode} />;
}
