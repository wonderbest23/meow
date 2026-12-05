import { NextResponse } from "next/server";
import { z } from "zod";
import { claimGuestProjects, createServerAuthClient, currentGuestHash, setAccountSession } from "../../../../lib/account-auth";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { accountLinkError } from "../../../../lib/plan-builder/account-linking";
import { SECOND_FACTOR_PATH } from "../../../../lib/account-protection";

const schema = z.object({
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(200),
  /** 로그인 상태 유지 — 끄면 브라우저를 닫을 때 세션이 사라진다 */
  remember: z.boolean().optional(),
});

export async function POST(request: Request) {
  const limited = await enforceRateLimit("auth-login", request, {
    limit: 10,
    windowMs: 5 * 60_000,
    message: "로그인 시도가 너무 많아요. 잠시 후 다시 시도해 주세요.",
  });
  if (limited) return limited;
  try {
    const input = schema.parse(await request.json());
    const previousGuestHash = await currentGuestHash();
    const { remember = true, ...credentials } = input;
    const result = await createServerAuthClient().auth.signInWithPassword(credentials);
    if (result.error?.code === "email_not_confirmed" || (result.data.user?.email && !result.data.user.email_confirmed_at)) {
      return NextResponse.json({ error: { code: "EMAIL_NOT_CONFIRMED", message: "확인 메일의 링크로 이메일을 인증한 후 로그인해 주세요." } }, { status: 403 });
    }
    if (result.error || !result.data.session || !result.data.user) throw result.error ?? new Error("로그인 정보를 확인해 주세요.");
    await claimGuestProjects(result.data.user.id, previousGuestHash);
    // 2단계 인증을 켠 계정이면 코드 화면으로(lib/account-protection.ts — 스위치 + 운영자만)
    if ((await setAccountSession(result.data.session, remember)) === "second_factor") return NextResponse.json({ authenticated: false, secondFactor: true, next: SECOND_FACTOR_PATH });
    return NextResponse.json({ authenticated: true, email: result.data.user.email });
  } catch (error) {
    const linking = accountLinkError(error);
    if (linking) return NextResponse.json({ error: { code: linking.code, message: linking.message } }, { status: linking.status });
    const message = error instanceof Error && error.message.includes("not configured")
      ? "지금은 로그인할 수 없어요. 잠시 후 다시 시도해 주세요."
      : "이메일 또는 비밀번호가 맞지 않아요. 다시 확인해 주세요.";
    return NextResponse.json({ error: { code: "LOGIN_FAILED", message } }, { status: 401 });
  }
}
