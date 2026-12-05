/*
 * 웹 푸시(브라우저 알림) 보내기 — 표준 Web Push(RFC 8030) + VAPID 서명(RFC 8292) + 내용 암호화 aes128gcm(RFC 8291 · 8188).
 * Workers 에서 돌도록 WebCrypto(crypto.subtle)만 쓴다(Node 전용 꾸러미 없음). 이 파일은 다른 파일을 가져오지 않는다 — 시험: scripts/web-push.test.ts
 *
 *   꾸러미   참고 앱처럼 '데이터만' 보내고(명세 04 의 1-1), 알림은 서비스워커(public/push-sw.js)가 그린다. 제목 · 본문은 서버가 완성한 글 그대로(규칙 1)
 *            account(계정 표 — 기기가 지금 계정과 다르면 버림, 규칙 14) · tag(같은 일은 같은 자리 — 덮어씀, 규칙 2) · stamp(옛 소식 버림, 규칙 3)
 *            deeplink(우리 주소의 경로만, 규칙 7) · 단추 없음(알림에서 승인 · 결제 · 제출하지 않는다, 규칙 8)
 *   받을 곳  브라우저가 준 endpoint — 알려진 푸시 회사 주소(https)만. 아무 주소로나 서버가 요청을 보내지 않게
 *   열쇠     VAPID_PUBLIC_KEY · VAPID_PRIVATE_KEY(워커 비밀값 — 값은 사장님이 넣는다) · VAPID_SUBJECT(mailto: 또는 https: 연락처). 없으면 웹 푸시는 '아직 없음'
 *   스위치   WEB_PUSH_ENABLED="1" 일 때만(기본 꺼짐)
 */
export const WEB_PUSH_ENV = { enabled: "WEB_PUSH_ENABLED", publicKey: "VAPID_PUBLIC_KEY", privateKey: "VAPID_PRIVATE_KEY", subject: "VAPID_SUBJECT" } as const;
type Env = Record<string, string | undefined>;

export const webPushEnabled = (env: Env = process.env) => env[WEB_PUSH_ENV.enabled] === "1";

/* ── base64url ── */
export function b64urlToBytes(text: string): Uint8Array {
  const clean = text.trim().replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!/^[A-Za-z0-9+/]*$/.test(clean)) throw new Error("bad base64url");
  const bin = atob(clean + "=".repeat((4 - (clean.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}
export function bytesToB64url(bytes: Uint8Array): string {
  let bin = "";
  for (const byte of bytes) bin += String.fromCharCode(byte);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
const safeBytes = (text: unknown, length: number): Uint8Array | null => {
  if (typeof text !== "string" || text.length > 200) return null;
  try { const bytes = b64urlToBytes(text); return bytes.length === length ? bytes : null; } catch { return null; }
};
const concat = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0)); let at = 0; for (const part of parts) { out.set(part, at); at += part.length; } return out; };
const utf8 = (text: string) => new TextEncoder().encode(text);
/** WebCrypto 에 넘길 때 — 늘 새 ArrayBuffer 위의 바이트로(타입 · 런타임 모두 안전) */
const buf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer;

/* ── 열쇠 ── */
export type VapidConfig = { publicKey: string; privateKey: string; subject: string };
/** 환경값 → VAPID 설정. 모양이 틀리면 null(값은 어디에도 내보내지 않는다) */
export function vapidConfig(env: Env = process.env): VapidConfig | null {
  const publicKey = env[WEB_PUSH_ENV.publicKey]?.trim() ?? "", privateKey = env[WEB_PUSH_ENV.privateKey]?.trim() ?? "", subject = env[WEB_PUSH_ENV.subject]?.trim() ?? "";
  const pub = safeBytes(publicKey, 65);
  if (!pub || pub[0] !== 4 || !safeBytes(privateKey, 32)) return null;
  if (!/^(mailto:[^\s@]+@[^\s@]+\.[^\s@]+|https:\/\/[^\s]+)$/.test(subject)) return null;
  return { publicKey, privateKey, subject };
}

/* ── 받을 곳 ── */
/** 알려진 푸시 회사(크롬 · 엣지 · 파이어폭스 · 사파리) — 이 밖의 주소에는 보내지 않는다 */
export const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "push.services.mozilla.com", "web.push.apple.com", "notify.windows.com"] as const;
export function pushEndpointOk(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 1000) return false;
  let url: URL;
  try { url = new URL(endpoint); } catch { return false; }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}
