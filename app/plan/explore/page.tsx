import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AGENT_RECIPES } from "../../../lib/agent/recipes";
import { EXPLORE_TASKS } from "../../../lib/explore/tasks";
import { hubLessons } from "../../../lib/startup-hub/lessons";
import { openPageOn } from "../../../lib/open/open-server";
import { startupInfoAvailable } from "../../../lib/startup-info/config";
import { kstToday } from "../../../lib/startup-info/domain";
import { browseOpen } from "../../../lib/talk/gate";
import { talkPageGate } from "../../../lib/talk/server";
import Explore from "./Explore";
import ReferenceExplore from "./ReferenceExplore";
import { exploreReferenceBoard } from "../../../lib/explore/reference-config";

/* 로그인 전에도 여는 화면이라 검색에 올린다 — 이 아래 나머지 작업 화면은 app/plan/layout.tsx 의 noindex 그대로 */
export const metadata: Metadata = { title: "찾아보기 | 오늘창업", robots: { index: true, follow: true } };
export const dynamic = "force-dynamic";

/*
 * 둘러보기 — 자율 채팅(/plan/talk)에 맡길 수 있는 일감 목록. [시작]을 누르면 채팅이 그 일로 열린다(일감 표: lib/explore/tasks.ts).
 * 문은 자율 채팅과 같다(lib/talk/gate.ts): 꺼져 있거나 열리지 않은 계정이면 없는 화면(404). 로그인 전이면 그대로 둘러본다(browseOpen) — 로그인은 일을 맡길 때 그 일의 주소로 묻는다.
 * 상세 시트의 '직접 하실 일' 번호 목록 — 작업 설명서(lib/agent/recipes.ts)의 customerActions 그대로. 설명서가 없는 일은 목록이 없다(지어내지 않는다).
 */
const SELF_STEPS: Record<string, readonly string[]> = Object.fromEntries(EXPLORE_TASKS.flatMap((task) => {
  const actions = AGENT_RECIPES.find((recipe) => recipe.id === task.recipeId)?.customerActions ?? [];
  return actions.length ? [[task.id, actions]] : [];
}));

export default async function ExplorePage() {
  const gate = await talkPageGate();
  if (!browseOpen(gate)) notFound();
  const people = await openPageOn();
  const lessons = hubLessons(kstToday(new Date()));
  if (!gate.ok) return <Explore selfSteps={SELF_STEPS} startupInfo={startupInfoAvailable()} people={people} lessons={lessons} />;
  // 참고 앱 판(칩 9 · 일감 22) — 운영자 + EXPLORE_REFERENCE_BOARD 일 때만. 아니면 지금 일감 표
  if (gate.sees && exploreReferenceBoard()) return <ReferenceExplore />;
  // 창업 정보의 지원사업 칸 — 켜짐 판정(스위치 + 열쇠 · 설정만 읽는다, 기다림 없음)을 서버가 넘긴다. 꺼져 있으면 그 칸만 없다
  return <Explore selfSteps={SELF_STEPS} startupInfo={startupInfoAvailable()} people={people} lessons={lessons} />;
}
