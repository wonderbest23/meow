/*
 * 앱 잠금 — 참고 앱 실측(명세 10 §12-3 · 앱 코드 set_app_lock): 앱을 열 때 기기 잠금(지문 · 얼굴 · 화면 잠금)으로 확인한다. 앱 자체 비밀번호는 없다.
 * 웹에서 기기 잠금을 부르는 길 = WebAuthn 기기 인증기(platform) + 사용자 확인 필수(userVerification "required") — 구현(다른 길).
 *   켤 때 이 기기 인증기로 열쇠 하나를 만들어 번호(rawId)만 이 기기에 적는다. 열 때 같은 열쇠로 확인 → 이번 창(sessionStorage) 동안 열림.
 *   기기에 잠금 수단이 없거나 브라우저가 못 하면 켜지지 않고 토스트 한 줄(실측 12-3-c).
 *   서버 · 운영 DB 에는 아무것도 가지 않는다(잠금은 이 기기의 화면 가림이다 — 로그인 대신이 아니다).
 * 문: 운영자 + APP_LOCK_ENABLED 일 때만 켜는 화면(/plan/my/lock)으로 가는 줄이 보인다. 규칙 시험: scripts/talk-cards-rest.test.ts
 */
export const APP_LOCK_KEY = "oneulstart:app-lock:v1";
export const APP_LOCK_OPEN_KEY = "oneulstart:app-lock:open";
/** 숨겼다가 돌아올 때 이만큼 지났으면 다시 잠근다 */
export const APP_LOCK_AFTER_MS = 60_000;
/** 화면 글 — 브라우저의 잠금(/plan/my/lock)과 앱의 잠금(/plan/my/app-lock · lib/prefs/settings-menu.ts APP_LOCK_SWITCHES)이 같은 말을 쓴다 */
export const APP_LOCK_TEXT = {
  title: "앱 잠금", rowLabel: "앱 잠금 켜기", rowLine: "휴대폰 잠금으로 앱을 열어요",
  lockedTitle: "오늘창업이 잠겨 있어요", unlock: "잠금 해제",
  noDeviceLock: "휴대폰 화면 잠금을 먼저 설정해 주세요", failed: "확인하지 못했어요. 다시 눌러 주세요.",
} as const;
export const appLockOn = (operator: boolean, env: Record<string, string | undefined> = process.env) => operator && env.APP_LOCK_ENABLED === "1";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const ID = /^[A-Za-z0-9_-]{16,700}$/;
export function readLock(storage: Store): { credential: string } | null {
  try { const row = JSON.parse(storage.getItem(APP_LOCK_KEY) ?? "null") as { credential?: unknown } | null; return row && typeof row.credential === "string" && ID.test(row.credential) ? { credential: row.credential } : null; } catch { return null; }
}
export const writeLock = (storage: Store, credential: string) => { if (ID.test(credential)) storage.setItem(APP_LOCK_KEY, JSON.stringify({ credential })); };
export const clearLock = (storage: Store) => storage.removeItem(APP_LOCK_KEY);

export const toB64url = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=")), (char) => char.charCodeAt(0));
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

/** 이 기기 인증기로 잠금 열쇠를 만든다 — 못 하면 null(기기 잠금 없음 · 취소 · 브라우저가 못 함) */
export async function createLock(): Promise<string | null> {
  if (typeof PublicKeyCredential === "undefined" || !navigator.credentials) return null;
  if (!(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable().catch(() => false))) return null;
  const made = await navigator.credentials.create({ publicKey: {
    rp: { name: "오늘창업" }, user: { id: random(16), name: "app-lock", displayName: "앱 잠금" }, challenge: random(32),
    pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" }, timeout: 60_000, attestation: "none",
  } }).catch(() => null) as PublicKeyCredential | null;
  return made ? toB64url(made.rawId) : null;
}
/** 같은 열쇠로 기기 잠금 확인 — 사용자 확인이 된 응답이면 true */
export async function checkLock(credential: string): Promise<boolean> {
  if (typeof PublicKeyCredential === "undefined" || !navigator.credentials) return false;
  const got = await navigator.credentials.get({ publicKey: { challenge: random(32), allowCredentials: [{ type: "public-key", id: fromB64url(credential) }], userVerification: "required", timeout: 60_000 } }).catch(() => null) as PublicKeyCredential | null;
  if (!got) return false;
  const data = new Uint8Array((got.response as AuthenticatorAssertionResponse).authenticatorData);
  // 깃발 바이트(32번째)의 UV(0x04) — 기기 잠금으로 사람이 확인했다
  return data.length > 32 && (data[32] & 0x04) === 0x04;
}
