import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { accountProtectionEnabled } from "../../../../../lib/account-protection";
import { talkPageGate } from "../../../../../lib/talk/server";
import { SubScreen } from "../../SubScreen";
import { TwoFactor } from "../../TwoFactor";

export const metadata: Metadata = { title: "2단계 인증 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 계정 보호 › 2단계 인증 — 운영자 + ACCOUNT_PROTECTION_ENABLED 일 때만. 흰 바탕(명세 23 C-5 surfaceScreen) */
export default async function TwoFactorPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="2단계 인증" next="/plan/my/protection/two-factor" />; notFound(); }
  if (!gate.operator || !accountProtectionEnabled()) notFound();
  return <SubScreen id="two-factor" title="2단계 인증" tone="white" back={{ href: "/plan/my/protection", label: "계정 보호로 돌아가기" }}><TwoFactor /></SubScreen>;
}
