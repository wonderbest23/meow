import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { vaultActivityEnabled } from "../../../../lib/agent/vault-activity-view";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { VaultActivity } from "../VaultActivity";

export const metadata: Metadata = { title: "금고 사용 기록 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 금고 사용 기록 — 운영자 + AGENT_VAULT_LOG_ENABLED 일 때만(아니면 없는 화면). 자료는 화면이 /api/agent/access-log 에서 읽는다(#614) */
export default async function VaultActivityPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="금고 사용 기록" next="/plan/my/activity" />; notFound(); }
  if (!gate.operator || !vaultActivityEnabled()) notFound();
  return <SubScreen id="activity" title="금고 사용 기록" tone="gray"><VaultActivity /></SubScreen>;
}
