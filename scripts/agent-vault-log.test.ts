import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { disconnectConnection } from "../lib/agent/connections-service";
import { removeAgentIdentity, type AgentDeps, type AgentIdentity } from "../lib/agent/remote/service";
import { ownerAlias } from "../lib/agent/remote/token";
import { IDENTITY_SITE } from "../lib/agent/identity";
import { cleanVaultLog, displayDays, displayGroups, eventAction, logPage, mergeGets, requestAction, summarizeWeek, VAULT_LOG_ACTIONS, VAULT_LOG_NOTE, VAULT_LOG_PAGE, type VaultLogEntry } from "../lib/agent/vault-log";
import { forgetVaultLogFor, noteDisconnect, readVaultActivity, vaultLogApi } from "../lib/agent/vault-log-api";
import { loggedAccess, loggedSaveIdentity, remoteVaultLog, VAULT_LOG_FAILED, type VaultLogNote } from "../lib/agent/vault-log-access";
import { MemoryVaultLogStore } from "../lib/agent/vault-log-store";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../lib/agent/vault-sealed/store";
import { SealedVault } from "../lib/agent/vault-sealed/vault";

/*
 * 금고 사용 기록 규칙(명세 03 의 3-6 · R13~R17 · R24) — 기록 먼저 · 값 없음 · 정해진 표 · 5분 합치기 · 끊음 · 탈퇴
 * 1) 행동 분류 표: 참고 앱 분류와 같은 순서(메일 보냄 → 메시지 보냄 → 결제 → 읽음 → 지움 → 바꿈), 사건 → 행동 표 하나
 * 2) 값 없음: 아는 칸만 받고, 경로의 ? 뒤는 버린다. 저장된 줄 JSON 에 평문이 없다
 * 3) 기록 먼저: 기록이 실패하면 금고 값을 열지 않는다(sink 가 불리지 않는다) · 로그인 상태를 넣지 않는다 · 본인확인 정보를 맡지 않는다
 * 4) 로그인 상태 저장: 같은 사이트가 이미 있으면 '로그인 갱신', 없으면 '연결'
 * 5) 같은 주소의 같은 GET 은 5분 안이면 한 사건. 6분이면 둘
 * 6) 보이기: 7일 요약(읽음 · 보냄 · 지움 · 바꿈) · 날짜별 묶음(같은 날 · 서비스 · 행동 · 맥락은 한 줄 n회) · 50줄씩 · 정직한 안내
 * 7) 서버끼리 길: 스위치 꺼짐 · 열쇠 없음 503, 열쇠 틀림 401, 저장 실패 502(작업 서버는 200 이 아니면 쓰지 않는다)
 * 8) 손님 길: 스위치 꺼짐 · 운영자 아님 404, 로그인 없음 401, 본인 것만
 * 9) 끊음: 연결 끊기 · 본인확인 정보 지우기 뒤에 '끊음' 한 줄 — 기록이 실패해도 지우기는 된다
 * 10) 탈퇴: 그 계정의 기록을 지운다. 운영 표는 넣기 · 읽기만(고치기 · 지우기는 탈퇴 함수 하나)
 */
const KEY = `runner-key-MARK-${"k".repeat(40)}`;
// 모두에게 열기를 닫은 때("0" — 비상 끄기)의 운영자만 문을 본다. 기본(켜짐)에서 손님도 같은 문 · 같은 한도인 것은 scripts/open-to-all.test.ts(2026-12-06 "그냥 오픈")
const ENV = { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: KEY, AGENT_VAULT_LOG_ENABLED: "1", OPEN_ALL_TO_SIGNED_IN: "0" };
const PLAIN = "비밀번호-평문-MARK-5521";
const T0 = Date.parse("2026-12-07T03:00:00Z");
const MIN = 60_000, DAY = 86_400_000;

