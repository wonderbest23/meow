import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { accountSecurityScreen } from "../../../../lib/account-security/actions";
import { accountSecurityEnabled } from "../../../../lib/account-security/config";
import { accountSecurityContext } from "../../../../lib/account-security/server";
import { talkPageGate } from "../../../../lib/talk/server";
import { ActionPanel } from "../ActionPanel";
import { SubScreen } from "../SubScreen";

export const metadata: Metadata = { title: "계정 보호 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 내 설정 › 계정 보호 — 명세 10 의 12-3 허브 자리(회색 바탕 · 흰 카드 · 줄). 운영자만 + ACCOUNT_SECURITY_ENABLED(기본 꺼짐) */
export default async function AccountSecurityPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="계정 보호" next="/plan/my/account-security" />; notFound(); }
  if (!gate.operator || !accountSecurityEnabled()) notFound();
  const ctx = await accountSecurityContext(gate.identity);
  const initial = accountSecurityScreen(await ctx.store.read(ctx.owner), await ctx.sessions.list(ctx.userId), ctx.sessionId, ctx.now);
  return <SubScreen id="account-security" title="계정 보호" tone="gray">
    <ActionPanel id="account-security" endpoint="/api/account-security" initial={initial} />
  </SubScreen>;
}
