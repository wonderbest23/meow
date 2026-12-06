import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { listConnections } from "../lib/agent/connections-service";
import { loginMethodOf, LOGIN_METHOD_TEXT, entrustedLine } from "../lib/agent/login-method";
import type { AgentDeps, AgentIdentity } from "../lib/agent/remote/service";
import { ownerAlias } from "../lib/agent/remote/token";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { appItems } from "../lib/connect/apps";

/*
 * 연결 상세의 '로그인 방법' 줄 — 규칙 시험(가짜 금고 · AI 0번). 값은 절대 보이지 않고 종류만.
 *   (가) 그 연결의 금고 줄 → 방법: 아이디 · 비밀번호 줄이 있으면 '아이디 / 비밀번호(가림)', 로그인 상태만 있으면 '직접 로그인', 없으면 줄 없음
 *   (나) 그 손님 · 그 연결의 줄만 — 다른 손님 · 다른 연결의 비밀번호 줄은 방법을 바꾸지 않는다
 *   (다) 화면으로 가는 자료에 값이 없다 — 아이디 · 비밀번호 · 암호문 · 열쇠 자리가 목록 응답 · 화면 줄 어디에도 없다
 *   (라) 상세 화면은 이 표의 글만 쓴다 — '맡긴 것' 줄도 방법을 따른다(비밀번호를 맡겼는데 '비밀번호는 받지 않아요'라고 하지 않는다)
 */
