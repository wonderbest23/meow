import { NextResponse } from "next/server";
import { z } from "zod";
import { loginLineShown } from "../../../../lib/consent/login-line";
import { signInWithProviderIdToken } from "../../../../lib/id-token-sign-in";
import { enforceRateLimit } from "../../../../lib/rate-limit";

/*
 * 구글 로그인.
 *
 * 화면의 구글 버튼(GIS)이 받아 온 ID 토큰을 Supabase 가 검증한다
 * (signInWithIdToken). 서명·만료·수신자(client_id) 검사는 Supabase 가 하고,
 * 계정이 없으면 만들어 준다 — 비밀번호 가입과 같은 세션·쿠키 체계를 그대로 탄다.
 *
 * 쓰려면 Supabase 대시보드에서 Google 프로바이더를 켜고 '허용된 클라이언트
 * ID'에 우리 웹 클라이언트 ID 를 넣어야 한다. 안 켜져 있으면 아래에서
 * 사람이 읽을 수 있는 안내로 돌려준다.
 */

const schema = z.object({
  /** GIS 가 준 구글 ID 토큰(JWT) */
  credential: z.string().min(20).max(4096),
  remember: z.boolean().optional(),
  /** 앱의 구글 로그인이 토큰에 넣은 확인값의 원본(있을 때만) */
  nonce: z.string().min(8).max(128).regex(/^[A-Za-z0-9_-]+$/).optional(),
  /** 로그인 단추 아래 한 줄이 보여 준 AI 국외 이전 문구 버전(lib/consent/login-line.ts) — 아이폰 앱은 보내지 않는다 */
  aiConsentVersion: z.string().max(40).optional(),
});

export async function POST(request: Request) {
  const limited = await enforceRateLimit("auth-google", request, {
    limit: 10,
    windowMs: 5 * 60_000,
    message: "로그인 시도가 너무 많아요. 잠시 후 다시 시도해 주세요.",
  });
  if (limited) return limited;

  let input: z.infer<typeof schema>;
  try {
    input = schema.parse(await request.json());
  } catch {
    return NextResponse.json({ error: { code: "GOOGLE_LOGIN_FAILED", message: "구글 로그인에 실패했어요. 잠시 후 다시 시도해 주세요." } }, { status: 401 });
  }
  return signInWithProviderIdToken("google", input.credential, input.remember, input.nonce, loginLineShown(request.headers.get("user-agent"), input.aiConsentVersion));
}
