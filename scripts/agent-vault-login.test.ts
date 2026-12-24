import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AgentDeps, AgentIdentity } from "../lib/agent/remote/service";
import { checkAction } from "../lib/agent/run/guard";
import { cleanRequest, RequestBook } from "../lib/agent/run/requests";
import type { ScreenElement, SealedRefView } from "../lib/agent/run/types";
import { vaultApi } from "../lib/agent/vault-api";
import { VAULT_CARD_TEXT, vaultCardTitle, vaultForgotSaid } from "../lib/agent/vault-login/card";
import { ADDRESS_SITE, cleanVaultItem, PHONE_SITE, VAULT_LOGIN_ENV } from "../lib/agent/vault-login/items";
import { saveVaultItemOnRunner } from "../lib/agent/vault-login/runner-save";
import { fillAllowed, fillScope, scopeHost } from "../lib/agent/vault-login/scope";
import { readVaultLogin, removeVaultLogin, saveVaultLogin } from "../lib/agent/vault-login/service";
import { cleanTotpSeed, totpCode, totpFromKey } from "../lib/agent/vault-login/totp";
import { cleanTransitBox, newTransitKeys, openFromBrowser, sealForRunner, transitPrivateKey, usableTransitPublic } from "../lib/agent/vault-login/transit";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore, SupabaseSealedStore, type SealedRow } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";
import { cleanTalkCard } from "../lib/talk/storage";
import { memorySummaries, readConfig, RunnerCore } from "./agent-runner/remote/core";
import { memoryLedger } from "../lib/agent/run/cost-meter";

/*
 * 금고형 로그인 규칙(명세 03 L049 · L050 · L051 · L052 · L053 · L064 · L083 · L142 · L147 · L148 · L149 · L227 · L250). 실제 AI · 실제 사이트 · 실제 비밀번호 없이 돈다 — 값은 모두 가짜 표식이다.
 * 1) 2단계 키: base32 검사(공백 · 소문자 정리), RFC 6238 부록 B 시험값 그대로, 금고는 6자리 코드만 내준다 — 시드는 sink · 목록 · 저장 줄 · 오류 어디에도 없다(R3)
 * 2) 채우는 범위: 그 사이트 · 하위 주소 · 같은 서비스 묶음만. 닮은 주소 · 다른 사이트에서는 열기 전에 멈춘다(가드도 같은 묶음)
 * 3) 로그인 맡기기: 처음엔 아이디 · 비밀번호 둘 다, 그 뒤 빈 칸은 기존 값 유지. 앱 비밀번호(네이버 메일) · API 키는 봉인, 주소 · 전화는 읽어도 되는 한 줄
 * 4) 손님 기기 봉인: 비밀은 작업 서버 공개키로 잠근 상자로만 — 오늘창업 서버를 지나는 요청에 평문이 없다. 칸을 바꿔 붙이면 열리지 않는다
 * 5) 문: 운영자 + 스위치 + 공개키. 금고 API 는 스위치가 꺼져 있으면 새 종류를 받지 않는다. 새 표는 스위치가 켜졌을 때만
 * 6) 카드: 실측 글 · 값(12-10 · 12-1 · 12-13), 단추는 대화 카드 단추 한 벌, 대화 기록에는 값 없는 알약만
 */
const MARK_USER = "mark-user-5f1c@example.test";
const MARK_PASS = "MARK-PASS-z7!q";
const MARK_SEED = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
const MARK_APP = "MARKAPPPW1234567";
const MARK_API = "sk-MARK-API-0000";
const OWNER = "o".repeat(32);
const marks = [MARK_PASS, MARK_SEED, MARK_APP, MARK_API];
const clean = (label: string, value: unknown) => { const text = typeof value === "string" ? value : JSON.stringify(value) ?? ""; for (const mark of marks) assert.ok(!text.includes(mark), `${label}에 비밀(${mark.length}글자 표식)이 있다`); };
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

