import { createCipheriv, createDecipheriv, createHmac, createPrivateKey, createPublicKey, diffieHellman, generateKeyPairSync, hkdfSync, randomBytes, sign as edSign, type KeyObject } from "node:crypto";
import type { Binding, Envelope } from "../vault-sealed/crypto";
import { GRANT_PREFIX, PROOF_PREFIX, REVOKE_PREFIX, b64, keyIdOf, unb64, verifyEd25519 } from "./proof";
import { DAY_MS, grantAfterLastOff } from "./rules";

/*
 * 휴대폰 금고 — 작업 서버 쪽(node 전용). 시험: scripts/phone-vault.test.ts
 * 근거: 참고 앱 금고(명세 03 3-1 ~ 3-4) · 우리 계획(명세 06 3-1 · 3-2 · 4-2 길 C). 정보 문자열은 우리 것(oneulstart.vault.v1.*).
 *
 *   휴대폰                                   작업 서버(이 파일)
 *   마스터 키 M(키체인, 동기화)                신원 키 R(X25519) — 공개키는 앱 안 허용 목록에 고정
 *   M → HKDF → 계정 서명키 · 기록 열쇠 · 빌려주는 열쇠 L · 장부 열쇠 · key_id
 *   허락 = {v, type:"grant", user_id, node, challenge, sign_pk, log_pk, custody, user_key(L), not_after_ms, policy}
 *          계정 서명키로 서명 → R 로 HPKE(X25519 · HKDF-SHA256 · ChaCha20-Poly1305) 봉인 → 웹 · Workers 는 봉인된 채 넘기기만
 *                                            열어서 서명 · 도전값 · 등록된 공개키 · 만료를 확인 → L 을 메모리에만
 *   항목 열쇠 = HKDF(L, 소금 = 항목 번호) · ChaCha20-Poly1305 · AAD = [목적, "1", 항목 번호, 계정, key_id, 보관처, 종류, 사이트]
 *   끄기(revoke) = 비밀이 없는 서명된 명령 → L 을 지우고 끈 시각을 적는다. 그보다 먼저 내준 도전값으로 만든 허락은 받지 않는다(마지막 조작이 이긴다)
 *   재시작하면 L 은 사라진다(디스크 · DB 에 쓰지 않는다) — 앱을 다시 열면 새 허락이 온다.
 * 아이폰 쪽 같은 계산: mobile/ios/App/App/OneulVaultPlugin.swift
 */

export const INFO = {
  accountSign: "oneulstart.vault.v1.account-sign",
  log: "oneulstart.vault.v1.log",
  lendRunner: "oneulstart.vault.v1.lend-runner",
  ledger: "oneulstart.vault.v1.ledger",
  record: "oneulstart.vault.v1.record",
  grantHpke: "oneulstart.vault.v1.grant",
} as const;
export const RECORD_PURPOSE = "oneulstart.vault.record";
export const CUSTODY = "runner";
/** 도전값이 살아 있는 시간 */
export const CHALLENGE_TTL_MS = 5 * 60_000;

const ED_PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex");
const X_PKCS8 = Buffer.from("302e020100300506032b656e04220420", "hex");
const X_SPKI = Buffer.from("302a300506032b656e032100", "hex");
const hkdf = (ikm: Uint8Array, salt: Uint8Array, info: string, size = 32) => Buffer.from(hkdfSync("sha256", ikm, salt, info, size));
const rawPublic = (key: KeyObject) => (key.export({ format: "der", type: "spki" }) as Buffer).subarray(-32);
export const x25519Private = (raw: Uint8Array) => createPrivateKey({ key: Buffer.concat([X_PKCS8, raw]), format: "der", type: "pkcs8" });
const x25519Public = (raw: Uint8Array) => createPublicKey({ key: Buffer.concat([X_SPKI, raw]), format: "der", type: "spki" });

