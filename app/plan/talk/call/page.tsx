import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { t } from "../../../../lib/i18n";
import { talkCallFeatures } from "../../../../lib/talk/calls-server";
import { talkPageGate } from "../../../../lib/talk/server";
import { planOwnerKey } from "../../../../lib/plan-builder/account-linking";
import { TalkLogin } from "../TalkLogin";
import CallRoomScreen from "./CallRoomScreen";

export const metadata: Metadata = { title: t("ko", "call.meta") };
export const dynamic = "force-dynamic";

/*
 * 통화 방 — ☰ 서랍 '통화' 줄이 여는 통화 한 통(lib/talk/call-rooms.ts · 2026-12-06 참고 앱 실측). 받아쓰기는 이 기기의 대화 기록에서 화면이 읽는다.
 * 문은 대화 화면과 같고(로그인 · 자율 채팅 문), 전화 기능이 꺼진 계정이면 없는 화면(404) — 꺼짐 = 변화 없음.
 */
export default async function CallRoomPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkLogin />; notFound(); }
  if (!(await talkCallFeatures(gate.identity)).phone) notFound();
  // 받아쓰기는 이 기기의 대화 기록에서 읽는다 — 문이 확인한 지금 계정 것만(lib/talk/storage.ts openTalkDevice)
  return <CallRoomScreen account={planOwnerKey(gate.identity.ownerHash)} />;
}
