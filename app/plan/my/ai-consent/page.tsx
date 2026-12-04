import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { AiConsentSwitch } from "../../../../components/ai-consent/AiConsentSetting";
import { MY_SUB_SCREENS } from "../../../../lib/prefs/settings-menu";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";

export const metadata: Metadata = { title: "AI 국외 이전 동의 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 › AI 국외 이전 동의 — 참고 앱 '계정 보호 → 앱 잠금' 하위 화면 실측(명세 10 §12-3-b): 회색 바탕 + 흰 카드 스위치 줄 하나.
 * 스위치 · 문구 · 철회 길은 components/ai-consent/AiConsentSetting.tsx.
 */
export default async function AiConsentPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_SUB_SCREENS.aiConsent.title} next={MY_SUB_SCREENS.aiConsent.href} />; notFound(); }
  return <SubScreen id="aiConsent" title={MY_SUB_SCREENS.aiConsent.title} tone="gray">
    <AiConsentSwitch />
  </SubScreen>;
}