/* ── 휴대폰과 같은 파생(시험 · 서로 맞추기용 — 운영에서 M 은 휴대폰 밖에 없다) ── */
export type AccountKeys = { signSeed: Buffer; signPk: Buffer; logSk: Buffer; logPk: Buffer; lendKey: Buffer; ledgerKey: Buffer; keyId: string };
export async function deriveAccountKeys(master: Uint8Array): Promise<AccountKeys> {
  if (master.length !== 32) throw new Error("마스터 키 길이");
  const empty = new Uint8Array(0);
  const signSeed = hkdf(master, empty, INFO.accountSign), logSk = hkdf(master, empty, INFO.log);
  const signPk = rawPublic(createPublicKey(createPrivateKey({ key: Buffer.concat([ED_PKCS8, signSeed]), format: "der", type: "pkcs8" })));
  const logPk = rawPublic(createPublicKey(x25519Private(logSk)));
  return { signSeed, signPk, logSk, logPk, lendKey: hkdf(master, empty, INFO.lendRunner), ledgerKey: hkdf(master, empty, INFO.ledger), keyId: await keyIdOf(signPk) };
}
export function signWithSeed(seed: Uint8Array, message: string): Buffer {
  return edSign(null, Buffer.from(message), createPrivateKey({ key: Buffer.concat([ED_PKCS8, seed]), format: "der", type: "pkcs8" }));
}
export const accountProof = (keys: AccountKeys, userId: string) => b64(signWithSeed(keys.signSeed, `${PROOF_PREFIX}${userId}`));

/* ── HPKE (RFC 9180, base 모드, DHKEM(X25519, HKDF-SHA256) · HKDF-SHA256 · ChaCha20-Poly1305) ── */
const i2osp = (value: number, size: number) => { const out = Buffer.alloc(size); out.writeUIntBE(value, 0, size); return out; };
const KEM_SUITE = Buffer.concat([Buffer.from("KEM"), i2osp(0x0020, 2)]);
const HPKE_SUITE = Buffer.concat([Buffer.from("HPKE"), i2osp(0x0020, 2), i2osp(0x0001, 2), i2osp(0x0003, 2)]);
const extract = (salt: Uint8Array, ikm: Uint8Array) => createHmac("sha256", salt).update(ikm).digest();
function expand(prk: Uint8Array, info: Uint8Array, size: number) {
  const blocks: Buffer[] = [];
  let previous = Buffer.alloc(0);
  for (let i = 1; blocks.length * 32 < size; i++) { previous = createHmac("sha256", prk).update(Buffer.concat([previous, info, Buffer.from([i])])).digest(); blocks.push(previous); }
  return Buffer.concat(blocks).subarray(0, size);
}
const labeledExtract = (suite: Buffer, salt: Uint8Array, label: string, ikm: Uint8Array) => extract(salt, Buffer.concat([Buffer.from("HPKE-v1"), suite, Buffer.from(label), ikm]));
const labeledExpand = (suite: Buffer, prk: Uint8Array, label: string, info: Uint8Array, size: number) => expand(prk, Buffer.concat([i2osp(size, 2), Buffer.from("HPKE-v1"), suite, Buffer.from(label), info]), size);
const sharedSecret = (dh: Uint8Array, enc: Uint8Array, pkR: Uint8Array) => labeledExpand(KEM_SUITE, labeledExtract(KEM_SUITE, Buffer.alloc(0), "eae_prk", dh), "shared_secret", Buffer.concat([enc, pkR]), 32);
function keySchedule(shared: Uint8Array, info: Uint8Array) {
  const context = Buffer.concat([Buffer.from([0]), labeledExtract(HPKE_SUITE, Buffer.alloc(0), "psk_id_hash", Buffer.alloc(0)), labeledExtract(HPKE_SUITE, Buffer.alloc(0), "info_hash", info)]);
  const secret = labeledExtract(HPKE_SUITE, shared, "secret", Buffer.alloc(0));
  return { key: labeledExpand(HPKE_SUITE, secret, "key", context, 32), nonce: labeledExpand(HPKE_SUITE, secret, "base_nonce", context, 12) };
}
function chachaSeal(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plain: Uint8Array) {
  const cipher = createCipheriv("chacha20-poly1305", key, nonce, { authTagLength: 16 });
  cipher.setAAD(aad, { plaintextLength: plain.length });
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}
function chachaOpen(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, sealed: Uint8Array) {
  if (sealed.length < 16) throw new Error("open");
  const decipher = createDecipheriv("chacha20-poly1305", key, nonce, { authTagLength: 16 });
  decipher.setAAD(aad, { plaintextLength: sealed.length - 16 });
  decipher.setAuthTag(sealed.subarray(sealed.length - 16));
  return Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
}
export function hpkeSeal(pkR: Uint8Array, info: string, aad: string, plain: Uint8Array): { enc: string; ct: string } {
  const eph = generateKeyPairSync("x25519");
  const enc = rawPublic(eph.publicKey);
  const { key, nonce } = keySchedule(sharedSecret(diffieHellman({ privateKey: eph.privateKey, publicKey: x25519Public(pkR) }), enc, pkR), Buffer.from(info));
  return { enc: b64(enc), ct: b64(chachaSeal(key, nonce, Buffer.from(aad), plain)) };
}
export function hpkeOpen(skR: KeyObject, info: string, aad: string, sealed: { enc: unknown; ct: unknown }): Buffer {
  const enc = unb64(sealed.enc, 32), ct = unb64(sealed.ct);
  if (!enc || !ct) throw new Error("open");
  const pkR = rawPublic(createPublicKey(skR));
  const { key, nonce } = keySchedule(sharedSecret(diffieHellman({ privateKey: skR, publicKey: x25519Public(enc) }), enc, pkR), Buffer.from(info));
  return chachaOpen(key, nonce, Buffer.from(aad), ct);
}

