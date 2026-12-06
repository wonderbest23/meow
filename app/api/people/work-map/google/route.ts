import { NextResponse } from "next/server";
import { agentIdentity } from "../../../../../lib/agent/remote/server";
import { enforceRateLimit } from "../../../../../lib/rate-limit";
import { NO_STORE, staffMapDeps, staffPendingCookie } from "../../../../../lib/staff-map/server";
import { googleStartHandler } from "../../../../../lib/staff-map/service";

export const runtime = "nodejs";

/*
 * [구글 연결] — 구글 허락 화면으로 보낸다(읽기 권한 둘: drive.readonly · gmail.readonly). 운영자 + 스위치일 때만, 아니면 404.
 * 진행 쪽지(state · PKCE 증명 글)는 봉인해 돌아오는 길 쿠키에만 싣는다. 클라이언트 · 봉인 열쇠가 없으면 일 지도 화면(?error=STAFF_GOOGLE_NOT_READY)으로.
 * 화면이 맨 위 창에서 이 주소로 이동한다(lib/client/phone-frame.ts 의 leavePhoneFrame). 다른 사이트에서 건 이동은 받지 않는다.
 */
export async function GET(request: Request) {
  if (request.headers.get("sec-fetch-site") === "cross-site") return NextResponse.json({ error: { code: "FORBIDDEN", message: "요청을 처리하지 못했어요." } }, { status: 403, headers: NO_STORE });
  const limited = await enforceRateLimit("staff-map-google-start", request, { limit: 10, windowMs: 60_000 });
  if (limited) return limited;
  const result = await googleStartHandler(await agentIdentity(), staffMapDeps);
  if (!result.redirect) return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  const response = NextResponse.redirect(new URL(result.redirect, request.url), { status: 303, headers: NO_STORE });
  if (result.cookie) response.cookies.set(staffPendingCookie(result.cookie));
  return response;
}
