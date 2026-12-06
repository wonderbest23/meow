import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { disconnectConnection, wipeConnectionLogins } from "../lib/agent/connections-service";
import { AGENT_CONNECTIONS, connectionForSite } from "../lib/agent/connections";
import type { AgentDeps, AgentIdentity } from "../lib/agent/remote/service";
import { ownerAlias } from "../lib/agent/remote/token";
import { isSiteLogin, SITE_LOGIN_KINDS, wipeSiteLogins } from "../lib/agent/site-login-wipe";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { connectKeyRing } from "../lib/connect/config";
import { disconnectMcp, type ConnectDeps } from "../lib/connect/service";
import { MemoryConnectStore, type ConnectionRecord } from "../lib/connect/store";

/*
 * 연결 끊기 = 그 손님 · 그 사이트의 로그인까지 — 규칙 시험(connections-disconnect-wipes). 가짜 금고 · AI 0번.
 *   ① 서버 브라우저 연결 끊기: 맡긴 로그인 · 2단계 키 · 로그인 상태(쿠키) 셋 다 지운다 — 그 연결의 사이트 줄만
 *   ② 남기는 것: 다른 손님의 같은 사이트 · 같은 손님의 다른 사이트 · 사이트에 묶이지 않은 줄(본인확인 정보)
 *   ③ MCP 연결 끊기도 같은 한 문 — 그 서비스 주소가 연결 목록의 연결이면 같은 손님의 그 연결 로그인을 지운다 · 아니면 아무것도 지우지 않는다
 *   ④ 지우는 길은 모두 한 문(site-login-wipe.ts)을 지난다 — 종류 목록을 따로 적지 않는다
 */
