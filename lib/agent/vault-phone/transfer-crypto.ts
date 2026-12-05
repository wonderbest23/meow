import { createCipheriv, createDecipheriv, createHash, createPrivateKey, createPublicKey, diffieHellman, hkdfSync, randomBytes, timingSafeEqual, type KeyObject } from "node:crypto";

/*
 * 새 기기로 금고 열쇠 옮기기 — 암호 계산의 기준 구현(node). 아이폰(VaultTransfer.swift, CryptoKit) · 안드로이드(VaultTransfer.kt, BouncyCastle)가
 * 같은 입력에서 같은 값을 내는지 scripts/phone-vault-transfer.test.ts 가 scripts/fixtures/phone-vault-transfer*.json 으로 확인한다.
 * 이 파일은 서버가 쓰지 않는다(서버는 공개값 · 암호문만 나른다) — 시험과 기준값 만들기 전용.
 *
 * 구현(다른 길): 명세 06 7-2 는 6자리 숫자로 두 기기를 묶는 PAKE 를 말하지만 CryptoKit 에 PAKE 가 없다.
 *   대입: 같은 목적의 표준 짜임 — 해시 약속 + X25519 + 짧은 확인 숫자(SAS, ZRTP · Bluetooth 숫자 비교와 같은 원리).
 *   1) 새 기기 B: 임시 X25519 키 skB → 약속 commit = SHA-256(pkB) 만 먼저 서버에 올린다
 *   2) 옛 기기 A: 앱이 그린 확인 창 + Face ID · 지문 → 임시 키 skA → pkA 를 올린다
 *   3) B: pkA 를 받은 뒤에야 pkB 를 연다(서버는 SHA-256(pkB) = commit 인지 본다 — 순서를 바꿔 숫자를 맞추는 공격을 막는다)
 *   4) 두 기기가 같은 기록(transcript)에서 6자리 숫자를 계산한다. B 가 숫자를 보여 주고, 사람이 A 에 입력한다.
 *      A(열쇠를 가진 쪽)가 자기 숫자와 같을 때만 봉인한다 — 서버가 가운데서 키를 바꿔 끼우면 숫자가 달라 A 가 아무것도 내보내지 않는다.
 *      (명세 그림은 A 가 보여 주고 B 가 입력이지만, 그러면 B 가 숫자를 확인하기 전에 A 가 이미 봉인을 내보내야 한다 —
 *       가운데 낀 서버가 그 봉인을 열 수 있다. 열쇠를 가진 쪽이 확인하도록 방향만 바꿨다.)
 *   5) 봉인: key = HKDF-SHA256(X25519(skA, pkB), salt = 기록 해시, info = SEAL_INFO) · ChaCha20-Poly1305(aad = 기록 해시)
 *   6) B 는 연 열쇠의 key_id 가 계정에 등록된 key_id 와 같을 때만 보관한다.
 */
export const TRANSFER_PREFIX = "oneulstart.vault.v1.transfer";
export const TRANSFER_SEAL_INFO = "oneulstart.vault.v1.transfer-seal";
export const TRANSFER_TTL_MS = 600_000;

const X_PKCS8 = Buffer.from("302e020100300506032b656e04220420", "hex");
const X_SPKI = Buffer.from("302a300506032b656e032100", "hex");
const xPrivate = (raw: Uint8Array): KeyObject => createPrivateKey({ key: Buffer.concat([X_PKCS8, raw]), format: "der", type: "pkcs8" });
const xPublic = (raw: Uint8Array): KeyObject => createPublicKey({ key: Buffer.concat([X_SPKI, raw]), format: "der", type: "spki" });
export const xPublicOf = (sk: Uint8Array): Buffer => (createPublicKey(xPrivate(sk)).export({ format: "der", type: "spki" }) as Buffer).subarray(-32);
const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest();

/** 약속 — 새 기기 임시 공개키의 SHA-256(base64) */
export const transferCommit = (pkB: Uint8Array) => sha256(pkB).toString("base64");
/** 기록 — 접두 · 옮기기 번호 · 약속 · 두 공개키(base64)를 줄바꿈으로 */
export const transcript = (id: string, commit: string, pkA: string, pkB: string) => [TRANSFER_PREFIX, id, commit, pkA, pkB].join("\n");
export const transcriptHash = (id: string, commit: string, pkA: string, pkB: string) => sha256(transcript(id, commit, pkA, pkB));
/** 6자리 확인 숫자 — 기록 해시 앞 4바이트(큰 끝 부호 없는 정수) % 1,000,000, 앞을 0 으로 채운다 */
export function sasOf(hash: Uint8Array): string {
  const value = ((hash[0]! << 24) >>> 0) + (hash[1]! << 16) + (hash[2]! << 8) + hash[3]!;
  return String(value % 1_000_000).padStart(6, "0");
}
export const sasEqual = (a: string, b: string) => /^\d{6}$/.test(a) && /^\d{6}$/.test(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export function sealKey(sk: Uint8Array, peerPk: Uint8Array, hash: Uint8Array): Buffer {
  const shared = diffieHellman({ privateKey: xPrivate(sk), publicKey: xPublic(peerPk) });
  return Buffer.from(hkdfSync("sha256", shared, hash, TRANSFER_SEAL_INFO, 32));
}

/** 옛 기기 — 사람이 입력한 숫자가 자기 숫자와 같을 때만 봉인. 다르면 null(아무것도 내보내지 않는다) */
export function sealForNewDevice(input: { id: string; commit: string; skA: Uint8Array; pkB: string; typedCode: string; master: Uint8Array; nonce?: Uint8Array }): { nonce: string; ct: string } | null {
  const pkB = Buffer.from(input.pkB, "base64");
  if (pkB.length !== 32 || transferCommit(pkB) !== input.commit) return null;
  const hash = transcriptHash(input.id, input.commit, xPublicOf(input.skA).toString("base64"), input.pkB);
  if (!sasEqual(sasOf(hash), input.typedCode)) return null;
  const nonce = Buffer.from(input.nonce ?? randomBytes(12));
  const cipher = createCipheriv("chacha20-poly1305", sealKey(input.skA, pkB, hash), nonce, { authTagLength: 16 });
  cipher.setAAD(hash);
  const ct = Buffer.concat([cipher.update(input.master), cipher.final(), cipher.getAuthTag()]);
  return { nonce: nonce.toString("base64"), ct: ct.toString("base64") };
}

/** 새 기기 — 봉인을 열어 마스터 키(32바이트). 열리지 않으면 던진다 */
export function openOnNewDevice(input: { id: string; commit: string; skB: Uint8Array; pkA: string; sealed: { nonce: string; ct: string } }): Buffer {
  const pkB = xPublicOf(input.skB).toString("base64");
  const hash = transcriptHash(input.id, input.commit, input.pkA, pkB);
  const ct = Buffer.from(input.sealed.ct, "base64"), nonce = Buffer.from(input.sealed.nonce, "base64");
  if (nonce.length !== 12 || ct.length !== 48) throw new Error("transfer seal shape");
  const decipher = createDecipheriv("chacha20-poly1305", sealKey(input.skB, Buffer.from(input.pkA, "base64"), hash), nonce, { authTagLength: 16 });
  decipher.setAAD(hash);
  decipher.setAuthTag(ct.subarray(32));
  return Buffer.concat([decipher.update(ct.subarray(0, 32)), decipher.final()]);
}