/* ── 항목 봉인(작업 서버가 빌린 L 로) ── */
const uuidBytes = (id: string) => Buffer.from(id.replace(/-/g, ""), "hex");
export const recordAad = (binding: Binding, keyId: string) => [RECORD_PURPOSE, "1", binding.id, binding.customerId, keyId, CUSTODY, binding.kind, binding.site].join("\n");
export function sealRecord(lendKey: Uint8Array, keyId: string, binding: Binding, plain: string): Envelope {
  const key = hkdf(lendKey, uuidBytes(binding.id), INFO.record), nonce = randomBytes(12);
  try { return { keyVersion: `p${keyId}`, wrappedKey: "", wrapNonce: "", nonce: b64(nonce), ciphertext: b64(chachaSeal(key, nonce, Buffer.from(recordAad(binding, keyId)), Buffer.from(plain))) }; }
  finally { key.fill(0); }
}
export function openRecord(lendKey: Uint8Array, keyId: string, binding: Binding, envelope: Envelope): string {
  if (envelope.keyVersion !== `p${keyId}`) throw new Error("금고를 열지 못했어요");
  const key = hkdf(lendKey, uuidBytes(binding.id), INFO.record);
  try { return chachaOpen(key, unb64(envelope.nonce, 12) ?? Buffer.alloc(0), Buffer.from(recordAad(binding, keyId)), unb64(envelope.ciphertext) ?? Buffer.alloc(0)).toString(); }
  catch { throw new Error("금고를 열지 못했어요"); }
  finally { key.fill(0); }
}

/* ── 허락을 받는 열쇠 관리자(작업 서버 메모리) ── */
export type GrantBody = { v: 1; type: "grant"; user_id: string; node: string; challenge: string; sign_pk: string; log_pk: string; custody: string; user_key: string; not_after_ms: number; policy: Record<string, never> };
export type GrantResult = { ok: true; notAfterMs: number } | { ok: false; reason: "bad_seal" | "bad_signature" | "unknown_key" | "bad_challenge" | "wrong_node" | "after_off" | "expired" | "bad_grant" };
type Lent = { key: Buffer; keyId: string; notAfterMs: number };