export type PushKeys = { p256dh: string; auth: string };
/** 브라우저 구독(endpoint · keys) 모양 검사 — p256dh 65바이트(0x04 로 시작) · auth 16바이트 */
export function pushKeysOk(keys: unknown): keys is PushKeys {
  const value = keys as Partial<PushKeys> | null;
  const p256dh = safeBytes(value?.p256dh, 65);
  return Boolean(p256dh && p256dh[0] === 4 && safeBytes(value?.auth, 16));
}

/* ── VAPID 서명(RFC 8292) ── */
async function importVapidPrivate(config: VapidConfig): Promise<CryptoKey> {
  const pub = b64urlToBytes(config.publicKey);
  const jwk: JsonWebKey = { kty: "EC", crv: "P-256", d: config.privateKey, x: bytesToB64url(pub.slice(1, 33)), y: bytesToB64url(pub.slice(33, 65)), ext: false };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}
/** Authorization 머리 — vapid t=<서명한 JWT>, k=<공개 열쇠>. 유효 12시간 */
export async function vapidAuthorization(endpoint: string, config: VapidConfig, now: number): Promise<string> {
  const header = bytesToB64url(utf8(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = bytesToB64url(utf8(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: config.subject })));
  const key = await importVapidPrivate(config);
  // WebCrypto 의 ECDSA 서명은 r||s 64바이트 — JWS ES256 이 바라는 모양 그대로
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, buf(utf8(`${header}.${claims}`))));
  return `vapid t=${header}.${claims}.${bytesToB64url(signature)}, k=${config.publicKey}`;
}

/* ── 내용 암호화(RFC 8291 · aes128gcm) ── */
async function hmac(key: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const imported = await crypto.subtle.importKey("raw", buf(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", imported, buf(data)));
}
export const RECORD_SIZE = 4096;
/** 꾸러미 글의 최대 바이트 — 푸시 회사들이 받는 4KB 안(머리 · 꼬리표 자리를 뺀 값) */
export const MAX_PLAINTEXT = 3000;
/**
 * 글 → 암호문 몸통(머리 salt · rs · keyid + 한 덩어리). 시험이 같은 결과를 보려고 salt · 서버 열쇠를 넣을 수 있다.
 * 받는 쪽(브라우저)만 풀 수 있다 — 푸시 회사는 내용을 보지 못한다.
 */
export async function encryptPushPayload(plaintext: Uint8Array, keys: PushKeys, fixed: { salt?: Uint8Array; serverKeys?: CryptoKeyPair } = {}): Promise<Uint8Array> {
  if (plaintext.length > MAX_PLAINTEXT) throw new Error("push payload too large");
  const uaPublic = b64urlToBytes(keys.p256dh), authSecret = b64urlToBytes(keys.auth);
  const server = fixed.serverKeys ?? await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", server.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", buf(uaPublic), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, server.privateKey, 256));
  // IKM = HKDF(auth_secret, ecdh_secret, "WebPush: info" 0x00 ua_public as_public, 32)
  const prkKey = await hmac(authSecret, ecdhSecret);
  const ikm = (await hmac(prkKey, concat(utf8("WebPush: info\0"), uaPublic, asPublic, new Uint8Array([1])))).slice(0, 32);
  const salt = fixed.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, concat(utf8("Content-Encoding: aes128gcm\0"), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, concat(utf8("Content-Encoding: nonce\0"), new Uint8Array([1])))).slice(0, 12);
  const aes = await crypto.subtle.importKey("raw", buf(cek), { name: "AES-GCM" }, false, ["encrypt"]);
  // 마지막(하나뿐인) 덩어리 표시 0x02, 덧붙임 없음
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: buf(nonce), tagLength: 128 }, aes, buf(concat(plaintext, new Uint8Array([2])))));
  const rs = new Uint8Array([(RECORD_SIZE >>> 24) & 255, (RECORD_SIZE >>> 16) & 255, (RECORD_SIZE >>> 8) & 255, RECORD_SIZE & 255]);
  return concat(salt, rs, new Uint8Array([asPublic.length]), asPublic, sealed);
}

