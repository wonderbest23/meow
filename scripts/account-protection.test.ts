import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 계정 보호(2단계 인증 · 로그인된 기기) · 금고 사용 기록 화면 규칙 — 실제 AI 0 · 운영 DB 0 · 로그인 서버는 가짜 fetch.
 * 근거: 저장소 밖 명세 03 의 228줄(authenticator_enroll_begin · enroll_confirm · disable · factor_proof · login_session_revoke(_others) · login-devices),
 *       188 · 267줄(기록 화면: 7일 요약 · 날짜별 묶음 '○○ 읽기 n회' · 원본 시트), 10 의 12-3-a(계정 보호 줄 3개).
 *   a) 등록 → 확인 → 끄기   예전 미완료 등록은 지우고 새로 · QR 은 로그인 서버의 SVG 그림만 · 코드는 6자리 숫자만 · 틀린 코드는 'wrong' · 끄기 전에 코드 확인
 *   b) 로그인 때 코드        켜 둔 계정의 aal1 세션이면 쿠키 대신 '코드 대기' · aal2 면 그대로 · 스위치 · 운영자만 · 로그인 길 셋이 코드 화면으로 보낸다
 *   c) 로그인된 기기         기기 이름은 짧게(원문 안 둠) · 끊긴 것 · 30일 지난 것 빼고 이 기기가 맨 위 · 남의 세션 번호는 못 덮고 못 끊는다 · 다른 기기 모두는 로그인 서버 others 로그아웃
 *   d) 끊긴 세션             다음 요청에서 로그아웃(getAuthenticatedUser 가 본다 — 스위치 + 운영자일 때만 표를 읽는다)
 *   e) 기록 화면 글           '오늘 · 어제 · M월 D일' · '네이버 읽기 6회'(한 번이면 횟수 없음) · 다음 쪽의 같은 날은 한 묶음
 *   f) 길 · 동의표 · SQL     새 길은 동의표 예외 · 다른 사이트 요청 막음 · 표는 서비스 열쇠만 · 계정 삭제 때 지움
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const jwt = (claims: Record<string, unknown>) => `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
const FACTOR = "11111111-2222-3333-4444-555555555555";

/** 가짜 로그인 서버 — 인증 앱 2단계 표 하나 */
function fakeAuth() {
  const factors: Array<{ id: string; factor_type: string; status: string }> = [{ id: "old-unverified-0001", factor_type: "totp", status: "unverified" }];
  const calls: string[] = [];
  const fetch = (async (url: string, init: { method: string; body?: string }) => {
    const path = new URL(url).pathname.replace("/auth/v1", "");
    calls.push(`${init.method} ${path}`);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (path === "/user") return json(200, { id: "u", factors });
    if (init.method === "DELETE" && path.startsWith("/factors/")) { const id = decodeURIComponent(path.split("/")[2]!); const at = factors.findIndex((factor) => factor.id === id); if (at >= 0) factors.splice(at, 1); return json(200, {}); }
    if (init.method === "POST" && path === "/factors") { factors.push({ id: FACTOR, factor_type: "totp", status: "unverified" }); return json(200, { id: FACTOR, totp: { qr_code: "data:image/svg+xml;utf-8,<svg/>", secret: "ABCDEF", uri: "otpauth://x" } }); }
    if (path.endsWith("/challenge")) return json(200, { id: "challenge-1" });
    if (path.endsWith("/verify")) { const body = JSON.parse(init.body ?? "{}") as { code?: string }; if (body.code !== "123456") return json(422, { msg: "invalid" }); factors.forEach((factor) => { factor.status = "verified"; }); return json(200, { access_token: jwt({ aal: "aal2", session_id: "aaaaaaaa-0000-0000-0000-000000000001" }), refresh_token: "r2", user: { id: "u" } }); }
    return json(404, {});
  }) as unknown as typeof globalThis.fetch;
  return { fetch, factors, calls, server: { url: "https://auth.example", apikey: "k", fetch } };
}

async function main() {
  const p = await import("../lib/account-protection");
  const view = await import("../lib/agent/vault-activity-view");

  await rule("a) 등록 → 확인 → 끄기 — 예전 미완료는 지움 · SVG QR · 6자리 · 틀리면 wrong · 끄기 전에 코드", async () => {
    const auth = fakeAuth();
    const token = jwt({ aal: "aal1", session_id: "aaaaaaaa-0000-0000-0000-000000000001" });
    assert.deepEqual(await p.factorStatus(auth.server, token), { enabled: false, factorId: null });
    const made = await p.beginEnrollment(auth.server, token);
    assert.ok(made && made.factorId === FACTOR && made.qr.startsWith("data:image/svg+xml") && made.secret === "ABCDEF");
    assert.ok(auth.calls.includes("DELETE /factors/old-unverified-0001"), "예전 미완료 등록을 지웠다");
    assert.equal(await p.verifyCode(auth.server, token, FACTOR, "12a456"), "code");
    assert.equal(await p.verifyCode(auth.server, token, FACTOR, "000000"), "wrong");
    const session = await p.verifyCode(auth.server, token, FACTOR, "123456");
    assert.ok(typeof session !== "string" && p.tokenClaims(session.access_token).aal === "aal2");
    assert.equal((await p.factorStatus(auth.server, token)).enabled, true);
    assert.equal(await p.beginEnrollment(auth.server, token), null, "이미 켜져 있으면 새로 만들지 않는다");
    assert.equal(await p.disableFactor(auth.server, token, "999999"), "wrong", "틀린 코드로는 못 끈다");
    assert.equal((await p.factorStatus(auth.server, token)).enabled, true);
    const off = await p.disableFactor(auth.server, token, "123456");
    assert.ok(typeof off !== "string");
    assert.equal((await p.factorStatus(auth.server, token)).enabled, false);
    // QR 이 그림이 아니면 쓰지 않는다
    const bad = { ...auth.server, fetch: (async () => new Response(JSON.stringify({ id: FACTOR, factors: [], totp: { qr_code: "https://evil/x.png", secret: "S" } }), { status: 200 })) as unknown as typeof fetch };
    await assert.rejects(() => p.beginEnrollment(bad, token));
  });

  await rule("b) 로그인 때 코드 — aal1 이면 대기 · aal2 면 그대로 · 스위치 · 운영자만 · 로그인 길이 코드 화면으로", async () => {
    const auth = fakeAuth();
    auth.factors.splice(0, 1, { id: FACTOR, factor_type: "totp", status: "verified" });
    assert.equal(await p.secondFactorNeeded(auth.server, jwt({ aal: "aal1" })), true);
    assert.equal(await p.secondFactorNeeded(auth.server, jwt({ aal: "aal2" })), false);
    const none = fakeAuth(); none.factors.length = 0;
    assert.equal(await p.secondFactorNeeded(none.server, jwt({ aal: "aal1" })), false);
    const accountAuth = read("lib/account-auth.ts");
    assert.match(accountAuth, /accountProtectionEnabled\(\) && isEditorPreviewAccount\(session\.user\?\.email\) && await secondFactorNeeded/);
    assert.match(accountAuth, /return "second_factor";/);
    for (const file of ["app/api/auth/login/route.ts", "app/api/auth/session/route.ts", "lib/id-token-sign-in.ts"]) assert.match(read(file), /=== "second_factor"\) return [^\n]*secondFactor: true, next: SECOND_FACTOR_PATH/, file);
    assert.match(read("components/account-auth-form.tsx"), /login\.secondFactor && login\.next === "\/account\/second-factor"/);
    assert.equal(p.accountProtectionEnabled({}), false);
    assert.equal(p.accountProtectionEnabled({ ACCOUNT_PROTECTION_ENABLED: "1" }), true);
    assert.match(read("app/account/second-factor/page.tsx"), /next=\{safeNextPath\(\(await searchParams\)\.next\) \?\? "\/plan"\}/, "next 는 우리 주소만 — 판단은 safeNextPath 한 곳");
  });

  await rule("c) 로그인된 기기 — 짧은 이름 · 이 기기 맨 위 · 끊긴 것 · 오래된 것 뺌 · 남의 세션 못 건드림", async () => {
    assert.equal(p.deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit Version/18.0 Mobile Safari"), "아이폰 · Safari");
    assert.equal(p.deviceLabel("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit Chrome/131 Safari/537"), "Mac · Chrome");
    assert.equal(p.deviceLabel("Mozilla/5.0 (Linux; Android 15) Chrome/131 Mobile Safari OneulStart"), "안드로이드 앱");
    assert.equal(p.deviceLabel(null), "알 수 없는 기기 · 브라우저");
    const store = p.memoryLoginSessionStore();
    const now = new Date("2026-12-05T12:00:00Z");
    await store.touch("u", "s-current", "Mac · Chrome", now);
    await store.touch("u", "s-phone", "아이폰 · Safari", new Date("2026-12-05T11:00:00Z"));
    await store.touch("u", "s-old", "Windows · Edge", new Date("2026-10-01T00:00:00Z"));
    await store.touch("v", "s-other", "남의 기기", now);
    await store.touch("v", "s-current", "덮어쓰기 시도", now);
    const list = p.visibleSessions(await store.list("u"), "s-current", now);
    assert.deepEqual(list.map((item) => [item.id, item.current]), [["s-current", true], ["s-phone", false]]);
    assert.equal(list[0]!.label, "Mac · Chrome", "남이 같은 번호로 덮지 못한다");
    assert.equal(p.lastSeenLabel(list[1]!.lastSeenAt, now, false), "1시간 전");
    assert.equal(p.lastSeenLabel(list[0]!.lastSeenAt, now, true), "지금 쓰는 중");
    assert.equal(await store.revoke("u", "s-other", now), false, "남의 세션은 못 끊는다");
    assert.equal(await store.revoke("u", "s-phone", now), true);
    assert.equal(await store.revoked("s-phone"), true);
    assert.equal(await store.revokeOthers("u", "s-current", now), 1, "오래된 것 하나만 남아 있었다");
    assert.equal(await store.revoked("s-current"), false);
    assert.equal(await store.revoked("s-other"), false);
    const server = read("lib/account-protection-server.ts");
    assert.match(server, /auth\.admin\.signOut\(open\.token, "others"\)/);
    assert.match(server, /지금 쓰는 기기는 로그아웃으로 나가 주세요/);
  });

  await rule("d) 끊긴 세션은 다음 요청에서 로그아웃 — 스위치 + 운영자일 때만 표를 본다", () => {
    const accountAuth = read("lib/account-auth.ts");
    assert.match(accountAuth, /if \(data\.user\) return \(await sessionRevoked\(accessToken, data\.user\.email\)\) \? null : data\.user;/);
    assert.match(accountAuth, /if \(!accountProtectionEnabled\(\) \|\| !isEditorPreviewAccount\(email\)\) return false;/);
    assert.deepEqual(p.tokenClaims(jwt({ session_id: "aaaaaaaa-0000-0000-0000-000000000009", aal: "aal1" })), { sessionId: "aaaaaaaa-0000-0000-0000-000000000009", aal: "aal1" });
    assert.deepEqual(p.tokenClaims("broken"), { sessionId: null, aal: null });
    assert.equal(p.tokenClaims(jwt({ session_id: "../../etc" })).sessionId, null);
  });

  await rule("e) 기록 화면 글 — 오늘 · 어제 · M월 D일 · '네이버 읽기 6회' · 다음 쪽 같은 날은 한 묶음", () => {
    assert.equal(view.dayLabel("2026-12-05", 0), "오늘");
    assert.equal(view.dayLabel("2026-12-04", 1), "어제");
    assert.equal(view.dayLabel("2026-11-03", 2), "11월 3일");
    assert.equal(view.groupLine({ providerName: "네이버", actionLabel: "읽기", count: 6 }), "네이버 읽기 6회");
    assert.equal(view.groupLine({ providerName: "네이버", actionLabel: "로그인", count: 1 }), "네이버 로그인");
    const g = (at: string) => ({ at, time: "10:00", day: "2026-12-03", dayOffset: 2 as const, kind: "request", action: "read", actionLabel: "읽기", provider: "naver", providerName: "네이버", context: null, field: null, count: 1, requests: [] });
    const merged = view.appendDays([{ day: "2026-12-03", offset: 2, groups: [g("a")] }], [{ day: "2026-12-03", offset: 2, groups: [g("b")] }, { day: "2026-12-02", offset: 2, groups: [g("c")] }]);
    assert.deepEqual(merged.map((day) => [day.day, day.groups.length]), [["2026-12-03", 2], ["2026-12-02", 1]]);
    assert.equal(view.VAULT_ACTIVITY_ENV, "AGENT_VAULT_LOG_ENABLED", "#614 와 같은 스위치");
    assert.match(read("app/plan/my/VaultActivity.tsx"), /\/api\/agent\/access-log/);
    assert.match(read("app/plan/my/activity/page.tsx"), /if \(!vaultActivityDoor\(gate\.sees, agentVaultLogStore\(\) !== null\)\) notFound\(\)/);
  });

  await rule("f) 길 · 동의표 · SQL · 탈퇴", () => {
    const routes = read("lib/consent/ai-routes.ts");
    for (const path of ["/api/account/authenticator", "/api/account/factor-proof", "/api/account/login-sessions", "/api/account/login-sessions/revoke-others"]) assert.ok(routes.includes(`path: "${path}"`), path);
    for (const file of ["app/api/account/authenticator/route.ts", "app/api/account/factor-proof/route.ts", "app/api/account/login-sessions/route.ts", "app/api/account/login-sessions/revoke-others/route.ts"]) assert.match(read(file), /crossSiteBlocked\(request\)/, file);
    const sql = read("supabase/migrations/20261207170000_connection_prefs_login_sessions.sql");
    assert.match(sql, /create table if not exists public\.account_login_sessions/);
    assert.match(sql, /references auth\.users\(id\) on delete cascade/);
    assert.match(sql, /revoke all on public\.account_login_sessions from public, anon, authenticated/);
    assert.match(read("lib/account-delete.ts"), /optionalDelete\("account_login_sessions", "user_id", userId\)/);
    for (const file of ["app/plan/my/protection/page.tsx", "app/plan/my/protection/two-factor/page.tsx", "app/plan/my/protection/devices/page.tsx"]) assert.match(read(file), /!gate\.operator \|\| !accountProtectionEnabled\(\)\) notFound\(\)/, file);
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\naccount-protection: all rules pass");
}

main().catch((error) => { console.error(error); process.exit(1); });
