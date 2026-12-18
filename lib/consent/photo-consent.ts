/*
 * 홈페이지 AI 사진 — 구글로 보내기 전에 따로 받는 동의(2026-12-17 사장님 결정: 가입 때가 아니라, 손님이 홈페이지에서 AI 사진을 처음 만들 때만 묻는다).
 * AI 국외 이전 동의(lib/consent/ai-routes.ts AI_CONSENT_VERSION)와 따로 센다 — 그 동의의 문구 · 버전 · 받는 곳 표는 건드리지 않는다(모두에게 다시 묻지 않는다).
 * 아무것도 가져오지 않는다(엣지 · 브라우저 · 시험에서 그대로 돈다). 서버 저장은 lib/consent/photo-consent-server.ts.
 *   기록   계정 기록 app_metadata.homepage_photo_consent = { agreed, version, changedAt } — 새 표 · 새 열 없음
 *   받음   agreed 가 true 이고 version 이 지금 문구 버전과 같을 때만. 기록 없음 · 거절 · 철회 · 버전 다름 · 읽기 실패는 모두 '안 받음'(닫힌 쪽으로)
 *   상태   agreed(받음) · declined(거절 · 철회를 적어 둠 — 저절로 다시 묻지 않는다) · none(아직 — 화면이 띠로 한 번 권한다)
 * 문구(받는 곳 · 보내는 것 · 쓰는 곳 · 보관)는 lib/platform-legal/domain.ts HOMEPAGE_PHOTO_TRANSFER — 그 글을 바꾸면 아래 버전을 올린다(동의한 손님에게 다시 묻는다).
 * 규칙 시험: scripts/homepage-photo-consent.test.ts
 */
export const PHOTO_CONSENT_REQUIRED_CODE = "PHOTO_CONSENT_REQUIRED";
/* 2026-12-18 — AI 시안 그리기를 더한 문구(사장님). 그 전에 동의한 계정에도 다시 묻는다 */
export const HOMEPAGE_PHOTO_CONSENT_VERSION = "2026-12-18";
export const PHOTO_CONSENT_MESSAGE = "AI 사진을 만들려면 구글로 보내는 데 먼저 동의해 주세요. 동의하기 전에는 아무것도 보내지 않아요.";
/** 동의 길(app/api/consent/homepage-photos)의 답 글 */
export const PHOTO_CONSENT_ROUTE_MESSAGES = {
  login: "로그인하면 쓸 수 있어요.",
  busy: "요청이 너무 많아요. 잠시 후 다시 눌러 주세요.",
  invalid: "요청을 확인해 주세요.",
  saveFailed: "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요.",
} as const;

export type PhotoConsent = { agreed: boolean; version: string; changedAt: string } | null;
export type PhotoConsentState = "agreed" | "declined" | "none";
export type PhotoConsentStore = { read(userId: string): Promise<PhotoConsent>; write(userId: string, value: PhotoConsent): Promise<boolean> };
/** 내 계정 동의 표의 한 줄 모양(lib/consent/account-consents.ts ConsentRow 와 같다) */
export type PhotoConsentRow = { id: "homepage-photos"; agreed: boolean; at: string | null };

export function readPhotoConsent(appMetadata: unknown): PhotoConsent {
  const value = (appMetadata as { homepage_photo_consent?: unknown } | null | undefined)?.homepage_photo_consent as { agreed?: unknown; version?: unknown; changedAt?: unknown } | null | undefined;
  if (!value || typeof value.agreed !== "boolean" || typeof value.version !== "string" || !value.version.trim() || typeof value.changedAt !== "string") return null;
  const at = Date.parse(value.changedAt);
  if (!Number.isFinite(at)) return null;
  return { agreed: value.agreed, version: value.version, changedAt: new Date(at).toISOString() };
}

/** 이 기록이 지금 문구에 한 동의인가 */
export const photoConsentAgreed = (saved: PhotoConsent | undefined): boolean => saved?.agreed === true && saved.version === HOMEPAGE_PHOTO_CONSENT_VERSION;

/** 구글로 보내도 되는가 — 지금 문구에 동의한 기록이 있을 때만. 읽지 못하면 보내지 않는다 */
export async function photoConsentGiven(store: PhotoConsentStore, userId: string | null | undefined): Promise<boolean> {
  if (!userId) return false;
  const saved = await store.read(userId).catch(() => null);
  return photoConsentAgreed(saved);
}

/** 화면이 저절로 만들지 · 한 번 권할지 · 조용히 둘지 — 거절은 문구 버전이 달라도 거절(저절로 다시 묻지 않는다) */
export async function photoConsentState(store: PhotoConsentStore, userId: string | null | undefined): Promise<PhotoConsentState> {
  if (!userId) return "none";
  const saved = await store.read(userId).catch(() => null);
  if (photoConsentAgreed(saved)) return "agreed";
  return saved?.agreed === false ? "declined" : "none";
}

/** 동의 · 거절(철회) — 바꾼 때와 문구 버전을 같이 적는다. 저장이 실패하면 바뀐 척하지 않는다 */
export async function setPhotoConsent(store: PhotoConsentStore, userId: string, agreed: boolean, now: Date): Promise<PhotoConsentRow | null> {
  const value = { agreed, version: HOMEPAGE_PHOTO_CONSENT_VERSION, changedAt: now.toISOString() };
  const saved = await store.write(userId, value).catch(() => false);
  return saved === true ? { id: "homepage-photos", agreed, at: value.changedAt } : null;
}

export function memoryPhotoConsentStore(map = new Map<string, PhotoConsent>()): PhotoConsentStore {
  return {
    async read(userId) { return map.get(userId) ?? null; },
    async write(userId, value) { map.set(userId, value); return true; },
  };
}
