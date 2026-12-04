import { fromBase64, toBase64 } from "../vault-sealed/crypto";

/*
 * 손님 기기에서 봉인 — 비밀(비밀번호 · 2단계 키 · 앱 비밀번호 · API 키)은 손님 브라우저에서 작업 서버의 공개키로 잠가 보낸다. 오늘창업 서버는 암호문만 넘긴다(명세 03 L147 · L049).
 *   참고 앱은 휴대폰에서 봉인 레코드로 만들어 보낸다. 우리는 브라우저 WebCrypto 로 같은 일을 한다(구현(다른 길) — 휴대폰 금고 열쇠는 앱 새 버전 #602 몫).
 *   모양: ECDH P-256(보낼 때마다 새 임시 키) → HKDF-SHA256 → AES-256-GCM. 덧붙인 자료(AAD) = 목적 · 칸 이름 — 비밀번호 상자를 2단계 키 칸에 옮겨 붙이면 열리지 않는다.
 *   공개키  오늘창업 환경값 AGENT_VAULT_TRANSIT_PUBLIC_KEY (base64 raw 65바이트 — 비밀이 아니다)
 *   개인키  작업 서버 환경값 AGENT_VAULT_TRANSIT_KEY (base64 PKCS8 — 값은 저장소 · 로그에 없다). 두 값은 사장님이 만든다(scripts/agent-vault-transit-keygen.mts)
 * 오류 글에 값 · 열쇠가 들어가지 않는다. 시험: scripts/agent-vault-login.test.ts
 */
export const TRANSIT_PUBLIC_ENV = "AGENT_VAULT_TRANSIT_PUBLIC_KEY";
export const TRANSIT_PRIVATE_ENV = "AGENT_VAULT_TRANSIT_KEY";
export type TransitField = "password" | "totp" | "app_password" | "api_key";
export const TRANSIT_FIELDS: readonly TransitField[] = ["password", "totp", "app_password", "api_key"];
export type TransitBox = { v: 1; epk: string; iv: string; ct: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ECDH = { name: "ECDH", namedCurve: "P-256" } as const;
const aad = (field: TransitField) => encoder.encode(`oneul-vault-login:v1:${field}`);
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

async function aesKey(shared: ArrayBuffer, epk: Uint8Array<ArrayBuffer>, usage: KeyUsage): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: epk, info: encoder.encode("oneul-vault-login") }, base, { name: "AES-GCM", length: 256 }, false, [usage]);
}

/** 공개키 글이 쓸 만한가(base64 raw 65바이트 · 04 로 시작) — 쓸 만하면 그대로, 아니면 null */
export function usableTransitPublic(raw: string | undefined | null): string | null {
  const text = (raw ?? "").trim();
  if (!text || !B64.test(text)) return null;
  try { const bytes = fromBase64(text); return bytes.length === 65 && bytes[0] === 4 ? text : null; } catch { return null; }
}

/** 손님 기기 — 한 칸을 잠근다 */
export async function sealForRunner(publicKey: string, field: TransitField, plain: string): Promise<TransitBox> {
  const peer = await crypto.subtle.importKey("raw", fromBase64(publicKey), ECDH, false, []);
  const mine = await crypto.subtle.generateKey(ECDH, true, ["deriveBits"]) as CryptoKeyPair;
  const epk = new Uint8Array(await crypto.subtle.exportKey("raw", mine.publicKey));
  const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, mine.privateKey, 256);
  const key = await aesKey(shared, epk, "encrypt");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(field) }, key, encoder.encode(plain)));
  return { v: 1, epk: toBase64(epk), iv: toBase64(iv), ct: toBase64(ct) };
}

/** 받은 상자 모양만 본다(오늘창업 서버 — 열 수 없다). 맞으면 아는 칸만 고른 새 상자 */
export function cleanTransitBox(raw: unknown): TransitBox | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const box = raw as Record<string, unknown>;
  const ok = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max && B64.test(value);
  if (box.v !== 1 || !ok(box.epk, 100) || !ok(box.iv, 24) || !ok(box.ct, 4000)) return null;
  return { v: 1, epk: box.epk, iv: box.iv, ct: box.ct };
}

/** 작업 서버 — 개인키(PKCS8 base64)를 한 번 읽어 둔다 */
export async function transitPrivateKey(raw: string | undefined | null): Promise<CryptoKey> {
  const text = (raw ?? "").trim();
  if (!text) throw new Error(`${TRANSIT_PRIVATE_ENV} 가 설정되지 않았어요`);
  try { return await crypto.subtle.importKey("pkcs8", fromBase64(text), ECDH, false, ["deriveBits"]); }
  catch { throw new Error(`${TRANSIT_PRIVATE_ENV} 모양이 올바르지 않아요`); }
}

/** 작업 서버 — 한 칸을 연다. 이 값은 곧바로 금고(seal)로 들어가고 다른 곳에 두지 않는다 */
export async function openFromBrowser(privateKey: CryptoKey, field: TransitField, box: TransitBox): Promise<string> {
  try {
    const epk = fromBase64(box.epk);
    const peer = await crypto.subtle.importKey("raw", epk, ECDH, false, []);
    const shared = await crypto.subtle.deriveBits({ name: "ECDH", public: peer }, privateKey, 256);
    const key = await aesKey(shared, epk, "decrypt");
    return decoder.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(box.iv), additionalData: aad(field) }, key, fromBase64(box.ct)));
  } catch { throw new Error("봉인된 값을 열지 못했어요"); }
}

/** 열쇠 한 쌍 만들기 — 사장님이 한 번 돌린다(scripts/agent-vault-transit-keygen.mts) */
export async function newTransitKeys(): Promise<{ publicKey: string; privateKey: string }> {
  const pair = await crypto.subtle.generateKey(ECDH, true, ["deriveBits"]) as CryptoKeyPair;
  return { publicKey: toBase64(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))), privateKey: toBase64(new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))) };
}
