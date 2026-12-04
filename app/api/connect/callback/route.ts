import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { agentIdentity } from "../../../../lib/agent/remote/server";
import { CONNECT_PENDING_COOKIE } from "../../../../lib/connect/config";
import { clearPendingCookie, connectDeps, NO_STORE } from "../../../../lib/connect/server";
import { CONNECT_NOT_FOUND, finishConnect } from "../../../../lib/connect/service";

export const runtime = "nodejs";

/*
 * OAuth 가 돌아오는 길(https://oneulstart.com/api/connect/callback 하나뿐). 진행 쪽지(봉인 쿠키)의 state 와 같고 같은 계정 · 10분 안일 때만 코드를 바꾼다.
 * 끝나면 나 탭으로 보낸다(연결된 앱 화면은 참고 앱 실측 뒤 — 주소에는 연결 키 · 오류 코드만). 쪽지는 성공 · 실패 모두 지운다. 꺼져 있으면 404. AI 없음.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const result = await finishConnect(await agentIdentity(), { code: url.searchParams.get("code"), state: url.searchParams.get("state"), error: url.searchParams.get("error") }, jar.get(CONNECT_PENDING_COOKIE)?.value, connectDeps);
  if (!result.redirect) {
    const fail = result.status === 401 ? { status: 401, body: { error: { code: "UNAUTHORIZED", message: "로그인해 주세요." } } } : CONNECT_NOT_FOUND();
    return NextResponse.json(fail.body, { status: fail.status, headers: NO_STORE });
  }
  const response = NextResponse.redirect(new URL(result.redirect, url.origin), { status: 303, headers: NO_STORE });
  response.cookies.set(clearPendingCookie());
  return response;
}
