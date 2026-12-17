import { authConfigured, createServerAuthClient } from "../account-auth";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { memoryPhotoConsentStore, readPhotoConsent, type PhotoConsent, type PhotoConsentStore } from "./photo-consent";

/*
 * 홈페이지 AI 사진 구글 전송 동의의 서버 저장(서버 전용) — 규칙은 lib/consent/photo-consent.ts.
 * 로그인 서버의 app_metadata.homepage_photo_consent — 서비스 열쇠로만 쓰는 칸(손님이 직접 못 고친다). 광고 수신(marketing_consent) ·
 * AI 국외 이전(ai_transfer_consent)과 같은 자리이고, app_metadata 는 칸 이름끼리 합쳐 쓰므로 다른 기록을 덮지 않는다. 새 표 · 새 열 없음.
 * 합성 미리보기 · 로그인 서버가 없는 곳은 서버 메모리. 읽지 못하면 null(= 동의 없음).
 */
const memory = ((globalThis as Record<symbol, unknown>)[Symbol.for("oneulstart.homepagePhotoConsent.memory")] ??= new Map<string, PhotoConsent>()) as Map<string, PhotoConsent>;

const authStore: PhotoConsentStore = {
  async read(userId) {
    const { data, error } = await createServerAuthClient().auth.admin.getUserById(userId);
    if (error || !data.user) return null;
    return readPhotoConsent(data.user.app_metadata);
  },
  async write(userId, value) {
    const { error } = await createServerAuthClient().auth.admin.updateUserById(userId, { app_metadata: { homepage_photo_consent: value } });
    if (error) console.warn("[homepage-photo-consent]", JSON.stringify({ event: "account_write_failed", status: error.status ?? null }));
    return !error;
  },
};

export function photoConsentStore(): PhotoConsentStore {
  if (syntheticPreviewEnabled() || !authConfigured()) return memoryPhotoConsentStore(memory);
  return authStore;
}
