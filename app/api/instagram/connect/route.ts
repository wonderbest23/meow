import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { instagramDeps, instagramPendingCookie, NO_STORE } from "../../../../lib/instagram/server";
import { disconnectInstagram, startInstagramConnect } from "../../../../lib/instagram/service";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 인스타그램 연결 — GET: 인스타그램 허락 화면으로 보낸다(받는 권한 둘: 계정 이름 읽기 · 글 올리기). DELETE: 연결 끊기.
 * 스위치(INSTAGRAM_PUBLISH_ENABLED)가 꺼져 있으면 404. 진행 쪽지(state)는 봉인해 돌아오는 길 쿠키에만 싣는다. AI 를 부르지 않는다.
 * 화면이 맨 위 창에서 이 주소로 이동한다(lib/client/phone-frame.ts 의 leavePhoneFrame). 다른 사이트에서 건 이동 · 요청은 받지 않는다.
 */
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ error: { code: "FORBIDDEN" } }, { status: 403, headers: NO_STORE });
  const limited = await enforceRateLimit("instagram-connect-start", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const result = await startInstagramConnect(await agentIdentity(), instagramDeps);
  if (!result.redirect) return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  const response = NextResponse.redirect(new URL(result.redirect, request.url), { status: 303, headers: NO_STORE });
  if (result.cookie) response.cookies.set(instagramPendingCookie(result.cookie));
  return response;
}

export async function DELETE(request: Request) {
  const blocked = crossSiteBlocked(request);
  if (blocked) return blocked;
  const result = await disconnectInstagram(await agentIdentity(), instagramDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
