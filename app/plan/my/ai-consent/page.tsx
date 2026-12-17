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
 * 내 설정 › AI 국외 이전 동의 — 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json · 규칙 시험 scripts/rule-sub-v2-rest-my.test.ts): 흰 바탕 + 파란 기운 대표 카드(스위치) 하나.
 *   예전 모양은 참고 앱 '계정 보호 → 앱 잠금' 하위 화면 실측(명세 10 §12-3-b: 회색 바탕 + 흰 카드 스위치 줄).
 * 스위치 · 문구 · 철회 길은 components/ai-consent/AiConsentSetting.tsx.
 */
export default async function AiConsentPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_SUB_SCREENS.aiConsent.title} next={MY_SUB_SCREENS.aiConsent.href} />; notFound(); }
  return <SubScreen id="aiConsent" title={MY_SUB_SCREENS.aiConsent.title} tone="white">
    <AiConsentSwitch />
  </SubScreen>;
}
