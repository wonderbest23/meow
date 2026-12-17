import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../../components/talk-side-screen";
import { accountProtectionEnabled } from "../../../../../lib/account-protection";
import { talkPageGate } from "../../../../../lib/talk/server";
import { LoginDevices } from "../../LoginDevices";
import { SubScreen } from "../../SubScreen";

export const metadata: Metadata = { title: "로그인된 기기 | 오늘창업" };
export const dynamic = "force-dynamic";

/* 계정 보호 › 로그인된 기기(2차 시안 2026-12-17 남은 화면 맞추기 — 흰 바탕 · 선으로 나눈 줄. 값 lib/look/sub-v2-rest-my.json) — 운영자 + ACCOUNT_PROTECTION_ENABLED 일 때만 */
export default async function LoginDevicesPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="로그인된 기기" next="/plan/my/protection/devices" />; notFound(); }
  if (!gate.operator || !accountProtectionEnabled()) notFound();
  return <SubScreen id="login-devices" title="로그인된 기기" tone="white" back={{ href: "/plan/my/protection", label: "계정 보호로 돌아가기" }}><LoginDevices /></SubScreen>;
}