/* ── 꾸러미 ── */
export type PushMessage = {
  /** 꾸러미 판 — 서비스워커가 모르는 판이면 일반 문구로 */
  v: 1;
  /** 계정 표(pushAccount) — 기기에 적어 둔 값과 다르면 서비스워커가 버린다 */
  account: string;
  /** 종류 — 작업 알림(work) · 예약 작업(schedule) · 지우기 신호(clear — 글 없음, 같은 tag 를 닫는다) · 운영자 공지(notice) · 광고(ad) — lib/push/notice-sync.ts */
  kind: "work" | "schedule" | "clear" | "notice" | "ad";
  /** 같은 일은 같은 자리 — 같은 tag 의 알림을 덮어쓴다 */
  tag: string;
  /** 같은 tag 안에서 늘기만 하는 번호 — 이미 본 번호 이하는 버린다 */
  stamp: number;
  title: string;
  body: string;
  /** 누르면 열 우리 주소의 경로(/ 로 시작) */
  deeplink: string;
  /** 소리 없이 — 밤의 끝 · 실패 소식 · 진행 중 걸음(같은 자리를 조용히 고친다) */
  silent: boolean;
  /** 사람이 필요한 소식 — 서비스워커가 [확인하기] 단추 하나를 붙인다(누르면 여는 것뿐) */
  attention?: boolean;
};
const plain = (text: unknown, max: number) => (typeof text === "string" ? text.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "");
/** 우리 주소 아래 경로만 — 아니면 대화 화면 */
export function pushPath(link: unknown): string {
  const fallback = "/plan/talk";
  if (typeof link !== "string") return fallback;
  try {
    const url = new URL(link, "https://oneulstart.com");
    if (url.origin !== "https://oneulstart.com" || !url.pathname.startsWith("/") || url.pathname.startsWith("//")) return fallback;
    return `${url.pathname}${url.search}`.slice(0, 300);
  } catch { return fallback; }
}
/** 꾸러미 만들기 — 글자 길이 · 경로를 여기서 한 번 더 거른다 */
export function pushMessage(input: Omit<PushMessage, "v">): PushMessage {
  return { v: 1, account: plain(input.account, 64), kind: input.kind, tag: plain(input.tag, 80) || "oneulstart", stamp: Number.isFinite(input.stamp) ? Math.max(0, Math.floor(input.stamp)) : 0, title: plain(input.title, 60) || "오늘창업", body: plain(input.body, 160), deeplink: pushPath(input.deeplink), silent: input.silent === true, ...(input.attention === true ? { attention: true } : {}) };
}
/** 계정 표 — 계정 번호의 지문(되돌릴 수 없음). 기기 등록 때 기기에 적어 두고, 꾸러미마다 싣는다 */
export async function pushAccount(userId: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf(utf8(`oneulstart-push:${userId}`))));
  return bytesToB64url(digest).slice(0, 22);
}
/** 푸시 회사의 '같은 주제' 머리(Topic) — 아직 배달 안 된 같은 자리 소식을 새것으로 바꾼다. 32자 이하 base64url */
export async function pushTopic(tag: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", buf(utf8(tag))));
  return bytesToB64url(digest).slice(0, 32);
}

/* ── 보내기 ── */
export type PushDeviceTarget = { deviceId: string; userId: string; endpoint: string; keys: PushKeys; contentHidden: boolean };
export type PushSendResult = { status: "sent" } | { status: "gone" } | { status: "failed"; retryable: boolean };
/** 기기 하나에 한 통. 404 · 410 = 구독이 사라짐(기기 줄을 끈다) · 429 · 5xx = 다시 해 볼 수 있음 */
export async function sendWebPush(device: PushDeviceTarget, message: PushMessage, config: VapidConfig, deps: { fetcher?: typeof fetch; now?: number; ttlSeconds?: number } = {}): Promise<PushSendResult> {
  if (!pushEndpointOk(device.endpoint) || !pushKeysOk(device.keys)) return { status: "gone" };
  const fetcher = deps.fetcher ?? fetch;
  try {
    const body = await encryptPushPayload(utf8(JSON.stringify(message)), device.keys);
    const res = await fetcher(device.endpoint, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: await vapidAuthorization(device.endpoint, config, deps.now ?? Date.now()),
        "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream",
        TTL: String(deps.ttlSeconds ?? 12 * 3600), Urgency: message.silent ? "normal" : "high", Topic: await pushTopic(message.tag),
      },
      body: buf(body),
    });
    if (res.status === 201 || res.status === 200 || res.status === 202) return { status: "sent" };
    if (res.status === 404 || res.status === 410) return { status: "gone" };
    return { status: "failed", retryable: res.status === 429 || res.status >= 500 };
  } catch {
    return { status: "failed", retryable: true };
  }
}
