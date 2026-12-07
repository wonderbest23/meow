import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { vaultApi } from "../lib/agent/vault-api";
import { GRANT_PREFIX, REVOKE_PREFIX, b64, keyIdOf, verifyEd25519 } from "../lib/agent/vault-phone/proof";
import { CHALLENGE_TTL_MS, INFO, PhoneKeyManager, accountProof, deriveAccountKeys, hpkeOpen, hpkeSeal, openRecord, phoneCustody, sealRecord, signWithSeed, x25519Private, type AccountKeys } from "../lib/agent/vault-phone/runner-keys";
import { DAY_MS, HOUR_MS, canCreateKey, canResetKey, delegationState, grantDays, grantNotAfter, keyState, renewIntervalMs } from "../lib/agent/vault-phone/rules";
import { phoneVaultAction, phoneVaultState, registerAccountKey, vaultCustodyOf, type RunnerVaultLink } from "../lib/agent/vault-phone/service";
import { memoryPhoneVaultStore } from "../lib/agent/vault-phone/store";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";

/*
 * 휴대폰 금고 열쇠 규칙 시험(2026-12-06) — 실제 휴대폰 · 실제 작업 서버 · 실제 DB 없이.
 * 근거: 명세 03(참고 앱 금고 3-1 ~ 3-4, 규칙 R7 · R9 · R10 · R11 · R12 · R18 · R20) · 06(3-1 · 3-2 · 4-2 길 C).
 *  1) 파생: 마스터 키 하나에서 서명 · 기록 · 빌려주는 · 장부 열쇠와 key_id(서명 공개키 SHA-256 앞 8바이트) — 정보 문자열은 우리 것
 *  2) 항목: 항목마다 다른 열쇠(HKDF(L, 항목 번호)) · AAD 로 계정 · key_id · 보관처 · 종류 · 사이트를 묶는다 — 옮겨 붙이면 안 열린다
 *  3) 허락: 작업 서버가 내준 도전값 · 등록된 서명 공개키 · 작업 서버 이름이 맞아야 받는다. 한 번만. 만료 = 도전값 시각 + 기간
 *  4) 끄기: 그 순간 빌린 열쇠를 잊고, 끄기 전에 내준 도전값의 허락은 받지 않는다(마지막 조작이 이긴다)
 *  5) 재시작하면 잊는다(메모리에만) · 직렬화에 열쇠가 없다
 *  6) 두 보관처: 웹 손님 = 서버 금고 그대로 · 휴대폰 손님 = 빌린 열쇠로만, 허락이 없으면 새 항목을 만들지 않는다
 *  7) 서버(DB · Workers)에는 평문 · 빌린 열쇠 · 마스터 키가 남지 않는다
 *  8) Workers 길: 공개키 등록(증명 · key_id 확인, 다른 열쇠가 있으면 409), 봉인된 허락을 열지 않고 넘김, 끄기는 먼저 표에 적음
 *  9) 기간 표: 1→12시간 · 2→24시간 · 30→24시간 · 0 · 31 · "7.5" → 30일
 * 10) 아이폰 쪽: 키체인(동기화 · 처음 잠금 해제 뒤) · 등록 먼저 · 허용 목록의 작업 서버에만 · 확인 창 + Face ID · 우리 사이트에서 온 호출만 · 열쇠를 웹에 돌려주지 않음
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const USER = "11111111-aaaa-4aaa-8aaa-111111111111", OTHER = "22222222-bbbb-4bbb-8bbb-222222222222";
const SECRET = `session-cookie-MARK-${"c".repeat(30)}`;
let clock = Date.parse("2026-12-06T12:00:00+09:00");
const now = () => clock;
const alias = async (userId: string) => `a${userId.slice(0, 7)}${"0".repeat(24)}`;

async function grantFor(keys: AccountKeys, manager: PhoneKeyManager, userId: string, days: number, over: Partial<Record<string, unknown>> = {}) {
  const ch = manager.challenge();
  const grant = JSON.stringify({ v: 1, type: "grant", user_id: userId, node: ch.node, challenge: ch.challenge, sign_pk: b64(keys.signPk), log_pk: b64(keys.logPk), custody: "runner", user_key: b64(keys.lendKey), not_after_ms: grantNotAfter(ch.issuedAtMs, days), policy: {}, ...over });
  const sig = b64(signWithSeed(keys.signSeed, `${GRANT_PREFIX}${grant}`));
  return { sealed: hpkeSeal(Buffer.from(ch.sealPk, "base64"), INFO.grantHpke, ch.node, Buffer.from(JSON.stringify({ grant, sig }))), challenge: ch };
}

async function main() {
  /* ── 9) 기간 표 · 상태 ── */
  assert.equal(renewIntervalMs(1), 12 * HOUR_MS);
  assert.equal(renewIntervalMs(2), 24 * HOUR_MS);
  assert.equal(renewIntervalMs(30), 24 * HOUR_MS);
  for (const odd of [0, 31, "7.5", 7.5, -1, null, undefined, "abc"]) assert.equal(grantDays(odd), 30, `${String(odd)} → 30`);
  assert.equal(grantDays(7), 7);
  assert.equal(grantDays("7"), 7);
  assert.equal(grantNotAfter(1000, 2), 1000 + 2 * DAY_MS, "만료 = 도전값 시각(작업 서버 시계) + 기간");
  assert.equal(keyState({ accountKeyId: null, deviceKeyId: null, deviceUser: null, signedInUser: USER }), "absent");
  assert.equal(keyState({ accountKeyId: "a", deviceKeyId: null, deviceUser: null, signedInUser: USER }), "waiting");
  assert.equal(keyState({ accountKeyId: "a", deviceKeyId: "a", deviceUser: USER, signedInUser: USER }), "present");
  assert.equal(keyState({ accountKeyId: "a", deviceKeyId: "b", deviceUser: USER, signedInUser: USER }), "mismatch");
  assert.equal(keyState({ accountKeyId: "a", deviceKeyId: "a", deviceUser: OTHER, signedInUser: USER }), "account_mismatch");
  assert.ok(canCreateKey("absent") && !canCreateKey("waiting") && !canCreateKey("present") && !canCreateKey("mismatch"), "만들기는 absent 에서만");
  assert.ok(canResetKey("waiting") && canResetKey("mismatch") && !canResetKey("present") && !canResetKey("absent"));
  assert.equal(delegationState({ off: true, nodes: 1, granted: 1 }), "off");
  assert.equal(delegationState({ off: false, nodes: 2, granted: 1 }), "partial");
  assert.equal(delegationState({ off: false, nodes: 1, granted: 0 }), "none");
  assert.equal(delegationState({ off: false, nodes: 1, granted: 1 }), "active");

  /* ── 1) 파생 ── */
  const master = randomBytes(32);
  const keys = await deriveAccountKeys(master);
  const again = await deriveAccountKeys(Buffer.from(master));
  assert.equal(again.keyId, keys.keyId, "같은 마스터 키 → 같은 열쇠(따로 저장하지 않는다)");
  assert.match(keys.keyId, /^[0-9a-f]{16}$/);
  assert.equal(keys.keyId, await keyIdOf(keys.signPk));
  assert.equal(new Set([keys.signSeed, keys.logSk, keys.lendKey, keys.ledgerKey].map((key) => key.toString("hex"))).size, 4, "용도마다 다른 열쇠");
  assert.ok(Object.values(INFO).every((info) => info.startsWith("oneulstart.vault.v1.")), "정보 문자열은 우리 것");
  for (const info of Object.values(INFO)) assert.ok(info.startsWith("oneulstart.vault.v1."), `정보 문자열은 우리 것만(참고 앱 문자열을 쓰지 않는다): ${info}`);
  assert.notEqual((await deriveAccountKeys(randomBytes(32))).keyId, keys.keyId);

  /* ── 2) 항목 봉인 ── */
  const binding = { id: crypto.randomUUID(), customerId: "alias-owner", site: "shop.example.com", kind: "session" };
  const env1 = sealRecord(keys.lendKey, keys.keyId, binding, SECRET);
  assert.equal(env1.keyVersion, `p${keys.keyId}`);
  assert.equal(env1.wrappedKey, "", "감싼 열쇠가 없다(항목 열쇠는 빌린 열쇠에서 뽑는다)");
  assert.ok(!JSON.stringify(env1).includes(SECRET));
  assert.equal(openRecord(keys.lendKey, keys.keyId, binding, env1), SECRET);
  for (const moved of [{ ...binding, customerId: "alias-other" }, { ...binding, site: "evil.example.com" }, { ...binding, kind: "login" }, { ...binding, id: crypto.randomUUID() }]) {
    assert.throws(() => openRecord(keys.lendKey, keys.keyId, moved, env1), /열지 못했어요/, "다른 계정 · 사이트 · 종류 · 항목으로 옮기면 안 열린다");
  }
  assert.throws(() => openRecord(randomBytes(32), keys.keyId, binding, env1), /열지 못했어요/, "다른 열쇠로는 안 열린다");
  const env2 = sealRecord(keys.lendKey, keys.keyId, { ...binding, id: crypto.randomUUID() }, SECRET);
  assert.notEqual(env2.ciphertext, env1.ciphertext, "항목마다 다른 열쇠 · 다른 nonce");

  /* ── HPKE ── */
  const recipient = randomBytes(32);
  const recipientPk = Buffer.from((await import("node:crypto")).createPublicKey(x25519Private(recipient)).export({ format: "der", type: "spki" }) as Buffer).subarray(-32);
  const boxed = hpkeSeal(recipientPk, "info", "aad", Buffer.from("hello"));
  assert.equal(hpkeOpen(x25519Private(recipient), "info", "aad", boxed).toString(), "hello");
  assert.throws(() => hpkeOpen(x25519Private(randomBytes(32)), "info", "aad", boxed));
  assert.throws(() => hpkeOpen(x25519Private(recipient), "info", "other-aad", boxed), /./, "AAD 가 다르면 안 열린다");
  // 아이폰(CryptoKit HPKE)이 봉인한 것을 이 코드가 연다 — 서로 맞는지(고정 시험 열쇠 · 비밀 아님)
  const fixturePath = "scripts/fixtures/phone-vault-hpke-ios.json";
  if (existsSync(new URL(`../${fixturePath}`, import.meta.url))) {
    const fixture = JSON.parse(read(fixturePath)) as { recipientSk: string; info: string; aad: string; enc: string; ct: string; plain: string };
    assert.equal(hpkeOpen(x25519Private(Buffer.from(fixture.recipientSk, "base64")), fixture.info, fixture.aad, fixture).toString(), fixture.plain, "아이폰 CryptoKit HPKE 와 같은 계산");
  }
  // 안드로이드(BouncyCastle HPKE)가 만든 허락을 이 코드가 열고 서명을 확인한다 — 같은 구성(고정 시험 열쇠 · 비밀 아님, 만든 곳: VaultKeysTest.kt)
  {
    const fixture = JSON.parse(read("scripts/fixtures/phone-vault-hpke-android.json")) as { recipientSk: string; info: string; aad: string; enc: string; ct: string; signPk: string };
    const envelope = JSON.parse(hpkeOpen(x25519Private(Buffer.from(fixture.recipientSk, "base64")), fixture.info, fixture.aad, fixture).toString()) as { grant: string; sig: string };
    assert.ok(await verifyEd25519(Buffer.from(fixture.signPk, "base64"), `${GRANT_PREFIX}${envelope.grant}`, Buffer.from(envelope.sig, "base64")), "안드로이드가 계정 서명키로 서명한 허락");
    const grant = JSON.parse(envelope.grant) as { custody: string; node: string; not_after_ms: number };
    assert.equal(grant.custody, "runner");
    assert.equal(grant.node, fixture.aad, "봉인 aad = 노드 이름");
    assert.equal(grant.not_after_ms, 1_000 + 30 * DAY_MS, "30일 넘는 기간은 30일");
    assert.throws(() => hpkeOpen(x25519Private(Buffer.from(fixture.recipientSk, "base64")), fixture.info, "other-node", fixture), /./, "다른 노드 이름으로는 안 열린다");
    assert.equal((await deriveAccountKeys(Uint8Array.from({ length: 32 }, (_, i) => i + 1))).keyId, "a1c0fcfc91fe4077", "안드로이드 시험(VaultKeysTest)의 기대값과 같은 key_id");
  }

  /* ── 3 · 4 · 5) 허락 · 끄기 · 재시작 ── */
  const identity = randomBytes(32);
  const manager = new PhoneKeyManager(identity, "seoul-1", alias, now);
  const signPk = b64(keys.signPk);
  const ok = await grantFor(keys, manager, USER, 7);
  assert.deepEqual(await manager.acceptGrant({ sealed: ok.sealed, registeredSignPk: signPk, userId: USER }), { ok: true, notAfterMs: ok.challenge.issuedAtMs + 7 * DAY_MS });
  assert.equal(manager.custodyOf(await alias(USER)), "phone");
  assert.equal(manager.withLent(await alias(USER), (_key, keyId) => keyId), keys.keyId);
  assert.ok(!JSON.stringify({ manager }).includes(b64(keys.lendKey)) && String(manager) === "[휴대폰 금고 열쇠 관리자]", "직렬화에 열쇠가 없다");
  // 같은 봉인을 다시 보내면(도전값 한 번만)
  assert.equal((await manager.acceptGrant({ sealed: ok.sealed, registeredSignPk: signPk, userId: USER })).ok, false);
  // 등록된 공개키가 아닌 열쇠의 서명
  const stranger = await deriveAccountKeys(randomBytes(32));
  const forged = await grantFor(stranger, manager, USER, 7);
  assert.deepEqual(await manager.acceptGrant({ sealed: forged.sealed, registeredSignPk: signPk, userId: USER }), { ok: false, reason: "bad_signature" });
  // 다른 계정의 허락 · 다른 작업 서버 이름 · 남의 도전값
  assert.equal((await manager.acceptGrant({ sealed: (await grantFor(keys, manager, OTHER, 7)).sealed, registeredSignPk: signPk, userId: USER })).ok, false, "다른 계정 허락");
  assert.deepEqual(await manager.acceptGrant({ sealed: (await grantFor(keys, manager, USER, 7, { node: "other-node" })).sealed, registeredSignPk: signPk, userId: USER }), { ok: false, reason: "wrong_node" });
  assert.deepEqual(await manager.acceptGrant({ sealed: (await grantFor(keys, manager, USER, 7, { challenge: b64(randomBytes(16)) })).sealed, registeredSignPk: signPk, userId: USER }), { ok: false, reason: "bad_challenge" });
  // 다른 작업 서버(허용 목록 밖)로 봉인된 허락은 열리지 않는다
  const elsewhere = new PhoneKeyManager(randomBytes(32), "seoul-1", alias, now);
  assert.deepEqual(await manager.acceptGrant({ sealed: (await grantFor(keys, elsewhere, USER, 7)).sealed, registeredSignPk: signPk, userId: USER }), { ok: false, reason: "bad_seal" });
  // 도전값이 오래되면
  const late = await grantFor(keys, manager, USER, 7);
  clock += CHALLENGE_TTL_MS + 1;
  assert.deepEqual(await manager.acceptGrant({ sealed: late.sealed, registeredSignPk: signPk, userId: USER }), { ok: false, reason: "bad_challenge" });
  // 휴대폰이 30일을 넘게 적어도 도전값 시각 + 30일까지
  const long = await grantFor(keys, manager, USER, 30, { not_after_ms: clock + 400 * DAY_MS });
  const longResult = await manager.acceptGrant({ sealed: long.sealed, registeredSignPk: signPk, userId: USER });
  assert.ok(longResult.ok && longResult.notAfterMs === long.challenge.issuedAtMs + 30 * DAY_MS, "만료는 최대 30일");

  // 끄기 — 미리 받아 둔 도전값(끄기 전)으로 만든 허락은 끈 뒤에 와도 받지 않는다
  const before = await grantFor(keys, manager, USER, 7);
  clock += 1000;
  const revoke = JSON.stringify({ v: 1, type: "revoke", user_id: USER, at_ms: clock });
  assert.equal(await manager.acceptRevoke({ revoke, sig: b64(signWithSeed(stranger.signSeed, `${REVOKE_PREFIX}${revoke}`)), registeredSignPk: signPk, userId: USER }), false, "남의 서명으로는 끄지 못한다");
  assert.equal(await manager.acceptRevoke({ revoke, sig: b64(signWithSeed(keys.signSeed, `${REVOKE_PREFIX}${revoke}`)), registeredSignPk: signPk, userId: USER }), true);
  assert.equal(manager.withLent(await alias(USER), () => "열림"), null, "끄면 그 순간 열쇠를 잊는다");
  clock += 1000;
  assert.deepEqual(await manager.acceptGrant({ sealed: before.sealed, registeredSignPk: signPk, userId: USER }), { ok: false, reason: "after_off" }, "마지막 조작이 이긴다");
  const resumed = await grantFor(keys, manager, USER, 3);
  assert.equal((await manager.acceptGrant({ sealed: resumed.sealed, registeredSignPk: signPk, userId: USER })).ok, true, "끈 뒤 새 도전값으로 다시 켜기");
  // 기간이 지나면 잊는다(R8)
  clock += 3 * DAY_MS + 1;
  assert.equal(manager.withLent(await alias(USER), () => "열림"), null, "기간 안에 앱을 열지 않으면 작업 서버는 열 수 없다");
  // 재시작 = 새 관리자 — 아무것도 없다
  const restarted = new PhoneKeyManager(identity, "seoul-1", alias, now);
  assert.equal(restarted.withLent(await alias(USER), () => "열림"), null);
  assert.equal(restarted.custodyOf(await alias(USER)), "server", "재시작 직후에는 모른다 — 작업 시작 때 Workers 가 알려 준다");
  restarted.markPhone(await alias(USER));
  assert.equal(restarted.custodyOf(await alias(USER)), "phone");

  /* ── 6 · 7) 두 보관처 · 서버에 남는 것 ── */
  const store = new MemorySealedStore();
  const live = new PhoneKeyManager(identity, "seoul-1", alias, now);
  const vault = new SealedVault(store, await ephemeralKeyRing("v1"), undefined, phoneCustody(live));
  const webOwner = "w".repeat(32), phoneOwner = await alias(USER);
  await vault.putSession(webOwner, "shop.example.com", "가게 로그인", SECRET);
  assert.match((await store.list(webOwner))[0].keyVersion, /^v1$/, "웹 손님은 서버 금고 그대로");
  live.markPhone(phoneOwner);
  await assert.rejects(vault.putSession(phoneOwner, "shop.example.com", "가게 로그인", SECRET), /grant_required/, "허락이 없으면 새 항목을 만들지 않는다");
  assert.equal((await store.list(phoneOwner)).length, 0);
  const g = await grantFor(keys, live, USER, 7);
  assert.equal((await live.acceptGrant({ sealed: g.sealed, registeredSignPk: signPk, userId: USER })).ok, true);
  const ref = await vault.putSession(phoneOwner, "shop.example.com", "가게 로그인", SECRET);
  const row = await store.get(phoneOwner, ref.id);
  assert.equal(row?.keyVersion, `p${keys.keyId}`, "휴대폰 손님은 빌린 열쇠로");
  let used = "";
  await vault.use(phoneOwner, ref.id, "session", async (plain) => { used = plain; });
  assert.equal(used, SECRET);
  assert.equal(await vault.rotate(phoneOwner), 0, "서버 열쇠 바꾸기는 휴대폰 금고 줄을 건드리지 않는다");
  // 서버(DB)에 남은 것: 평문 · 빌린 열쇠 · 마스터 키가 없다
  const everything = JSON.stringify([...(await store.list(webOwner)), ...(await store.list(phoneOwner)), row]);
  for (const banned of [SECRET, b64(keys.lendKey), master.toString("base64"), keys.lendKey.toString("hex")]) assert.ok(!everything.includes(banned), "DB 줄에 평문 · 열쇠 없음");
  // 끄면 휴대폰 금고 줄은 열리지 않는다
  const off = JSON.stringify({ v: 1, type: "revoke", user_id: USER, at_ms: clock });
  await live.acceptRevoke({ revoke: off, sig: b64(signWithSeed(keys.signSeed, `${REVOKE_PREFIX}${off}`)), registeredSignPk: signPk, userId: USER });
  await assert.rejects(vault.use(phoneOwner, ref.id, "session", async () => undefined), /grant_required/);
  await assert.rejects(vault.putSession(phoneOwner, "other.example.com", "다른 곳", SECRET), /delegation_off/, "꺼진 동안 새 항목도 만들지 않는다");
  // 금고 API(Workers)가 휴대폰 금고 줄 모양을 받는다(감싼 열쇠 칸이 비어 있어야)
  const apiStore = new MemorySealedStore();
  const apiEnv = { AGENT_RUNNER_KEY: `runner-key-${"k".repeat(40)}` };
  const putReply = await vaultApi({ method: "PUT", key: apiEnv.AGENT_RUNNER_KEY, query: new URLSearchParams(), body: { item: { ...row, owner: phoneOwner } } }, { env: apiEnv, store: apiStore });
  assert.equal(putReply.status, 200, JSON.stringify(putReply.body));
  const badReply = await vaultApi({ method: "PUT", key: apiEnv.AGENT_RUNNER_KEY, query: new URLSearchParams(), body: { item: { ...row, owner: phoneOwner, wrappedKey: "AAAA" } } }, { env: apiEnv, store: apiStore });
  assert.equal(badReply.status, 400, "휴대폰 금고 줄에 감싼 열쇠가 섞이면 받지 않는다");

  /* ── 8) Workers 길 ── */
  const vstore = memoryPhoneVaultStore();
  const relayed: unknown[] = [];
  const runnerManager = new PhoneKeyManager(identity, "seoul-1", alias, now);
  let runnerUp = true;
  const runner: RunnerVaultLink = {
    challenge: async () => runnerManager.challenge(),
    grant: async (body) => { relayed.push(body); return runnerUp ? runnerManager.acceptGrant(body) : null; },
    revoke: async (body) => { relayed.push(body); return runnerUp ? runnerManager.acceptRevoke(body) : null; },
  };
  const deps = (over = {}) => ({ enabled: true, isOperator: (email: string | null) => email === "op@example.com", store: vstore, runner, now, ...over });
  const op = { userId: USER, email: "op@example.com" };
  assert.equal((await phoneVaultState(op, deps({ enabled: false }))).status, 404, "스위치가 꺼져 있으면 없는 길");
  const closedToAll = async <T,>(run: () => Promise<T>): Promise<T> => { const saved = process.env.OPEN_ALL_TO_SIGNED_IN; process.env.OPEN_ALL_TO_SIGNED_IN = "0"; try { return await run(); } finally { if (saved === undefined) delete process.env.OPEN_ALL_TO_SIGNED_IN; else process.env.OPEN_ALL_TO_SIGNED_IN = saved; } };
  assert.equal((await closedToAll(() => phoneVaultState({ userId: OTHER, email: "guest@example.com" }, deps()))).status, 404, "모두에게 열기를 닫으면(값 0) 운영자만 — 기본(켜짐)에서는 손님도 같은 문(scripts/open-to-all.test.ts)");
  const reg = { keyId: keys.keyId, signPk, logPk: b64(keys.logPk), proof: accountProof(keys, USER) };
  assert.equal((await registerAccountKey(op, { ...reg, proof: accountProof(keys, OTHER) }, deps())).status, 400, "증명이 다른 계정 것");
  assert.equal((await registerAccountKey(op, { ...reg, keyId: "0".repeat(16) }, deps())).status, 400, "key_id 가 공개키와 다르면");
  assert.equal((await phoneVaultAction(op, { op: "challenge" }, deps())).status, 409, "열쇠 등록 전에는 허락 길이 없다");
  assert.equal((await registerAccountKey(op, reg, deps())).status, 200);
  assert.equal((await registerAccountKey(op, reg, deps())).status, 200, "같은 열쇠 다시 등록은 그대로");
  const otherReg = { keyId: stranger.keyId, signPk: b64(stranger.signPk), logPk: b64(stranger.logPk), proof: accountProof(stranger, USER) };
  assert.equal((await registerAccountKey(op, otherReg, deps())).status, 409, "다른 열쇠가 있으면 409(두 기기가 동시에 만들면 진 쪽은 키체인에 쓰지 않는다)");
  assert.equal(await vaultCustodyOf(USER, deps()), "phone");
  assert.equal(await vaultCustodyOf(OTHER, deps()), "server");
  const ch = await phoneVaultAction(op, { op: "challenge" }, deps());
  assert.equal(ch.status, 200);
  assert.equal(ch.body.sealPk, runnerManager.sealPk, "앱이 허용 목록과 대조할 작업 서버 신원 공개키");
  const grant = JSON.stringify({ v: 1, type: "grant", user_id: USER, node: ch.body.node, challenge: ch.body.challenge, sign_pk: signPk, log_pk: b64(keys.logPk), custody: "runner", user_key: b64(keys.lendKey), not_after_ms: grantNotAfter(ch.body.issuedAtMs as number, 5), policy: {} });
  const sealed = hpkeSeal(Buffer.from(String(ch.body.sealPk), "base64"), INFO.grantHpke, String(ch.body.node), Buffer.from(JSON.stringify({ grant, sig: b64(signWithSeed(keys.signSeed, `${GRANT_PREFIX}${grant}`)) })));
  const granted = await phoneVaultAction(op, { op: "grant", sealed, days: 5 }, deps());
  assert.equal(granted.status, 200, JSON.stringify(granted.body));
  assert.equal((await phoneVaultState(op, deps())).body.state, "active");
  assert.deepEqual((relayed[0] as { sealed: unknown }).sealed, sealed, "Workers 는 봉인된 채로 넘긴다(열지 않는다)");
  assert.equal((relayed[0] as { registeredSignPk: string }).registeredSignPk, signPk, "등록된 서명 공개키를 함께");
  const workersSide = JSON.stringify([vstore.dump(), granted.body, ch.body]);
  for (const banned of [b64(keys.lendKey), master.toString("base64"), b64(keys.signSeed)]) assert.ok(!workersSide.includes(banned), "Workers 표 · 답에 빌린 열쇠 · 비밀 열쇠가 없다");
  // 작업 서버가 못 받으면 예전 기간 그대로 + grant_incomplete
  runnerUp = false;
  const ch2 = await phoneVaultAction(op, { op: "challenge" }, deps());
  const failed = await phoneVaultAction(op, { op: "grant", sealed: hpkeSeal(Buffer.from(String(ch2.body.sealPk), "base64"), INFO.grantHpke, "seoul-1", Buffer.from("{}")), days: 1 }, deps());
  assert.equal((failed.body.error as { code: string }).code, "GRANT_INCOMPLETE");
  assert.equal((await phoneVaultState(op, deps())).body.days, 5, "못 받으면 예전 기간 유지");
  // 끄기 — 작업 서버가 못 받아도 표에는 꺼짐, revoke_incomplete
  const off2 = JSON.stringify({ v: 1, type: "revoke", user_id: USER, at_ms: clock });
  const offReply = await phoneVaultAction(op, { op: "revoke", revoke: off2, sig: b64(signWithSeed(keys.signSeed, `${REVOKE_PREFIX}${off2}`)) }, deps());
  assert.equal((offReply.body.error as { code: string }).code, "REVOKE_INCOMPLETE");
  assert.equal((await phoneVaultState(op, deps())).body.state, "off", "Workers 표에는 먼저 꺼짐");
  runnerUp = true;
  assert.equal((await phoneVaultAction(op, { op: "revoke", revoke: off2, sig: b64(signWithSeed(keys.signSeed, `${REVOKE_PREFIX}${off2}`)) }, deps())).body.ok, true, "다시 보내면 작업 서버도 끈다");

  /* ── 마이그레이션 · 연결 ── */
  const check = MIGRATION_CHECKS.find((item) => item.file === "20261206140200_vault_device_keys.sql");
  assert.equal(check?.onlyWhen?.env, "PHONE_VAULT_ENABLED");
  assert.match(read("lib/agent/remote/service.ts"), /custody: "phone"/, "작업 시작 때 휴대폰 금고 손님임을 알린다");
  assert.match(read("scripts/agent-runner/remote/core.ts"), /raw\.custody === "phone"\) this\.deps\.phoneKeys\?\.markPhone\(owner\)/);
  assert.match(read("scripts/agent-runner/remote/main.ts"), /phoneCustody\(phone\)/, "작업 서버 금고에 휴대폰 보관처가 끼워진다");

  /* ── 10) 아이폰 쪽(코드 규칙) ── */
  const swift = read("mobile/ios/App/App/OneulVaultPlugin.swift");
  assert.match(swift, /kSecAttrSynchronizable as String: true/, "키체인 동기화(iCloud 키체인)");
  assert.match(swift, /kSecAttrAccessibleAfterFirstUnlock\b/, "처음 잠금 해제 뒤 접근");
  assert.match(swift, /RUNNER_SEAL_KEYS/, "작업 서버 신원 공개키 허용 목록이 앱 안에 고정");
  assert.match(swift, /guard RUNNER_SEAL_KEYS\.contains\(sealPk\)/, "허용 목록에 없으면 허락을 봉인하지 않는다");
  assert.match(swift, /LAContext\(\)/, "켜기 · 기간 바꾸기는 Face ID");
  assert.match(swift, /UIAlertController/, "확인 창은 앱이 직접 그린다(웹 단추가 아님)");
  assert.match(swift, /isTrustedCaller/, "우리 사이트에서 온 호출만");
  assert.match(swift, /"oneulstart\.vault\.v1\.account-sign"/, "아이폰과 작업 서버의 정보 문자열이 같다");
  for (const info of Object.values(INFO)) assert.ok(swift.includes(`"${info}"`), `아이폰에도 ${info}`);
  assert.ok(!/resolve\(\[[^\]]*"(master|lendKey|userKey|signSeed)"/.test(swift), "마스터 키 · 빌린 열쇠를 웹에 돌려주지 않는다");
  assert.match(swift, /pendingMaster/, "계정 등록이 먼저 — 등록이 끝난 뒤에만 키체인에 쓴다");

  /* ── 11) 안드로이드 쪽(코드 규칙) — 같은 정보 문자열 · 같은 순서 · 같은 허용 목록 ── */
  const kt = (name: string) => read(`mobile/android/app/src/main/java/com/oneulstart/app/vault/${name}`);
  const keysKt = kt("VaultKeys.kt"), storeKt = kt("VaultStore.kt"), pluginKt = kt("OneulVaultPlugin.kt");
  for (const info of Object.values(INFO)) assert.ok(keysKt.includes(`"${info}"`), `안드로이드에도 ${info}`);
  assert.ok(keysKt.includes(JSON.stringify(GRANT_PREFIX)) && keysKt.includes(JSON.stringify(REVOKE_PREFIX)), "허락 · 끄기 서명 접두가 같다");
  assert.match(keysKt, /HPKE\.kem_X25519_SHA256, HPKE\.kdf_HKDF_SHA256, HPKE\.aead_CHACHA20_POLY1305/, "HPKE 구성이 같다(X25519 · HKDF-SHA256 · ChaCha20-Poly1305)");
  assert.match(storeKt, /AndroidKeyStore/, "이 기기 사본은 꺼낼 수 없는 Keystore 열쇠로 감싼다");
  assert.match(storeKt, /setIsStrongBoxBacked\(true\)/, "가능하면 StrongBox");
  assert.match(storeKt, /setShouldBackupToCloud\(e2e\)/, "구글 계정 백업은 종단간 암호화가 될 때만(명세 06 3-1)");
  assert.match(pluginKt, /val RUNNER_SEAL_KEYS: Set<String> = emptySet\(\)/, "작업 서버 신원 공개키 허용 목록(아이폰과 같이 비어 있으면 보내지 않음)");
  assert.match(pluginKt, /if \(sealPk !in RUNNER_SEAL_KEYS\) return@trusted call\.reject\("runner_not_pinned"\)/);
  assert.match(pluginKt, /BiometricPrompt/, "켜기 · 기간 늘리기는 지문 · 얼굴(또는 화면 잠금)");
  assert.match(pluginKt, /AlertDialog\.Builder/, "확인 창은 앱이 직접 그린다");
  assert.match(pluginKt, /isTrustedCaller/, "우리 사이트에서 온 호출만");
  assert.ok(!/put\("(master|lendKey|userKey|signSeed)"/.test(pluginKt), "마스터 키 · 빌린 열쇠를 웹에 돌려주지 않는다");
  assert.match(pluginKt, /pending = Triple\(user, master, keys\.keyId\)/, "계정 등록이 먼저 — 등록이 끝난 뒤에만 보관");
  for (const method of ["state", "prepareKey", "commitKey", "grant", "revoke"]) assert.match(pluginKt, new RegExp(`fun ${method}\\(call: PluginCall\\)`), `아이폰과 같은 부품 이름: ${method}`);
  console.log("phone vault rules: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
