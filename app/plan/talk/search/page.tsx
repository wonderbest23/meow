import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { TALK_SEARCH, TALK_SEARCH_TEXT } from "../../../../lib/talk/search";
import { talkPageGate } from "../../../../lib/talk/server";
import { TalkSearch } from "./TalkSearch";

export const metadata: Metadata = { title: "대화 찾기 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 대화 찾기 — ☰ 서랍 이름 옆 돋보기(TalkNav.tsx). 문은 대화 화면과 같다(talkPageGate — 손님에게 열면 로그인한 모든 계정).
 * 찾기는 화면이 POST /api/talk/search 로 묻는다(로그인한 계정의 서버 대화 기록만 · lib/talk/search.ts). 로그인 전이면 로그인 안내, 닫힌 계정이면 없는 화면.
 */
export default async function TalkSearchPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={TALK_SEARCH_TEXT.open} next={TALK_SEARCH.path} />; notFound(); }
  return <TalkSearch />;
}
