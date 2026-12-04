import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { appPrefsEnabled } from "../../../../lib/app-prefs/config";
import { systemActionsGate } from "../../../../lib/system-actions/route";

export const runtime = "nodejs";

/*
 * 화면 공유 그림(참고 앱 share_screenshot) — 고른 말 한 덩어리를 1080×1350 PNG 카드로. 글은 저장하지 않는다(그리고 끝).
 * 모양 대입: 말풍선 = 참고 앱 대화 화면 실측(흰 바탕 · 말풍선 #F3F3F3 · 모서리 20 · 글 17) 을 3배로. 글꼴은 저장소의 나눔고딕.
 * 운영자만 + APP_PREFS_ENABLED.
 */
export async function GET(request: Request) {
  const gate = await systemActionsGate(() => appPrefsEnabled());
  if (!gate.ok) return new Response("아직 준비 중이에요.", { status: 404 });
  const text = (new URL(request.url).searchParams.get("text") ?? "").replace(/[\u0000-\u001f‪-‮⁦-⁩]/g, " ").slice(0, 500) || "오늘창업";
  const font = await readFile(join(process.cwd(), "public/fonts/NanumGothic-Regular.ttf"));
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 72, background: "#FFFFFF", fontFamily: "Nanum" }}>
      <div style={{ display: "flex", alignSelf: "flex-start", maxWidth: 900, padding: "42px 48px", borderRadius: 60, background: "#F3F3F3", color: "#000", fontSize: 51, lineHeight: 1.45 }}>{text}</div>
      <div style={{ display: "flex", marginTop: 48, color: "#999", fontSize: 36 }}>오늘창업</div>
    </div>,
    { width: 1080, height: 1350, fonts: [{ name: "Nanum", data: font, weight: 400, style: "normal" }], headers: { "Cache-Control": "private, no-store" } },
  );
}
