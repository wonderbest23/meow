import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AGENT_KEY_HEADER, ownerAlias } from "../lib/agent/remote/token";
import type { AgentIdentity } from "../lib/agent/remote/service";
import { accessView, changeVaultAccess, memoryAccessStore, readVaultAccess, renewOnVisit, serverAccess, setAccessDays, turnAccessOff, turnAccessOn, vaultAccessCheck, type AccessRow } from "../lib/agent/vault-access";
import { vaultApi } from "../lib/agent/vault-api";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { RemoteSealedStore, VAULT_ACCESS_CLOSED } from "../lib/agent/vault-sealed/remote-store";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";

/*
 * 서버 금고(웹 손님) 접근 허락 규칙(명세 03 R6~R12 · 3-3 1-c · 1-d)
 * 1) 기간: 1~30 정수, 그 밖은 30 · 기본 30. 갱신 간격 = min(24시간, 기간/2) — 1일이면 12시간
 * 2) 갱신: 오늘창업을 열 때만, 간격 안이면 쓰지 않는다. 기간 동안 안 열면 grant_required. 열면 다시 열림
 * 3) 끄기: 그 순간부터 delegation_off, 꺼진 동안 열어도 갱신 없음(마지막 조작이 이긴다). 다시 켜면 그 순간 갱신
 * 4) 기간 바꾸기: 바로 적용(줄이면 바로 줄어든다). 꺼져 있으면 값만
 * 5) 금고 API: 꺼짐 · 기한 지남이면 서버 금고 줄을 내주지 않고(403) 새 줄도 받지 않는다. 목록 · 지우기 · 휴대폰 금고 줄은 막지 않는다. 스위치가 꺼져 있으면 지금과 같다
 * 6) 작업 서버: 403 이면 손님이 할 일을 아는 오류(값 없음) — sink 가 불리지 않는다
 * 7) 손님 길: 스위치 꺼짐 · 운영자 아님 404, 로그인 없음 401. 상태 active · none · off · 끝나는 때
 * 8) AI 는 못 바꾼다: 대화 도구 · 프롬프트에 이 길이 없다(손님 길 하나뿐)
 */
const KEY = `runner-key-MARK-${"k".repeat(40)}`;
// 모두에게 열기를 닫은 때("0" — 비상 끄기)의 운영자만 문을 본다. 기본(켜짐)에서 손님도 같은 문 · 같은 한도인 것은 scripts/open-to-all.test.ts(2026-12-06 "그냥 오픈")
const ENV = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, AGENT_VAULT_ACCESS_ENABLED: "1", OPEN_ALL_TO_SIGNED_IN: "0" };
const T0 = Date.parse("2026-12-07T03:00:00Z");
const H = 3_600_000, D = 86_400_000;