async function main() {
  // ── 1) 2단계 키 ──
  assert.equal(cleanTotpSeed(" jbsw y3dp-ehpk 3pxp jbsw y3dp ehpk 3pxp "), MARK_SEED, "공백 · 줄표 제거 · 대문자");
  assert.equal(cleanTotpSeed(`${MARK_SEED}==`), MARK_SEED, "끝의 = 는 뗀다");
  for (const bad of ["JBSWY3DP", "JBSWY3DPEHPK3PX1", "JBSWY3DPEHPK3PX!", "", 42, null]) assert.equal(cleanTotpSeed(bad), null, `base32 가 아니면 받지 않는다: ${String(bad)}`);
  // RFC 6238 부록 B (SHA-1, 8자리) — 키 "12345678901234567890"
  const rfcKey = new TextEncoder().encode("12345678901234567890") as Uint8Array<ArrayBuffer>;
  for (const [seconds, code] of [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"]] as const) {
    assert.equal(await totpFromKey(new Uint8Array(rfcKey), seconds * 1000, 8), code, `RFC 6238 T=${seconds}`);
    assert.equal(await totpFromKey(new Uint8Array(rfcKey), seconds * 1000), code.slice(-6), `6자리는 끝 6자리 T=${seconds}`);
  }
  assert.equal(await totpCode("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 59_000), "287082", "base32 시드로도 같은 코드");
  await assert.rejects(totpCode("not base32"), /2단계 인증 키 모양/);

  // ── 2) 채우는 범위 ──
  assert.equal(scopeHost("https://WWW.Example.com:443/login?x=1"), "example.com");
  assert.ok(fillAllowed("example.com", "example.com") && fillAllowed("example.com", "login.example.com"), "그 사이트 · 하위 주소");
  assert.ok(!fillAllowed("login.example.com", "example.com"), "하위 주소에 맡긴 로그인은 위로 가지 않는다(묶음이 없을 때)");
  assert.ok(fillAllowed("amazon.com", "www.amazon.co.jp") && fillAllowed("nid.naver.com", "naver.com"), "같은 서비스의 나라별 주소 · 같은 서비스");
  for (const evil of ["example.com.evil.test", "evilexample.com", "example.co", "amazon.com.evil.test", ""]) assert.ok(!fillAllowed("example.com", evil) && !fillAllowed("amazon.com", evil), `닮은 주소에는 넣지 않는다: ${evil}`);
  assert.ok(fillAllowed("127.0.0.1:60312", "127.0.0.1:60312") && fillAllowed("localhost:3000", "localhost:3000") && !fillAllowed("localhost:3000", "localhost:4000"), "내 컴퓨터 시험 사이트는 글자가 같을 때만");
  assert.deepEqual(fillScope("google.co.kr").slice(0, 2), ["google.co.kr", "google.com"]);

  // ── 3) 금고 ──
  const store = new MemorySealedStore();
  let now = new Date("2026-12-05T00:00:59Z");
  const vault = new SealedVault(store, await ephemeralKeyRing(), () => now);
  await assert.rejects(vault.saveLogin(OWNER, "the-internet.herokuapp.com", { username: MARK_USER }), /아이디와 비밀번호/, "처음엔 둘 다");
  const login = await vault.saveLogin(OWNER, "https://the-internet.herokuapp.com/login", { username: MARK_USER, password: MARK_PASS });
  assert.deepEqual({ site: login.site, kind: login.kind, label: login.label }, { site: "the-internet.herokuapp.com", kind: "login", label: "the-internet.herokuapp.com 로그인" });
  // 빈 칸은 기존 값 그대로 — 아이디만 바꿔도 비밀번호는 남는다
  const renamed = await vault.saveLogin(OWNER, "the-internet.herokuapp.com", { username: "second-user@example.test" });
  const got: string[] = [];
  await vault.use(OWNER, renamed.id, "password", async (plain) => { got.push(plain); }, { host: "the-internet.herokuapp.com" });
  await vault.use(OWNER, renamed.id, "username", async (plain) => { got.push(plain); }, { host: "the-internet.herokuapp.com" });
  assert.deepEqual(got, [MARK_PASS, "second-user@example.test"]);
  assert.equal((await vault.refs(OWNER)).filter((ref) => ref.kind === "login").length, 1, "같은 사이트 로그인은 한 줄");
  // 범위 밖이면 열기 전에 멈춘다(sink 를 부르지 않는다)
  let poured = 0;
  await assert.rejects(vault.use(OWNER, renamed.id, "password", async () => { poured++; }, { host: "the-internet.herokuapp.com.evil.test" }), /이 사이트에는 저장한 로그인을 넣지 않아요/);
  assert.equal(poured, 0);
  // 2단계 키 — 6자리만
  await assert.rejects(vault.putTotp(OWNER, "the-internet.herokuapp.com", "12345678"), /2단계 인증 키 모양/);
  const totp = await vault.putTotp(OWNER, "the-internet.herokuapp.com", MARK_SEED.toLowerCase());
  const codes: string[] = [];
  await vault.use(OWNER, totp.id, "totp", async (plain) => { codes.push(plain); }, { host: "the-internet.herokuapp.com" });
  assert.match(codes[0], /^\d{6}$/, "sink 가 받는 것은 6자리 코드"); assert.equal(codes[0], await totpCode(MARK_SEED, now.getTime()));
  now = new Date(now.getTime() + 30_000);
  await vault.use(OWNER, totp.id, "totp", async (plain) => { codes.push(plain); });
  assert.notEqual(codes[1], codes[0], "30초가 지나면 다른 코드");
  for (const part of ["password", "username", "session", "name"] as const) await assert.rejects(vault.use(OWNER, totp.id, part, async () => { poured++; }), /종류가 맞지 않아요/, `2단계 키에서 ${part} 는 나오지 않는다`);
  await assert.rejects(vault.use(OWNER, renamed.id, "totp", async () => { poured++; }), /종류가 맞지 않아요/);
  assert.equal(poured, 0);
  // 앱 비밀번호 · API 키 · 주소 · 전화
  const app = await vault.putAppPassword(OWNER, "naver_mail", "fakeuser01", MARK_APP);
  assert.deepEqual([app.site, app.kind], ["mail.naver.com", "app_password"]);
  const api = await vault.putApiKey(OWNER, "granola", MARK_API);
  const apiGot: string[] = [];
  await vault.use(OWNER, api.id, "password", async (plain) => { apiGot.push(plain); });
  assert.deepEqual(apiGot, [MARK_API]);
  await vault.putAddress(OWNER, { name: "가게", label: "가게", recipient: "테스트 손님", line1: "서울시 가짜구 시험로 1", line2: "2층", city: "", state: "", postal_code: "00000", country: "KR" });
  await vault.putAddress(OWNER, { name: "집", label: "집", recipient: "테스트 손님", line1: "서울시 가짜구 연습로 2", line2: "", city: "", state: "", postal_code: "00001", country: "KR" });
  await vault.putPhone(OWNER, { name: "가게 전화", label: "가게 전화", number: "0200000000" });
  const refs = await vault.refs(OWNER);
  assert.equal(refs.filter((ref) => ref.kind === "address").length, 2, "주소는 이름마다 따로");
  assert.match(refs.find((ref) => ref.label === "가게")!.text ?? "", /가짜구 시험로 1/, "주소는 읽어도 되는 한 줄");
  assert.match(refs.find((ref) => ref.kind === "phone")!.text ?? "", /0200000000/);
  for (const ref of refs.filter((item) => item.kind !== "address" && item.kind !== "phone")) assert.equal(ref.text, undefined, `${ref.kind} 는 목록에 값이 없다`);
  clean("목록", refs); clean("저장 줄", store.dump()); clean("직렬화", JSON.stringify(vault));
  assert.ok(!JSON.stringify(store.dump()).includes(MARK_USER), "아이디도 암호문 안에만(우리는 아이디까지 잠근다)");
  // 연결 끊기 — 그 사이트의 로그인 · 2단계 키를 실제로 지운다
  assert.equal(await vault.removeSite(OWNER, "the-internet.herokuapp.com"), 2);
  assert.ok(!(await vault.refs(OWNER)).some((ref) => ref.site === "the-internet.herokuapp.com"));

  // ── 4) 손님 기기 봉인 ──
  const keys = await newTransitKeys();
  assert.equal(usableTransitPublic(keys.publicKey), keys.publicKey); assert.equal(usableTransitPublic("abc"), null); assert.equal(usableTransitPublic(keys.privateKey), null, "개인키를 공개키 자리에 넣으면 받지 않는다");
  const privateKey = await transitPrivateKey(keys.privateKey);
  const box = await sealForRunner(keys.publicKey, "password", MARK_PASS);
  clean("상자", box);
  assert.equal(await openFromBrowser(privateKey, "password", box), MARK_PASS);
  await assert.rejects(openFromBrowser(privateKey, "totp", box), /봉인된 값을 열지 못했어요/, "칸을 바꿔 붙이면 열리지 않는다");
  await assert.rejects(openFromBrowser(await transitPrivateKey((await newTransitKeys()).privateKey), "password", box), /봉인된 값을 열지 못했어요/, "다른 열쇠로는 열리지 않는다");
  assert.equal(cleanTransitBox({ ...box, extra: MARK_PASS })?.ct, box.ct); assert.ok(!JSON.stringify(cleanTransitBox({ ...box, extra: MARK_PASS })).includes(MARK_PASS), "모르는 칸은 버린다");
  assert.equal(cleanTransitBox({ ...box, v: 2 }), null);
  // 평문 비밀번호를 그대로 보내면 받지 않는다(상자가 아니다)
  assert.deepEqual(cleanVaultItem({ kind: "login", site: "example.com", username: "u", password: MARK_PASS }), { ok: false, field: "password" });
  assert.deepEqual(cleanVaultItem({ kind: "app_password", provider: "naver_mail", username: "Bad User", password: box }), { ok: false, field: "username" });
  assert.deepEqual(cleanVaultItem({ kind: "app_password", provider: "gmail", username: "fakeuser01", password: box }), { ok: false, field: "provider" }, "앱 비밀번호는 네이버 메일만");
  assert.deepEqual(cleanVaultItem({ kind: "card", number: "4111111111111111" }), { ok: false, field: "kind" }, "카드는 종류에 없다");
  assert.deepEqual(cleanVaultItem({ kind: "address", name: "집", recipient: "테스트", line1: "가짜로 1", postal_code: "x" }), { ok: false, field: "postal_code" });
  assert.deepEqual(cleanVaultItem({ kind: "phone", name: "가게", number: "12" }), { ok: false, field: "number" });

  // ── 3) · 4) · 5) 처음부터 끝까지: 카드(브라우저 봉인) → 오늘창업 서버 → 작업 서버(POST /vault/item) → 금고 ──
  {
    const KEY = `runner-key-${"k".repeat(40)}`;
    const config = readConfig({ AGENT_RUNNER_KEY: KEY, ANTHROPIC_API_KEY: "synthetic-not-a-real-key", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
    assert.ok(config.ok);
    const dbStore = new MemorySealedStore(), serverVault = new SealedVault(dbStore, await ephemeralKeyRing());
    const logs: string[] = [];
    const makeCore = (on: boolean) => new RunnerCore({
      config: config.config, log: (line) => logs.push(line), summaries: memorySummaries(), stepDelayMs: 0, ledgerFor: () => memoryLedger(),
      createDriver: async () => { throw new Error("이 시험은 브라우저를 열지 않는다"); }, createBrain: () => { throw new Error("이 시험은 두뇌를 부르지 않는다"); },
      ...(on ? { saveVaultItem: (owner: string, item: unknown) => saveVaultItemOnRunner(serverVault, privateKey, owner, item) } : {}),
    });
    let core = makeCore(true);
    const sent: string[] = [];
    const runner: typeof fetch = async (input, init) => {
      const url = new URL(String(input)), method = init?.method ?? "GET", body = typeof init?.body === "string" ? init.body : "";
      sent.push(body);
      const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([name, value]) => [name.toLowerCase(), value]));
      const reply = await core.handle({ method, path: url.pathname, headers, body: async () => (body ? JSON.parse(body) : null) });
      return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } });
    };
    const OPERATOR: AgentIdentity = { userId: "user-operator", email: "op@example.com", ownerHash: "hash-op" };
    const env = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, [VAULT_LOGIN_ENV]: "1", AGENT_VAULT_TRANSIT_PUBLIC_KEY: keys.publicKey };
    const deps: AgentDeps = { env, fetch: runner, isOperator: (email) => email === "op@example.com", loadPlan: async () => null, countDailyStart: async () => true, vaultStore: () => dbStore };
    const item = { kind: "login", site: "the-internet.herokuapp.com", username: MARK_USER, password: await sealForRunner(keys.publicKey, "password", MARK_PASS), totp: await sealForRunner(keys.publicKey, "totp", MARK_SEED) };
    // 문: 로그인 안 함 · 운영자 아님 · 스위치 꺼짐 · 공개키 없음 → 작업 서버를 부르지 않는다
    assert.equal((await saveVaultLogin(null, { item }, deps)).status, 401);
    // 모두에게 열기를 닫으면("0") 운영자만 — 기본(켜짐)에서는 손님도 같은 문(scripts/open-to-all.test.ts)
    assert.equal((await saveVaultLogin({ ...OPERATOR, email: "guest@example.com" }, { item }, { ...deps, env: { ...env, OPEN_ALL_TO_SIGNED_IN: "0" } })).status, 403);
    assert.equal((await saveVaultLogin(OPERATOR, { item }, { ...deps, env: { ...env, [VAULT_LOGIN_ENV]: "" } })).status, 403);
    assert.equal((await saveVaultLogin(OPERATOR, { item }, { ...deps, env: { ...env, AGENT_VAULT_TRANSIT_PUBLIC_KEY: "" } })).status, 403);
    assert.equal(sent.length, 0, "문에서 막히면 작업 서버를 부르지 않는다");
    const status = await readVaultLogin(OPERATOR, deps);
    assert.equal(status.status, 200); assert.deepEqual({ ...(status.body as Record<string, unknown>), items: [] }, { available: true, publicKey: keys.publicKey, items: [] });
    const saved = await saveVaultLogin(OPERATOR, { item }, deps);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.deepEqual((saved.body as { saved: SealedRefView[] }).saved.map((ref) => ref.kind), ["login", "totp"]);
    for (const body of sent) clean("오늘창업 → 작업 서버 요청", body);
    clean("작업 서버 로그", logs); clean("손님에게 가는 답", saved); clean("금고 저장 줄", dbStore.dump());
    const listed = await readVaultLogin(OPERATOR, deps);
    assert.deepEqual((listed.body as { items: { kind: string }[] }).items.map((row) => row.kind).sort(), ["login", "totp"]);
    // 2단계 키 모양이 틀리면 아무것도 저장하지 않는다
    const before = dbStore.dump().length;
    const badSeed = await saveVaultLogin(OPERATOR, { item: { kind: "login", site: "example.com", username: "u@example.test", password: await sealForRunner(keys.publicKey, "password", MARK_PASS), totp: await sealForRunner(keys.publicKey, "totp", "1234") } }, deps);
    assert.equal(badSeed.status, 400); assert.equal((badSeed.body as unknown as { error: { field: string } }).error.field, "totp"); assert.equal(dbStore.dump().length, before);
    // 앱 비밀번호 · API 키 · 주소 · 전화도 같은 길
    for (const more of [
      { kind: "app_password", provider: "naver_mail", username: "fakeuser01", password: await sealForRunner(keys.publicKey, "app_password", MARK_APP) },
      { kind: "api_key", provider: "granola", apiKey: await sealForRunner(keys.publicKey, "api_key", MARK_API) },
      { kind: "address", name: "가게", recipient: "테스트 손님", line1: "가짜로 1", postal_code: "00000" },
      { kind: "phone", name: "가게 전화", number: "0200000000" },
    ]) assert.equal((await saveVaultLogin(OPERATOR, { item: more }, deps)).status, 200, more.kind);
    for (const body of sent) clean("오늘창업 → 작업 서버 요청", body);
    // 끊기 — 그 사이트 줄만 실제로 지운다
    assert.deepEqual((await removeVaultLogin(OPERATOR, { site: "the-internet.herokuapp.com" }, deps)).body, { removed: 2 });
    assert.ok(dbStore.dump().every((row) => row.site !== "the-internet.herokuapp.com"));
    // 작업 서버의 스위치가 꺼져 있으면 받지 않는다
    core = makeCore(false);
    assert.equal((await saveVaultLogin(OPERATOR, { item }, deps)).status, 403);
  }

  // ── 5) 금고 API(서버끼리) — 스위치가 꺼져 있으면 새 종류를 받지 않는다 ──
  {
    const key = "k".repeat(40), apiStore = new MemorySealedStore();
    const row = (over: Partial<SealedRow> & { owner?: string }) => ({ id: crypto.randomUUID(), owner: OWNER, site: "example.com", kind: "login", label: "x", keyVersion: "v1", wrappedKey: "AAAA", wrapNonce: "AAAA", ciphertext: "AAAA", nonce: "AAAA", ...over });
    const put = (item: unknown, on: boolean) => vaultApi({ method: "PUT", key, query: new URLSearchParams(), body: { item } }, { env: { AGENT_RUNNER_KEY: key, ...(on ? { [VAULT_LOGIN_ENV]: "1" } : {}) }, store: apiStore });
    for (const kind of ["login", "totp", "app_password", "api_key"]) {
      assert.equal((await put(row({ kind: kind as SealedRow["kind"] }), false)).body.error, "kind_not_allowed", `${kind}: 스위치 꺼짐`);
      assert.equal((await put(row({ kind: kind as SealedRow["kind"] }), true)).status, 200, `${kind}: 스위치 켜짐`);
    }
    assert.equal((await put(row({ kind: "address", site: "example.com" }), true)).body.error, "kind_not_allowed", "주소는 정해진 자리에만");
    assert.equal((await put(row({ kind: "address", site: ADDRESS_SITE }), true)).status, 200);
    assert.equal((await put(row({ kind: "phone", site: PHONE_SITE }), true)).status, 200);
    assert.equal((await put(row({ kind: "login", site: ADDRESS_SITE }), true)).body.error, "kind_not_allowed", "주소 자리에 로그인을 넣지 못한다");
    assert.equal((await put(row({ kind: "login", site: "identity.self" }), true)).body.error, "kind_not_allowed");
  }

  // ── 5) 운영 저장소 — 새 표는 스위치가 켜졌을 때만 ──
  {
    const calls: string[] = [];
    const chain = (table: string) => {
      const api: Record<string, unknown> = {};
      const done = { data: [], error: null };
      for (const name of ["select", "eq", "order", "delete", "update"]) api[name] = () => { calls.push(`${table}.${name}`); return api; };
      api.upsert = (_row: unknown, opts: { onConflict: string }) => { calls.push(`${table}.upsert:${opts.onConflict}`); return Promise.resolve({ error: null }); };
      api.maybeSingle = () => Promise.resolve({ data: null, error: null });
      api.then = (resolve: (value: unknown) => void) => resolve(done);
      return api;
    };
    const client = { from: (table: string) => chain(table) } as unknown as SupabaseClient;
    const totpRow = { ...store.dump()[0], kind: "totp" as const };
    await assert.rejects(new SupabaseSealedStore(client, { items: false }).put(totpRow), /넣기에 실패/, "스위치가 꺼져 있으면 새 종류를 넣지 않는다");
    await new SupabaseSealedStore(client, { items: true }).put(totpRow);
    assert.ok(calls.includes("agent_vault_items.upsert:owner_id,site,kind,label"));
    calls.length = 0;
    await new SupabaseSealedStore(client, { items: false }).removeAll(OWNER);
    assert.ok(!calls.some((call) => call.startsWith("agent_vault_items")), "꺼져 있으면 새 표를 건드리지 않는다(표가 없어도 탈퇴가 된다)");
    calls.length = 0;
    await new SupabaseSealedStore(client, { items: true }).removeAll(OWNER);
    assert.ok(calls.some((call) => call.startsWith("agent_vault_items.delete")), "켜져 있으면 탈퇴 때 새 표도 지운다");
    const sql = read("supabase/migrations/20261207153000_agent_vault_items.sql");
    assert.match(sql, /create table if not exists public\.agent_vault_items/); assert.match(sql, /enable row level security/);
    assert.match(sql, /revoke all on public\.agent_vault_items from public, anon, authenticated/); assert.match(sql, /grant all on public\.agent_vault_items to service_role/);
    assert.match(sql, /check \(kind in \('totp','app_password','api_key','address','phone'\)\)/); assert.ok(!/card/i.test(sql.split("\n").filter((line) => !line.startsWith("--")).join("\n")), "카드 자리 없음");
    assert.ok(!/alter table public\.agent_sealed_items/.test(sql), "기존 표는 바꾸지 않는다");
    assert.match(read("lib/schema-readiness.ts"), /20261207153000_agent_vault_items\.sql.*onlyWhen: \{ env: "AGENT_VAULT_LOGIN_ENABLED"/);
    assert.match(read("lib/consent/ai-routes.ts"), /path: "\/api\/agent\/vault-login"/);
  }

  // ── 2) 가드 — 2단계 코드는 맡긴 사이트 묶음의 가려지지 않는 칸에만, 로그인은 같은 서비스 묶음까지 ──
  {
    const input = (inputType: string): ScreenElement => ({ label: "칸", kind: "input", inputType, rect: { x: 0, y: 0, w: 100, h: 30 } });
    const sealedRefs: SealedRefView[] = [{ id: "t1", site: "amazon.com", kind: "totp", label: "x" }, { id: "l1", site: "amazon.com", kind: "login", label: "x" }];
    const allow = ["amazon.com", "amazon.co.jp", "evil.test"];
    const verdict = (url: string, el: ScreenElement, ref: string, part: "totp" | "password") => checkAction({ kind: "use_secret", ref, part }, { observation: { url, title: "", elements: [el], focused: 0 }, allow, allowedTexts: [], sealed: sealedRefs } as never).verdict;
    assert.equal(verdict("https://www.amazon.co.jp/ap/mfa", input("text"), "t1", "totp"), "allow", "같은 서비스 묶음의 코드 칸");
    assert.equal(verdict("https://evil.test/mfa", input("text"), "t1", "totp"), "block", "다른 사이트");
    assert.equal(verdict("https://amazon.com/mfa", input("password"), "t1", "totp"), "block", "가려지는 칸에는 코드를 넣지 않는다");
    assert.equal(verdict("https://amazon.com/login", input("password"), "t1", "password"), "block", "2단계 키에서 비밀번호는 나오지 않는다");
    assert.equal(verdict("https://www.amazon.co.jp/login", input("password"), "l1", "password"), "allow", "같은 서비스의 나라별 주소에 로그인");
  }

  // ── 6) 카드 · 요청 · 대화 기록 ──
  {
    const book = new RequestBook(() => 1);
    const first = book.open({ kind: "login", reason: "login", message: "로그인해 주세요", vault: "example.com", screen: false });
    assert.equal(first.vault, "example.com");
    assert.equal(cleanRequest({ ...first })?.vault, "example.com");
    assert.equal(cleanRequest({ ...first, vault: "javascript:alert(1)" })?.vault, undefined, "모양이 틀린 사이트는 버린다");
    assert.equal(cleanRequest({ ...first, kind: "approve", vault: "example.com" })?.vault, undefined, "로그인 요청에만");
    const second = book.open({ kind: "login", reason: "login", message: "다시", vault: "example.com", screen: false });
    assert.equal(first.status, "superseded", "새 카드가 오면 옛 카드는 대체됨"); assert.equal(second.status, "pending");

    assert.equal(vaultCardTitle("www.The-Internet.herokuapp.com"), "the-internet.herokuapp.com 로그인");
    assert.equal(vaultForgotSaid("password"), VAULT_CARD_TEXT.forgotPassword);
    assert.deepEqual(cleanTalkCard({ kind: "vault_login", id: "v1", title: "x 로그인", line: "", site: "example.com", state: "saved", password: MARK_PASS }), { kind: "vault_login", id: "v1", title: "x 로그인", line: "", site: "example.com", state: "saved" }, "대화 기록에는 값 없는 알약만");
    assert.equal(cleanTalkCard({ kind: "vault_login", id: "v1", title: "x", line: "", site: "example.com", state: "pending" }), null, "남는 것은 저장함 · 대체됨 두 모양뿐");

    const tsx = read("components/agent-vault-login-card.tsx"), css = read("components/agent-vault-login-card.module.css");
    assert.match(tsx, /<TalkPill type="submit" size="half" tone=\{filled \? "go" : "off"\}/, "[로그인]은 대화 카드 단추 한 벌 — 칸이 비면 off");
    assert.ok(!/useState<string>\(|value=\{/.test(tsx), "입력칸 값을 상태에 두지 않는다(비제어)");
    assert.ok(!/localStorage|sessionStorage|console\./.test(tsx), "이 기기 저장소 · 콘솔에 남기지 않는다");
    assert.match(tsx, /sealForRunner\(body\.publicKey, "password", password\)/, "비밀번호는 이 기기에서 잠근다");
    const rule = (selector: string) => { const at = css.indexOf(`${selector} {`); assert.ok(at >= 0, `${selector} 규칙`); return css.slice(at, css.indexOf("}", at)); };
    // 12-10 펼친 카드
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 판 모서리 · 바탕 · 폭은 lib/look/ours.json toss(표가 없을 때 실측 값)
    assert.match(rule(".card"), /border-radius: var\(--tl-card-radius, 22px\)/); assert.match(rule(".card"), /background: var\(--tl-card, #ffffff\)/); assert.match(rule(".card"), /max-width: var\(--tl-card-max, calc\(100% - 30px\)\)/); assert.match(rule(".card"), /padding: 14px/); assert.match(rule(".card"), /border: var\(--tl-card-border, 0\)/);
    assert.match(rule(".globe"), /#969696/); assert.match(rule(".title"), /font-size: 17px/); assert.match(rule(".title"), /text-overflow: ellipsis/);
    assert.match(rule(".card .fold"), /width: 48px; height: 48px/);
    assert.match(rule(".input"), /height: 44px/); assert.match(rule(".input"), /border-radius: var\(--ui-r\)/); assert.match(rule(".input"), /background: #f4f4f4/); assert.match(rule(".input"), /font-size: 17px/);
    assert.match(css, /\.card \.input::placeholder[^{]*\{ color: #929292/); assert.match(rule(".fields"), /gap: 8px/);
    assert.match(rule(".card .forgot"), /color: #4c4c4c/); assert.match(rule(".card .forgot"), /font-size: 14px/); assert.match(rule(".menu"), /border-radius: var\(--ui-r\)/);
    assert.match(rule(".notice"), /border: 1px solid #f0f0f0/); assert.match(rule(".notice"), /min-height: 50px/); assert.match(rule(".notice"), /color: #999999/); assert.match(rule(".notice"), /font-size: 13px/);
    assert.match(rule(".folded"), /width: 328px/); assert.match(rule(".folded"), /height: 52px/); assert.ok(rule(".folded").includes(`border-radius: ${JSON.parse(read("lib/look/editorial.json")).button.radius};`), "접힌 카드 모서리 = 2026-12-25 새 모양");
    // 12-1 답한 뒤
    assert.match(rule(".saved"), /background: #f6f6f6/); assert.match(rule(".saved"), /height: 50px/); assert.match(rule(".saved"), /border-radius: var\(--ui-r\)/); assert.match(rule(".saved"), /color: #626262/); assert.match(rule(".saved"), /width: fit-content/); assert.match(rule(".saved"), /margin: 2px 0 12px/);
    assert.match(rule(".check"), /#acacac/);
    // 12-13 대체된 옛 카드
    assert.match(rule(".superseded"), /background: #f6f6f6/); assert.match(rule(".superseded"), /height: 47px/); assert.match(rule(".superseded"), /width: 349px/); assert.match(rule(".superseded"), /color: #7b7b7b/); assert.match(rule(".superseded"), /pointer-events: none/); assert.ok(!/box-shadow/.test(rule(".superseded")), "그림자 없음");
    assert.match(rule(".dimGlobe"), /#c6c6c6/); assert.match(rule(".dimText"), /text-overflow: ellipsis/);
    assert.match(read("components/talk-pill.module.css"), /\.pill\[data-tone=off\] \{ background: #c0c0c0; color: #ffffff;/, "꺼진 [로그인] = #C0C0C0 바탕 흰 글");
  }

  console.log("agent-vault-login: 2단계 키 · 채우는 범위 · 금고 · 손님 기기 봉인 · 문 · 금고 API · 운영 저장소 · 가드 · 카드 규칙 모두 통과");
}

main().catch((error) => { console.error(error); process.exit(1); });
