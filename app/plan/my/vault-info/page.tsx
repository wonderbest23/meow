import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { talkPageGate } from "../../../../lib/talk/server";
import { vaultInfoScreen } from "../../../../lib/vault-info/actions";
import { vaultInfoEnabled } from "../../../../lib/vault-info/config";
import { vaultInfoContext } from "../../../../lib/vault-info/server";
import { ActionPanel } from "../ActionPanel";
import { SubScreen } from "../SubScreen";

export const metadata: Metadata = { title: "금고 · 주소 · 전화 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 내 설정 › 금고의 주소 · 전화번호 · 카드 이름표 — 운영자만 + VAULT_INFO_ENABLED(기본 꺼짐). 바탕은 회색(하위 화면 실측 2-7-2) */
export default async function VaultInfoPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="금고" next="/plan/my/vault-info" />; notFound(); }
  if (!gate.operator || !vaultInfoEnabled()) notFound();
  const ctx = await vaultInfoContext(gate.identity);
  return <SubScreen id="vault-info" title="금고" tone="gray">
    <ActionPanel id="vault-info" endpoint="/api/vault-info" initial={vaultInfoScreen(await ctx.store.read(ctx.owner))} />
  </SubScreen>;
}
