import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { creditConfig } from "../../../../lib/credits/config";
import { creditHeads } from "../../../../lib/credits/heads";
import { talkCreditMeter } from "../../../../lib/credits/server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { Credits, CREDITS_TITLE } from "./Credits";

export const metadata: Metadata = { title: "사용량 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 › 사용량(대화 크레딧) — 사용량 카드 아래 줄(실측 2-7-1 '초기화 쿠폰 줄')을 누르면 오는 화면.
 * 문: 자율 채팅과 같은 문 + TALK_CREDITS_ENABLED · 숫자 설정 · 운영자(아니면 404). 값은 GET /api/talk/credits 와 같은 heads(lib/credits/heads.ts).
 * ?sheet=plans 면 요금제 시트를 연 채로(대화의 '다 썼어요' 띠 [요금제 보기]).
 */
export default async function CreditsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={CREDITS_TITLE} next="/plan/my/credits" />; notFound(); }
  const meter = talkCreditMeter(gate.operator), config = creditConfig();
  if (!meter || !config) notFound();
  const loaded = await meter.state(gate.identity.userId).catch(() => null);
  const query = await searchParams;
  return <SubScreen id="credits" title={CREDITS_TITLE} tone="white">
    <Credits initial={loaded ? creditHeads(loaded.state, loaded.settings, config, new Date()) : null} openPlans={query.sheet === "plans"} />
  </SubScreen>;
}
