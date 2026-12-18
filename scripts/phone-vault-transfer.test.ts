import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deriveAccountKeys } from "../lib/agent/vault-phone/runner-keys";
import { memoryPhoneVaultStore } from "../lib/agent/vault-phone/store";
import { phoneVaultAction, registerAccountKey, type PhoneVaultDeps, type RunnerVaultLink } from "../lib/agent/vault-phone/service";
import { memoryTransferStore, phoneVaultTransfer, transferLink, transferRequestApns, transferRequestFcm, TRANSFER_LIFETIME_MS, TRANSFER_PUSH_TEXT, type TransferDeps } from "../lib/agent/vault-phone/transfer";
import { openOnNewDevice, sasOf, sealForNewDevice, transcriptHash, transferCommit, xPublicOf } from "../lib/agent/vault-phone/transfer-crypto";
import { receiveOnNewPhone, sendFromOldPhone, type FlowDeps, type TransferNative } from "../lib/agent/vault-phone/transfer-flow";
import { memoryPushStore } from "../lib/push/app-devices";
import { APP_DEVICE_TABLES } from "../lib/push/rows-delete";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";

/*
 * 새 휴대폰으로 금고 열쇠 옮기기 · 금고 설정 시트 규칙 시험(명세 06 7-1 ~ 7-3 · 03 3-7 · 3-8) — 실제 AI · 실제 기기 없음.
 *   1) 세 곳(작업 서버 기준 구현 · 아이폰 CryptoKit · 안드로이드 BouncyCastle)이 같은 입력에서 같은 약속 · 코드 · 봉인을 낸다
 *   2) 약속 순서 — 옛 기기 공개키가 오기 전에는 새 기기가 공개키를 열 수 없고, 약속과 다른 공개키는 실패
 *   3) 틀린 코드는 거절(옛 기기가 아무것도 봉인하지 않는다) · key_id 가 다르면 거절 · 10분 뒤 만료 · 먼저 승인한 기기 하나만
 *   4) 서버(저장소)에는 공개값과 암호문뿐 — 마스터 키가 어떤 모양으로도 없다
 *   5) 웹은 끄기만 — 서명 없는 길(offAll)은 끄기뿐, 켜는 길은 휴대폰이 봉인한 허락뿐 · 새 열쇠로 바꾸면 예전 허락을 끈다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const USER = "11111111-aaaa-4aaa-8aaa-111111111111";
const NEW_DEVICE = "22222222-bbbb-4bbb-8bbb-222222222222";
const OLD_DEVICE = "33333333-cccc-4ccc-8ccc-333333333333";
const identity = { userId: USER, email: "owner@example.com" };

async function main() {
  /* ── 1) 세 곳이 같은 값 ── */
  {
    const fixture = JSON.parse(read("scripts/fixtures/phone-vault-transfer.json")) as { id: string; skA: string; skB: string; master: string; nonce: string; expect: Record<string, string> };
    const b = (text: string) => Buffer.from(text, "base64");
    const pkA = xPublicOf(b(fixture.skA)).toString("base64"), pkB = xPublicOf(b(fixture.skB)).toString("base64");
    const commit = transferCommit(b(pkB));
    const code = sasOf(transcriptHash(fixture.id, commit, pkA, pkB));
    const sealed = sealForNewDevice({ id: fixture.id, commit, skA: b(fixture.skA), pkB, typedCode: code, master: b(fixture.master), nonce: b(fixture.nonce) })!;
    assert.deepEqual({ pkA, pkB, commit, code, nonce: sealed.nonce, ct: sealed.ct }, { pkA: fixture.expect.pkA, pkB: fixture.expect.pkB, commit: fixture.expect.commit, code: fixture.expect.code, nonce: fixture.expect.nonce, ct: fixture.expect.ct }, "기준 구현이 고정값과 같다");
    assert.equal((await deriveAccountKeys(openOnNewDevice({ id: fixture.id, commit, skB: b(fixture.skB), pkA, sealed }))).keyId, fixture.expect.keyId, "연 열쇠의 key_id");
    for (const platform of ["ios", "android"]) {
      const out = JSON.parse(read(`scripts/fixtures/phone-vault-transfer-${platform}.json`)) as Record<string, unknown>;
      for (const name of ["pkA", "pkB", "commit", "code", "nonce", "ct"]) assert.equal(out[name], fixture.expect[name], `${platform}: ${name} 가 작업 서버와 같다`);
      assert.equal(out.opened, fixture.master, `${platform}: 열어서 같은 마스터 키`);
      assert.equal(out.wrongCodeRefused, true, `${platform}: 틀린 코드면 봉인하지 않는다`);
    }
    // 틀린 코드 · 약속과 다른 공개키(가운데서 바꿔 끼움)는 봉인하지 않는다
    const wrong = code === "000000" ? "000001" : "000000";
    assert.equal(sealForNewDevice({ id: fixture.id, commit, skA: b(fixture.skA), pkB, typedCode: wrong, master: b(fixture.master) }), null, "틀린 코드면 null");
    const swapped = xPublicOf(Buffer.alloc(32, 9)).toString("base64");
    assert.equal(sealForNewDevice({ id: fixture.id, commit, skA: b(fixture.skA), pkB: swapped, typedCode: sasOf(transcriptHash(fixture.id, commit, pkA, swapped)), master: b(fixture.master) }), null, "약속과 다른 공개키면 코드가 맞아도 null");
    assert.throws(() => openOnNewDevice({ id: "11111111-aaaa-4aaa-8aaa-999999999999", commit, skB: b(fixture.skB), pkA, sealed }), /./, "다른 옮기기 번호의 기록으로는 열리지 않는다");
  }

  /* 준비 — 계정 열쇠 · 가짜 작업 서버 · 저장소 */
  const master = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 0xff));
  const keys = await deriveAccountKeys(master);
  const make = (now: { at: number }) => {
    const store = memoryPhoneVaultStore();
    const transfers = memoryTransferStore();
    const offs: string[] = [];
    const runner: RunnerVaultLink = {
      async challenge() { return { node: "seoul-1", challenge: "c", issuedAtMs: now.at, sealPk: "x" }; },
      async grant(body) { return body.sealed.enc === "phone-sealed" ? { ok: true, notAfterMs: now.at + 86_400_000 } : { ok: false, reason: "bad_seal" }; },
      async revoke() { return true; },
      async off(body) { offs.push(body.userId); return true; },
    };
    const devices = memoryPushStore();
    const notified: Array<{ except: string | null; id: string }> = [];
    const deps: TransferDeps = { enabled: true, isOperator: () => true, store, runner, devices, transfers, now: () => now.at, notify: async (_user, except, id) => { notified.push({ except, id }); return 1; } };
    return { store, transfers, offs, deps, devices, notified };
  };
  const now = { at: Date.parse("2026-12-06T10:00:00Z") };
  const env = make(now);
  await env.store.saveKey(USER, { keyId: keys.keyId, signPk: keys.signPk.toString("base64"), logPk: keys.logPk.toString("base64") }, false);
  const call = (deps: TransferDeps) => (body: Record<string, unknown>) => phoneVaultTransfer(identity, body, deps);

  /* 가짜 앱 부품 — 기준 암호(transfer-crypto.ts) 그대로. 사람이 새 휴대폰 화면의 코드를 옛 휴대폰에 입력하는 것까지 흉내 */
  const phones = (opts: { typed?: (shown: string) => string; accountMaster?: Buffer } = {}) => {
    let shown = "";
    const kept: { master: Buffer | null } = { master: null };
    let recv: { sk: Buffer; id?: string; commit?: string; pkA?: string } | null = null;
    let send: { id: string; sk: Buffer } | null = null;
    const native: TransferNative = {
      async transferStart() { const sk = Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))); recv = { sk }; return { commit: transferCommit(xPublicOf(sk)) }; },
      async transferCode({ id, commit, pkA }) {
        assert.ok(recv && transferCommit(xPublicOf(recv.sk)) === commit, "새 기기: 자기 약속");
        recv = { ...recv, id, commit, pkA };
        const pkB = xPublicOf(recv.sk).toString("base64");
        shown = sasOf(transcriptHash(id, commit, pkA, pkB));
        return { pkB, code: shown };
      },
      async transferAccept({ nonce, ct, accountKeyId }) {
        const opened = openOnNewDevice({ id: recv!.id!, commit: recv!.commit!, skB: recv!.sk, pkA: recv!.pkA!, sealed: { nonce, ct } });
        if ((await deriveAccountKeys(opened)).keyId !== accountKeyId) throw new Error("key_mismatch");
        kept.master = opened;
        return { keyId: accountKeyId };
      },
      async transferApprove({ id }) { const sk = Buffer.from(Array.from({ length: 32 }, () => Math.floor(Math.random() * 256))); send = { id, sk }; return { pkA: xPublicOf(sk).toString("base64") }; },
      async transferSeal({ id, commit, pkB }) {
        const pending = send; send = null;
        const sealed = pending && pending.id === id ? sealForNewDevice({ id, commit, skA: pending.sk, pkB, typedCode: opts.typed ? opts.typed(shown) : shown, master: opts.accountMaster ?? master }) : null;
        if (!sealed) throw new Error("wrong_code");
        return { sealed };
      },
    };
    return { native, kept, shown: () => shown };
  };
  const flow = (deps: TransferDeps, native: TransferNative, deviceId: string, steps: string[]): FlowDeps => ({ call: call(deps), native, sleep: async () => { await new Promise((done) => setImmediate(done)); }, now: () => now.at, deviceId, pollMs: 1, onStep: (step) => steps.push(step.step === "end" ? `end:${step.result}` : step.step) });
  /** 새 휴대폰이 시작하면 옛 휴대폰이 기다리는 요청을 찾아 승인 — 두 차례를 같이 돌린다 */
  async function both(deps: TransferDeps, made: ReturnType<typeof phones>, accountKeyId = keys.keyId) {
    const newSteps: string[] = [], oldSteps: string[] = [];
    const receiving = receiveOnNewPhone(flow(deps, made.native, NEW_DEVICE, newSteps), { userId: USER, accountKeyId });
    let pending = null;
    for (let i = 0; i < 50 && !pending; i += 1) { await new Promise((done) => setImmediate(done)); pending = ((await call(deps)({ op: "pending", deviceId: OLD_DEVICE })).body.transfer ?? null) as { id: string; expiresAt: string } | null; }
    assert.ok(pending, "옛 휴대폰이 기다리는 요청을 찾는다");
    assert.equal(((await call(deps)({ op: "pending", deviceId: NEW_DEVICE })).body.transfer ?? null), null, "새 휴대폰 자신에게는 승인 요청이 보이지 않는다");
    const sending = sendFromOldPhone(flow(deps, made.native, OLD_DEVICE, oldSteps), { userId: USER, transfer: pending });
    return { newResult: await receiving, oldResult: await sending, newSteps, oldSteps };
  }

  /* ── 2) 끝까지 한 번 — 서버에는 공개값 · 암호문뿐 ── */
  {
    const made = phones();
    const result = await both(env.deps, made);
    assert.equal(result.newResult, "done", "새 휴대폰: 받음");
    assert.equal(result.oldResult, "done", "옛 휴대폰: 공유함");
    assert.deepEqual(result.newSteps, ["waiting", "code", "end:done"], "새 휴대폰 차례: 기다림 → 코드 보여 줌 → 끝");
    assert.deepEqual(result.oldSteps, ["typeCode", "sent", "end:done"], "옛 휴대폰 차례: 코드 입력 → 보냄 → 끝");
    assert.ok(made.kept.master?.equals(master), "새 휴대폰이 같은 마스터 키를 보관");
    assert.equal(env.notified[0]?.except, NEW_DEVICE, "알림은 새 휴대폰을 빼고 보낸다");
    const dump = JSON.stringify(env.transfers.dump()) + JSON.stringify(env.store.dump());
    for (const form of [master.toString("base64"), master.toString("hex"), master.toString("base64url"), keys.lendKey.toString("base64"), keys.signSeed.toString("base64")]) assert.ok(!dump.includes(form), "서버 저장소에 마스터 키 · 빌린 열쇠 · 서명 씨앗이 없다");
    const row = env.transfers.dump()[0]!;
    assert.equal(row.sealed, null, "끝난 줄의 암호문은 지운다");
    assert.deepEqual(Object.keys(row).sort(), ["commit", "createdAt", "expiresAt", "id", "newDevice", "oldDevice", "pkA", "pkB", "sealed", "state", "userId"], "옮기기 줄 칸 — 공개값 · 암호문 · 상태 · 시각뿐");
  }

  /* ── 3) 약속 순서 · 모양 ── */
  {
    const started = await call(env.deps)({ op: "start", commit: transferCommit(xPublicOf(Buffer.alloc(32, 5))), deviceId: NEW_DEVICE });
    const id = started.body.id as string;
    const early = await call(env.deps)({ op: "reveal", id, pkB: xPublicOf(Buffer.alloc(32, 5)).toString("base64") });
    assert.equal((early.body.error as { code: string }).code, "OUT_OF_ORDER", "옛 기기 공개키가 오기 전에는 공개키를 열 수 없다");
    assert.equal((await call(env.deps)({ op: "offer", id, pkA: xPublicOf(Buffer.alloc(32, 6)).toString("base64"), deviceId: NEW_DEVICE })).status, 409, "새 휴대폰 자신은 승인하지 못한다");
    assert.equal((await call(env.deps)({ op: "offer", id, pkA: xPublicOf(Buffer.alloc(32, 6)).toString("base64"), deviceId: OLD_DEVICE })).status, 200, "옛 휴대폰이 승인");
    const second = await call(env.deps)({ op: "offer", id, pkA: xPublicOf(Buffer.alloc(32, 7)).toString("base64"), deviceId: "44444444-dddd-4ddd-8ddd-444444444444" });
    assert.equal((second.body.error as { code: string }).code, "TAKEN", "먼저 승인한 기기 하나만(taken)");
    const lie = await call(env.deps)({ op: "reveal", id, pkB: xPublicOf(Buffer.alloc(32, 8)).toString("base64") });
    assert.equal((lie.body.error as { code: string }).code, "COMMIT_MISMATCH", "약속과 다른 공개키는 거절");
    assert.equal(((await call(env.deps)({ op: "get", id })).body.transfer as { state: string }).state, "failed", "약속이 어긋나면 그 옮기기는 실패로 닫힌다");
    assert.equal((await call(env.deps)({ op: "start", commit: "not-base64!" })).status, 400, "약속 모양이 아니면 받지 않는다");
    const fresh = (await call(env.deps)({ op: "start", commit: transferCommit(xPublicOf(Buffer.alloc(32, 5))) })).body.id as string;
    await call(env.deps)({ op: "offer", id: fresh, pkA: xPublicOf(Buffer.alloc(32, 6)).toString("base64") });
    await call(env.deps)({ op: "reveal", id: fresh, pkB: xPublicOf(Buffer.alloc(32, 5)).toString("base64") });
    assert.equal((await call(env.deps)({ op: "seal", id: fresh, sealed: { nonce: Buffer.alloc(12).toString("base64"), ct: Buffer.from("평문을 그대로 올리면").toString("base64") } })).status, 400, "암호문 모양(48바이트)이 아니면 받지 않는다");
    await call(env.deps)({ op: "cancel", id: fresh });
  }

  /* ── 4) 틀린 코드 · key_id 다름 · 거절 ── */
  {
    const wrong = await both(env.deps, phones({ typed: (shown) => (shown === "111111" ? "222222" : "111111") }));
    assert.equal(wrong.oldResult, "failed", "틀린 코드: 옛 휴대폰이 봉인하지 않는다");
    assert.equal(wrong.newResult, "failed", "틀린 코드: 새 휴대폰도 실패로 끝난다");
    assert.ok(!wrong.oldSteps.includes("sent"), "틀린 코드면 아무것도 보내지 않는다");

    const other = Buffer.alloc(32, 77);
    const mismatch = await both(env.deps, phones({ accountMaster: other }));
    assert.equal(mismatch.newResult, "failed", "받은 열쇠의 key_id 가 계정과 다르면 보관하지 않는다");
    const last = env.transfers.dump().at(-1)!;
    assert.equal(last.state, "failed", "key_id 가 다르면 실패로 닫힌다");
    // 서버도 다른 key_id 로는 끝내지 않는다
    const id = (await call(env.deps)({ op: "start", commit: transferCommit(xPublicOf(Buffer.alloc(32, 5))) })).body.id as string;
    await call(env.deps)({ op: "offer", id, pkA: xPublicOf(Buffer.alloc(32, 6)).toString("base64") });
    await call(env.deps)({ op: "reveal", id, pkB: xPublicOf(Buffer.alloc(32, 5)).toString("base64") });
    await call(env.deps)({ op: "seal", id, sealed: { nonce: Buffer.alloc(12).toString("base64"), ct: Buffer.alloc(48).toString("base64") } });
    assert.equal(((await call(env.deps)({ op: "done", id, keyId: "0000000000000000" })).body.error as { code: string }).code, "KEY_MISMATCH", "서버: 계정 key_id 와 다르면 끝내지 않는다");

    const declined = phones();
    declined.native.transferApprove = async () => { throw new Error("declined"); };
    assert.equal((await both(env.deps, declined)).oldResult, "declined", "옛 휴대폰에서 거절");
  }

  /* ── 5) 10분 뒤 만료 ── */
  {
    const id = (await call(env.deps)({ op: "start", commit: transferCommit(xPublicOf(Buffer.alloc(32, 5))) })).body.id as string;
    now.at += TRANSFER_LIFETIME_MS;
    assert.equal(((await call(env.deps)({ op: "get", id })).body.transfer as { state: string }).state, "expired", "10분이 지나면 만료");
    assert.equal(((await call(env.deps)({ op: "offer", id, pkA: xPublicOf(Buffer.alloc(32, 6)).toString("base64") })).body.error as { code: string }).code, "TRANSFER_CLOSED", "만료된 옮기기는 승인할 수 없다");
    assert.equal(((await call(env.deps)({ op: "pending" })).body.transfer ?? null), null, "만료된 요청은 옛 휴대폰에 보이지 않는다");
    assert.equal(TRANSFER_LIFETIME_MS, 600_000, "수명 600초");
  }

  /* ── 6) 웹은 끄기만 · 새 열쇠면 예전 허락 끄기 · 기기 목록 ── */
  {
    const deps: PhoneVaultDeps = env.deps;
    await env.store.saveDelegation(USER, { days: 7, offAt: null, resumedAt: null, grantedAt: new Date(now.at).toISOString(), notAfter: new Date(now.at + 86_400_000).toISOString() });
    const off = await phoneVaultAction(identity, { op: "offAll" }, deps);
    assert.deepEqual([off.status, off.body.state], [200, "off"], "모든 기기 금고 접근 끄기 — 서명 없이(웹에서도)");
    assert.deepEqual(env.offs, [USER], "작업 서버에도 끄기를 보낸다");
    assert.ok((await env.store.delegation(USER))?.offAt, "이 서버 표에 '꺼짐'");
    for (const op of ["on", "enable", "resume", "grantUnsigned", "setDays"]) assert.equal((await phoneVaultAction(identity, { op, days: 30 }, deps)).status, 400, `켜는 다른 길(${op})은 없다`);
    assert.equal((await phoneVaultAction(identity, { op: "grant", sealed: { enc: "web-made", ct: "x" }, days: 30 }, deps)).status, 409, "켜기는 휴대폰이 봉인한 허락만 — 작업 서버가 열지 못하면 거절");
    assert.equal((await env.store.delegation(USER))?.notAfter, null, "거절된 허락은 켜지 않는다");
    const service = read("lib/agent/vault-phone/service.ts");
    assert.equal((service.match(/saveDelegation\([^)]*offAt: null/g) ?? []).length, 1, "'켜짐'(offAt: null)을 쓰는 곳은 봉인된 허락(grant) 하나뿐");

    await env.devices.register(USER, "tag", { deviceId: OLD_DEVICE, token: "a".repeat(64), platform: "ios", appBuild: "2", taskProgress: true, contentHidden: false, startToken: null });
    await env.devices.register(USER, "tag", { deviceId: NEW_DEVICE, token: "b".repeat(64), platform: "ios", appBuild: "2", taskProgress: true, contentHidden: false, startToken: null });
    const listed = await phoneVaultAction(identity, { op: "devices" }, deps);
    assert.equal((listed.body.devices as unknown[]).length, 2, "기기 목록(앱 줄)");
    assert.deepEqual(Object.keys((listed.body.devices as Array<Record<string, unknown>>)[0]!).sort(), ["deviceId", "lastSeenAt", "platform"], "목록에는 종류 · 마지막 사용만(토큰 없음)");
    assert.equal((await phoneVaultAction(identity, { op: "removeDevice", deviceId: OLD_DEVICE }, deps)).body.removed, 1, "이 기기 빼기");
    assert.equal(((await phoneVaultAction(identity, { op: "devices" }, deps)).body.devices as unknown[]).length, 1, "뺀 기기는 목록에서 사라진다");

    // 새 열쇠 만들기 — replace 등록이면 예전 허락을 끈다
    await env.store.saveDelegation(USER, { days: 7, offAt: null, resumedAt: null, grantedAt: null, notAfter: new Date(now.at + 86_400_000).toISOString() });
    const fresh = await deriveAccountKeys(Buffer.alloc(32, 42));
    const { accountProof } = await import("../lib/agent/vault-phone/runner-keys");
    const body = { keyId: fresh.keyId, signPk: fresh.signPk.toString("base64"), logPk: fresh.logPk.toString("base64"), proof: accountProof(fresh, USER) };
    assert.equal((await registerAccountKey(identity, body, deps)).status, 409, "replace 없이 바꾸지 못한다");
    const replaced = await registerAccountKey(identity, { ...body, replace: true }, deps);
    assert.deepEqual([replaced.status, replaced.body.state], [200, "off"], "새 열쇠로 바꾸면 '꺼짐'");
    assert.equal((await env.store.delegation(USER))?.notAfter, null, "예전 허락 기간을 지운다");
    assert.equal(env.offs.length, 2, "작업 서버의 예전 빌린 열쇠도 버린다");
  }

  /* ── 7) 스위치 · 알림 · 연결 ── */
  {
    assert.equal((await phoneVaultTransfer(identity, { op: "pending" }, { ...env.deps, enabled: false })).status, 404, "스위치가 꺼져 있으면 없는 길");
    const closedToAll = async <T,>(run: () => Promise<T>): Promise<T> => { const saved = process.env.OPEN_ALL_TO_SIGNED_IN; process.env.OPEN_ALL_TO_SIGNED_IN = "0"; try { return await run(); } finally { if (saved === undefined) delete process.env.OPEN_ALL_TO_SIGNED_IN; else process.env.OPEN_ALL_TO_SIGNED_IN = saved; } };
    assert.equal((await closedToAll(() => phoneVaultTransfer(identity, { op: "pending" }, { ...env.deps, isOperator: () => false }))).status, 404, "운영자가 아니면 없는 길 — 모두에게 열기를 닫으면(값 0) 운영자만 — 기본(켜짐)에서는 손님도 같은 문(scripts/open-to-all.test.ts)");
    assert.equal((await phoneVaultTransfer(null, { op: "pending" }, env.deps)).status, 401, "로그인 필요");
    const id = "55555555-eeee-4eee-8eee-555555555555";
    const apns = transferRequestApns(id, { account: "tag", topic: "com.oneulstart.app" });
    assert.equal(apns.body.kind, "transfer_request", "아이폰 알림 종류 transfer_request");
    assert.equal(transferRequestFcm(id, { account: "tag" }).data.type, "transfer_request", "안드로이드 알림 종류 transfer_request");
    assert.match(transferLink(id), /^https:\/\/oneulstart\.com\/plan\/my\/apps\?vault=transfer&id=/, "누르면 연결 화면(나 탭 › 앱 · 서비스 연결 — 우리 사이트 주소 · 앱 링크 규칙 통과)");
    assert.equal(TRANSFER_PUSH_TEXT.body, "지금 직접 설정하고 있는 내 휴대폰일 때만 승인해 주세요.", "알림 문구");

    const migration = "20261207150000_vault_transfers.sql";
    const sql = read(`supabase/migrations/${migration}`);
    assert.match(sql, /create table if not exists public\.agent_vault_transfers/, "옮기기 표");
    assert.match(sql, /revoke all on public\.agent_vault_transfers from public, anon, authenticated/, "서비스 열쇠로만");
    assert.ok(!/\b(master|plain|secret)\w*\s+(text|bytea)/i.test(sql.replace(/--[^\n]*/g, "")), "표에 비밀 칸이 없다");
    const check = MIGRATION_CHECKS.find((item) => item.file === migration);
    assert.equal(check?.onlyWhen?.env, "PHONE_VAULT_ENABLED", "스키마 점검: 휴대폰 금고를 켠 경우만");
    assert.ok(APP_DEVICE_TABLES.some((item) => item.table === "agent_vault_transfers" && item.migration === migration), "탈퇴하면 옮기기 줄도 지운다");
    assert.ok(read("app/api/agent/phone-vault/transfer/route.ts").includes("phoneVaultTransfer("), "길: app/api/agent/phone-vault/transfer(서버끼리 길 vault/ 아래가 아님)");

    const swift = read("mobile/ios/App/App/OneulVaultPlugin.swift"), kotlin = read("mobile/android/app/src/main/java/com/oneulstart/app/vault/OneulVaultPlugin.kt");
    for (const name of ["resetKey", "transferStart", "transferCode", "transferAccept", "transferApprove", "transferSeal"]) {
      assert.ok(swift.includes(`CAPPluginMethod(name: "${name}"`), `아이폰 부품: ${name}`);
      assert.ok(new RegExp(`@PluginMethod\\s+fun ${name}\\(`).test(kotlin), `안드로이드 부품: ${name}`);
    }
    for (const [label, source] of [["아이폰", swift], ["안드로이드", kotlin]] as const) {
      assert.ok(source.includes("새 기기를 승인할까요?") && source.includes("지금 직접 설정하고 있는 내 휴대폰일 때만 승인해 주세요."), `${label}: 승인 창 문구(앱이 그린다)`);
      assert.ok(source.includes("이 코드는 누구에게도 알리지 마세요. 오늘창업은 이 코드를 묻지 않아요."), `${label}: 코드 경고 문구`);
      assert.ok(source.includes("새 열쇠를 만들면 저장된 연결을 다시 하셔야 해요. 오늘창업도 되살릴 수 없어요."), `${label}: 새 열쇠 경고`);
      assert.match(source, /key_mismatch/, `${label}: key_id 가 다르면 보관하지 않는다`);
      assert.match(source, /wrong_code/, `${label}: 틀린 코드면 봉인하지 않는다`);
    }
    assert.ok(read("mobile/ios/App/App.xcodeproj/project.pbxproj").includes("VaultTransfer.swift in Sources"), "아이폰 빌드에 VaultTransfer.swift");
    for (const info of ["oneulstart.vault.v1.transfer", "oneulstart.vault.v1.transfer-seal"]) {
      assert.ok(read("mobile/ios/App/App/VaultTransfer.swift").includes(`"${info}"`), `아이폰 정보 문자열 ${info}`);
      assert.ok(read("mobile/android/app/src/main/java/com/oneulstart/app/vault/VaultTransfer.kt").includes(`"${info}"`), `안드로이드 정보 문자열 ${info}`);
    }

    const sheet = read("components/phone-vault-sheet.tsx");
    const { vaultLine, VAULT_DAYS } = await import("../lib/agent/vault-phone/sheet-text");
    assert.equal(vaultLine({ line: "on", notAfter: "2026-12-20T03:00:00Z" }), "휴대폰 금고 켜짐 · 12월 20일까지", "줄: 켜짐 · 기간");
    assert.equal(vaultLine({ line: "off", notAfter: null }), "휴대폰 금고 꺼짐", "줄: 꺼짐");
    assert.equal(vaultLine({ line: "server", notAfter: null }), "서버 금고 사용 중", "줄: 서버 금고");
    assert.deepEqual([...VAULT_DAYS], [1, 3, 7, 14, 30], "허락 기간 1 · 3 · 7 · 14 · 30일");
    assert.match(sheet, /<TalkSheet name="phone-vault"/, "시트는 기존 아래 시트 부품");
    assert.match(sheet, /대입: 23 문서 C-11/, "시트 값의 근거 줄");
    assert.match(read("components/phone-vault.module.css"), /대입: 23 문서 A-8/, "옮기기 카드 값의 근거 줄");
    assert.match(read("app/plan/my/apps/AppsScreen.tsx"), /<PhoneVaultLine transferId=\{transferId\} \/>/, "연결 화면(나 탭 › 앱 · 서비스 연결) 보관 상자 아래 줄");
    assert.match(read("app/plan/my/apps/page.tsx"), /transferId=\{vaultTransferId\(params\)\}/, "알림 주소의 옮기기 번호를 줄에 넘긴다");
  }
  console.log("phone-vault-transfer: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
