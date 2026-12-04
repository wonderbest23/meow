/*
 * 휴대폰 금고 — 계정 공개키 확인(WebCrypto 만 — Workers · node 양쪽). 시험: scripts/phone-vault.test.ts
 *   key_id   = 계정 서명 공개키(Ed25519, 32바이트)의 SHA-256 앞 8바이트, 16진수 16자(명세 03 3-1)
 *   proof    = 계정 서명키로 '우리 접두 + 계정 번호'에 서명한 것 — 등록하는 사람이 그 열쇠를 가졌다는 증거
 *   서명 검사 = Ed25519(서명된 글은 늘 우리 접두로 시작 — 다른 용도 서명과 섞이지 않게)
 */
export const PROOF_PREFIX = "oneulstart.vault.v1.account-proof\n";
export const GRANT_PREFIX = "oneulstart.vault.v1.grant\n";
export const REVOKE_PREFIX = "oneulstart.vault.v1.revoke\n";

export const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
export function unb64(text: unknown, size?: number): Uint8Array<ArrayBuffer> | null {
  if (typeof text !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(text) || text.length > 200_000) return null;
  try {
    const bytes = Uint8Array.from(atob(text), (ch) => ch.charCodeAt(0));
    return size === undefined || bytes.length === size ? bytes : null;
  } catch { return null; }
}

export async function keyIdOf(signPk: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", signPk as Uint8Array<ArrayBuffer>));
  return Array.from(digest.slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Ed25519 서명 검사 — 모양이 틀리거나 서명이 안 맞으면 false(던지지 않는다) */
export async function verifyEd25519(signPk: Uint8Array, message: string, signature: Uint8Array): Promise<boolean> {
  if (signPk.length !== 32 || signature.length !== 64) return false;
  try {
    const key = await crypto.subtle.importKey("raw", signPk as Uint8Array<ArrayBuffer>, { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, signature as Uint8Array<ArrayBuffer>, new TextEncoder().encode(message));
  } catch { return false; }
}

export const accountProofMessage = (userId: string) => `${PROOF_PREFIX}${userId}`;
