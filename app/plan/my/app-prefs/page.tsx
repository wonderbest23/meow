import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { settingsHome } from "../../../../lib/prefs/settings-home";
import { talkPageGate } from "../../../../lib/talk/server";

export const dynamic = "force-dynamic";

/* 닫은 화면 — 정한 언어 · 탭 순서를 읽는 곳이 없어 바꿔도 달라지는 것이 없었다(2026-12-29 화면 점검). 옛 주소는 설정 첫 화면으로(lib/prefs/settings-home.ts). 서버 길(/api/app-prefs)은 그대로다 */
export default async function AppPrefsPage() {
  redirect(settingsHome((await talkPageGate()).ok, (await headers()).get("user-agent")));
}
