import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../components/talk-side-screen";
import { talkPageGate } from "../../../lib/talk/server";
import Explore, { EXPLORE_TITLE } from "./Explore";

export const metadata: Metadata = { title: "둘러보기 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 둘러보기 — 자율 채팅(/plan/talk)에 맡길 수 있는 일감 목록. [시작]을 누르면 채팅이 그 일로 열린다(일감 표: lib/explore/tasks.ts).
 * 문은 자율 채팅과 같다(lib/talk/gate.ts): 꺼져 있거나 운영자 계정이 아니면 없는 화면(404), 로그인 전이면 로그인 안내 — [시작]이 닿는 곳이 닫혀 있으면 이 화면도 닫는다.
 */
export default async function ExplorePage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={EXPLORE_TITLE} next="/plan/explore" />; notFound(); }
  return <Explore />;
}
