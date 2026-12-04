import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { talkPageGate } from "../../../lib/talk/server";
import Talk from "./Talk";
import { talkMemoryServer } from "../../../lib/talk/memory-server";
import { TalkMemoryProvider } from "./talk-memory";
import { talkProfileOn } from "../../../lib/talk/profile-server";
import { TalkProfileProvider } from "./talk-profile";
import { TalkLogin } from "./TalkLogin";

export const metadata: Metadata = { title: "오늘창업과 대화 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 자율 채팅 — 하나의 열린 대화로 사업 정리 · 계획서 · 대행까지(docs/자율-채팅-2026-12-04.md). 기존 /plan/studio 는 그대로 둔다.
 * 문(lib/talk/gate.ts): 환경값 TALK_ENABLED 가 "1" 이고 운영자 계정일 때만 열린다(TALK_OPEN_TO_ALL 이 "1" 이면 로그인 손님도). 꺼져 있거나 열리지 않은 계정이면 없는 화면(404), 로그인 전이면 로그인 안내.
 * 들어오는 길: 메뉴 첫 줄 '대화' · 운영자의 첫 화면(lib/talk/entry.ts).
 */
export default async function TalkPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkLogin />; notFound(); }
  // 기억(TALK_MEMORY_ENABLED + 운영자)이 켜져 있으면 떠날 때 대화 한 덩어리를 정리한다.
  // 프로필(운영자 + 기억 또는 예약 스위치 — lib/talk/profile-server.ts)이 켜져 있으면 머리줄 가운데가 프로필 링크가 된다
  return <TalkProfileProvider on={Boolean(talkProfileOn({ operator: gate.operator }))}><TalkMemoryProvider on={Boolean(talkMemoryServer({ operator: gate.operator }))}><Talk /></TalkMemoryProvider></TalkProfileProvider>;
}
