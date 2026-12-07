import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeviceAccountClaim } from "../../../components/device-account-claim";
import { planOwnerKey } from "../../../lib/plan-builder/account-linking";
import { TalkSideLogin } from "../../../components/talk-side-screen";
import { AGENT_RECIPES } from "../../../lib/agent/recipes";
import { EXPLORE_TASKS } from "../../../lib/explore/tasks";
import { talkPageGate } from "../../../lib/talk/server";
import Explore from "./Explore";
import { EXPLORE_TITLE } from "./ExploreHead";
import ReferenceExplore from "./ReferenceExplore";
import { exploreReferenceBoard } from "../../../lib/explore/reference-config";

export const metadata: Metadata = { title: "둘러보기 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 둘러보기 — 자율 채팅(/plan/talk)에 맡길 수 있는 일감 목록. [시작]을 누르면 채팅이 그 일로 열린다(일감 표: lib/explore/tasks.ts).
 * 문은 자율 채팅과 같다(lib/talk/gate.ts): 꺼져 있거나 운영자 계정이 아니면 없는 화면(404), 로그인 전이면 로그인 안내 — [시작]이 닿는 곳이 닫혀 있으면 이 화면도 닫는다.
 * 상세 시트의 '직접 하실 일' 번호 목록 — 작업 설명서(lib/agent/recipes.ts)의 customerActions 그대로. 설명서가 없는 일은 목록이 없다(지어내지 않는다).
 */
const SELF_STEPS: Record<string, readonly string[]> = Object.fromEntries(EXPLORE_TASKS.flatMap((task) => {
  const actions = AGENT_RECIPES.find((recipe) => recipe.id === task.recipeId)?.customerActions ?? [];
  return actions.length ? [[task.id, actions]] : [];
}));

export default async function ExplorePage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={EXPLORE_TITLE} next="/plan/explore" />; notFound(); }
  // 참고 앱 판(칩 9 · 일감 22) — 운영자 + EXPLORE_REFERENCE_BOARD 일 때만. 아니면 지금 일감 표
  if (gate.sees && exploreReferenceBoard()) return <ReferenceExplore />;
  return <><DeviceAccountClaim account={planOwnerKey(gate.identity.ownerHash)} /><Explore selfSteps={SELF_STEPS} /></>;
}
