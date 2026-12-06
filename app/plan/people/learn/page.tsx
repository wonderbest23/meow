import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { t } from "../../../../lib/i18n";
import { LEARN_HREF } from "../../../../lib/staff-learn/config";
import { staffLearnPageOn } from "../../../../lib/staff-learn/server";
import { talkPageGate } from "../../../../lib/talk/server";
import LearnScreen from "./Learn";

export const dynamic = "force-dynamic";

/*
 * 업무 가르치기(/plan/people/learn) — 직원 연결 2단계 '한 번 보고 따라 하기'(lib/staff-learn).
 * 문은 사람 탭과 같고(lib/talk/gate.ts), 그 위에 스위치 STAFF_LEARN_ENABLED=1(기본 꺼짐) + 문이 준 판정(gate.sees)일 때만. 아니면 없는 화면(404).
 */
export default async function LearnPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={t("ko", "learn.title")} next={LEARN_HREF} />; notFound(); }
  if (!staffLearnPageOn(gate.sees)) notFound();
  return <LearnScreen />;
}
