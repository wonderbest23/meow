import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { agentIdentity } from "../../../../../../lib/agent/remote/server";
import { STAFF_PENDING_COOKIE } from "../../../../../../lib/staff-map/google-grant";
import { clearStaffPendingCookie, NO_STORE, staffGrantCookie, staffMapDeps } from "../../../../../../lib/staff-map/server";
import { googleCallbackHandler } from "../../../../../../lib/staff-map/service";

export const runtime = "nodejs";

/*
 * 구글이 돌아오는 길(https://oneulstart.com/api/people/work-map/google/callback — 구글 콘솔의 '승인된 리디렉션 URI'에 같은 값).
 * 진행 쪽지의 state 와 같고 같은 계정 · 10분 안일 때만 코드를 바꾼다. 받은 권한이 읽기 둘 밖이면 바로 돌려주고 멈춘다.
 * 성공하면 접근 열쇠를 봉인한 '훑기 표'(훑기 주소에만 · 10분)를 쿠키로 두고 일 지도 화면(?granted=1)으로. 쪽지는 성공 · 실패 모두 지운다. AI 없음.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const jar = await cookies();
  const result = await googleCallbackHandler(await agentIdentity(), { code: url.searchParams.get("code"), state: url.searchParams.get("state"), error: url.searchParams.get("error") }, jar.get(STAFF_PENDING_COOKIE)?.value, staffMapDeps);
  if (!result.redirect) return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
  const response = NextResponse.redirect(new URL(result.redirect, url.origin), { status: 303, headers: NO_STORE });
  response.cookies.set(clearStaffPendingCookie());
  if (result.grantCookie) response.cookies.set(staffGrantCookie(result.grantCookie));
  return response;
}
