import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeviceAccountClaim } from "../../../../../components/device-account-claim";
import { planOwnerKey } from "../../../../../lib/plan-builder/account-linking";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { talkPageGate } from "../../../../../lib/talk/server";
import PersonLevel, { LEVEL_TITLE } from "./PersonLevel";

export const metadata: Metadata = { title: "정보 공개 범위 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 공개 범위 단계(/plan/people/<번호>/level) — 참고 앱 실측 명세 10 §12-4. 문은 사람 탭과 같다(꺼져 있거나 운영자가 아니면 404, 로그인 전이면 로그인 안내) */
export default async function PersonLevelPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={LEVEL_TITLE} next="/plan/people" />; notFound(); }
  const { id } = await params;
  return <><DeviceAccountClaim account={planOwnerKey(gate.identity.ownerHash)} /><PersonLevel id={decodeURIComponent(id)} /></>;
}
