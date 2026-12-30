import { NextResponse } from "next/server";
import { accountConsentStore } from "./consent/ai-consent-server";
import { readAccountConsent, recordLoginConsent } from "./consent/ai-consent-service";
import { claimGuestProjects, createServerAuthClient, currentGuestHash, setAccountSession } from "./account-auth";
import { getServerSupabase } from "./persistence";
import { PLATFORM_POLICY_VERSION } from "./platform-legal/domain";
import { accountLinkError } from "./plan-builder/account-linking";
import { SECOND_FACTOR_PATH } from "./account-protection";
import { idTokenHasNonce } from "./id-token-nonce";

/*
 * ID 토큰 로그인(구글·애플) 공통.
 *
 * 화면(웹의 구글 버튼, 앱의 휴대폰 로그인 창)이 받아 온 ID 토큰을 Supabase 가 검증한다(signInWithIdToken).
 * 서명·만료·수신자(client_id) 검사는 Supabase 가 하고, 계정이 없으면 만들어 준다 —
 * 비밀번호 가입과 같은 세션·쿠키 체계를 그대로 탄다.
 *
 * 쓰려면 Supabase 대시보드에서 해당 프로바이더를 켜고 '허용된 클라이언트 ID'에
 * 우리 클라이언트 ID(구글: 웹·iOS, 애플: 앱의 번들 ID)를 넣어야 한다. 안 켜져 있으면 사람이 읽을 수 있는 안내로 돌려준다.
 */
const LABEL = { google: "구글", apple: "애플" } as const;
const CODE = { google: "GOOGLE_LOGIN_FAILED", apple: "APPLE_LOGIN_FAILED" } as const;

export async function signInWithProviderIdToken(provider: "google" | "apple", token: string, remember: boolean | undefined, nonce?: string, lineShown = false) {
  const label = LABEL[provider], code = CODE[provider], tag = `[auth-${provider}]`;
  try {
    const previousGuestHash = await currentGuestHash();
    const auth = createServerAuthClient();

    const result = await auth.auth.signInWithIdToken({ provider, token, ...(nonce && idTokenHasNonce(token) ? { nonce } : {}) });
    if (result.error || !result.data.session || !result.data.user) {
      const raw = result.error?.message ?? "";
      /* 설정이 빠진 경우는 사용자 잘못이 아니다 — 운영자가 알아볼 말로 남긴다 */
      const notConfigured = /provider is not enabled|unsupported provider|unacceptable audience|audience/i.test(raw);
      /* 확인값(nonce) 짝이 맞았는지 — 있다/없다만 남긴다(값은 남기지 않는다) */
      console.error(`${tag} 실패:`, raw, `확인값: 앱=${nonce ? "보냄" : "없음"} 토큰=${idTokenHasNonce(token) ? "있음" : "없음"}`);
      return NextResponse.json(
        {
          error: {
            code,
            message: notConfigured
              ? `지금은 ${label} 로그인을 쓸 수 없어요. 이메일로 로그인해 주세요.`
              : `${label} 로그인에 실패했어요. 잠시 후 다시 시도해 주세요.`,
          },
        },
        { status: 401 },
      );
    }

    const user = result.data.user;
    /*
     * 약관 동의 기록 — 버튼 아래 고지("계속하면 …에 동의하게 됩니다")로 받는다.
     * 이미 기록이 있으면 덮지 않는다(처음 가입 시각을 남겨 두려고).
     */
    const supabase = getServerSupabase();
    if (supabase) {
      await supabase
        .from("account_consents")
        .upsert(
          {
            user_id: user.id,
            policy_version: PLATFORM_POLICY_VERSION,
            terms_agreed: true,
            privacy_agreed: true,
            ai_notice_confirmed: true,
            agreed_at: new Date().toISOString(),
          },
          { onConflict: "user_id", ignoreDuplicates: true },
        )
        .then(({ error }) => {
          if (error) console.error(`${tag} 동의 기록 실패:`, error.message);
        });
    }

    // AI 국외 이전 동의 — 로그인 화면의 한 줄을 보고 누른 로그인이면 계정에 남긴다. 못 남겨도 로그인은 그대로(대화에 들어갈 때 묻는다)
    if (lineShown) await recordLoginConsent(accountConsentStore(), { id: user.id, saved: readAccountConsent(user.app_metadata) }, new Date()).catch(() => false);

    await claimGuestProjects(user.id, previousGuestHash);
    if ((await setAccountSession(result.data.session, remember ?? true)) === "second_factor") return NextResponse.json({ authenticated: false, secondFactor: true, next: SECOND_FACTOR_PATH });
    return NextResponse.json({ authenticated: true, email: user.email ?? null });
  } catch (error) {
    const linking = accountLinkError(error);
    if (linking) return NextResponse.json({ error: { code: linking.code, message: linking.message } }, { status: linking.status });
    console.error(`${tag} 오류:`, error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: { code, message: `${label} 로그인에 실패했어요. 잠시 후 다시 시도해 주세요.` } },
      { status: 401 },
    );
  }
}
