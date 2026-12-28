import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ephemeralKeyRing } from "../lib/agent/vault-sealed/crypto";
import { MemoryConnectStore, openKeyFields, type ConnectionRecord } from "../lib/connect/store";
import { INTEGRATIONS, checkFields, entryReady, findIntegration, providersFor } from "../lib/integrations/catalog";
import { integrationsConnectEnabled, integrationsSendEnabled } from "../lib/integrations/config";
import { modusignPort } from "../lib/integrations/esign/modusign";
import { fakeVendors } from "../lib/integrations/fake-vendors";
import { connectIntegration, disconnectIntegration, listIntegrations, openIntegrationKeys, type IntegrationDeps } from "../lib/integrations/service";
import { solapiAuthorization, solapiPort } from "../lib/integrations/sms/solapi";
import { ALIGO_RELAY_PATH, aligoPort, aligoRelayConfig } from "../lib/integrations/sms/aligo";
import { FEATURE_SWITCHES } from "../ops/feature-switches";

/*
 * 바깥 연동 열쇠 연결(설계 docs/연동-펀딩-설계-2026-12-08.md 6-2) — 실제 업체 0 · 실제 AI 0 · 운영 DB 0. 가짜 업체 fetch(lib/integrations/fake-vendors.ts)로 끝까지.
 *   1) 표: ready 줄마다 확인 조회(돈 안 드는 GET · 공식 문서 주소) · 넣을 칸 · 먼저 모을 것 · 가입 주소 · 출처가 있다. soon 줄은 까닭 한 줄
 *   2) 칸 검사: 모양이 틀리면 업체에 보내지 않는다(가짜 업체 호출 0) · 표에 없는 칸은 버린다
 *   3) 연결: 칸 검사 → 기록(pending) → 업체 확인 → 봉인 저장 → 기록(ok). 열쇠가 틀리면 저장하지 않는다. 기록을 못 적으면 업체에 보내지 않는다
 *   4) 열쇠는 어디에도 평문으로 없다 — 응답(목록 · 연결 · 끊기 · 오류) · 기록 · 저장된 연결 줄(봉투 밖) · 열쇠 끝 네 자리 힌트도 없다
 *   5) 봉투를 다른 연결 · 다른 계정으로 옮기면 열리지 않는다
 *   6) 문: 연결 스위치 꺼짐 → 404 · 로그인 없음 → 401 · 연결 열쇠 없음 → 404. 보내기 스위치는 연결 스위치 없이 켜지지 않는다
 *   7) 끊기: 남의 연결은 404 · 끊은 뒤 열쇠가 열리지 않는다
 *   8) 스위치 표: 연결 on(운영 설정 1) · 보내기는 꺼진 채 까닭(처리방침 · 실제 시험)
 *   9) 솔라피 서명 모양: HMAC-SHA256(secret, date+salt) 16진 — 공식 문서 예시 모양
 *  10) 화면: 연결 화면 묶음 두 개 · 시트(할 수 있는 일 · 준비 · 가입 · 칸 · [연결]) · 연결 뒤(보내는 번호 · 잔액 · [끊기] 한 번 더) · 열쇠 값을 화면에 다시 그리지 않는다
 *  11) 알리고: 중계 서버(고정 IP)가 설정돼 있지 않으면 줄 자체가 준비 중 · 연결 409 · 보내는 길에서 빠진다. 설정되면 문자 묶음의 첫째
 *      연결 확인은 알리고를 직접 부르지 않고 중계 서버로 서명 요청(새 길) · 발송 서버 IP 는 환경값에서 읽어 [복사] 줄로 · IP 값은 저장소에 없다
 */
