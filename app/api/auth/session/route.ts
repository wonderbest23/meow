import { NextResponse } from "next/server";
import { authSessionInput } from "../../../../lib/auth-session-input";
import { claimGuestProjects, createServerAuthClient, currentGuestHash, getAuthenticatedUser, listAccountProjects, setAccountSession } from "../../../../lib/account-auth";
import { accountLinkError } from "../../../../lib/plan-builder/account-linking";
import { isSameOriginRequest } from "../../../../lib/http/same-origin";
import { authErrorMessage } from "../../../../lib/auth-error-message";
import { guestIntakeOpen } from "../../../../lib/plan-builder/intake-login";
import { SECOND_FACTOR_PATH } from "../../../../lib/account-protection";

function privateJson(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  return response;
}

export async function GET() {
  const user = await getAuthenticatedUser();
  /* guestIntake — 손님도 사업 정보 대화를 시작할 수 있는지(INTAKE_GUEST_ALLOWED + 계정 옮기기 스위치). 첫 화면이 이 값을 보고 로그인 창 대신 대화로 보낸다 */
  if (!user) return privateJson({ authenticated: false, email: null, projects: [], guestIntake: guestIntakeOpen() });
  return privateJson({ authenticated: true, email: user.email ?? null, projects: await listAccountProjects(user.id) });
}

export async function POST(request: Request) {
  // 다른 사이트에서 이 사이트로 로그인 정보를 밀어 넣는 요청은 거절한다(로그인 CSRF 방어의 한 겹).
  if (!isSameOriginRequest(request)) return privateJson({ error: { code: "CROSS_ORIGIN", message: "허용되지 않은 요청이에요." } }, { status: 403 });
  try {
    const input = authSessionInput.parse(await request.json());
    const previousGuestHash = await currentGuestHash();
    const auth = createServerAuthClient();
    const result = await auth.auth.setSession({ access_token: input.accessToken, refresh_token: input.refreshToken });
    if (!result.data.session || !result.data.user || result.error) throw result.error ?? Object.assign(new Error("AUTH_SESSION_MISSING"), { code: "session_not_found" });
    if (result.data.user.email && !result.data.user.email_confirmed_at) {
      return privateJson({ error: { code: "EMAIL_NOT_CONFIRMED", message: "확인 메일의 링크로 이메일을 인증해 주세요." } }, { status: 403 });
    }
    await claimGuestProjects(result.data.user.id, previousGuestHash);
    if ((await setAccountSession(result.data.session)) === "second_factor") return privateJson({ authenticated: false, secondFactor: true, next: SECOND_FACTOR_PATH });
    return privateJson({ authenticated: true, email: result.data.user.email ?? null });
  } catch (error) {
    const linking = accountLinkError(error);
    if (linking) return privateJson({ error: { code: linking.code, message: linking.message } }, { status: linking.status });
    return privateJson({ error: { code: "AUTH_SESSION_FAILED", message: authErrorMessage(error, "session") } }, { status: 400 });
  }
}