async function main() {
  const OWNER = await ownerAlias(KEY, "user-1");
  const OTHER = await ownerAlias(KEY, "user-2");

  /* 1) 분류 표 */
  const table: Array<[string, string, string, keyof typeof VAULT_LOG_ACTIONS]> = [
    ["POST", "gmail.googleapis.com", "/gmail/v1/users/me/messages/send", "send_mail"],
    ["POST", "graph.microsoft.com", "/v1.0/me/sendMail", "send_mail"],
    ["POST", "slack.com", "/api/chat.postMessage", "send_message"],
    ["POST", "graph.microsoft.com", "/v1.0/chats/19:abc/messages", "send_message"],
    ["POST", "graph.microsoft.com", "/v1.0/teams/t1/channels/c1/messages", "send_message"],
    ["GET", "graph.microsoft.com", "/v1.0/chats/19:abc/messages", "read"],
    ["POST", "api.link.com", "/spend_requests/sr_1/confirm", "payment"],
    ["POST", "api.link.com", "/spend_requests", "payment"],
    ["GET", "gmail.googleapis.com", "/gmail/v1/users/me/messages", "read"],
    ["DELETE", "www.googleapis.com", "/calendar/v3/calendars/primary/events/e1", "delete"],
    ["PATCH", "www.googleapis.com", "/calendar/v3/calendars/primary/events/e1", "change"],
    ["POST", "api.notion.com", "/v1/pages", "change"],
    ["GET", "api.link.com", "/spend_requests", "read"],
  ];
  for (const [method, host, path, want] of table) assert.equal(requestAction(method, host, path), want, `${method} ${host}${path} → ${want}`);
  assert.equal(requestAction("POST", "api.example.com", "/search", true), "read", "읽기 메모가 붙은 POST 는 읽음");
  assert.equal(eventAction({ event: "connection_created" }), "connect");
  assert.equal(eventAction({ event: "connection_removed" }), "disconnect");
  assert.equal(eventAction({ event: "grant_accepted" }), "grant");
  assert.equal(eventAction({ event: "grant_revoked" }), "revoke");
  assert.equal(eventAction({ event: "credential_refreshed" }), "refresh");
  assert.equal(eventAction({ event: "credential_sealed", renewal: true }), "refresh");
  assert.equal(eventAction({ event: "credential_sealed" }), "connect");
  assert.equal(eventAction({ event: "credential_opened" }), "use");
  assert.equal(eventAction({ event: "secret_released" }), "fill");
  assert.equal(eventAction({ event: "totp_issued" }), "code");
  assert.equal(eventAction({ event: "mail_request", mail: "submit" }), "send_mail");
  assert.equal(eventAction({ event: "mail_request", mail: "verify" }), "verify");
  assert.equal(eventAction({ event: "mail_request", mail: "read" }), "read");
  assert.deepEqual(Object.values(VAULT_LOG_ACTIONS), ["읽음", "메일 보냄", "메시지 보냄", "결제", "지움", "바꿈", "확인", "채움", "코드", "연결", "끊음", "로그인 갱신", "허락 갱신", "허락 철회", "사용"], "행동 이름은 명세 R14 의 표 + 로그인 상태를 연 '사용'");
  console.log("1) 행동 분류 표");

  /* 2) 값 없음 */
  const now = new Date(T0);
  const cleaned = cleanVaultLog({ owner: OWNER, event: "provider_request", method: "get", host: "Gmail.GoogleAPIs.com", path: `/gmail/v1/users/me/messages?q=${PLAIN}#x`, context: "mail:read", runId: "run_1", value: PLAIN, body: PLAIN, at: "1999-01-01T00:00:00Z", action: "payment" }, now);
  assert.ok(typeof cleaned !== "string");
  assert.equal(cleaned.path, "/gmail/v1/users/me/messages", "? 뒤는 버린다");
  assert.equal(cleaned.host, "gmail.googleapis.com");
  assert.equal(cleaned.at, now.toISOString(), "시각은 이 서버 시계");
  assert.equal(cleaned.action, "read", "행동 종류는 이 서버가 정한다(보낸 action 을 믿지 않는다)");
  assert.ok(!JSON.stringify(cleaned).includes("MARK"), "저장되는 줄에 값이 없다");
  assert.equal(cleanVaultLog({ owner: "짧음", event: "secret_released", host: "a.com", field: "password" }, now), "bad_entry");
  assert.equal(cleanVaultLog({ owner: OWNER, event: "steal", host: "a.com" }, now), "bad_event");
  assert.equal(cleanVaultLog({ owner: OWNER, event: "secret_released", host: "a.com" }, now), "bad_field", "채움에는 칸 이름이 있어야");
  assert.equal(cleanVaultLog({ owner: OWNER, event: "secret_released", host: "https://a.com/x", field: "password" }, now), "bad_host", "대상은 host 만");
  assert.equal(cleanVaultLog({ owner: OWNER, event: "provider_request", host: "a.com", path: "/x" }, now), "bad_method");
  const fill = cleanVaultLog({ owner: OWNER, event: "secret_released", host: "nid.naver.com", field: "password", context: "browser:fill", runId: "r1", path: "/should-drop" }, now);
  assert.ok(typeof fill !== "string" && fill.path === null && fill.method === null && fill.action === "fill");
  const code = cleanVaultLog({ owner: OWNER, event: "totp_issued", host: "a.com" }, now);
  assert.ok(typeof code !== "string" && code.field === "totp" && code.action === "code");
  console.log("2) 값 없음 · 아는 칸만");

  /* 3) 기록 먼저 — 실제 금고(메모리 저장소 + 시험 열쇠)로 */
  const sealedStore = new MemorySealedStore();
  const vault = new SealedVault(sealedStore, await ephemeralKeyRing(), () => new Date(T0));
  const login = await vault.putLogin(OWNER, "nid.naver.com", "네이버 로그인", { username: "id-MARK", password: PLAIN });
  const notes: VaultLogNote[] = [];
  let failLog = false;
  const sink = async (note: VaultLogNote) => { if (failLog) throw new Error(`log down ${PLAIN}`); notes.push(note); };
  const access = loggedAccess(vault.forCustomer(OWNER), sink, { owner: OWNER, runId: "run-77" });
  const typed: string[] = [];
  await access.use(login.id, "password", async (plain) => { typed.push(plain); });
  assert.deepEqual(typed, [PLAIN]);
  assert.deepEqual(notes, [{ owner: OWNER, runId: "run-77", event: "secret_released", host: "nid.naver.com", field: "password", context: "browser:fill" }], "쓰기 전에 채움 한 줄(값 없음)");
  failLog = true;
  let sinkCalled = false;
  await assert.rejects(access.use(login.id, "password", async () => { sinkCalled = true; }), (error: Error) => error.message === VAULT_LOG_FAILED && !error.message.includes("MARK"));
  assert.equal(sinkCalled, false, "기록이 실패하면 값을 열지 않는다");
  const before = (await vault.refs(OWNER)).length;
  await assert.rejects(access.saveSession("www.coupang.com", "쿠팡 로그인", "cookie-MARK"), { message: VAULT_LOG_FAILED });
  assert.equal((await vault.refs(OWNER)).length, before, "기록이 실패하면 로그인 상태를 넣지 않는다");
  let saved = 0;
  const saveIdentity = loggedSaveIdentity(async () => { saved += 1; }, sink);
  await assert.rejects(saveIdentity(OWNER, { name: "MARK" }), { message: VAULT_LOG_FAILED });
  assert.equal(saved, 0, "기록이 실패하면 본인확인 정보를 맡지 않는다");
  failLog = false;
  await saveIdentity(OWNER, { name: "x" });
  assert.equal(saved, 1);
  assert.deepEqual(notes.at(-1), { owner: OWNER, event: "credential_sealed", renewal: false, host: IDENTITY_SITE, context: "connect:identity" });
  await assert.rejects(access.use("00000000-0000-4000-8000-000000000000", "password", async () => { sinkCalled = true; }));
  assert.equal(sinkCalled, false, "없는 항목은 기록도 값도 없다");
  console.log("3) 기록 먼저 — 실패하면 열지 · 넣지 · 맡지 않는다");

  /* 4) 연결 · 로그인 갱신 */
  notes.length = 0;
  await access.saveSession("smartstore.naver.com", "네이버 로그인", "cookie-1");
  await access.saveSession("smartstore.naver.com", "네이버 로그인", "cookie-2");
  assert.deepEqual(notes.map((note) => [note.event, note.renewal, note.context]), [["credential_sealed", false, "connect:session"], ["credential_sealed", true, "refresh"]]);
  const sessionRef = (await vault.refs(OWNER)).find((ref) => ref.kind === "session" && ref.site === "smartstore.naver.com")!;
  await access.use(sessionRef.id, "session", async () => {});
  assert.deepEqual([notes.at(-1)!.event, notes.at(-1)!.context], ["credential_opened", "browser:session"], "로그인 상태를 열 때도 먼저 한 줄(사용)");
  console.log("4) 처음이면 연결, 있으면 로그인 갱신");

  /* 5) 5분 합치기 */
  const at = (ms: number, extra: Partial<VaultLogEntry> = {}): VaultLogEntry => ({ owner: OWNER, at: new Date(T0 + ms).toISOString(), event: "provider_request", action: "read", host: "gmail.googleapis.com", method: "GET", path: "/gmail/v1/users/me/messages", field: null, context: "mail:read", runId: null, ...extra });
  const merged = mergeGets([at(0), at(2 * MIN), at(5 * MIN), at(5 * MIN + 1)]);
  assert.deepEqual(merged.map((item) => item.requests.length), [1, 3], "첫 요청부터 5분 창 안의 같은 GET 은 한 사건(새것부터)");
  assert.equal(mergeGets([at(0, { method: "POST", action: "change" }), at(MIN, { method: "POST", action: "change" })]).length, 2, "GET 이 아니면 합치지 않는다");
  assert.equal(mergeGets([at(0), at(MIN, { path: "/other" })]).length, 2, "주소가 다르면 합치지 않는다");
  console.log("5) 같은 GET 5분 창 합치기");

  /* 6) 보이기 */
  const fillAt = (ms: number) => at(ms, { event: "secret_released", action: "fill", host: "nid.naver.com", method: null, path: null, field: "password", context: "browser:fill" });
  const items = mergeGets([
    at(-8 * DAY), at(-1 * DAY), at(-1 * DAY + 6 * MIN, { path: "/gmail/v1/users/me/threads/t9" }),
    fillAt(-3 * MIN),
    at(-2 * MIN, { method: "POST", action: "send_mail", path: "/gmail/v1/users/me/messages/send", context: "mail:send" }),
    at(-MIN, { event: "totp_issued", action: "code", host: "a.com", method: null, path: null, field: "totp", context: null }),
    at(0, { method: "DELETE", action: "delete", path: "/x", context: null }),
    at(0, { event: "connection_created", action: "connect", host: "nid.naver.com", method: null, path: null, context: "connect:session" }),
  ]);
  const week = summarizeWeek(items, new Date(T0));
  assert.deepEqual({ reads: week.reads, sends: week.sends, changes: week.changes }, { reads: 2, sends: 3, changes: 1 }, "읽음 2 · 보냄 3(메일 · 채움 · 코드) · 바꿈 1(지움) — 8일 전 · 통제 사건은 세지 않는다");
  assert.equal(week.providersText, "gmail.googleapis.com", "서비스 줄: 요청을 보낸 제공자만(채움 · 코드는 세기만 한다)");
  const groups = displayGroups(items, new Date(T0));
  const yesterday = groups.find((group) => group.dayOffset === 1);
  assert.ok(yesterday && yesterday.count === 2 && yesterday.actionLabel === "읽음" && yesterday.context === "메일함 읽기", "이어진 같은 날 · 제공자 · 행동 · 맥락의 요청은 한 묶음 n회");
  assert.equal(yesterday.requests[0]!.target, "gmail.googleapis.com/gmail/v1/users/me/messages", "묶음 안 요청은 오래된 것부터");
  assert.equal(yesterday.requests[1]!.targetShort, "…/threads/t9", "같은 host 다른 경로는 …/ + 마지막 두 마디");
  assert.equal(groups.filter((group) => group.kind === "filled").length, 1, "채움은 하나씩");
  assert.ok(groups.every((group) => group.kind === "request" || group.count === 1));
  assert.equal(groups[0]!.dayOffset, 0);
  const split = displayGroups(mergeGets([at(-3 * MIN), fillAt(-2 * MIN), at(-MIN, { path: "/gmail/v1/users/me/threads/t1" })]), new Date(T0));
  assert.equal(split.length, 3, "사이에 다른 사건이 끼면 이어진 것이 아니다");
  assert.deepEqual(displayDays(groups).map((day) => day.offset), [0, 1, 2]);
  assert.ok(!JSON.stringify(groups).includes("MARK"));
  const many = mergeGets(Array.from({ length: 120 }, (_, n) => fillAt(-n * MIN)));
  const first = logPage(many, null);
  assert.equal(first.page.length, VAULT_LOG_PAGE);
  assert.equal(first.hasMore, true);
  const third = logPage(many, logPage(many, first.next).next);
  assert.equal(third.page.length, 20);
  assert.equal(third.hasMore, false);
  assert.match(VAULT_LOG_NOTE, /운영자는 이 기록을 지울 수 있어요/, "1단계는 못 지우는 저장소를 약속하지 않는다(R17)");
  console.log("6) 7일 요약 · 이어진 요청 묶음 · 한 쪽 50 사건");

  /* 7) 서버끼리 길 */
  const logStore = new MemoryVaultLogStore();
  const put = (key: string | null, body: unknown, env: Record<string, string | undefined> = ENV, store: MemoryVaultLogStore | null = logStore) => vaultLogApi({ method: "PUT", key, body }, { env, store, now: () => new Date(T0) });
  const entry = { owner: OWNER, event: "secret_released", host: "nid.naver.com", field: "password", context: "browser:fill", runId: "run-77" };
  assert.equal((await put(KEY, { entry }, { ...ENV, AGENT_VAULT_LOG_ENABLED: undefined })).status, 503, "스위치 꺼짐");
  assert.equal((await put(KEY, { entry }, { AGENT_VAULT_LOG_ENABLED: "1" })).status, 503, "열쇠 없음");
  assert.equal((await put("wrong", { entry })).status, 401);
  assert.equal((await put(null, { entry })).status, 401);
  assert.equal(logStore.rows.length, 0, "막힌 요청은 저장소를 건드리지 않는다");
  assert.equal((await put(KEY, { entry: { ...entry, field: undefined } })).status, 400);
  assert.equal((await put(KEY, { entry })).status, 200);
  assert.equal(logStore.rows.length, 1);
  const broken = new MemoryVaultLogStore();
  broken.append = async () => { throw new Error(`db ${PLAIN}`); };
  const down = await vaultLogApi({ method: "PUT", key: KEY, body: { entry } }, { env: ENV, store: broken });
  assert.equal(down.status, 502);
  assert.ok(!JSON.stringify(down.body).includes("MARK"), "오류 글에 내용이 없다");
  // 작업 서버의 보내기 — 200 이 아니면 던진다(→ 금고를 쓰지 않는다)
  const remote = remoteVaultLog({ url: "https://site.example/api/agent/vault", key: KEY, fetch: (async (url: string | URL, init?: RequestInit) => {
    assert.equal(String(url), "https://site.example/api/agent/vault/log");
    const result = await vaultLogApi({ method: String(init?.method), key: (init?.headers as Record<string, string>)["x-agent-key"] ?? null, body: JSON.parse(String(init?.body)) }, { env: ENV, store: logStore, now: () => new Date(T0) });
    return new Response(JSON.stringify(result.body), { status: result.status });
  }) as typeof fetch });
  await remote({ owner: OWNER, event: "totp_issued", host: "a.com", context: "browser:fill" });
  assert.equal(logStore.rows.at(-1)!.action, "code");
  await assert.rejects(remoteVaultLog({ url: "https://site.example/api/agent/vault", key: "wrong", fetch: (async () => new Response("{}", { status: 401 })) as typeof fetch })({ owner: OWNER, event: "totp_issued", host: "a.com", context: "browser:fill" }));
  console.log("7) 서버끼리 길 — 잠금 · 스위치 · 저장 실패");

  /* 8) 손님 길 */
  const me: AgentIdentity = { userId: "user-1", email: "op@example.com", ownerHash: "h1" };
  const deps = { env: ENV, isOperator: (email: string | null) => email === "op@example.com", store: logStore, now: () => new Date(T0) };
  await logStore.append({ ...(cleanVaultLog({ owner: OTHER, event: "secret_released", host: "a.com", field: "password" }, new Date(T0)) as VaultLogEntry) });
  assert.equal((await readVaultActivity(me, null, { ...deps, env: { ...ENV, AGENT_VAULT_LOG_ENABLED: "0" } })).status, 404, "스위치 꺼짐 404");
  assert.equal((await readVaultActivity({ ...me, email: "guest@example.com" }, null, deps)).status, 404, "운영자만");
  assert.equal((await readVaultActivity(null, null, deps)).status, 401);
  const mine = await readVaultActivity(me, null, deps);
  assert.equal(mine.status, 200);
  assert.ok("days" in mine.body);
  if ("days" in mine.body) {
    assert.ok(mine.body.days.flatMap((day) => day.groups).every((group) => group.kind !== "filled" || group.provider !== "a.com"), "남의 기록은 섞이지 않는다");
    assert.ok(!JSON.stringify(mine.body).includes(OWNER), "가명은 손님에게 가지 않는다");
    assert.equal(mine.body.note, VAULT_LOG_NOTE);
  }
  console.log("8) 손님 길 — 운영자 · 스위치 · 본인 것만");

  /* 9) 끊음 */
  const cutStore = new MemoryVaultLogStore();
  const sealed = new MemorySealedStore();
  const cutVault = new SealedVault(sealed, await ephemeralKeyRing(), () => new Date(T0));
  await cutVault.putSession(OWNER, "nid.naver.com", "네이버 로그인", "cookie-MARK");
  await cutVault.putIdentity(OWNER, { name: "MARK", birth: "19900101", phone: "01000000000" });
  const agentDeps = { env: ENV, isOperator: () => true, vaultStore: () => sealed, vaultLog: () => cutStore, now: () => new Date(T0) } as unknown as AgentDeps;
  const cut = await disconnectConnection(me, "naver", { ...agentDeps, vault: sealed });
  assert.ok("removed" in cut.body && cut.body.removed === 1);
  assert.deepEqual(cutStore.rows.map((row) => [row.event, row.action, row.host, row.context]), [["connection_removed", "disconnect", "nid.naver.com", "disconnect"]], "끊으면 끊음 한 줄");
  const gone = await removeAgentIdentity(me, agentDeps);
  assert.ok("removed" in gone.body && gone.body.removed === true);
  assert.equal(cutStore.rows.at(-1)!.host, IDENTITY_SITE);
  const down2 = new MemoryVaultLogStore();
  down2.append = async () => { throw new Error("down"); };
  await cutVault.putSession(OWNER, "nid.naver.com", "네이버 로그인", "cookie-MARK");
  const cut2 = await disconnectConnection(me, "naver", { ...agentDeps, vaultLog: () => down2, vault: sealed });
  assert.ok("removed" in cut2.body && cut2.body.removed === 1, "기록이 실패해도 끊기는 된다");
  assert.equal(await noteDisconnect(cutStore, { ...ENV, AGENT_VAULT_LOG_ENABLED: undefined }, OWNER, "a.com", new Date(T0)), false, "스위치가 꺼져 있으면 적지 않는다");
  console.log("9) 끊음 한 줄 — 기록 실패로 끊기를 막지 않는다");

  /* 10) 탈퇴 · 운영 표 */
  assert.ok(logStore.rows.some((row) => row.owner === OWNER));
  assert.ok(await forgetVaultLogFor("user-1", logStore, ENV) >= 1);
  assert.ok(!logStore.rows.some((row) => row.owner === OWNER), "탈퇴하면 그 계정 기록이 없다");
  assert.ok(logStore.rows.some((row) => row.owner === OTHER), "남의 기록은 남는다");
  assert.equal(await forgetVaultLogFor("user-1", logStore, {}), 0, "열쇠가 없으면 기록도 없다");
  const sql = readFileSync("supabase/migrations/20261207120000_agent_vault_log.sql", "utf8");
  assert.match(sql, /revoke all on public\.agent_vault_log from public, anon, authenticated, service_role;/);
  assert.match(sql, /grant select, insert on public\.agent_vault_log to service_role;/, "서비스 역할도 넣기 · 읽기만");
  assert.doesNotMatch(sql, /grant (all|update|delete)[^;]*agent_vault_log to/i);
  assert.match(readFileSync("lib/account-delete.ts", "utf8"), /forgetVaultLogFor\(userId/, "탈퇴 목록에 있다");
  assert.match(readFileSync("lib/schema-readiness.ts", "utf8"), /20261207120000_agent_vault_log\.sql[^\n]*onlyWhen: \{ env: "AGENT_VAULT_LOG_ENABLED"/, "표가 없어도 운영 상태는 ready(스위치를 켤 때만 필요)");
  console.log("10) 탈퇴 · 운영 표 권한");
}

main().then(() => console.log("agent-vault-log: 통과"), (error) => { console.error(error); process.exit(1); });
