/*
 * 알림 받을 손님을 다시 찾는 '봉인된 표'(2026-12-04). 시험: scripts/notify-work-wired.test.ts
 *
 * 작업 서버는 손님을 가명(owner — lib/agent/remote/token.ts ownerAlias)으로만 안다. 가명은 한 방향이라 오늘창업 서버도 가명만으로는
 * 계정을 되찾지 못한다. 그래서 작업을 시작할 때 오늘창업 서버가 "계정 번호 + 가명"을 이 서버만 아는 열쇠로 봉인해 작업 서버에 맡기고,
 * 작업 서버는 상태가 바뀔 때 그 봉인을 그대로 돌려준다(POST /api/agent/runs/:id/event).
 *   - 작업 서버는 봉인을 열지 못한다 — 열쇠는 오늘창업 서버의 비밀값(AUTH_PROJECT_SECRET, 없으면 SUPABASE_SERVICE_ROLE_KEY)에서 만든다.
 *     작업 서버가 가진 AGENT_RUNNER_KEY 로는 만들 수 없다.
 *   - 봉인 안에는 가명도 있어 다른 손님의 가명과 짝지으면 열리지 않는다(남의 작업 → 404).
 *   - 한 글자라도 바뀌면 열리지 않는다(AES-GCM).
 * WebCrypto 만 쓴다(Cloudflare Workers · node 양쪽).
 */
const PREFIX = "n1";
const LABEL = "oneulstart:work-notice-handle:v1";
const encoder = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (text: string) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (ch) => ch.charCodeAt(0));

export const NOTICE_HANDLE_MAX = 400;
export const NOTICE_HANDLE_PATTERN = /^n1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{20,360}$/;

/** 봉인 열쇠를 만드는 비밀값 — 오늘창업 서버에만 있는 값. 없으면 null(알림 꺼짐) */
export function noticeHandleSecret(env: Record<string, string | undefined>): string | null {
  const secret = env.AUTH_PROJECT_SECRET?.trim() || env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return secret && secret.length >= 16 ? secret : null;
}

async function aesKey(secret: string): Promise<CryptoKey> {
  const hmacKey = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const raw = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, encoder.encode(LABEL)));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function sealNoticeHandle(secret: string, input: { userId: string; owner: string }): Promise<string> {
  if (!secret || !input.userId || !input.owner) throw new Error("notice handle input missing");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = encoder.encode(JSON.stringify({ u: input.userId, o: input.owner }));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(PREFIX) }, await aesKey(secret), body));
  return `${PREFIX}.${b64url(iv)}.${b64url(sealed)}`;
}

/** 봉인을 연다 — 그 가명의 봉인일 때만 계정 번호. 아니면 null(왜인지는 밖에 알리지 않는다) */
export async function openNoticeHandle(secret: string | null, handle: unknown, owner: string): Promise<string | null> {
  if (!secret || typeof handle !== "string" || handle.length > NOTICE_HANDLE_MAX || !NOTICE_HANDLE_PATTERN.test(handle)) return null;
  const [, iv, sealed] = handle.split(".");
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv), additionalData: encoder.encode(PREFIX) }, await aesKey(secret), fromB64url(sealed));
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as { u?: unknown; o?: unknown };
    return typeof parsed.u === "string" && parsed.u && parsed.o === owner ? parsed.u : null;
  } catch { return null; }
}
