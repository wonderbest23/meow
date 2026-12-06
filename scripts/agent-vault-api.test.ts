import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { disconnectConnection, listConnections, type ConnectionDeps } from "../lib/agent/connections-service";
import { startAgentRun, type AgentDeps, type AgentIdentity } from "../lib/agent/remote/service";
import { AGENT_KEY_HEADER, ownerAlias } from "../lib/agent/remote/token";
import { removeAgentVaultFor, VAULT_BODY_MAX_BYTES, vaultApi, vaultRowExpired } from "../lib/agent/vault-api";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { RemoteSealedStore, vaultApiUrl } from "../lib/agent/vault-sealed/remote-store";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";

/*
 * 금고를 운영 DB 에 두는 길의 규칙 — 작업 서버(RemoteSealedStore) ↔ 오늘창업 서버(vaultApi) ↔ 저장소(시험은 메모리)를 맞물려 돌린다.
 * 1) 서버끼리 잠금: 열쇠 없음 · 틀림 → 401, 기능 꺼짐(열쇠 · 저장소 없음) → 503. 그때 저장소를 건드리지 않는다
 * 2) 암호문만: 저장소 · 오가는 본문 어디에도 평문(쿠키 묶음)이 없다. 아는 칸만 받고 나머지는 버린다. 종류는 로그인 상태(session)만, 정부 사이트는 거절
 * 3) 남의 것: 다른 손님(가명)의 줄 번호를 대도 읽기 · 지우기가 안 된다
 * 4) 크기 상한 256KB(넘으면 413)
 * 5) 보관 기간: 쓰지 않은 지 30일이 지난 줄은 읽을 때 실제로 지운다. 쓰면(마지막으로 쓴 때) 다시 센다
 * 6) 목록에는 겉모습(사이트 · 종류 · 이름 · 만든 때 · 마지막으로 쓴 때)만
 * 7) 회원 탈퇴: 그 계정의 줄을 모두 지운다 — 실패해도 탈퇴는 이어진다
 * 8) 손님 화면용: 목록 + 본인의 연결 상태만, 끊으면 줄이 실제로 사라진다. 손님에게 암호문 · 가명 · 주소가 가지 않는다
 * 9) 연결 시작: 문 걸기는 일 시작과 같고, 작업 서버로 가는 것은 { owner, kind, connectionId, viewport } 뿐
 */
const KEY = `runner-key-MARK-${"k".repeat(40)}`;
// 모두에게 열기를 닫은 때("0" — 비상 끄기)의 운영자만 문을 본다. 기본(켜짐)에서 손님도 같은 문 · 같은 한도인 것은 scripts/open-to-all.test.ts(2026-12-06 "그냥 오픈")
const ENV = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, OPEN_ALL_TO_SIGNED_IN: "0" };
const PLAIN = JSON.stringify([{ name: "NID_SES", value: "쿠키-평문-MARK-8842", domain: ".naver.com" }]);
const DAY = 86_400_000;
const T0 = Date.parse("2026-12-03T03:00:00Z");

