/*
 * 사이트 2단계 인증 키(인증 앱 시드) — 모양 검사와 6자리 코드 만들기(RFC 6238 TOTP · HMAC-SHA1 · 30초 · 6자리). WebCrypto 만 쓴다(작업 서버 node · 시험 양쪽).
 * 근거: 참고 앱 앱 코드 store_login 의 시드 정리(공백 제거 · 대문자 · base32 검사, 명세 03 L049 `SP:4778-4795`) · 방침 7.1 "인증 앱 시드는 절대 내주지 않으며 6자리 코드만 만든다"(L050 · L227 · R3 L250).
 * 이 파일은 시드를 돌려주는 함수가 없다 — totpCode 는 코드만 낸다. 시드는 금고(vault-sealed/vault.ts)의 use 안에서만 열린다.
 * 시험: scripts/agent-vault-login.test.ts (RFC 6238 부록 B 시험값)
 */
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const TOTP_DIGITS = 6;
export const TOTP_PERIOD_SECONDS = 30;

/** 손님이 넣은 시드 — 공백 · 줄표 제거 · 대문자 · 끝의 = 제거 뒤 base32 글자만 · 16~128자(80비트 이상). 틀리면 null(값은 오류에 넣지 않는다) */
export function cleanTotpSeed(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const seed = raw.replace(/[\s-]/g, "").toUpperCase().replace(/=+$/, "");
  if (seed.length < 16 || seed.length > 128) return null;
  for (const char of seed) if (!BASE32.includes(char)) return null;
  return seed;
}

function base32Bytes(seed: string): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  let buffer = 0, bits = 0;
  for (const char of seed) {
    buffer = (buffer << 5) | BASE32.indexOf(char);
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((buffer >> bits) & 0xff); }
  }
  return new Uint8Array(out);
}

/** 바이트 그대로의 키로 코드 — RFC 6238 시험값을 그대로 돌리려고 따로 둔다 */
export async function totpFromKey(key: Uint8Array<ArrayBuffer>, atMs: number, digits = TOTP_DIGITS): Promise<string> {
  const counter = Math.floor(atMs / 1000 / TOTP_PERIOD_SECONDS);
  const message = new Uint8Array(8);
  let rest = counter;
  for (let i = 7; i >= 0; i--) { message[i] = rest & 0xff; rest = Math.floor(rest / 256); }
  const hmacKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", hmacKey, message));
  const offset = mac[mac.length - 1] & 0x0f;
  const binary = ((mac[offset] & 0x7f) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, "0");
}

/** 정리된 base32 시드로 지금(또는 atMs) 6자리 코드 */
export async function totpCode(seed: string, atMs: number = Date.now()): Promise<string> {
  const clean = cleanTotpSeed(seed);
  if (!clean) throw new Error("2단계 인증 키 모양이 올바르지 않아요");
  const key = base32Bytes(clean);
  try { return await totpFromKey(key, atMs); } finally { key.fill(0); }
}
