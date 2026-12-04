import { authConfigured, createServerAuthClient } from "../account-auth";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { memoryConsentStore, readAccountConsent, type AccountConsent, type AccountConsentStore } from "./ai-consent-service";

/*
 * 계정의 동의 기록 — 로그인 서버의 app_metadata.ai_transfer_consent(서비스 열쇠로만 쓸 수 있는 칸, 손님이 직접 못 고친다).
 * 새 DB 표 · 열을 만들지 않는다. 합성 미리보기 · 로그인 서버가 없는 곳은 서버 메모리(재시작하면 사라진다 — 쿠키는 남는다).
 */
const memory = ((globalThis as Record<symbol, unknown>)[Symbol.for("oneulstart.aiConsent.memory")] ??= new Map<string, AccountConsent>()) as Map<string, AccountConsent>;

const authStore: AccountConsentStore = {
  async read(userId) {
    const { data, error } = await createServerAuthClient().auth.admin.getUserById(userId);
    if (error || !data.user) return null;
    return readAccountConsent(data.user.app_metadata);
  },
  async write(userId, value) {
    const { error } = await createServerAuthClient().auth.admin.updateUserById(userId, { app_metadata: { ai_transfer_consent: value } });
    if (error) console.warn("[ai-consent]", JSON.stringify({ event: "account_write_failed", status: error.status ?? null }));
    return !error;
  },
};

export function accountConsentStore(): AccountConsentStore {
  if (syntheticPreviewEnabled() || !authConfigured()) return memoryConsentStore(memory);
  return authStore;
}
