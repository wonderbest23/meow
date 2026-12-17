import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { APP_LOCK_TEXT, appLockOn } from "../../../../lib/app-lock";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { AppLockSwitch } from "./AppLockSwitch";

export const metadata: Metadata = { title: "앱 잠금 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 내 설정 › 개인정보 › 앱 잠금 — 운영자 + APP_LOCK_ENABLED 일 때만(기본 꺼짐 — 아니면 없는 화면). 2차 시안(사장님 2026-12-17 남은 화면 맞추기): 흰 바탕 + 대표 카드 스위치 — 예전 바탕은 계정 보호 화면 실측 회색(명세 10 §12-3) */
export default async function AppLockPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={APP_LOCK_TEXT.title} next="/plan/my/lock" />; notFound(); }
  if (!appLockOn(gate.sees)) notFound();
  return <SubScreen id="lock" title={APP_LOCK_TEXT.title} tone="white"><AppLockSwitch /></SubScreen>;
}
