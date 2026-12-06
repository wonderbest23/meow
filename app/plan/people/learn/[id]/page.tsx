import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { t } from "../../../../../lib/i18n";
import { learnItemHref } from "../../../../../lib/staff-learn/config";
import { staffLearnPageOn } from "../../../../../lib/staff-learn/server";
import { learnIdOk } from "../../../../../lib/staff-learn/store";
import { talkPageGate } from "../../../../../lib/talk/server";
import LearnItemScreen from "./LearnItem";

export const dynamic = "force-dynamic";

/* 가르친 업무 하나 — 문은 업무 가르치기 화면과 같다(스위치 STAFF_LEARN_ENABLED + gate.sees). 번호 모양이 틀리면 없는 화면 */
export default async function LearnItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={t("ko", "learn.title")} next={learnItemHref(id)} />; notFound(); }
  if (!staffLearnPageOn(gate.sees) || !learnIdOk(id)) notFound();
  return <LearnItemScreen id={id} />;
}
