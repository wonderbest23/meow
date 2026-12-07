import type { Metadata } from "next";
import { AiConsentStep } from "../../../components/ai-consent/AiConsentStep";
import { safeNextPath } from "../../../lib/http/safe-next";

/*
 * AI 국외 이전 동의 단계 — 로그인 직후 대화 화면에 들어가기 전에 한 화면. 서버 문(middleware)이 동의 기록 없는 계정을 여기로 보낸다.
 * 돌아갈 곳(next)은 안쪽 주소만 받는다(safeNextPath). 화면은 components/ai-consent/AiConsentStep.tsx.
 */
export const metadata: Metadata = { title: "AI 국외 이전 동의 | 오늘창업", robots: { index: false, follow: false } };

export default async function AiConsentStepPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await searchParams).next;
  return <AiConsentStep next={safeNextPath(Array.isArray(raw) ? raw[0] : raw ?? null)} />;
}
