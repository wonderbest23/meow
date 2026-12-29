import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { settingsHome } from "../../../lib/prefs/settings-home";
import { talkPageGate } from "../../../lib/talk/server";

export const dynamic = "force-dynamic";

/* 옛 주소 — 설정 첫 화면은 '내 설정' 하나. 내 설정을 열 수 없으면 내 계정(환불 · 탈퇴)으로(lib/prefs/settings-home.ts) */
export default async function SettingsPage() {
  redirect(settingsHome((await talkPageGate()).ok, (await headers()).get("user-agent")));
}
