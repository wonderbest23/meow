import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { vaultActivityDoor } from "../../../../lib/agent/vault-log-api";
import { agentVaultLogStore } from "../../../../lib/agent/vault-log-server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { VaultActivity } from "../VaultActivity";

export const metadata: Metadata = { title: "금고 사용 기록 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 금고 사용 기록 — 자료 길(/api/agent/access-log)과 같은 문(vaultActivityDoor: 볼 수 있는 계정 · 스위치 · 작업 서버 · 저장소)일 때만(아니면 없는 화면) */
export default async function VaultActivityPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="금고 사용 기록" next="/plan/my/activity" />; notFound(); }
  if (!vaultActivityDoor(gate.sees, agentVaultLogStore() !== null)) notFound();
  return <SubScreen id="activity" title="금고 사용 기록" tone="gray"><VaultActivity /></SubScreen>;
}
