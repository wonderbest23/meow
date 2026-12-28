import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { MY_SUB_SCREENS } from "../../../../lib/prefs/settings-menu";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { HomeWidgetAdd } from "../HomeWidgetAdd";

export const metadata: Metadata = { title: "위젯 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 › 위젯 — 홈 화면 위젯 미리 보기 + [홈 화면에 추가](명세 04 6장 home_widget_add, 실측 2-7 줄 자리).
 * 모양: 2차 시안(사장님 2026-12-17 남은 화면 맞추기 · 값 lib/look/sub-v2-rest-my.json) — 흰 바탕 + 테두리 대표 카드 · 파란 단추(예전에는 앱 잠금 화면의 회색 바탕 + 흰 카드 부품). 미리 보기는 위젯 실제 배치(로고 얼굴 · 이름 · [대화] · [통화] — mobile/android widget_home_2x2.xml. [통화]는 음성 대화를 연다).
 * 구현(다른 길): 아이폰은 앱이 위젯을 붙일 수 없어(운영체제 규칙) 붙이는 순서 안내 세 줄.
 */
export default async function WidgetPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_SUB_SCREENS.widget.title} next={MY_SUB_SCREENS.widget.href} />; notFound(); }
  return <SubScreen id="widget" title={MY_SUB_SCREENS.widget.title} tone="white">
    <HomeWidgetAdd />
  </SubScreen>;
}