const KEY = `runner-key-WIPE-${"k".repeat(40)}`;
const ENV = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY };
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${(error as Error).message.split("\n").join("\n     ")}`); }
}
const me: AgentIdentity = { userId: "user-me", email: "me@example.com" } as AgentIdentity;
const other: AgentIdentity = { userId: "user-other", email: "other@example.com" } as AgentIdentity;
const SEED = "JBSWY3DPEHPK3PXPJBSWY3DP";

async function world() {
  const store = new MemorySealedStore();
  const vault = new SealedVault(store, await ephemeralKeyRing());
  const mine = await ownerAlias(KEY, me.userId), theirs = await ownerAlias(KEY, other.userId);
  for (const owner of [mine, theirs]) {
    await vault.putLogin(owner, "nid.naver.com", "네이버 로그인", { username: "id-x", password: "pw-WIPE-x" });
    await vault.putTotp(owner, "nid.naver.com", SEED);
    await vault.putSession(owner, "nid.naver.com", "네이버 로그인 상태", "cookie-WIPE");
  }
  await vault.putSession(mine, "hometax.go.kr", "홈택스 로그인 상태", "cookie-KEEP");
  await vault.putIdentity(mine, { name: "홍길동", birth: "19900101", phone: "01000000000" });
  const deps = { env: ENV, isOperator: () => true, vaultStore: () => store, now: () => new Date("2026-12-06T02:00:00Z") } as unknown as AgentDeps;
  const kinds = async (owner: string) => (await store.list(owner)).map((row) => `${row.site}:${row.kind}`).sort();
  return { store, mine, theirs, deps, kinds };
}

(async () => {
  await rule("① 서버 브라우저 연결 끊기 — 맡긴 로그인 · 2단계 키 · 로그인 상태 셋 다 지운다(그 연결의 사이트 줄만)", async () => {
    const { store, mine, deps, kinds } = await world();
    const cut = await disconnectConnection(me, "naver", { ...deps, vault: store });
    assert.equal(cut.status, 200);
    assert.deepEqual(cut.body, { ok: true, removed: 3 });
    assert.ok(!(await kinds(mine)).some((item) => item.startsWith("nid.naver.com:")), "네이버 줄이 하나도 남지 않는다");
  });

  await rule("② 남기는 것 — 다른 손님의 같은 사이트 · 같은 손님의 다른 사이트 · 사이트에 묶이지 않은 줄(본인확인 정보)", async () => {
    const { store, mine, theirs, deps, kinds } = await world();
    const before = await kinds(theirs);
    await disconnectConnection(me, "naver", { ...deps, vault: store });
    assert.deepEqual(await kinds(theirs), before, "다른 손님 것은 그대로");
    assert.deepEqual((await kinds(mine)).filter((item) => !item.startsWith("nid.naver.com:")), ["hometax.go.kr:session", "identity.self:identity"], "다른 사이트 · 본인확인 정보는 그대로");
    // 같은 연결을 다시 끊어도 0줄(남의 것을 지우지 않는다)
    const again = await disconnectConnection(me, "naver", { ...deps, vault: store });
    assert.deepEqual(again.body, { ok: true, removed: 0 });
    assert.deepEqual(await kinds(theirs), before);
  });

  await rule("③ MCP 연결 끊기도 같은 한 문 — 서비스 주소가 연결 목록의 연결이면 그 손님의 그 연결 로그인을 지운다 · 아니면 지우지 않는다", async () => {
    const google = AGENT_CONNECTIONS.find((item) => item.id === "google")!;
    assert.ok(google, "구글 연결이 목록에 있다");
    for (const [serverUrl, expect] of [["https://mcp.google.com/mcp", "google"], ["https://mcp.notion.com/mcp", null]] as const) {
      assert.equal(connectionForSite(serverUrl)?.id ?? null, expect, `${serverUrl} → ${expect}`);
      const connect = new MemoryConnectStore();
      const record: ConnectionRecord = { id: "00000000-0000-4000-8000-0000000000aa", ownerHash: "hashMe", kind: "mcp_oauth", provider: "x", label: "x", serverUrl, status: "active", scopes: [], toolsPinned: [], toolsHash: "", oauth: { issuer: serverUrl, tokenEndpoint: `${serverUrl}/token`, revocationEndpoint: null, clientId: "c", resource: serverUrl }, createdAt: "2026-12-06T00:00:00Z", lastUsedAt: null };
      await connect.insert(record, { connectionId: record.id, ownerHash: "hashMe", envelope: { keyVersion: "v1", wrappedKey: "a", wrapNonce: "b", ciphertext: "c", nonce: "d" }, accessExpiresAt: null });
      const calls: Array<[string, string]> = [];
      const deps: ConnectDeps = { env: { MCP_CONNECT_ENABLED: "1" }, fetch: async () => new Response("{}"), isOperator: () => true, store: () => connect, keyRing: () => connectKeyRing(Buffer.alloc(32, 7).toString("base64")), siteLogins: async (identity, connectionId) => { calls.push([identity.userId, connectionId]); return 2; } };
      const result = await disconnectMcp({ ...me, ownerHash: "hashMe" } as AgentIdentity & { ownerHash: string }, record.id, deps);
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, { ok: true, removed: 1, logins: expect ? 2 : 0 });
      assert.deepEqual(calls, expect ? [[me.userId, expect]] : [], "연결 목록의 서비스일 때만 · 끊은 그 손님으로");
    }
    // 그 문이 실제로 지우는 것 — 같은 손님의 그 연결 줄만
    const { store, mine, theirs, deps, kinds } = await world();
    const naver = await wipeConnectionLogins(me, "naver", { ...deps, vault: store });
    assert.equal(naver, 3); assert.equal((await kinds(theirs)).length, 3); assert.ok((await kinds(mine)).includes("hometax.go.kr:session"));
    // 길이 그 문을 넘긴다(운영 길)
    assert.match(read("app/api/connect/mcp/[id]/route.ts"), /siteLogins: \(identity, connectionId\) => wipeConnectionLogins\(/);
  });

  await rule("④ 지우는 길은 모두 한 문을 지난다 — 종류 목록(로그인 · 2단계 키 · 로그인 상태)을 따로 적지 않는다", async () => {
    assert.deepEqual([...SITE_LOGIN_KINDS].sort(), ["login", "session", "totp"]);
    assert.ok(!isSiteLogin("identity") && !isSiteLogin("address") && !isSiteLogin("api_key"));
    for (const file of ["lib/agent/connections-service.ts", "lib/agent/vault-login/service.ts", "lib/agent/vault-sealed/vault.ts"]) {
      const code = read(file);
      assert.match(code, /wipeSiteLogins\(/, `${file} 가 한 문을 부른다`);
      assert.ok(!/kind === "login" \|\| row\.kind === "totp" \|\| row\.kind === "session"/.test(code), `${file} 에 종류 목록을 따로 적지 않는다`);
    }
    // 문 자체 — 주인이 비면 아무것도 지우지 않는다
    const store = new MemorySealedStore();
    assert.equal(await wipeSiteLogins(store, "", { site: "nid.naver.com" }), 0);
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
  else console.log("\nall disconnect-wipe rules passed");
})();