const ROOT = join(import.meta.dirname, "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const SOLAPI_KEY = "NCSFAKEKEY0123456789", SOLAPI_SECRET = "FAKESECRETVALUEABCDEFGHIJKLMNOPQRS";
const MODU_KEY = "modu_FAKE_KEY_0123456789abcdef", MODU_MAIL = "owner@example.invalid";
const ALIGO_KEY = "aligoFAKEkey0123456789abcdef", ALIGO_USER = "fake-shop", ALIGO_SENDER = "02-1234-5678";
const KEYS = [SOLAPI_KEY, SOLAPI_SECRET, MODU_KEY, ALIGO_KEY];
const RELAY_SECRET = "relayFakeSecret_" + "x".repeat(40), RELAY_IP = "203.0.113.7";
const RELAY_ENV = { OWNER_SMS_RELAY_URL: "https://relay.example.invalid/_oneulstart/support-owner-sms", OWNER_SMS_RELAY_SECRET: RELAY_SECRET, OWNER_SMS_MODE: "live", INTEGRATIONS_RELAY_IP: RELAY_IP };
const ON = { INTEGRATIONS_CONNECT_ENABLED: "1" };
const ME = { userId: "u-1", email: "me@example.invalid", ownerHash: "owner-a" };
const OTHER = { userId: "u-2", email: "you@example.invalid", ownerHash: "owner-b" };

async function setup(env: Record<string, string | undefined> = ON) {
  const vendors = fakeVendors({ relaySecret: RELAY_SECRET });
  const relay = aligoRelayConfig(env);
  const store = new MemoryConnectStore();
  const ring = await ephemeralKeyRing();
  let n = 0;
  const deps: IntegrationDeps = {
    env, store: () => store, keyRing: async () => ring,
    sms: (id) => (id === "solapi" ? solapiPort(vendors.fetch) : id === "aligo" && relay ? aligoPort(vendors.fetch, relay) : null),
    sign: (id) => (id === "modusign" ? modusignPort(vendors.fetch) : null),
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  };
  return { vendors, store, ring, deps };
}
const noKeys = (label: string, value: unknown) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  for (const key of KEYS) {
    assert.ok(!text.includes(key), `${label}: 열쇠 평문이 있다`);
    assert.ok(!text.includes(key.slice(-4)), `${label}: 열쇠 끝 네 자리(힌트)가 있다`);
  }
};