export class PhoneKeyManager {
  readonly #identity: KeyObject;
  readonly #lent = new Map<string, Lent>();
  readonly #challenges = new Map<string, number>();
  readonly #offAt = new Map<string, number>();
  readonly #phoneOwners = new Set<string>();
  readonly sealPk: string;
  constructor(identitySk: Uint8Array, readonly node: string, private readonly aliasOf: (userId: string) => Promise<string>, private readonly now: () => number = () => Date.now()) {
    if (identitySk.length !== 32 || !/^[a-z0-9-]{1,40}$/.test(node)) throw new Error("작업 서버 신원 키 모양");
    this.#identity = x25519Private(identitySk);
    this.sealPk = b64(rawPublic(createPublicKey(this.#identity)));
  }

  /** 도전값 — 한 번만 쓰고 5분 뒤 버린다. 시각은 이 서버 시계(만료 계산의 기준) */
  challenge(): { node: string; challenge: string; issuedAtMs: number; sealPk: string } {
    const at = this.now();
    for (const [value, issued] of this.#challenges) if (at - issued > CHALLENGE_TTL_MS) this.#challenges.delete(value);
    const challenge = b64(randomBytes(16));
    this.#challenges.set(challenge, at);
    return { node: this.node, challenge, issuedAtMs: at, sealPk: this.sealPk };
  }

  /** 봉인된 허락을 받는다 — registeredSignPk 는 Workers 가 운영 DB(계정 공개키 표)에서 실어 보낸 값 */
  async acceptGrant(input: { sealed: { enc: unknown; ct: unknown }; registeredSignPk: string; userId: string }): Promise<GrantResult> {
    let envelope: { grant?: unknown; sig?: unknown };
    try { envelope = JSON.parse(hpkeOpen(this.#identity, INFO.grantHpke, this.node, input.sealed).toString()) as typeof envelope; } catch { return { ok: false, reason: "bad_seal" }; }
    if (typeof envelope.grant !== "string" || envelope.grant.length > 4000) return { ok: false, reason: "bad_grant" };
    const signPk = unb64(input.registeredSignPk, 32), sig = unb64(envelope.sig, 64);
    if (!signPk || !sig) return { ok: false, reason: "unknown_key" };
    if (!(await verifyEd25519(signPk, `${GRANT_PREFIX}${envelope.grant}`, sig))) return { ok: false, reason: "bad_signature" };
    let grant: GrantBody;
    try { grant = JSON.parse(envelope.grant) as GrantBody; } catch { return { ok: false, reason: "bad_grant" }; }
    if (grant.v !== 1 || grant.type !== "grant" || grant.custody !== CUSTODY || grant.user_id !== input.userId) return { ok: false, reason: "bad_grant" };
    if (grant.sign_pk !== input.registeredSignPk) return { ok: false, reason: "unknown_key" };
    if (grant.node !== this.node) return { ok: false, reason: "wrong_node" };
    const issued = this.#challenges.get(grant.challenge);
    const at = this.now();
    if (issued === undefined || at - issued > CHALLENGE_TTL_MS) return { ok: false, reason: "bad_challenge" };
    this.#challenges.delete(grant.challenge);
    const alias = await this.aliasOf(grant.user_id);
    if (!grantAfterLastOff(issued, this.#offAt.get(alias) ?? null)) return { ok: false, reason: "after_off" };
    const key = unb64(grant.user_key, 32);
    // 만료는 도전값 시각 + 최대 30일을 넘지 못한다(휴대폰 시계를 믿지 않는다)
    const notAfterMs = Math.min(Number(grant.not_after_ms), issued + 30 * DAY_MS);
    if (!key || !Number.isFinite(notAfterMs)) return { ok: false, reason: "bad_grant" };
    if (notAfterMs <= at) return { ok: false, reason: "expired" };
    this.#forget(alias);
    this.#lent.set(alias, { key: Buffer.from(key), keyId: await keyIdOf(signPk), notAfterMs });
    key.fill(0);
    this.#offAt.delete(alias);
    this.#phoneOwners.add(alias);
    return { ok: true, notAfterMs };
  }

  /** 끄기 — 서명만 맞으면 바로 지운다(비밀이 없는 명령). 끈 시각은 이 서버 시계 */
  async acceptRevoke(input: { revoke: unknown; sig: unknown; registeredSignPk: string; userId: string }): Promise<boolean> {
    const signPk = unb64(input.registeredSignPk, 32), sig = unb64(input.sig, 64);
    if (typeof input.revoke !== "string" || !signPk || !sig || !(await verifyEd25519(signPk, `${REVOKE_PREFIX}${input.revoke}`, sig))) return false;
    let body: { v?: unknown; type?: unknown; user_id?: unknown };
    try { body = JSON.parse(input.revoke) as typeof body; } catch { return false; }
    if (body.v !== 1 || body.type !== "revoke" || body.user_id !== input.userId) return false;
    const alias = await this.aliasOf(input.userId);
    this.#forget(alias);
    this.#offAt.set(alias, this.now());
    this.#phoneOwners.add(alias);
    return true;
  }

  /** 웹의 '모든 기기 금고 접근 끄기'(명세 06 7-3 분실) — 서명 없이 끈다. 끄기는 접근을 줄이기만 해서 기기 서명이 필요 없다(켜기는 늘 휴대폰 서명).
   *  Workers 만 부른다(x-agent-key). 끈 시각은 이 서버 시계 — 그 전에 받은 도전값으로 만든 허락은 받지 않는다 */
  async forceOff(userId: string): Promise<void> {
    const alias = await this.aliasOf(userId);
    this.#forget(alias);
    this.#offAt.set(alias, this.now());
    this.#phoneOwners.add(alias);
  }

  /** 작업 시작 때 Workers 가 '이 손님은 휴대폰 금고' 라고 알려 준다(재시작 뒤에도 서버 금고로 새 항목을 만들지 않게) */
  markPhone(alias: string) { this.#phoneOwners.add(alias); }
  custodyOf(alias: string): "phone" | "server" { return this.#phoneOwners.has(alias) ? "phone" : "server"; }
  isOff(alias: string) { return this.#offAt.has(alias); }

  /** 빌린 열쇠로 한 번 쓰기 — 열쇠는 밖으로 돌려주지 않는다. 만료면 잊는다 */
  withLent<T>(alias: string, use: (key: Buffer, keyId: string) => T): T | null {
    const lent = this.#lent.get(alias);
    if (!lent) return null;
    if (lent.notAfterMs <= this.now()) { this.#forget(alias); return null; }
    return use(lent.key, lent.keyId);
  }

  #forget(alias: string) { const lent = this.#lent.get(alias); if (lent) { lent.key.fill(0); this.#lent.delete(alias); } }
  toJSON() { return "[휴대폰 금고 열쇠 관리자]"; }
  toString() { return "[휴대폰 금고 열쇠 관리자]"; }
}

/** 봉인된 금고(SealedVault)에 끼우는 휴대폰 보관처 — 항목마다 빌린 열쇠에서 열쇠를 뽑는다 */
export type VaultCustody = {
  custodyOf(customerId: string): "phone" | "server";
  seal(binding: Binding, plain: string): Promise<Envelope>;
  open(binding: Binding, envelope: Envelope): Promise<string>;
};
export function phoneCustody(manager: PhoneKeyManager): VaultCustody {
  return {
    custodyOf: (customerId) => manager.custodyOf(customerId),
    async seal(binding, plain) {
      const sealed = manager.withLent(binding.customerId, (key, keyId) => sealRecord(key, keyId, binding, plain));
      // 허락이 없으면 새 항목을 만들지 않는다(03 R9 · R10)
      if (!sealed) throw new Error(manager.isOff(binding.customerId) ? "휴대폰 금고가 꺼져 있어요(delegation_off)" : "휴대폰 앱에서 금고를 열어 주세요(grant_required)");
      return sealed;
    },
    async open(binding, envelope) {
      const plain = manager.withLent(binding.customerId, (key, keyId) => openRecord(key, keyId, binding, envelope));
      if (plain === null) throw new Error("휴대폰 앱을 한 번 열어 주세요(grant_required)");
      return plain;
    },
  };
}
