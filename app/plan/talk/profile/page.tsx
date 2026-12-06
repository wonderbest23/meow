import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { memoryItem } from "../../../../lib/talk/memory";
import { talkMemoryServer } from "../../../../lib/talk/memory-server";
import { talkPageGate } from "../../../../lib/talk/server";
import { WAIT_SCREEN_HREF, waitEnabled } from "../../../../lib/wait/config";
import { TalkLogin } from "../TalkLogin";
import { TalkProfile } from "./TalkProfile";

export const metadata: Metadata = { title: "오늘창업 · 기억 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 대화 상대 프로필 — 참고 앱 실측(10 문서 12-2): 대화 머리줄 가운데를 누르면 열린다. 따로 '기억 화면'은 없고 이 프로필의 셋째 칸이 기억이다.
 * 문: 자율 채팅의 문(talkPageGate) + 기억 스위치(TALK_MEMORY_ENABLED) + 운영자 — 하나라도 아니면 없는 화면(404), 로그인 전이면 로그인 안내.
 * 첫 쪽(최신 30개)은 여기서 읽어 넘기고, 다음 쪽은 화면이 /api/talk/memories?cursor= 로 받는다.
 * 기다림 문(TALK_WAIT_ENABLED)이 켜져 있으면 '예약한 작업' 칸에 기다리는 일 화면 링크 한 줄(app/plan/talk/waits).
 */
export default async function TalkProfilePage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkLogin />; notFound(); }
  const memory = talkMemoryServer({ operator: gate.sees });
  if (!memory) notFound();
  const first = await memory.list(gate.identity.ownerHash, {});
  return <TalkProfile initial={first ? { items: first.items.map(memoryItem), next: first.nextCursor } : null} now={Date.now()} waitsHref={waitEnabled() ? WAIT_SCREEN_HREF : null} />;
}
