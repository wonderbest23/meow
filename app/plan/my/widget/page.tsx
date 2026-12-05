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
 * 구현(대입): 화면 모양은 앱 잠금 화면(회색 바탕 + 흰 카드)과 같은 부품. 미리 보기는 위젯 실제 배치(얼굴 · 이름 · [대화] · [통화]).
 * 구현(다른 길): 아이폰은 앱이 위젯을 붙일 수 없어(운영체제 규칙) 붙이는 순서 안내 세 줄.
 */
export default async function WidgetPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_SUB_SCREENS.widget.title} next={MY_SUB_SCREENS.widget.href} />; notFound(); }
  return <SubScreen id="widget" title={MY_SUB_SCREENS.widget.title} tone="gray">
    <HomeWidgetAdd />
  </SubScreen>;
}
