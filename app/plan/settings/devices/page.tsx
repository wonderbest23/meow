import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { settingsHome } from "../../../../lib/prefs/settings-home";
import { talkPageGate } from "../../../../lib/talk/server";

export const dynamic = "force-dynamic";

/* 옛 주소 — 누를 것 없이 설명만 있던 화면이라 없앴다(2026-12-29 화면 점검). 설정 첫 화면으로(lib/prefs/settings-home.ts) */
export default async function DevicesPage() {
  redirect(settingsHome((await talkPageGate()).ok, (await headers()).get("user-agent")));
}
