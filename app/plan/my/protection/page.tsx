import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { accountProtectionEnabled } from "../../../../lib/account-protection";
import { talkPageGate } from "../../../../lib/talk/server";
import { Protection } from "../Protection";
import { SubScreen } from "../SubScreen";

export const metadata: Metadata = { title: "계정 보호 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 내 설정 › 계정 보호(2차 시안 2026-12-16 — 흰 바탕 · 상태 카드 + 테두리 줄. 값 lib/look/sub-v2-my.json) — 운영자 + ACCOUNT_PROTECTION_ENABLED 일 때만(아니면 없는 화면) */
export default async function ProtectionPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="계정 보호" next="/plan/my/protection" />; notFound(); }
  if (!gate.operator || !accountProtectionEnabled()) notFound();
  return <SubScreen id="protection" title="계정 보호" tone="white"><Protection /></SubScreen>;
}
