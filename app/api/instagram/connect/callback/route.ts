import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { agentIdentity } from "../../../../../lib/agent/remote/server";
import { INSTAGRAM_PENDING_COOKIE } from "../../../../../lib/instagram/config";
import { clearInstagramPendingCookie, instagramDeps, NO_STORE } from "../../../../../lib/instagram/server";
import { finishInstagramConnect } from "../../../../../lib/instagram/service";

export const runtime = "nodejs";

/*
 * 인스타그램이 돌아오는 길(https://oneulstart.com/api/instagram/connect/callback — Meta 앱 대시보드의 'OAuth 리디렉션 URI'에 같은 값).
 * 진행 쪽지의 state 와 같고 같은 계정 · 10분 안일 때만 코드를 바꾼다. 올리기 권한을 못 받았으면 저장하지 않는다.
 * 끝은 늘 내 채널(?ig=connected 또는 실패 이름). 쪽지는 성공 · 실패 모두 지운다. AI 를 부르지 않는다.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const result = await finishInstagramConnect(await agentIdentity(), { code: url.searchParams.get("code"), state: url.searchParams.get("state"), error: url.searchParams.get("error") }, jar.get(INSTAGRAM_PENDING_COOKIE)?.value, instagramDeps);
  if (!result.redirect) return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  const response = NextResponse.redirect(new URL(result.redirect, request.url), { status: 303, headers: NO_STORE });
  response.cookies.set(clearInstagramPendingCookie());
  return response;
}