async function main() {
  /* 1) 기간 · 갱신 간격 */
  for (const [raw, days] of [[1, 1], [7, 7], [30, 30], [0, 30], [31, 30], ["7.5", 30], ["12", 12], [null, 30]] as const) assert.equal(accessView(setAccessDays(null, raw, T0), T0).days, days, `기간 ${String(raw)} → ${days}`);
  const one = setAccessDays(null, 1, T0);
  assert.equal(renewOnVisit(one, T0 + 11 * H), null, "1일이면 12시간 안에는 다시 쓰지 않는다");
  assert.ok(renewOnVisit(one, T0 + 12 * H), "12시간이 지나면 갱신");
  const thirty = setAccessDays(null, 30, T0);
  assert.equal(renewOnVisit(thirty, T0 + 23 * H), null, "2일 이상이면 24시간에 한 번");
  assert.ok(renewOnVisit(thirty, T0 + 24 * H));
  console.log("1) 기간 1~30 · 갱신 간격");

  /* 2) 오늘창업을 안 열면 닫힌다 */
  assert.equal(serverAccess(null, T0), "grant_required", "허락이 없으면 닫힘(R10)");
  const first = renewOnVisit(null, T0)!;
  assert.equal(serverAccess(first, T0), "open", "처음 열면 기본 30일");
  assert.equal(serverAccess(first, T0 + 30 * D - 1), "open");
  assert.equal(serverAccess(first, T0 + 30 * D), "grant_required", "30일 동안 안 열면 작업 서버가 못 연다(R8)");
  assert.equal(serverAccess(renewOnVisit(first, T0 + 31 * D)!, T0 + 31 * D), "open", "열면 다시 시작");
  console.log("2) 안 열면 닫힘 · 열면 다시");

  /* 3) 끄기 · 켜기 — 마지막 조작이 이긴다 */
  const offRow = turnAccessOff(first, T0 + H);
  assert.equal(serverAccess(offRow, T0 + H), "delegation_off");
  assert.equal(renewOnVisit(offRow, T0 + 3 * D), null, "꺼진 동안 열어도 갱신하지 않는다");
  assert.equal(accessView(offRow, T0 + H).state, "off");
  const back = turnAccessOn(offRow, T0 + 2 * H);
  assert.equal(serverAccess(back, T0 + 2 * H), "open", "다시 켜면 그 순간 갱신");
  const skewed = turnAccessOff(back, T0);
  assert.ok(Date.parse(skewed.offAt!) > Date.parse(back.resumedAt!), "시계가 거꾸로 가도 끈 시각은 켠 시각 뒤로 적힌다");
  const skewOn = turnAccessOn(skewed, T0 - D);
  assert.ok(Date.parse(skewOn.resumedAt!) > Date.parse(skewed.offAt!), "켤 때도 마찬가지");
  console.log("3) 끄기 · 다시 켜기 · 마지막 조작");

  /* 4) 기간 바꾸기 — 바로 적용 */
  const shorter = setAccessDays(first, 1, T0 + H);
  assert.equal(serverAccess(shorter, T0 + H + D - 1), "open");
  assert.equal(serverAccess(shorter, T0 + H + D), "grant_required", "줄이면 바로 줄어든다(R11)");
  const offDays = setAccessDays(offRow, 7, T0 + 2 * H);
  assert.equal(offDays.days, 7);
  assert.equal(serverAccess(offDays, T0 + 2 * H), "delegation_off", "꺼져 있으면 값만 적는다");
  console.log("4) 기간 바꾸기 바로 적용");

  /* 5) 금고 API */
  const OWNER = await ownerAlias(KEY, "user-1");
  const accessStore = memoryAccessStore();
  const sealed = new MemorySealedStore();
  const vault = new SealedVault(sealed, await ephemeralKeyRing(), () => new Date(T0));
  const ref = await vault.putSession(OWNER, "nid.naver.com", "네이버 로그인", "cookie-MARK-777");
  let now = T0;
  const api = (method: string, query: Record<string, string>, body?: unknown, env: Record<string, string | undefined> = ENV) => vaultApi({ method, key: KEY, query: new URLSearchParams(query), body }, { env, store: sealed, now: () => new Date(now), access: vaultAccessCheck(accessStore, env) });
  assert.equal((await api("GET", { owner: OWNER, id: ref.id })).status, 403, "허락이 없으면 서버 금고 줄을 내주지 않는다");
  assert.deepEqual((await api("GET", { owner: OWNER, id: ref.id })).body, { error: "grant_required" });
  assert.equal((await api("GET", { owner: OWNER, id: ref.id }, undefined, { ...ENV, AGENT_VAULT_ACCESS_ENABLED: undefined })).status, 200, "스위치가 꺼져 있으면 지금과 같다");
  assert.equal((await api("GET", { owner: OWNER })).status, 200, "목록(겉모습)은 막지 않는다");
  await accessStore.write("user-1", OWNER, renewOnVisit(null, T0)!);
  const opened = await api("GET", { owner: OWNER, id: ref.id });
  assert.equal(opened.status, 200);
  await accessStore.write("user-1", OWNER, turnAccessOff((await accessStore.read("user-1"))!, T0 + 1));
  assert.deepEqual((await api("GET", { owner: OWNER, id: ref.id })).body, { error: "delegation_off" }, "끄면 그 순간부터 못 연다(R9)");
  const row = (opened.body as { item: Record<string, unknown> }).item;
  const put = await api("PUT", {}, { item: { ...row, id: "11111111-1111-4111-8111-111111111111", site: "www.coupang.com" } });
  assert.deepEqual([put.status, put.body], [403, { error: "delegation_off" }], "꺼진 동안 새 서버 금고 줄을 받지 않는다");
  assert.equal((await api("DELETE", { owner: OWNER, id: ref.id })).status, 200, "지우기는 막지 않는다");
  const phone = await api("PUT", {}, { item: { ...row, id: "22222222-2222-4222-8222-222222222222", site: "www.coupang.com", keyVersion: "p0123456789abcdef", wrappedKey: "", wrapNonce: "" } });
  assert.equal(phone.status, 200, "휴대폰 금고 줄(p…)은 휴대폰 허락이 따로 지킨다");
  now = T0;
  console.log("5) 금고 API — 꺼짐 · 기한 지남 403, 목록 · 지우기 · 휴대폰 줄은 그대로");

  /* 6) 작업 서버 — 403 이면 손님이 할 일을 아는 오류 */
  const ref2 = await vault.putSession(OWNER, "smartstore.naver.com", "네이버 로그인", "cookie-MARK-888");
  const remote = new RemoteSealedStore({ url: "https://site.example/api/agent/vault", key: KEY, fetch: (async (url: string | URL, init?: RequestInit) => {
    const parsed = new URL(String(url));
    const result = await vaultApi({ method: String(init?.method ?? "GET"), key: (init?.headers as Record<string, string>)[AGENT_KEY_HEADER] ?? null, query: parsed.searchParams, body: init?.body ? JSON.parse(String(init.body)) : undefined }, { env: ENV, store: sealed, now: () => new Date(now), access: vaultAccessCheck(accessStore, ENV) });
    return new Response(JSON.stringify(result.body), { status: result.status });
  }) as typeof fetch });
  const remoteVault = new SealedVault(remote, await ephemeralKeyRing(), () => new Date(now));
  let sinkCalled = false;
  await assert.rejects(remoteVault.use(OWNER, ref2.id, "session", async () => { sinkCalled = true; }), (error: Error) => error.message === VAULT_ACCESS_CLOSED && !error.message.includes("MARK"));
  assert.equal(sinkCalled, false);
  console.log("6) 작업 서버 — 403 이면 열지 않고 할 일을 알린다");

  /* 7) 손님 길 */
  const me: AgentIdentity = { userId: "user-9", email: "op@example.com", ownerHash: "h" };
  const store2 = memoryAccessStore();
  const deps = { env: ENV, isOperator: (email: string | null) => email === "op@example.com", store: store2, now: () => T0 };
  assert.equal((await readVaultAccess(me, { ...deps, env: { ...ENV, AGENT_VAULT_ACCESS_ENABLED: "0" } })).status, 404);
  assert.equal((await readVaultAccess({ ...me, email: "guest@example.com" }, deps)).status, 404, "운영자만");
  assert.equal((await readVaultAccess(null, deps)).status, 401);
  assert.deepEqual((await readVaultAccess(me, deps)).body, { state: "none", days: 30, notAfter: null });
  assert.equal(((await changeVaultAccess(me, { op: "renew" }, deps)).body as { state: string }).state, "active");
  assert.equal(store2.rows.get("user-9")!.owner, await ownerAlias(KEY, "user-9"), "금고 API 가 찾을 가명을 함께 적는다");
  assert.equal(((await changeVaultAccess(me, { op: "off" }, deps)).body as { state: string }).state, "off");
  assert.equal(((await changeVaultAccess(me, { op: "days", days: 7 }, deps)).body as { days: number }).days, 7);
  assert.equal(((await changeVaultAccess(me, { op: "on" }, deps)).body as { state: string }).state, "active");
  assert.equal((await changeVaultAccess(me, { op: "steal" }, deps)).status, 400);
  assert.ok(!JSON.stringify((await readVaultAccess(me, deps)).body).includes(await ownerAlias(KEY, "user-9")), "가명은 손님에게 가지 않는다");
  console.log("7) 손님 길 — 운영자 · 스위치 · 상태");

  /* 8) AI 는 못 바꾼다 · 연결 */
  for (const file of ["lib/talk/tools.ts", "lib/talk/prompt.ts"]) assert.doesNotMatch(readFileSync(file, "utf8"), /vault-access|vaultAccess/, `${file}: AI 도구가 금고 접근을 바꾸지 못한다(R6)`);
  assert.match(readFileSync("app/api/agent/vault/items/route.ts", "utf8"), /access: vaultAccessCheck\(vaultAccessStore\(\)\)/, "금고 API 가 허락을 묻는다");
  assert.match(readFileSync("app/plan/talk/page.tsx", "utf8"), /renewVaultAccessOnVisit\(/, "오늘창업(대화 화면)을 열면 갱신");
  assert.match(readFileSync("lib/schema-readiness.ts", "utf8"), /20261207130000_vault_server_access\.sql[^\n]*onlyWhen: \{ env: "AGENT_VAULT_ACCESS_ENABLED"/, "칸이 없어도 운영 상태는 ready");
  const rowCheck: AccessRow = { days: 30, offAt: null, resumedAt: null, serverRenewedAt: null, serverNotAfter: null };
  assert.equal(serverAccess(rowCheck, T0), "grant_required", "갱신한 적이 없으면 닫힘");
  console.log("8) AI 는 못 바꿈 · 연결");
}

main().then(() => console.log("vault-access: 통과"), (error) => { console.error(error); process.exit(1); });