(async () => {
await rule("1) 표 — ready 줄마다 확인 조회 · 칸 · 준비 · 가입 · 출처, soon 은 까닭", () => {
  assert.deepEqual(INTEGRATIONS.map((row) => [row.id, row.status]), [["aligo", "ready"], ["solapi", "ready"], ["modusign", "ready"]], "문자 묶음 첫째는 알리고");
  for (const row of INTEGRATIONS.filter((item) => item.status === "ready")) {
    assert.equal(row.check.method, "GET", `${row.id}: 확인은 돈 안 드는 조회`);
    assert.match(row.check.path, /^https:\/\/apis?\./, `${row.id}: 확인 끝점`);
    assert.match(row.check.docs, /^https:\/\//, `${row.id}: 확인 끝점의 공식 문서`);
    assert.ok(row.fields.length >= 2, `${row.id}: 넣을 칸`);
    for (const field of row.fields) { assert.doesNotThrow(() => new RegExp(field.pattern)); assert.ok(field.label && field.placeholder, `${row.id}.${field.name}: 라벨 · 안내`); }
    assert.ok(row.prepare.length >= 1 && row.prepare.every((step) => step.what && step.where && step.days), `${row.id}: 먼저 모을 것`);
    assert.match(row.signupUrl, /^https:\/\//); assert.match(row.priceUrl, /^https:\/\//); assert.match(row.docsUrl, /^https:\/\//);
    assert.ok(row.jobs.length >= 1);
  }
  // 목록에 보이는 업체의 설명은 375px 한 줄에 다 들어가는 짧은 말(잘리면 끝까지 읽을 수 없다)
  for (const row of INTEGRATIONS.filter((item) => !item.hidden)) assert.ok([...row.summary].length <= 20, `${row.id}: 목록 설명은 20자 안 — ${row.summary}`);
  const solapi = findIntegration("solapi")!;
  assert.ok(solapi.prices && solapi.prices.checked && solapi.prices.source && solapi.prices.vat, "단가는 출처 · 확인한 날 · 부가세와 함께");
  assert.deepEqual(providersFor("sms", {}).map((row) => row.id), ["solapi"], "중계가 없으면 알리고는 보내는 길에 쓰이지 않는다");
  assert.deepEqual(providersFor("sms", RELAY_ENV).map((row) => row.id), ["aligo", "solapi"], "중계가 있으면 알리고 먼저");
  assert.deepEqual(providersFor("alimtalk", RELAY_ENV).map((row) => row.id), ["solapi"], "알림톡은 솔라피");
  assert.deepEqual(providersFor("esign").map((row) => row.id), ["modusign"]);
});

await rule("2) 칸 검사 — 모양이 틀리면 업체에 보내지 않는다 · 표 밖 칸은 버린다", async () => {
  const solapi = findIntegration("solapi")!;
  assert.equal(checkFields(solapi, { apiKey: "짧", apiSecret: SOLAPI_SECRET }).ok, false);
  const ok = checkFields(solapi, { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET, extra: "x" });
  assert.ok(ok.ok && !("extra" in ok.fields), "표 밖 칸은 버린다");
  const { vendors, deps } = await setup();
  const out = await connectIntegration(ME, { provider: "solapi", fields: { apiKey: "bad key!", apiSecret: SOLAPI_SECRET } }, deps);
  assert.equal(out.status, 400); assert.equal(vendors.calls.length, 0, "칸이 틀리면 업체 호출 0");
  assert.equal((await connectIntegration(ME, { provider: "aligo", fields: { apiKey: ALIGO_KEY, userId: ALIGO_USER, sender: ALIGO_SENDER } }, deps)).status, 409, "중계가 없으면 알리고는 연결하지 않는다");
  assert.equal((await connectIntegration(ME, { provider: "nope", fields: {} }, deps)).status, 404);
});

await rule("3) 연결 — 기록 → 업체 확인 → 봉인 저장. 열쇠가 틀리면 저장 안 함 · 기록 실패면 업체에 보내지 않음", async () => {
  const { vendors, store, ring, deps } = await setup();
  const bad = await connectIntegration(ME, { provider: "solapi", fields: { apiKey: "BADKEY0123456789", apiSecret: SOLAPI_SECRET } }, deps);
  assert.equal(bad.status, 400); assert.equal(store.connections.size, 0, "틀린 열쇠는 저장하지 않는다");
  store.failLog = true;
  const before = vendors.calls.length;
  assert.equal((await connectIntegration(ME, { provider: "solapi", fields: { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET } }, deps)).status, 503);
  assert.equal(vendors.calls.length, before, "기록을 못 적으면 업체에 보내지 않는다");
  store.failLog = false;
  const ok = await connectIntegration(ME, { provider: "solapi", fields: { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET } }, deps);
  assert.equal(ok.status, 200);
  const item = "item" in ok.body ? ok.body.item : null;
  assert.ok(item?.connection, "연결됨");
  assert.deepEqual(item!.connection!.senders, ["01099990000"], "보내는 번호(공개 값)");
  assert.equal(item!.connection!.balance, 12000, "잔액(공개 값)");
  const actions = store.events.map((event) => `${event.action}:${event.result}`);
  assert.deepEqual(actions.filter((a) => a.startsWith("token_sent") || a.startsWith("connect")).slice(-2), ["token_sent:pending", "connect:ok"]);
  assert.equal((await connectIntegration(ME, { provider: "solapi", fields: { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET } }, deps)).status, 409, "두 번 연결하지 않는다");
  const opened = await openIntegrationKeys(store, ring, ME.ownerHash, "solapi");
  assert.deepEqual(opened?.keys, { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET }, "봉투 안에는 그대로");
  const modu = await connectIntegration(ME, { provider: "modusign", fields: { email: MODU_MAIL, apiKey: MODU_KEY } }, deps);
  assert.equal(modu.status, 200);
  const basic = vendors.calls.find((call) => call.url === "https://api.modusign.co.kr/user")?.headers.Authorization ?? "";
  assert.equal(basic, `Basic ${btoa(`${MODU_MAIL}:${MODU_KEY}`)}`, "모두싸인 Basic = base64(메일:API Key)");
});

await rule("4) 열쇠는 응답 · 기록 · 저장된 줄(봉투 밖) 어디에도 없다 · 끝자리 힌트도 없다", async () => {
  const { store, deps } = await setup();
  const outs: unknown[] = [];
  outs.push(await connectIntegration(ME, { provider: "solapi", fields: { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET } }, deps));
  outs.push(await connectIntegration(ME, { provider: "modusign", fields: { email: MODU_MAIL, apiKey: MODU_KEY } }, deps));
  outs.push(await connectIntegration(ME, { provider: "solapi", fields: { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET } }, deps));
  outs.push(await connectIntegration(ME, { provider: "modusign", fields: { email: MODU_MAIL, apiKey: `BAD${MODU_KEY}` } }, deps));
  const listed = await listIntegrations(ME, deps);
  outs.push(listed);
  for (const [i, out] of outs.entries()) noKeys(`응답 ${i}`, out);
  noKeys("기록", store.events);
  noKeys("연결 줄", [...store.connections.values()]);
  for (const secret of store.secrets.values()) noKeys("봉투", secret.envelope);
  const views = "items" in listed.body ? listed.body.items : [];
  for (const view of views) {
    assert.deepEqual(Object.keys(view).sort(), ["connection", "fields", "group", "id", "name", "prepare", "ready", "signupUrl", "summary", "why"]);
    if (view.connection) assert.deepEqual(Object.keys(view.connection).sort(), ["balance", "channels", "checked", "connectedAt", "id", "senders"], "연결 모양 — 열쇠 · 힌트 칸 없음");
  }
  assert.ok(!JSON.stringify(listed).includes(MODU_MAIL), "모두싸인 로그인 메일도 돌려주지 않는다");
});

await rule("5) 봉투를 다른 연결 · 다른 계정으로 옮기면 열리지 않는다", async () => {
  const { store, ring, deps } = await setup();
  await connectIntegration(ME, { provider: "solapi", fields: { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET } }, deps);
  await connectIntegration(ME, { provider: "modusign", fields: { email: MODU_MAIL, apiKey: MODU_KEY } }, deps);
  const [a, b] = [...store.connections.values()] as ConnectionRecord[];
  const secretA = store.secrets.get(a.id)!;
  await assert.rejects(openKeyFields(ring, b, secretA), "다른 연결 줄로는 열리지 않는다");
  await assert.rejects(openKeyFields(ring, { ...a, ownerHash: OTHER.ownerHash }, secretA), "다른 계정으로는 열리지 않는다");
  await assert.rejects(openKeyFields(ring, { ...a, provider: "modusign" }, secretA), "다른 업체로는 열리지 않는다");
  await assert.rejects(openKeyFields(ring, { ...a, kind: "mcp_oauth" }, secretA), "다른 종류로는 열리지 않는다");
  // 다른 계정의 저장소 자리에 옮겨 넣어도 그 계정으로는 열리지 않는다
  store.connections.set("moved", { ...a, id: "moved", ownerHash: OTHER.ownerHash });
  store.secrets.set("moved", { ...secretA, connectionId: "moved", ownerHash: OTHER.ownerHash });
  await assert.rejects(openIntegrationKeys(store, ring, OTHER.ownerHash, "solapi"));
  assert.equal(await openIntegrationKeys(store, ring, "owner-c", "solapi"), null, "연결이 없으면 null");
});

await rule("6) 문 — 연결 스위치 꺼짐 404 · 로그인 없음 401 · 연결 열쇠 없음 404 · 보내기는 연결 스위치 없이 켜지지 않는다", async () => {
  const off = await setup({});
  assert.equal((await listIntegrations(ME, off.deps)).status, 404);
  assert.equal((await connectIntegration(ME, { provider: "solapi", fields: { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET } }, off.deps)).status, 404);
  assert.equal(off.vendors.calls.length, 0);
  const on = await setup();
  assert.equal((await listIntegrations(null, on.deps)).status, 401);
  assert.equal((await listIntegrations(ME, { ...on.deps, keyRing: async () => null })).status, 404);
  assert.equal((await listIntegrations(ME, { ...on.deps, store: () => null })).status, 404);
  assert.equal(integrationsConnectEnabled({}), false); assert.equal(integrationsConnectEnabled(ON), true);
  assert.equal(integrationsSendEnabled({ INTEGRATIONS_SEND_ENABLED: "1" }), false, "보내기만 켜서는 안 켜진다");
  assert.equal(integrationsSendEnabled({ ...ON, INTEGRATIONS_SEND_ENABLED: "1" }), true);
  const route = read("app/api/integrations/route.ts");
  assert.match(route, /crossSiteBlocked/); assert.match(route, /enforceRateLimit\("integrations-connect"/);
  assert.doesNotMatch(route + read("lib/integrations/service.ts"), /isOperator|seesOperatorFeatures|isEditorPreviewAccount/, "문은 로그인 + 스위치뿐(운영자 문 없음)");
});

await rule("7) 끊기 — 남의 연결은 404 · 끊은 뒤 열쇠가 열리지 않는다", async () => {
  const { store, ring, deps } = await setup();
  await connectIntegration(ME, { provider: "solapi", fields: { apiKey: SOLAPI_KEY, apiSecret: SOLAPI_SECRET } }, deps);
  const id = [...store.connections.keys()][0];
  assert.equal((await disconnectIntegration(OTHER, id, deps)).status, 404, "남의 연결");
  assert.equal((await disconnectIntegration(ME, "not-a-uuid", deps)).status, 404);
  const out = await disconnectIntegration(ME, id, deps);
  assert.equal(out.status, 200);
  assert.equal(await openIntegrationKeys(store, ring, ME.ownerHash, "solapi"), null);
  assert.equal(store.secrets.size, 0, "봉투도 지운다");
  assert.ok(store.events.some((event) => event.action === "disconnect"));
});

await rule("8) 스위치 표 — 연결 on(운영 설정 1) · 보내기는 꺼진 채 까닭", () => {
  const connect = FEATURE_SWITCHES.find((row) => row.env === "INTEGRATIONS_CONNECT_ENABLED");
  const send = FEATURE_SWITCHES.find((row) => row.env === "INTEGRATIONS_SEND_ENABLED");
  assert.equal(connect?.state, "on");
  assert.ok(send && send.state !== "on" && /처리방침/.test(send.why ?? "") && /시험|보내 본/.test(send.why ?? ""), "보내기는 처리방침 한 줄 · 실제 시험 뒤");
  const wrangler = read("wrangler.jsonc");
  assert.match(wrangler, /"INTEGRATIONS_CONNECT_ENABLED": "1"/);
  assert.doesNotMatch(wrangler, /"INTEGRATIONS_SEND_ENABLED"/, "보내기는 운영 설정에 없다");
});

await rule("9) 솔라피 서명 — HMAC-SHA256(secret, date+salt) 16진 · 문서 모양", async () => {
  const header = await solapiAuthorization("KEY123", "SECRET456", new Date("2026-12-08T00:00:00.000Z"), "0123456789abcdef0123");
  const mac = await crypto.subtle.sign("HMAC", await crypto.subtle.importKey("raw", new TextEncoder().encode("SECRET456"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]), new TextEncoder().encode("2026-12-08T00:00:00.000Z0123456789abcdef0123"));
  const hex = [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("");
  assert.equal(header, `HMAC-SHA256 apiKey=KEY123, date=2026-12-08T00:00:00.000Z, salt=0123456789abcdef0123, signature=${hex}`);
  assert.ok(!header.includes("SECRET456"), "비밀은 머리줄에 없다");
});

await rule("10) 화면 — 묶음 두 개 · 시트 부품 · 연결 뒤 상태 · 끊기 한 번 더 · 열쇠 값을 다시 그리지 않는다", () => {
  assert.ok(existsSync(join(ROOT, "app/plan/my/apps/IntegrationsSection.tsx")));
  const screen = read("app/plan/my/apps/IntegrationsSection.tsx");
  for (const mark of ["data-integrations-group", "data-integrations-row", "data-integrations-sheet", "data-integrations-signup", "data-integrations-field", "data-integrations-connect", "data-integrations-status", "data-integrations-cut", "data-integrations-cut-yes", "data-integrations-cut-no"]) assert.ok(screen.includes(mark), `화면 부품 ${mark}`);
  assert.match(screen, /items\.filter\(\(row\) => row\.group === group\.id && \(row\.connection \|\| row\.ready\)\)/, "줄은 연결했거나 지금 연결할 수 있는 것만 — 준비 중인 업체에 + 를 그리지 않는다"); assert.doesNotMatch(screen, /integ\.soon/);
  assert.match(screen, /item\.summary/, "할 수 있는 일 한 줄"); assert.match(screen, /item\.prepare\.map/, "먼저 모을 것"); assert.match(screen, /rel="noopener noreferrer"/);
  assert.match(screen, /onClick=\{\(\) => setAsking\(true\)\}[^>]*data-integrations-cut=/, "끊기는 한 번 더 묻는다");
  assert.match(screen, /field\.secret \? "password"/, "비밀 칸은 가린 입력");
  assert.match(screen, /setValues\(\{\}\)/, "연결한 뒤 칸을 비운다");
  assert.doesNotMatch(screen, /localStorage|sessionStorage/, "열쇠를 브라우저에 남기지 않는다");
  assert.doesNotMatch(screen, /<img|\.png|\.svg"/i, "남의 로고 그림 없음");
  const apps = read("app/plan/my/apps/AppsScreen.tsx");
  assert.match(apps, /<IntegrationsSection /); assert.match(apps, /style=\{appsLookVars\(\)\}/, "값 표 변수 안에 그린다");
  assert.match(read("app/plan/my/apps/page.tsx"), /integrationsConnectEnabled\(process\.env\)/, "스위치가 꺼지면 묶음을 그리지 않는다");
});

await rule("11) 알리고 — 중계 없으면 준비 중 · 있으면 첫째 · 중계로 서명 요청 · IP 는 환경값 [복사] · 저장소에 IP 없음", async () => {
  const aligo = findIntegration("aligo")!;
  assert.deepEqual(aligo.fields.map((field) => [field.name, field.secret]), [["apiKey", true], ["userId", false], ["sender", false]], "API Key · 아이디 · 보내는 번호(알리고는 발신번호 조회 API 가 확인되지 않아 손님이 적는다)");
  assert.equal(aligo.prices, undefined, "공식 요금을 확인하지 못해 단가 없음 → 카드에 요금 줄 없음");
  assert.ok(aligo.prepare.some((step) => /발신번호/.test(step.what)) && aligo.prepare.some((step) => /발송 서버 IP/.test(step.what) && step.copy === "relayIp"), "먼저 준비: 발신번호 등록 · 발송 서버 IP 등록([복사])");
  for (const missing of ["OWNER_SMS_RELAY_URL", "OWNER_SMS_RELAY_SECRET", "INTEGRATIONS_RELAY_IP"]) {
    const env = { ...ON, ...RELAY_ENV, [missing]: undefined };
    assert.equal(entryReady(aligo, env), false, `${missing} 가 없으면 준비 중`);
  }
  assert.equal(entryReady(aligo, { ...RELAY_ENV, INTEGRATIONS_RELAY_IP: "1.2.3" }), false, "IP 모양이 틀리면 준비 중");
  assert.equal(entryReady(aligo, { ...RELAY_ENV, OWNER_SMS_RELAY_URL: "http://relay.example.invalid/_oneulstart/support-owner-sms" }), false, "https 만");
  assert.equal(aligoRelayConfig(RELAY_ENV)?.endpoint, `https://relay.example.invalid${ALIGO_RELAY_PATH}`, "중계 주소는 기존 사장님 문자 중계와 같은 서버의 새 길");
  const off = await setup(ON);
  const offList = await listIntegrations(ME, off.deps);
  const offRow = "items" in offList.body ? offList.body.items.find((row) => row.id === "aligo") : undefined;
  assert.ok(offRow && !offRow.ready && /준비|중계/.test(offRow.why ?? ""), "중계가 없으면 줄 자체가 준비 중");
  assert.ok(!JSON.stringify(offList).includes(RELAY_IP));
  const { vendors, store, deps } = await setup({ ...ON, ...RELAY_ENV });
  const listed = await listIntegrations(ME, deps);
  const items = "items" in listed.body ? listed.body.items : [];
  assert.deepEqual(items.filter((row) => row.group === "message").map((row) => [row.id, row.ready]), [["aligo", true], ["solapi", true]], "문자 묶음 첫째 = 알리고");
  const ipStep = items[0].prepare.find((step) => step.copy);
  assert.equal(ipStep?.copy, RELAY_IP, "IP 는 환경값에서 [복사] 줄로");
  const bad = await connectIntegration(ME, { provider: "aligo", fields: { apiKey: `BAD${ALIGO_KEY}`, userId: ALIGO_USER, sender: ALIGO_SENDER } }, deps);
  assert.equal(bad.status, 400); assert.match(JSON.stringify(bad.body), /IP/, "거절되면 열쇠 · IP 등록을 보라고");
  const ok = await connectIntegration(ME, { provider: "aligo", fields: { apiKey: ALIGO_KEY, userId: ALIGO_USER, sender: ALIGO_SENDER } }, deps);
  assert.equal(ok.status, 200);
  const item = "item" in ok.body ? ok.body.item : null;
  assert.deepEqual(item?.connection?.senders, ["0212345678"], "보내는 번호 = 손님이 적은 번호");
  assert.ok(vendors.calls.length > 0 && vendors.calls.every((call) => !call.url.includes("aligo.in")), "알리고를 직접 부르지 않는다");
  const relayCall = vendors.calls.find((call) => call.url.endsWith(ALIGO_RELAY_PATH))!;
  assert.equal(relayCall.url, `https://relay.example.invalid${ALIGO_RELAY_PATH}`);
  assert.match(relayCall.headers["x-oneul-time"], /^\d{10}$/); assert.match(relayCall.headers["x-oneul-signature"], /^[0-9a-f]{64}$/);
  assert.deepEqual(JSON.parse(relayCall.body).op, "remain", "연결 확인 = 잔여 건수 조회(돈 안 듦)");
  assert.equal(vendors.relayRejected, 0, "서명이 맞다(가짜 중계가 같은 열쇠로 확인)");
  noKeys("응답", [bad, ok, await listIntegrations(ME, deps)]);
  noKeys("기록", store.events);
  assert.ok(!JSON.stringify([...store.connections.values()]).includes(ALIGO_SENDER.replace(/-/g, "")), "번호도 봉투 밖에 없다");
  for (const file of ["lib/integrations/catalog.ts", "lib/integrations/sms/aligo.ts", "lib/integrations/service.ts", "app/plan/my/apps/IntegrationsSection.tsx"]) {
    assert.doesNotMatch(read(file), /\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/, `${file}: IP 값을 저장소에 적지 않는다`);
  }
  const aligoCode = read("lib/integrations/sms/aligo.ts");
  assert.match(aligoCode, /redirect: "manual"/, "리다이렉트를 따라가지 않는다");
  assert.doesNotMatch(aligoCode, /apis\.aligo\.in/, "사이트는 알리고 주소를 부르지 않는다(중계만)");
  const screen = read("app/plan/my/apps/IntegrationsSection.tsx");
  assert.match(screen, /data-integrations-copy/); assert.match(screen, /navigator\.clipboard/);
});

if (failures.length) { console.error(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\nintegrations-connect: all rules passed");
})().catch((error) => { console.error(error); process.exit(1); });
