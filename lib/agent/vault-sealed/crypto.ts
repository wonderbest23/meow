/*
 * 봉인된 금고의 암호화 — WebCrypto(AES-256-GCM) 봉투 암호화. Cloudflare Workers 와 node 양쪽에서 돈다(globalThis.crypto 만 쓴다).
 *   항목마다 무작위 데이터 키로 내용을 잠그고, 그 데이터 키를 마스터 키로 감싼다.
 *   마스터 키는 환경 바인딩 AGENT_VAULT_KEY 로만 받는다 — 코드 · 저장소 · 로그에 값이 없다.
 *   모양: "v2:<base64 32바이트>,v1:<base64 32바이트>" — 맨 앞이 지금 쓰는 키, 뒤는 예전 키(열기만). 키를 바꿀 때 앞에 새 키를 붙이고 rewrap 을 돌린다.
 *   암호문은 그 줄의 손님 · 사이트 · 종류 · 번호에 묶인다(AAD) — 다른 손님 줄에 옮겨 붙이면 열리지 않는다.
 * 오류 글에는 내용 · 키가 들어가지 않는다.
 */

export const VAULT_KEY_ENV = "AGENT_VAULT_KEY";

export type KeyRing = { current: string; keys: ReadonlyMap<string, CryptoKey> };

/** 잠근 내용 — 전부 base64. 이 모양 그대로 저장소 한 줄이 된다 */
export type Envelope = { keyVersion: string; wrappedKey: string; wrapNonce: string; ciphertext: string; nonce: string };

/** 암호문이 묶이는 자리 */
export type Binding = { id: string; customerId: string; site: string; kind: string };

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}
export function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));
const aad = (binding: Binding) => encoder.encode([binding.customerId, binding.site, binding.kind, binding.id].join("\u0000"));

/** 환경 바인딩 글에서 열쇠 꾸러미를 만든다. 값이 없거나 모양이 틀리면 던진다(값은 오류에 넣지 않는다) */
export async function keyRingFrom(raw: string | undefined | null): Promise<KeyRing> {
  const parts = (raw ?? "").split(",").map((part) => part.trim()).filter(Boolean);
  if (!parts.length) throw new Error(`${VAULT_KEY_ENV} 가 설정되지 않았어요`);
  const keys = new Map<string, CryptoKey>();
  for (const part of parts) {
    const cut = part.indexOf(":");
    const version = cut > 0 ? part.slice(0, cut) : "";
    let bytes: Uint8Array<ArrayBuffer>;
    try { bytes = fromBase64(part.slice(cut + 1)); } catch { throw new Error(`${VAULT_KEY_ENV} 모양이 올바르지 않아요`); }
    if (!/^v[0-9]{1,6}$/.test(version) || bytes.length !== 32 || keys.has(version)) throw new Error(`${VAULT_KEY_ENV} 모양이 올바르지 않아요`);
    keys.set(version, await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]));
  }
  return { current: parts[0].slice(0, parts[0].indexOf(":")), keys };
}

/** 시험 · 내 컴퓨터 개발용 — 프로세스 안에서만 사는 임시 열쇠(어디에도 쓰지 않는다) */
export async function ephemeralKeyRing(version = "v1"): Promise<KeyRing> {
  return keyRingFrom(`${version}:${toBase64(random(32))}`);
}

export async function seal(ring: KeyRing, binding: Binding, plain: string): Promise<Envelope> {
  const master = ring.keys.get(ring.current);
  if (!master) throw new Error("금고 열쇠가 없어요");
  const dataKeyBytes = random(32);
  const dataKey = await crypto.subtle.importKey("raw", dataKeyBytes, "AES-GCM", false, ["encrypt"]);
  const nonce = random(12), wrapNonce = random(12);
  const additionalData = aad(binding);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData }, dataKey, encoder.encode(plain)));
  const wrappedKey = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: wrapNonce, additionalData }, master, dataKeyBytes));
  dataKeyBytes.fill(0);
  return { keyVersion: ring.current, wrappedKey: toBase64(wrappedKey), wrapNonce: toBase64(wrapNonce), ciphertext: toBase64(ciphertext), nonce: toBase64(nonce) };
}

async function unwrap(ring: KeyRing, binding: Binding, envelope: Envelope): Promise<Uint8Array<ArrayBuffer>> {
  const master = ring.keys.get(envelope.keyVersion);
  if (!master) throw new Error("금고를 열지 못했어요");
  try { return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(envelope.wrapNonce), additionalData: aad(binding) }, master, fromBase64(envelope.wrappedKey))); }
  catch { throw new Error("금고를 열지 못했어요"); }
}

/** 열기 — 금고(vault.ts)의 use 안에서만 부른다 */
export async function open(ring: KeyRing, binding: Binding, envelope: Envelope): Promise<string> {
  const dataKeyBytes = await unwrap(ring, binding, envelope);
  try {
    const dataKey = await crypto.subtle.importKey("raw", dataKeyBytes, "AES-GCM", false, ["decrypt"]);
    return decoder.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(envelope.nonce), additionalData: aad(binding) }, dataKey, fromBase64(envelope.ciphertext)));
  } catch { throw new Error("금고를 열지 못했어요"); }
  finally { dataKeyBytes.fill(0); }
}

/** 열쇠 바꾸기 — 내용은 열지 않고 데이터 키만 지금 열쇠로 다시 감싼다. 이미 지금 열쇠면 그대로 */
export async function rewrap(ring: KeyRing, binding: Binding, envelope: Envelope): Promise<Envelope> {
  if (envelope.keyVersion === ring.current) return envelope;
  const dataKeyBytes = await unwrap(ring, binding, envelope);
  const wrapNonce = random(12);
  const wrappedKey = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: wrapNonce, additionalData: aad(binding) }, ring.keys.get(ring.current)!, dataKeyBytes));
  dataKeyBytes.fill(0);
  return { ...envelope, keyVersion: ring.current, wrappedKey: toBase64(wrappedKey), wrapNonce: toBase64(wrapNonce) };
}
