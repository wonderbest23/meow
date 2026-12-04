import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertNoSecrets } from "./lib/no-secrets";

/*
 * 계정 보호 규칙(실제 AI 0 · 운영 DB 0 · 실제 문자 0 — 메모리 저장 · 가짜 문자 · 가짜 기기 · 임시 열쇠).
 * 근거: 참고 앱 동작 표(앱 코드 defpackage/dha.java 83~84 · 141~157행) · 명세 05 의 7장 I · R-MEM-5(초기화 ≠ 탈퇴) · 명세 10 의 12-3.
 *   a) 동작 이름 · 값 이름   참고 앱 그대로 19가지(로그인 전 셋은 따로 길) · 필수 값이 없으면 처리 전에 멈춘다
 *   b) TOTP                RFC 6238 시험 벡터(59초 → 287082) · ±30초 · 쓴 칸 다시 못 씀 · 복구 코드는 한 번만
 *   c) 인증 앱 흐름         켜기(비밀 글은 응답에 한 번 · 저장은 봉인만) → 확인 → 복구 코드 10개(해시만 저장) → 새로 받기 → 끄기
 *   d) 문자 인증            6자리 · 5분 · 5번 · 30초 다시 받기 · 안 옴 세 번 · 받은 번호와 다른 번호면 거절 · 업체가 없으면 '보낸 척' 하지 않는다
 *   e) 민감한 동작           2단계를 켠 계정은 5분 안 본인 확인 없이 다른 기기 모두 로그아웃 · 초기화를 못 한다 · 지금 기기는 따로 로그아웃 못 함
 *   f) 전화번호 로그인        없는 번호도 같은 답(가입 여부를 흘리지 않음) · 맞으면 일회용 로그인 주소 · 틀린 진행 표시는 거절
 *   g) 초기화 ≠ 탈퇴         초기화가 지우는 것 ⊂ 탈퇴가 지우는 것 · 계정 · 결제 · 계획서 표는 초기화 목록에 없다 · 확인 글('초기화') 필요
 *   h) 문 · 스위치 · 표       기본 꺼짐(스위치 + 열쇠) · 운영자 문 · 동의표 예외 · 운영 상태 '선택' · SQL 은 서비스 열쇠만 · 탈퇴가 문서를 지운다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  const A = await import("../lib/account-security/actions");
  const T = await import("../lib/account-security/totp");
  const { accountSecurityEnabled } = await import("../lib/account-security/config");
  const { RESET_PARTS, RESET_KEEPS } = await import("../lib/account-security/reset");
  const { sealPortFor, sessionIdFromToken, deviceLabel } = await import("../lib/account-security/server");
  const { memoryDocs, runAction } = await import("../lib/system-actions/core");
  const { ephemeralKeyRing } = await import("../lib/agent/vault-sealed/crypto");
  const ring = await ephemeralKeyRing();
  const store = memoryDocs(A.freshAccountSecurity, A.normalizeAccountSecurity);
  const outbox: string[] = [];
  let clock = new Date("2026-12-05T00:00:00Z");
  const sessions: Record<string, string[]> = {};
  const sessionsPort = {
    list: async (user: string) => (sessions[user] ?? []).map((id) => ({ id, createdAt: clock.toISOString(), lastSeenAt: null, device: "Mac · Chrome" })),
    revoke: async (user: string, id: string) => { const before = sessions[user]?.length ?? 0; sessions[user] = (sessions[user] ?? []).filter((x) => x !== id); return before - sessions[user].length; },
    revokeOthers: async (user: string, keep: string | null) => { const before = sessions[user]?.length ?? 0; sessions[user] = (sessions[user] ?? []).filter((x) => x === keep); return before - sessions[user].length; },
  };
  const resets: string[] = [];
  let n = 0;
  const ctxFor = (owner: string, sms: boolean = true) => ({
    owner, userId: `user-${owner}`, account: `${owner}@test.invalid`, sessionId: "11111111-1111-4111-8111-111111111111", now: clock, store,
    sms: sms ? { send: async (phone: string, text: string) => { outbox.push(`${phone}|${text}`); return { ok: true }; } } : null,
    sessions: sessionsPort, reset: { reset: async (input: { ownerHash: string }) => { resets.push(input.ownerHash); return { tables: [...RESET_PARTS] }; } },
    sealer: sealPortFor(ring, owner), random: () => `rnd-${++n}`,
  });
  const run = (owner: string, action: string, params: Record<string, unknown> = {}, sms = true) => runAction(A.ACCOUNT_SECURITY_TABLE, { action, params }, ctxFor(owner, sms));
  const lastCode = () => /인증번호 (\d{6})/.exec(outbox.at(-1) ?? "")?.[1] ?? "";

  await rule("a) 참고 앱 동작 이름 · 값 이름 그대로 · 필수 없으면 멈춤", async () => {
    const reference = ["profile_phone_request", "profile_phone_verify", "profile_phone_not_received", "phone_sign_in_request", "phone_sign_in_verify", "phone_sign_in_not_received", "second_factor_send_code", "second_factor_verify", "second_factor_cancel", "account_market_update", "authenticator_enroll_begin", "authenticator_enroll_confirm", "authenticator_recovery_rotate", "authenticator_disable", "factor_proof_begin", "factor_proof_confirm", "login_session_revoke", "login_session_revoke_others", "reset_account_data"];
    assert.deepEqual([...A.ACCOUNT_SECURITY_ACTIONS, ...A.PHONE_SIGN_IN_ACTIONS].sort(), reference.sort());
    assert.deepEqual(Object.keys(A.ACCOUNT_SECURITY_TABLE).sort(), [...A.ACCOUNT_SECURITY_ACTIONS].sort());
    assert.deepEqual(Object.keys(A.ACCOUNT_SECURITY_TABLE.profile_phone_request.params), ["phone", "challenge_id", "current_method", "current_code", "carrier"]);
    assert.deepEqual(Object.keys(A.ACCOUNT_SECURITY_TABLE.factor_proof_confirm.params), ["challenge_id", "method", "code"]);
    assert.deepEqual(Object.keys(A.ACCOUNT_SECURITY_TABLE.account_market_update.params), ["market", "consents", "marketing"]);
    for (const [name, def] of Object.entries(A.ACCOUNT_SECURITY_TABLE)) if (Object.values(def.params).some((p) => p.required)) assert.equal((await run("o-a", name, {})).status, 400, name);
  });

  await rule("b) TOTP — RFC 6238 벡터 · ±30초 · 쓴 칸 다시 못 씀", async () => {
    const secret = T.base32Encode(new TextEncoder().encode("12345678901234567890"));
    assert.equal((await T.hotp(secret, 1)).slice(-6), "287082", "RFC 6238 SHA1 T=59");
    const at = new Date(59_000);
    assert.notEqual(await T.verifyTotp(secret, "287082", at), null);
    assert.notEqual(await T.verifyTotp(secret, "287082", new Date(59_000 + 30_000)), null, "한 칸 뒤도 받는다");
    assert.equal(await T.verifyTotp(secret, "287082", new Date(59_000 + 90_000)), null, "세 칸 뒤는 안 받는다");
    assert.equal(await T.verifyTotp(secret, "287082", at, 1), null, "이미 쓴 칸은 다시 못 쓴다");
    assert.equal(T.base32Encode(T.base32Decode(secret)), secret);
    assert.match(T.otpauthUri(secret, "a@b.c"), /^otpauth:\/\/totp\/.+secret=.+&digits=6&period=30$/);
  });

  let recovery: string[] = [];
  let secret = "";
  await rule("c) 인증 앱 — 켜기 → 확인 → 복구 코드 → 새로 받기 → 끄기", async () => {
    const begun = await run("o-a", "authenticator_enroll_begin");
    assert.equal(begun.status, 200);
    secret = (begun.result as unknown as { data: { secret: string } }).data.secret;
    const enrollment = (begun.result as unknown as { data: { enrollment: string } }).data.enrollment;
    assert.ok(!JSON.stringify(await store.read("o-a")).includes(secret), "비밀 글 원문은 저장에 없다");
    assert.equal((await run("o-a", "authenticator_enroll_confirm", { enrollment, code: "000000" })).status, 409);
    const confirmed = await run("o-a", "authenticator_enroll_confirm", { enrollment, code: await T.totpAt(secret, clock) });
    assert.equal(confirmed.status, 200);
    recovery = (confirmed.result as unknown as { data: { recovery_codes: string[] } }).data.recovery_codes;
    assert.equal(recovery.length, 10);
    const doc = await store.read("o-a");
    assert.equal(doc.totp.state, "on");
    assert.ok(recovery.every((code) => !JSON.stringify(doc).includes(code)), "복구 코드 원문은 저장에 없다");
    clock = new Date(clock.getTime() + 60_000);
    assert.equal((await run("o-a", "authenticator_recovery_rotate", { code: recovery[0] })).status, 200, "복구 코드로도 새로 받기");
    const rotated = await store.read("o-a");
    assert.equal(rotated.totp.recovery.length, 10);
    assert.equal((await run("o-a", "second_factor_verify", { method: "recovery", code: recovery[1] })).status, 409, "새로 받은 뒤 예전 코드는 못 쓴다");
  });

  await rule("d) 문자 인증 — 6자리 · 5번 · 30초 · 안 옴 · 다른 번호 · 업체 없음", async () => {
    assert.equal((await run("o-b", "profile_phone_request", { phone: "010-1234-5678" }, false)).result.ok, false, "업체가 없으면 보낸 척하지 않는다");
    assert.equal(outbox.length, 0);
    assert.equal((await run("o-b", "profile_phone_request", { phone: "02-123-4567" })).status, 409, "휴대폰 번호만");
    assert.equal((await run("o-b", "profile_phone_request", { phone: "+82 10 1234 5678", carrier: "KT" })).status, 200);
    const code = lastCode();
    assert.match(code, /^\d{6}$/);
    assert.equal((await run("o-b", "profile_phone_request", { phone: "01012345678" })).status, 409, "30초 안 다시 받기 막힘");
    assert.equal((await run("o-b", "profile_phone_not_received")).status, 200);
    assert.equal((await run("o-b", "profile_phone_request", { phone: "01012345678" })).status, 200, "안 옴 뒤에는 바로 다시 받기");
    const fresh = lastCode();
    assert.equal((await run("o-b", "profile_phone_verify", { phone: "01099998888", code: fresh })).status, 409, "받은 번호와 다르면 거절");
    await run("o-b", "profile_phone_request", { phone: "01012345678" }).then(() => undefined);
    clock = new Date(clock.getTime() + 31_000);
    await run("o-b", "profile_phone_request", { phone: "01012345678" });
    const good = lastCode();
    for (let i = 0; i < 4; i++) assert.equal((await run("o-b", "profile_phone_verify", { phone: "01012345678", code: good === "000000" ? "111111" : "000000" })).status, 409);
    assert.equal((await run("o-b", "profile_phone_verify", { phone: "01012345678", code: good === "000000" ? "111111" : "000000" })).result.ok, false);
    assert.equal((await store.read("o-b")).pending, null, "5번 틀리면 다시 받아야 한다");
    clock = new Date(clock.getTime() + 31_000);
    await run("o-b", "profile_phone_request", { phone: "01012345678" });
    const ok = await run("o-b", "profile_phone_verify", { phone: "01012345678", code: lastCode() });
    assert.equal(ok.status, 200);
    const doc = await store.read("o-b");
    assert.equal(doc.phone?.masked, "010-••••-5678");
    assertNoSecrets(doc, ["01012345678"], "번호 원문은 저장에 없다");
    clock = new Date(clock.getTime() + 31_000);
    await run("o-b", "profile_phone_request", { phone: "01055556666" });
    clock = new Date(clock.getTime() + 5 * 60_000 + 1);
    assert.equal((await run("o-b", "profile_phone_verify", { phone: "01055556666", code: lastCode() })).result.ok, false, "5분 지나면 안 된다");
  });

  await rule("e) 민감한 동작 — 본인 확인 5분 · 지금 기기", async () => {
    sessions["user-o-a"] = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"];
    assert.equal((await run("o-a", "login_session_revoke_others")).result.ok, false, "본인 확인 없이 못 한다");
    assert.equal((await run("o-a", "reset_account_data", { confirm: "초기화" })).result.ok, false);
    assert.equal((await run("o-a", "login_session_revoke", { login_session_id: "11111111-1111-4111-8111-111111111111" })).result.ok, false, "지금 기기는 따로 못 끈다");
    assert.equal((await run("o-a", "login_session_revoke", { login_session_id: "22222222-2222-4222-8222-222222222222" })).status, 200);
    const begun = await run("o-a", "factor_proof_begin", { method: "totp" });
    const challenge = (begun.result as unknown as { data: { challenge_id: string } }).data.challenge_id;
    clock = new Date(clock.getTime() + 60_000);
    assert.equal((await run("o-a", "factor_proof_confirm", { challenge_id: challenge, method: "totp", code: await T.totpAt(secret, clock) })).status, 200);
    assert.equal((await run("o-a", "login_session_revoke_others")).status, 200);
    assert.deepEqual(sessions["user-o-a"], ["11111111-1111-4111-8111-111111111111"]);
    clock = new Date(clock.getTime() + 6 * 60_000);
    assert.equal((await run("o-a", "login_session_revoke_others")).result.ok, false, "5분이 지나면 다시 확인");
    assert.equal(sessionIdFromToken(`x.${Buffer.from(JSON.stringify({ session_id: "22222222-2222-4222-8222-222222222222" })).toString("base64url")}.y`), "22222222-2222-4222-8222-222222222222");
    assert.equal(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) AppleWebKit Safari/604.1"), "아이폰 · Safari");
  });

  await rule("f) 전화번호 로그인 — 같은 답 · 일회용 주소 · 틀린 진행 표시", async () => {
    const phoneHash = await A.phoneHashOf("01012345678");
    const deps = { now: clock, random: () => `c${++n}`, sms: { send: async (phone: string, text: string) => { outbox.push(`${phone}|${text}`); return { ok: true }; } }, sealerFor: (owner: string) => sealPortFor(ring, owner), store,
      findByPhone: async (hash: string) => (hash === phoneHash ? { owner: "o-b", userId: "user-o-b" } : null), signInLink: async (user: string) => `https://example.invalid/magic?u=${user}` };
    const before = outbox.length;
    const unknown = await A.phoneSignIn("phone_sign_in_request", { phone: "01077778888", region: "KR" }, null, deps);
    const known = await A.phoneSignIn("phone_sign_in_request", { phone: "01012345678", region: "KR" }, null, deps);
    assert.equal(unknown.result.line, known.result.line, "가입 여부를 흘리지 않는다");
    assert.equal(outbox.length, before + 1, "없는 번호에는 문자가 가지 않는다");
    assert.equal((await A.phoneSignIn("phone_sign_in_verify", { code: lastCode() }, "wrong.challenge", deps)).result.ok, false);
    const done = await A.phoneSignIn("phone_sign_in_verify", { code: lastCode() }, known.challenge ?? null, deps);
    assert.equal(done.result.ok, true);
    assert.equal(done.redirect, "https://example.invalid/magic?u=user-o-b");
    assert.equal((await A.phoneSignIn("phone_sign_in_request", { phone: "01012345678", region: "US" }, null, deps)).result.ok, false, "한국 번호만");
  });

  await rule("g) 초기화 ≠ 탈퇴", async () => {
    const del = read("lib/account-delete.ts");
    const resetSource = read("lib/account-security/reset.ts");
    for (const fn of ["removeTalkHistoryRows", "removeTalkMemoryRows", "removeAgentVaultFor", "removeScheduleRows"]) { assert.match(resetSource, new RegExp(`await ${fn}\\(`)); assert.match(del, new RegExp(`${fn}\\(`), `탈퇴도 ${fn} 을 쓴다`); }
    for (const keep of RESET_KEEPS) assert.ok(!resetSource.split("export function")[1]!.includes(`"${keep}"`), `초기화는 ${keep} 를 건드리지 않는다`);
    assert.ok(!/payment|refund|plan_states|projects|deleteUser/.test(resetSource.split("export function")[1]!), "결제 · 계획서 · 계정 지우기 없음");
    assert.equal((await run("o-b", "reset_account_data", { confirm: "네" })).result.ok, false, "확인 글이 있어야");
    assert.equal((await run("o-b", "reset_account_data", { confirm: "초기화" })).status, 200, "2단계를 안 켠 계정은 바로");
    assert.deepEqual(resets, ["o-b"]);
    assert.ok((await store.read("o-b")).phone, "초기화는 계정 보호 설정(전화)을 남긴다");
  });

  await rule("h) 문 · 스위치 · 표 · 동의표 · 탈퇴", () => {
    assert.equal(accountSecurityEnabled({}), false);
    assert.equal(accountSecurityEnabled({ ACCOUNT_SECURITY_ENABLED: "1" }), false, "열쇠 없으면 닫힘");
    assert.equal(accountSecurityEnabled({ ACCOUNT_SECURITY_ENABLED: "1", ACCOUNT_SECURITY_KEY: "v1:x" }), true);
    assert.match(read("app/api/account-security/route.ts"), /systemActionsHandlers\(/);
    assert.match(read("app/api/account-security/phone-sign-in/route.ts"), /if \(!accountSecurityEnabled\(\)\)/);
    assert.match(read("app/api/account-security/phone-sign-in/route.ts"), /limit: 5, windowMs: 60_000/);
    assert.match(read("app/plan/my/account-security/page.tsx"), /!gate\.operator \|\| !accountSecurityEnabled\(\)/);
    assert.match(read("lib/system-actions/route.ts"), /!gate\.operator \|\| !enabled\(\)/);
    const routes = read("lib/consent/ai-routes.ts");
    assert.match(routes, /path: "\/api\/account-security"/); assert.match(routes, /path: "\/api\/account-security\/phone-sign-in"/);
    assert.match(read("lib/schema-readiness.ts"), /account_security_docs.*onlyWhen: \{ env: "ACCOUNT_SECURITY_ENABLED"/);
    assert.match(read("lib/account-delete.ts"), /optionalDelete\("account_security_docs", "owner_hash", ownerHash\)/);
    const sql = read("supabase/migrations/20261204155139_account_security.sql");
    assert.match(sql, /enable row level security/); assert.match(sql, /security definer set search_path = ''/);
    assert.equal((sql.match(/revoke all on function/g) ?? []).length, 3); assert.equal((sql.match(/grant execute on function .* to service_role/g) ?? []).length, 3);
    assert.ok(!/sk_|api_key\s*=|ACCOUNT_SMS_API_KEY=/.test(read("lib/account-security/config.ts")), "열쇠 값 없음");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\naccount-security rules passed");
}
main().then(() => undefined, (error) => { console.error(error); process.exit(1); });