async function main() {
  const store = new MemorySealedStore();
  const clock = { at: T0 };
  const wire: string[] = [];
  const deps = { env: ENV, store, now: () => new Date(clock.at) };
  /** 작업 서버가 부르는 fetch — 오늘창업 서버의 금고 API 로 바로 잇는다(오가는 본문을 모두 적어 둔다) */
  const fetchTo = (key: string | null, useDeps = deps): typeof fetch => async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.pathname, "/api/agent/vault/items", "금고 API 한 곳만 부른다");
    const sent = init?.body ? String(init.body) : "";
    wire.push(`> ${init?.method} ${url.search} ${sent}`);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get(AGENT_KEY_HEADER), KEY);
    const result = await vaultApi({ method: init?.method ?? "GET", key, query: url.searchParams, body: sent ? JSON.parse(sent) : undefined, tooLarge: sent.length > VAULT_BODY_MAX_BYTES }, useDeps);
    wire.push(`< ${result.status} ${JSON.stringify(result.body)}`);
    return new Response(JSON.stringify(result.body), { status: result.status, headers: { "content-type": "application/json" } });
  };
  const remote = new RemoteSealedStore({ url: "https://oneulstart.example/api/agent/vault/", key: KEY, fetch: fetchTo(KEY) });
  const ring = await ephemeralKeyRing();
  const vault = new SealedVault(remote, ring, () => new Date(clock.at));
  const A = await ownerAlias(KEY, "user-a"), B = await ownerAlias(KEY, "user-b");

  // 1) 잠금
  const q = (text: string) => new URLSearchParams(text);
  for (const key of [null, "", "wrong", `${KEY}x`, KEY.slice(0, -1)]) assert.equal((await vaultApi({ method: "GET", key, query: q(`owner=${A}`) }, deps)).status, 401, `열쇠 ${key === null ? "없음" : "틀림"}`);
  assert.equal((await vaultApi({ method: "GET", key: KEY, query: q(`owner=${A}`) }, { ...deps, env: {} })).status, 503, "작업 서버 열쇠가 없으면 꺼져 있다");
  assert.equal((await vaultApi({ method: "GET", key: KEY, query: q(`owner=${A}`) }, { ...deps, env: { AGENT_RUNNER_KEY: "short" } })).status, 503);
  assert.equal((await vaultApi({ method: "GET", key: KEY, query: q(`owner=${A}`) }, { ...deps, store: null })).status, 503, "저장소(DB)가 없으면 꺼져 있다");
  assert.equal((await vaultApi({ method: "POST", key: KEY, query: q(`owner=${A}`) }, deps)).status, 405);
  for (const bad of ["", "owner=short", `owner=${A}&id=not-a-uuid`, "owner=../../etc"]) assert.equal((await vaultApi({ method: "GET", key: KEY, query: q(bad) }, deps)).status, 400, bad);
  assert.equal((await vaultApi({ method: "DELETE", key: KEY, query: q(`owner=${A}`) }, deps)).status, 400, "전부 지우기는 all=1 을 붙여야 한다");
  const locked = new SealedVault(new RemoteSealedStore({ url: "https://oneulstart.example/api/agent/vault", key: KEY, fetch: fetchTo("wrong-key") }), ring);
  await assert.rejects(locked.putSession(A, "naver.com", "네이버 로그인", PLAIN), (error: Error) => /넣기에 실패/.test(error.message) && !error.message.includes("MARK"), "막히면 내용 없는 오류");
  assert.equal(store.dump().length, 0, "막힌 요청은 저장소에 닿지 않는다");

  // 2) 암호문만 — 넣고, 목록 보고, 써 본다
  const ref = await vault.putSession(A, "naver.com", "네이버 로그인", PLAIN);
  assert.equal(store.dump().length, 1);
  const saved = store.dump()[0];
  assert.equal(saved.customerId, A); assert.equal(saved.site, "naver.com"); assert.equal(saved.kind, "session"); assert.equal(saved.lastUsedAt, null);
  assert.equal(saved.createdAt, new Date(T0).toISOString(), "만든 때는 오늘창업 서버의 시계");
  assert.deepEqual(await vault.refs(A), [{ id: ref.id, site: "naver.com", kind: "session", label: "네이버 로그인" }]);
  let poured = "";
  clock.at = T0 + 2 * DAY;
  await vault.use(A, ref.id, "session", async (plain) => { poured = plain; });
  assert.equal(poured, PLAIN, "작업 서버의 열쇠로는 열린다(브라우저에 넣는 순간에만 평문)");
  assert.equal(store.dump()[0].lastUsedAt, new Date(T0 + 2 * DAY).toISOString(), "쓴 때가 적힌다");
  const everything = JSON.stringify([store.dump(), wire]);
  for (const mark of ["쿠키-평문-MARK-8842", "NID_SES", Buffer.from(PLAIN).toString("base64").slice(0, 24)]) assert.ok(!everything.includes(mark), `저장소 · 오가는 본문에 평문: ${mark}`);
  assert.ok(!everything.includes(KEY), "열쇠가 본문 · 저장소에 없다");
  // 6) 목록은 겉모습만
  const listed = await vaultApi({ method: "GET", key: KEY, query: q(`owner=${A}`) }, deps);
  assert.deepEqual(Object.keys((listed.body.items as Array<Record<string, unknown>>)[0]).sort(), ["createdAt", "id", "kind", "label", "lastUsedAt", "site"], "목록에 암호문이 없다");
  // 아는 칸만 · 종류 · 사이트
  const good = { id: crypto.randomUUID(), owner: A, site: "coupang.com", kind: "session", label: "쿠팡 로그인", keyVersion: saved.keyVersion, wrappedKey: saved.wrappedKey, wrapNonce: saved.wrapNonce, ciphertext: saved.ciphertext, nonce: saved.nonce };
  const put = (item: unknown) => vaultApi({ method: "PUT", key: KEY, query: q(""), body: { item } }, deps);
  assert.equal((await put({ ...good, plain: PLAIN, password: "비밀번호-MARK", createdAt: "1999-01-01T00:00:00Z", lastUsedAt: "2999-01-01T00:00:00Z" })).status, 200);
  const extra = store.dump().find((row) => row.site === "coupang.com")!;
  assert.deepEqual(Object.keys(extra).sort(), ["ciphertext", "createdAt", "customerId", "id", "keyVersion", "kind", "label", "lastUsedAt", "nonce", "site", "wrapNonce", "wrappedKey"], "아는 칸만 저장한다");
  assert.equal(extra.createdAt, new Date(clock.at).toISOString()); assert.equal(extra.lastUsedAt, null, "작업 서버가 보낸 시각을 믿지 않는다");
  assert.equal((await put({ ...good, id: crypto.randomUUID(), kind: "login" })).body.error, "kind_not_allowed", "아이디 · 비밀번호(login)는 암호문으로도 받지 않는다");
  for (const site of ["hometax.go.kr", "www.gov.kr", "sub.4insure.or.kr"]) assert.equal((await put({ ...good, id: crypto.randomUUID(), site })).body.error, "site_not_saved", `${site}: 정부 사이트는 받지 않는다`);
  for (const bad of [{ ciphertext: "평문 그대로 {\"cookie\":1}" }, { ciphertext: "" }, { wrappedKey: "!!!" }, { keyVersion: "latest" }, { id: "1" }, { owner: "short" }, { site: "https://naver.com/x" }, { nonce: 5 }]) assert.equal((await put({ ...good, id: crypto.randomUUID(), ...bad })).status, 400, `틀린 모양: ${JSON.stringify(bad)}`);
  assert.equal(store.dump().length, 2);

  // 3) 남의 것
  assert.equal(await remote.get(B, ref.id), null, "다른 손님은 줄 번호를 알아도 읽지 못한다");
  assert.deepEqual(await remote.list(B), []);
  assert.equal(await remote.remove(B, ref.id), 0); assert.equal(await remote.removeAll(B), 0);
  await remote.touch(B, ref.id, new Date().toISOString());
  assert.equal(store.dump().find((row) => row.id === ref.id)!.lastUsedAt, new Date(T0 + 2 * DAY).toISOString(), "남의 줄의 쓴 때를 바꾸지 못한다");
  await assert.rejects(vault.use(B, ref.id, "session", async () => { throw new Error("부르면 안 된다"); }), /금고에 없는 항목/);
  assert.equal(store.dump().length, 2);

  // 4) 크기 상한
  assert.equal(VAULT_BODY_MAX_BYTES, 256 * 1024);
  assert.equal((await vaultApi({ method: "PUT", key: KEY, query: q(""), body: null, tooLarge: true }, deps)).status, 413);
  const route = readFileSync(new URL("../app/api/agent/vault/items/route.ts", import.meta.url), "utf8");
  assert.match(route, /readBoundedJson\(request, VAULT_BODY_MAX_BYTES\)/, "본문은 상한까지만 읽는다"); assert.match(route, /error\.status === 413\) tooLarge = true/);
  const big = await vault.putSession(B, "instagram.com", "인스타그램 로그인", "쿠".repeat(40_000));
  assert.ok(JSON.stringify(store.dump().find((row) => row.id === big.id)).length < VAULT_BODY_MAX_BYTES, "쿠키 묶음 4만 글자(약 120KB)는 들어간다");
  await remote.remove(B, big.id);

  // 5) 보관 기간 — 네이버 줄은 2일째에 썼고, 쿠팡 줄은 2일째에 만들고 쓰지 않았다
  assert.equal(vaultRowExpired({ site: "naver.com", createdAt: new Date(T0).toISOString(), lastUsedAt: null }, new Date(T0 + 30 * DAY)), false);
  assert.equal(vaultRowExpired({ site: "naver.com", createdAt: new Date(T0).toISOString(), lastUsedAt: null }, new Date(T0 + 30 * DAY + 1)), true);
  assert.equal(vaultRowExpired({ site: "hometax.go.kr", createdAt: new Date(T0).toISOString(), lastUsedAt: null }, new Date(T0 + 1)), true, "받지 않는 사이트의 줄이 어쩌다 있어도 읽을 때 지운다");
  clock.at = T0 + 31 * DAY;
  assert.equal((await vault.refs(A)).length, 2, "쓴 지 29일 — 남는다");
  clock.at = T0 + 33 * DAY;
  assert.deepEqual((await vault.refs(A)).map((item) => item.site), [], "쓰지 않은 지 30일이 넘으면 목록에서 빠진다");
  assert.equal(store.dump().filter((row) => row.customerId === A).length, 0, "읽을 때 암호문 줄을 실제로 지운다");
  assert.equal(await remote.get(A, ref.id), null);

  // 7) 회원 탈퇴
  clock.at = T0;
  await vault.putSession(await ownerAlias(KEY, "user-quit"), "naver.com", "네이버 로그인", PLAIN);
  await vault.putSession(await ownerAlias(KEY, "user-quit"), "gabia.com", "가비아 로그인", PLAIN);
  await vault.putSession(await ownerAlias(KEY, "user-stay"), "naver.com", "네이버 로그인", PLAIN);
  assert.equal(await removeAgentVaultFor("user-quit", store, ENV), 2, "탈퇴한 계정의 줄만 지운다");
  assert.deepEqual(store.dump().map((row) => row.customerId), [await ownerAlias(KEY, "user-stay")]);
  assert.equal(await removeAgentVaultFor("user-stay", store, {}), 0, "작업 서버 열쇠가 없으면 금고에 든 것도 없다 — 아무것도 하지 않는다");
  const accountDelete = readFileSync(new URL("../lib/account-delete.ts", import.meta.url), "utf8");
  assert.match(accountDelete, /await removeAgentVaultFor\(userId, new SupabaseSealedStore\(supabase\)\)\.catch\(/, "탈퇴 때 금고도 지운다 — 실패해도 탈퇴는 이어진다");
  assert.ok(accountDelete.indexOf("removeAgentVaultFor(userId") < accountDelete.indexOf("auth.admin.deleteUser(userId)"), "계정을 지우기 전에");

  // 8) 손님 화면용
  const OPERATOR: AgentIdentity = { userId: "user-op", email: "op@example.com", ownerHash: "hash-op" };
  const CUSTOMER: AgentIdentity = { userId: "user-c", email: "c@example.com", ownerHash: "hash-c" };
  const cdeps: ConnectionDeps = { env: ENV, isOperator: (email) => email === "op@example.com", vault: store, now: () => new Date(clock.at) };
  const OP = await ownerAlias(KEY, "user-op");
  await vault.putSession(OP, "naver.com", "네이버 로그인", PLAIN);
  await vault.putSession(await ownerAlias(KEY, "user-c"), "coupang.com", "쿠팡 판매자센터 로그인", PLAIN);
  const mine = await listConnections(OPERATOR, cdeps);
  assert.equal(mine.status, 200);
  const body = mine.body as { canConnect: boolean; items: Array<{ id: string; connected: boolean; connectedAt: string | null; lastUsedAt: string | null; status: string }> };
  assert.equal(body.canConnect, true);
  assert.deepEqual(body.items.filter((item) => item.connected).map((item) => item.id), ["naver"], "본인의 연결만 연결됨");
  assert.equal(body.items.find((item) => item.id === "naver")!.connectedAt, new Date(T0).toISOString());
  const told = JSON.stringify(mine.body);
  for (const mark of [OP, saved.ciphertext.slice(0, 16), "https://", "ciphertext", "wrappedKey", "MARK", "loginPage", "probe"]) assert.ok(!told.includes(mark), `손님에게 가면 안 되는 것: ${mark}`);
  const other = (await listConnections(CUSTOMER, cdeps)).body as typeof body;
  assert.equal(other.canConnect, false, "운영자 계정이 아니면 [연결]이 열리지 않는다"); assert.equal(other.items.length, body.items.length, "목록은 보인다");
  assert.deepEqual(other.items.filter((item) => item.connected).map((item) => item.id), ["coupang-wing"]);
  const guest = (await listConnections(null, cdeps)).body as typeof body;
  assert.equal(guest.canConnect, false); assert.equal(guest.items.some((item) => item.connected), false);
  const off = (await listConnections(OPERATOR, { ...cdeps, env: {} })).body as typeof body;
  assert.equal(off.canConnect, false, "기능이 꺼져 있으면 목록만"); assert.equal(off.items.length, body.items.length);
  assert.equal(((await listConnections(OPERATOR, { ...cdeps, vault: null })).body as typeof body).canConnect, false, "금고 저장소가 없으면 연결을 열지 않는다");
  const broken = { ...store, list: async () => { throw new Error("db down MARK"); } } as unknown as MemorySealedStore;
  const down = await listConnections(OPERATOR, { ...cdeps, vault: broken });
  assert.equal(down.status, 200, "금고를 읽지 못해도 목록은 보인다"); assert.ok(!JSON.stringify(down.body).includes("MARK"));
  // 끊기
  assert.equal((await disconnectConnection(null, "naver", cdeps)).status, 401);
  assert.equal((await disconnectConnection(OPERATOR, "없는-서비스", cdeps)).status, 404);
  assert.equal((await disconnectConnection(OPERATOR, "naver", { ...cdeps, env: {} })).status, 503);
  assert.deepEqual((await disconnectConnection(OPERATOR, "coupang-wing", cdeps)).body, { ok: true, removed: 0 }, "남의 연결은 끊기지 않는다");
  assert.equal(store.dump().filter((row) => row.site === "coupang.com").length, 1);
  assert.deepEqual((await disconnectConnection(OPERATOR, "naver", cdeps)).body, { ok: true, removed: 1 });
  assert.equal(store.dump().some((row) => row.customerId === OP), false, "끊으면 암호문 줄이 실제로 사라진다");
  assert.equal(((await listConnections(OPERATOR, cdeps)).body as typeof body).items.some((item) => item.connected), false);
  assert.deepEqual((await disconnectConnection(CUSTOMER, "coupang-wing", cdeps)).body, { ok: true, removed: 1 }, "운영자가 아니어도 내 것은 끊을 수 있다");

  // 9) 연결 시작
  const sent: Array<{ url: string; body: Record<string, unknown>; key: string | null }> = [];
  let answer: { status: number; body: unknown } = { status: 200, body: { runId: "run-1" } };
  let counted = 0;
  const adeps: AgentDeps = {
    env: ENV, isOperator: (email) => email === "op@example.com", loadPlan: async () => { throw new Error("연결은 사업을 읽지 않는다"); },
    countDailyStart: async () => { counted++; return true; },
    fetch: (async (input, init) => { sent.push({ url: String(input), body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>, key: new Headers(init?.headers).get(AGENT_KEY_HEADER) }); return new Response(JSON.stringify(answer.body), { status: answer.status }); }) as typeof fetch,
  };
  const started = await startAgentRun(OPERATOR, { kind: "connect", connectionId: "naver", viewport: { width: 375, height: 600 }, planId: "plan-x", typed: { bizName: "달빛 반찬" } }, adeps);
  assert.equal(started.status, 200);
  assert.deepEqual(sent[0].body, { owner: OP, kind: "connect", connectionId: "naver", viewport: { width: 375, height: 600 }, allowSave: true }, "작업 서버로 가는 것은 다섯 칸뿐(운영자 저장 허락 allowSave — scripts/agent-guest-nosave.test.ts) — 사업 정보는 가지 않는다");
  assert.equal(sent[0].url, "https://runner.example/runs"); assert.equal(sent[0].key, KEY);
  assert.ok(!JSON.stringify(started.body).includes(KEY), "손님에게 열쇠가 가지 않는다");
  for (const id of ["hometax", "gov24", "google", "daangn-business", "없는-서비스", 7, undefined]) {
    const before = sent.length;
    const refused = await startAgentRun(OPERATOR, { kind: "connect", connectionId: id }, adeps);
    assert.equal(refused.status, 400, `${String(id)}: 시작할 수 없는 서비스`); assert.equal(sent.length, before, "작업 서버를 부르지 않는다");
  }
  assert.equal((await startAgentRun(CUSTOMER, { kind: "connect", connectionId: "naver" }, adeps)).status, 403, "운영자 계정만");
  assert.equal((await startAgentRun(null, { kind: "connect", connectionId: "naver" }, adeps)).status, 401);
  assert.equal((await startAgentRun(OPERATOR, { kind: "connect", connectionId: "naver" }, { ...adeps, env: {} })).status, 503);
  assert.equal((await startAgentRun(OPERATOR, { kind: "connect", connectionId: "naver" }, { ...adeps, countDailyStart: async () => false })).status, 429, "하루 상한은 같이 센다");
  answer = { status: 503, body: { error: "vault_off" } };
  assert.equal((await startAgentRun(OPERATOR, { kind: "connect", connectionId: "naver" }, adeps)).status, 503, "작업 서버의 금고가 꺼져 있으면 '준비 중'");
  answer = { status: 409, body: { reason: "owner_active", runId: "run-9" } };
  assert.equal(((await startAgentRun(OPERATOR, { kind: "connect", connectionId: "naver" }, adeps)).body as { runId: string }).runId, "run-9", "돌고 있는 작업에 다시 붙는다");
  assert.ok(counted >= 3);

  // 금고 API 주소(작업 서버 환경값)
  assert.equal(vaultApiUrl("https://oneulstart.com/api/agent/vault/", false), "https://oneulstart.com/api/agent/vault");
  for (const bad of [undefined, "", "oneulstart.com", "http://oneulstart.com/api/agent/vault", "https://user:pw@oneulstart.com/x", "https://oneulstart.com/x?key=1"]) assert.equal(vaultApiUrl(bad, false), null, String(bad));
  assert.equal(vaultApiUrl("http://host.docker.internal:60280/api/agent/vault", true), "http://host.docker.internal:60280/api/agent/vault", "검증 전용 스위치에서만 http");
  // 저장소가 안 될 때 — 내용 없는 오류로 알린다(작업은 '저장하지 못했어요'로 이어진다: scripts/agent-connect-run.test.ts)
  const dead = new RemoteSealedStore({ url: "https://oneulstart.example/api/agent/vault", key: KEY, fetch: (async () => { throw new Error(`network MARK ${PLAIN}`); }) as typeof fetch });
  for (const call of [dead.put(saved), dead.get(A, ref.id), dead.list(A), dead.touch(A, ref.id), dead.remove(A, ref.id), dead.removeAll(A)]) await assert.rejects(call, (error: Error) => /금고 저장소: .+에 실패했어요/.test(error.message) && !error.message.includes("MARK"));
  const failing = { ...store, list: async () => { throw new Error("db MARK"); } } as unknown as MemorySealedStore;
  const failed = await vaultApi({ method: "GET", key: KEY, query: q(`owner=${A}`) }, { ...deps, store: failing });
  assert.equal(failed.status, 502); assert.ok(!JSON.stringify(failed.body).includes("MARK"), "저장소 오류 글을 내보내지 않는다");

  console.log("agent-vault-api ok — 잠금 · 암호문만 · 남의 것 · 크기 · 보관 기간 · 탈퇴 · 손님 화면 · 연결 시작");
}

main().catch((error) => { console.error(error); process.exit(1); });
