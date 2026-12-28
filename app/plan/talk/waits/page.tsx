import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { talkIdentity } from "../../../../lib/talk/server";
import { waitEnabled } from "../../../../lib/wait/config";
import { waitScreen, waitScreenGate } from "../../../../lib/wait/screen";
import { waitStoreServer } from "../../../../lib/wait/server";
import { TalkLogin } from "../TalkLogin";
import { TalkWaits } from "./TalkWaits";

export const metadata: Metadata = { title: "대기 중인 작업 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 기다리는 일 — 무엇을 · 언제까지 · 몇 번 확인했나 · [그만두기] + 알림 줄(lib/wait/screen.ts). 기기 알림 · 메일 · 앱 안 알림이 여는 곳.
 * 문: TALK_WAIT_ENABLED 가 꺼져 있으면 없는 화면(404). 켜져 있으면 로그인한 모든 계정 · 로그인 전이면 로그인 안내. AI 를 부르지 않는다.
 * 프로필의 '예약한 작업' 칸에서 링크 한 줄로 들어온다(그 칸은 다른 작업이 고치는 중이라 따로 화면).
 */
export default async function TalkWaitsPage() {
  if (!waitEnabled()) notFound();
  const gate = waitScreenGate(await talkIdentity());
  if (!gate.ok) return <TalkLogin />;
  const screen = await waitScreen(waitStoreServer(), gate.identity.ownerHash, new Date()).catch(() => null);
  return <TalkWaits initial={screen} />;
}
