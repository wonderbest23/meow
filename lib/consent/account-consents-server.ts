import { authConfigured, createServerAuthClient } from "../account-auth";
import { getServerSupabase } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { memoryMarketingStore, readMarketingConsent, type MarketingConsent, type MarketingConsentStore, type SignupConsent } from "./account-consents";

/*
 * 내 계정 동의 표의 서버 쪽(서버 전용).
 *   광고 수신   로그인 서버의 app_metadata.marketing_consent — 서비스 열쇠로만 쓰는 칸(손님이 직접 못 고친다). AI 국외 이전 기록(ai_transfer_consent)과 같은 자리 · 새 표 · 새 열 없음.
 *               app_metadata 는 위 칸 이름끼리 합쳐 쓰므로 다른 기록을 덮지 않는다. 합성 미리보기 · 로그인 서버가 없는 곳은 서버 메모리
 *   필수 동의   표 account_consents(가입 때 적는 기록) — 읽기만
 */
const memory = ((globalThis as Record<symbol, unknown>)[Symbol.for("oneulstart.marketingConsent.memory")] ??= new Map<string, MarketingConsent>()) as Map<string, MarketingConsent>;

const authStore: MarketingConsentStore = {
  async read(userId) {
    const { data, error } = await createServerAuthClient().auth.admin.getUserById(userId);
    if (error || !data.user) return null;
    return readMarketingConsent(data.user.app_metadata);
  },
  async write(userId, value) {
    const { error } = await createServerAuthClient().auth.admin.updateUserById(userId, { app_metadata: { marketing_consent: value } });
    if (error) console.warn("[marketing-consent]", JSON.stringify({ event: "account_write_failed", status: error.status ?? null }));
    return !error;
  },
};

export function marketingConsentStore(): MarketingConsentStore {
  if (syntheticPreviewEnabled() || !authConfigured()) return memoryMarketingStore(memory);
  return authStore;
}

/** 가입 때 받은 필수 동의 기록 — 없거나 읽지 못하면 null(화면은 그 두 줄을 만들지 않는다) */
export async function signupConsentFor(userId: string): Promise<SignupConsent> {
  const db = getServerSupabase();
  if (!db) return null;
  const { data, error } = await db.from("account_consents").select("terms_agreed,privacy_agreed,agreed_at").eq("user_id", userId).maybeSingle();
  if (error || !data) return null;
  return { termsAgreed: data.terms_agreed === true, privacyAgreed: data.privacy_agreed === true, agreedAt: String(data.agreed_at) };
}