const KEY = `runner-key-METHOD-${"m".repeat(40)}`;
const ENV = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY };
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); } catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${(error as Error).message.split("\n").join("\n     ")}`); }
}
const me = { userId: "user-me", email: "me@example.com" } as AgentIdentity;
const other = { userId: "user-other", email: "other@example.com" } as AgentIdentity;

async function world() {
  const store = new MemorySealedStore();
  const vault = new SealedVault(store, await ephemeralKeyRing());
  const mine = await ownerAlias(KEY, me.userId), theirs = await ownerAlias(KEY, other.userId);
  // 네이버: 아이디 · 비밀번호 + 로그인 상태 / 홈택스: 로그인 상태만
  await vault.putLogin(mine, "nid.naver.com", "네이버 로그인", { username: "id-METHOD-x", password: "pw-METHOD-secret" });
  await vault.putSession(mine, "nid.naver.com", "네이버 로그인 상태", "cookie-METHOD");
  await vault.putSession(mine, "hometax.go.kr", "홈택스 로그인 상태", "cookie-METHOD-2");
  // 다른 손님은 홈택스에 비밀번호를 맡겼다 — 내 홈택스 방법을 바꾸지 않는다
  await vault.putLogin(theirs, "hometax.go.kr", "홈택스 로그인", { username: "id-OTHER", password: "pw-OTHER-secret" });
  await vault.putSession(theirs, "hometax.go.kr", "홈택스 로그인 상태", "cookie-OTHER");
  const deps = { env: ENV, isOperator: () => true, vault: store, now: () => new Date("2026-12-06T02:00:00Z") } as unknown as AgentDeps & { vault: MemorySealedStore };
  return { store, deps };
}
const itemOf = (body: { items: Array<{ id: string }> }, id: string) => body.items.find((item) => item.id === id) as unknown as { connected: boolean; login: unknown };

(async () => {
  await rule("(가) 그 연결의 금고 줄 → 방법: 비밀번호 줄이면 '아이디 / 비밀번호', 로그인 상태만이면 '직접 로그인', 없으면 줄 없음", async () => {
    assert.deepEqual(loginMethodOf([{ kind: "login" }, { kind: "session" }]), { kind: "password" });
    assert.deepEqual(loginMethodOf([{ kind: "session" }]), { kind: "direct" });
    assert.deepEqual(loginMethodOf([{ kind: "totp" }, { kind: "login" }]), { kind: "password" });
    assert.equal(loginMethodOf([]), null);
    assert.equal(loginMethodOf([{ kind: "identity" }, { kind: "address" }]), null, "사이트 로그인이 아닌 줄은 방법이 아니다");
    const { deps } = await world();
    const listed = await listConnections(me, deps);
    assert.equal(listed.status, 200);
    const body = listed.body as { items: Array<{ id: string }> };
    assert.deepEqual(itemOf(body, "naver").login, { kind: "password" });
    assert.deepEqual(itemOf(body, "hometax").login, { kind: "direct" });
    assert.equal(itemOf(body, "google").login, null);
    assert.equal(LOGIN_METHOD_TEXT.label, "로그인 방법");
    assert.match(LOGIN_METHOD_TEXT.password.value, /아이디 \/ 비밀번호/);
    assert.match(LOGIN_METHOD_TEXT.password.note, /가려/);
  });

  await rule("(나) 그 손님 · 그 연결의 줄만 — 다른 손님 · 다른 연결의 비밀번호 줄은 방법을 바꾸지 않는다", async () => {
    const { deps } = await world();
    const mine = (await listConnections(me, deps)).body as { items: Array<{ id: string }> };
    assert.deepEqual(itemOf(mine, "hometax").login, { kind: "direct" }, "남의 홈택스 비밀번호는 내 방법이 아니다");
    const theirs = (await listConnections(other, deps)).body as { items: Array<{ id: string }> };
    assert.deepEqual(itemOf(theirs, "hometax").login, { kind: "password" });
    assert.equal(itemOf(theirs, "naver").login, null, "내 네이버 줄은 남에게 보이지 않는다");
    assert.equal(itemOf(theirs, "naver").connected, false);
  });

  await rule("(다) 화면으로 가는 자료에 값이 없다 — 아이디 · 비밀번호 · 암호문 · 열쇠 자리가 목록 응답 · 화면 줄 어디에도 없다", async () => {
    const { store, deps } = await world();
    const listed = await listConnections(me, deps);
    const body = listed.body as { canConnect: boolean; items: Parameters<typeof appItems>[0]["rows"] };
    const items = appItems({ rows: body.items, canConnect: body.canConnect });
    const owner = await ownerAlias(KEY, me.userId);
    const secrets = ["id-METHOD-x", "pw-METHOD-secret", "cookie-METHOD", ...(await store.list(owner)).flatMap((row) => [row.ciphertext, row.wrappedKey, row.nonce, row.wrapNonce])];
    for (const text of [JSON.stringify(listed.body), JSON.stringify(items)]) for (const secret of secrets) assert.ok(!text.includes(secret), "값 · 암호문이 실리지 않는다");
    assert.deepEqual(items.find((item) => item.key === "naver")?.login, { kind: "password" }, "화면 줄에는 종류만");
  });

  await rule("(라) 상세 화면은 이 표의 글만 쓴다 — '맡긴 것' 줄도 방법을 따른다", () => {
    const detail = read("app/plan/my/apps/[id]/AppDetail.tsx");
    assert.match(detail, /LOGIN_METHOD_TEXT\.label/, "줄 이름은 표에서");
    assert.match(detail, /data-apps-login=/, "로그인 방법 줄");
    assert.match(detail, /entrustedLine\(item\.login\)/, "맡긴 것 줄은 방법을 따른다");
    assert.ok(!detail.includes("비밀번호는 받지 않아요"), "화면에 고정 문구로 적지 않는다");
    assert.match(entrustedLine({ kind: "password" }), /잠가/);
    assert.ok(!/받지 않아요/.test(entrustedLine({ kind: "password" })), "비밀번호를 맡겼으면 '받지 않아요'라고 하지 않는다");
    assert.match(entrustedLine({ kind: "direct" }), /받지 않아요/);
    for (const text of [LOGIN_METHOD_TEXT.password.value, LOGIN_METHOD_TEXT.password.note, LOGIN_METHOD_TEXT.direct.value, LOGIN_METHOD_TEXT.direct.note]) assert.ok(text && !/\{|\}/.test(text));
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exitCode = 1; }
  else console.log("\nall connection-login-method rules passed");
})();
