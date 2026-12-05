/*
 * 인증 앱(TOTP) — RFC 6238(30초 · 6자리 · HMAC-SHA1) · RFC 4648 base32. WebCrypto 만 쓴다(Workers · node 양쪽).
 * 외부 업체 없음 — 구글 OTP · 마이크로소프트 Authenticator 같은 앱이 그대로 읽는 otpauth:// 주소를 만든다.
 * 복구 코드는 10개 · 10자리(대문자 · 숫자, 헷갈리는 0/O/1/I 뺌) — 저장은 SHA-256 만(원문은 한 번 보여 주고 버린다).
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const TOTP = { digits: 6, period: 30, window: 1, secretBytes: 20, recoveryCount: 10, recoveryLength: 10 } as const;

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const byte of bytes) { value = (value << 8) | byte; bits += 8; while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(text: string): Uint8Array<ArrayBuffer> {
  const clean = text.toUpperCase().replace(/[\s=-]/g, "");
  const out: number[] = [];
  let bits = 0, value = 0;
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error("base32");
    value = (value << 5) | index; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return new Uint8Array(out);
}
export const randomBytes = (length: number) => crypto.getRandomValues(new Uint8Array(length));
export const newTotpSecret = () => base32Encode(randomBytes(TOTP.secretBytes));

export async function hotp(secret: string, counter: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", base32Decode(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const message = new Uint8Array(8);
  let rest = counter;
  for (let i = 7; i >= 0; i--) { message[i] = rest & 255; rest = Math.floor(rest / 256); }
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  const offset = mac[mac.length - 1]! & 15;
  const code = ((mac[offset]! & 127) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(code % 10 ** TOTP.digits).padStart(TOTP.digits, "0");
}
export const totpCounter = (now: Date) => Math.floor(now.getTime() / 1000 / TOTP.period);
export const totpAt = (secret: string, now: Date) => hotp(secret, totpCounter(now));

/** 앞뒤 한 칸(±30초)까지 맞으면 그 칸 번호, 아니면 null. 이미 쓴 칸(usedCounter 이하)은 다시 받지 않는다(재사용 막기) */
export async function verifyTotp(secret: string, code: string, now: Date, usedCounter = -1): Promise<number | null> {
  if (!/^\d{6}$/.test(code)) return null;
  const base = totpCounter(now);
  for (let step = -TOTP.window; step <= TOTP.window; step++) {
    const counter = base + step;
    if (counter <= usedCounter) continue;
    if (await hotp(secret, counter) === code) return counter;
  }
  return null;
}
export const otpauthUri = (secret: string, account: string, issuer = "오늘창업") =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${TOTP.digits}&period=${TOTP.period}`;

export async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
export function newRecoveryCodes(): string[] {
  return Array.from({ length: TOTP.recoveryCount }, () => [...randomBytes(TOTP.recoveryLength)].map((byte) => RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length]).join(""));
}
export const normalizeRecovery = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** 문자 인증번호 6자리 */
export const newSmsCode = () => String([...randomBytes(4)].reduce((sum, byte) => sum * 256 + byte, 0) % 1_000_000).padStart(6, "0");
