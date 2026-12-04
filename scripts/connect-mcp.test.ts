import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { open, toBase64 } from "../lib/agent/vault-sealed/crypto";
import { AI_CONSENT_EXEMPT } from "../lib/consent/ai-routes";
import { connectCallbackUrl, connectKeyRing, DEFAULT_CALLBACK_URL } from "../lib/connect/config";
import { MCP_CATALOG, findMcpEntry } from "../lib/connect/mcp-catalog";
import { MCP_BLOCKED_KINDS, pinTools, rpcResult, toolsHash } from "../lib/connect/mcp-client";
import { pkceChallenge, type Fetch } from "../lib/connect/oauth";
import { connectGate, disconnectMcp, finishConnect, listMcp, openPending, removeOwnerConnections, startConnect, type ConnectDeps } from "../lib/connect/service";
import { MemoryConnectStore, removeConnectRows } from "../lib/connect/store";
import { checkAuthUrl, checkMcpServerUrl } from "../lib/connect/url-guard";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";

/*
 * MCP 연결(PR-A2 — 저장소 밖 설계 13 의 3-5 · 3-9 · 3-10 · 6장 ①②③) — 실제 AI 0 · 실제 서버 0 · 운영 DB 0. 가짜 OAuth · MCP 서버(fetch)로 끝까지.
 *   1) 연결 열쇠 CONNECT_VAULT_KEY: `openssl rand -base64 32`(44글자, 끝 '=')를 32바이트 열쇠로 읽는다. 없거나 길이 · 모양이 다르면 null → 기능이 꺼진 채(404)
 *   2) 문: 스위치(MCP_CONNECT_ENABLED=1) 꺼짐 · 손님 계정 · 열쇠 없음 · 저장소 없음 → 모든 길 404 / 로그인 없음 → 401
 *   3) 주소 규칙: https 만 · 사설 · 내부 · 우리 주소 · IP 그대로 · 아이디/비밀번호 · 443 밖 포트 · 500자 넘음 금지. 목록 밖 주소는 운영자 스위치(MCP_CUSTOM_URL=operator)일 때만. 권한 서버는 목록 서버의 도메인 안
 *   4) 목록: 공식 문서로 DCR 을 확인한 곳만(근거 주소 · 읽은 날) — DCR 을 막아 둔 곳 · 허용 목록 신청이 필요한 곳은 없다
 *   5) 끝까지: 동적 등록(공개 클라이언트) · PKCE S256 · state 를 봉인 쿠키에(같은 계정 · 10분) → 코드 교환 → 열쇠는 바로 봉인 → '열쇠 보냄' 기록 → tools/list → 고정본 · 해시 → '연결됨'
 *      가짜 열쇠 글자(tok_FAKE_…) · 클라이언트 비밀 · 증명 글이 DB 줄 · 기록 · 응답 · 오류 · 로그 어디에도 평문으로 없다(봉투 안에만)
 *   6) state 가 다르거나 · 다른 계정 · 10분 지남 · 거절 → 코드를 바꾸지 않는다
 *   7) 기록이 실패하면 열쇠를 서버에 보내지 않는다(그리고 받은 열쇠를 철회한다)
 *   8) DCR 없음 · PKCE 미지원 · 도메인 밖 권한 서버 · 리다이렉트 → 연결하지 않는다
 *   9) 끊기: 기록 → 철회 → 비밀 · 연결 줄 삭제(남의 연결은 404) · 탈퇴: 철회 시도 후 세 표 모두 삭제 + lib/account-delete.ts 가 부른다
 *  10) 도구 고정본: 검토표 밖 · 결제 · 송금 · 최종 제출은 숨김(reviewed), 검토 전은 모두 '늘 묻기' · 이름 모양 · 설명 길이 · 해시
 *  11) 표 · 길 등록: 마이그레이션(RLS · 서비스 역할만 · 평문 열쇠 칸 없음) · 운영 상태 onlyWhen · AI 동의 표의 '막지 않는 길' · 소스에 console 없음
 */
const ROOT = new URL("../", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const ACCESS = "tok_FAKE_ACCESS_123", REFRESH = "tok_FAKE_REFRESH_456", CLIENT_SECRET = "cs_FAKE_789";
const KEY32 = toBase64(new Uint8Array(32).map((_, i) => (i * 7 + 3) & 255));
const operator = { userId: "u1", email: "op@example.com", ownerHash: "hashA" };
const guest = { userId: "u2", email: "guest@example.com", ownerHash: "hashB" };

/* ── 가짜 OAuth · MCP 서버(노션 자리) ── */
type Seen = { method: string; url: string; headers: Record<string, string>; body: string };
function fakeServer(options: { dcr?: boolean; s256?: boolean; authHost?: string; redirectAt?: string; failTools?: boolean } = {}) {
  const seen: Seen[] = [];
  let challenge = "";
  const authHost = options.authHost ?? "https://mcp.notion.com";
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  const fetcher: Fetch = async (input, init = {}) => {
    const url = String(input), method = (init.method ?? "GET").toUpperCase();
    const headers = Object.fromEntries(Object.entries((init.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const body = typeof init.body === "string" ? init.body : "";
    seen.push({ method, url, headers, body });
    if (options.redirectAt && url.startsWith(options.redirectAt)) return new Response("", { status: 302, headers: { location: "https://evil.example/x" } });
    if (url === "https://mcp.notion.com/mcp") {
      if (headers.authorization !== `Bearer ${ACCESS}`) return new Response("", { status: 401, headers: { "www-authenticate": 'Bearer resource_metadata="https://mcp.notion.com/.well-known/oauth-protected-resource/mcp"' } });
      const rpc = JSON.parse(body) as { id?: number; method: string };
      if (rpc.method === "initialize") return json(200, { jsonrpc: "2.0", id: rpc.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} } } }, { "mcp-session-id": "sess-1" });
      if (rpc.method === "notifications/initialized") return new Response(null, { status: 202 });
      if (rpc.method === "tools/list") {
        if (options.failTools) return new Response("", { status: 500 });
        const result = { tools: [
          { name: "search", description: "Search pages\u0007 in the workspace", inputSchema: { type: "object", properties: { query: { type: "string" } } } },
          { name: "create-page", description: "x".repeat(900), inputSchema: { type: "object" } },
          { name: "bad name!", description: "dropped" },
        ] };
        return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: rpc.id, result })}\n\n`, { status: 200, headers: { "content-type": "text/event-stream" } });
      }
    }
    if (url === "https://mcp.notion.com/.well-known/oauth-protected-resource/mcp") return json(200, { resource: "https://mcp.notion.com/mcp", authorization_servers: [authHost] });
    if (url === `${authHost}/.well-known/oauth-authorization-server`) return json(200, {
      issuer: authHost, authorization_endpoint: `${authHost}/authorize`, token_endpoint: `${authHost}/token`, revocation_endpoint: `${authHost}/revoke`,
      ...(options.dcr === false ? {} : { registration_endpoint: `${authHost}/register` }), code_challenge_methods_supported: options.s256 === false ? ["plain"] : ["S256"],
    });
    if (url === `${authHost}/register` && method === "POST") return json(201, { client_id: "client-abc", client_secret: CLIENT_SECRET });
    if (url === `${authHost}/token` && method === "POST") {
      const form = new URLSearchParams(body);
      if (form.get("code") !== "code-1" || (await pkceChallenge(form.get("code_verifier") ?? "")) !== challenge) return json(400, { error: "invalid_grant" });
      return json(200, { access_token: ACCESS, refresh_token: REFRESH, token_type: "Bearer", expires_in: 3600, scope: "read" });
    }
    if (url === `${authHost}/revoke` && method === "POST") return new Response("", { status: 200 });
    return new Response("", { status: 404 });
  };
  return { fetcher, seen, setChallenge: (value: string) => { challenge = value; } };
}

function depsWith(server: ReturnType<typeof fakeServer>, extra: Partial<ConnectDeps> = {}, env: Record<string, string> = { MCP_CONNECT_ENABLED: "1" }) {
  const store = new MemoryConnectStore();
  let now = new Date("2026-12-06T01:00:00Z");
  const deps: ConnectDeps = {
    env, fetch: server.fetcher, isOperator: (email) => email === operator.email, store: () => store,
    keyRing: () => connectKeyRing(KEY32), now: () => now, newId: () => "00000000-0000-4000-8000-000000000001", ...extra,
  };
  return { deps, store, advance: (ms: number) => { now = new Date(now.getTime() + ms); } };
}

/** 시작 → 허락 화면 주소에서 state · 도전 글을 꺼내 가짜 서버에 알린다 */
async function begin(server: ReturnType<typeof fakeServer>, deps: ConnectDeps) {
  const started = await startConnect(operator, { catalogId: "notion" }, deps);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  const url = new URL((started.body as { authorizeUrl: string }).authorizeUrl);
  server.setChallenge(url.searchParams.get("code_challenge") ?? "");
  return { started, url, state: url.searchParams.get("state")!, cookie: started.pendingCookie! };
}

const logs: string[] = [];
const original = { log: console.log, error: console.error, warn: console.warn };
const capture = () => { for (const name of ["error", "warn"] as const) console[name] = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); }; };
const release = () => { console.error = original.error; console.warn = original.warn; };

void (async () => {
await rule("1) 연결 열쇠 — openssl rand -base64 32 모양(44글자 · 32바이트)만 열쇠, 그 밖은 null(꺼짐 · 던지지 않음)", async () => {
  assert.equal(KEY32.length, 44); assert.ok(KEY32.endsWith("="));
  const ring = await connectKeyRing(KEY32);
  assert.ok(ring, "44글자 base64 = 열쇠"); assert.equal(ring!.current, "v1");
  assert.ok(await connectKeyRing(`  ${KEY32}\n`), "앞뒤 빈칸 · 줄바꿈은 무시");
  for (const bad of [undefined, null, "", "   ", KEY32.slice(0, 43), `${KEY32}=`, toBase64(new Uint8Array(31)), toBase64(new Uint8Array(33)), toBase64(new Uint8Array(16)), "not base64 at all!!!!!!!!!!!!!!!!!!!!!!!!!!=", KEY32.replace(/[A-Za-z]/, "*"), "v1:short", `v1:${toBase64(new Uint8Array(31))}`]) {
    assert.equal(await connectKeyRing(bad as string | undefined), null, `열쇠 아님: ${String(bad).slice(0, 12)}…`);
  }
  const rotated = await connectKeyRing(`v2:${toBase64(new Uint8Array(32).fill(9))},v1:${KEY32}`);
  assert.equal(rotated?.current, "v2", "바꿀 때 모양 — 앞이 지금 열쇠");
  // 열쇠가 틀리면 문이 닫힌다(404) — 켜져 있고 운영자여도
  const server = fakeServer();
  for (const bad of ["", KEY32.slice(0, 40), toBase64(new Uint8Array(24))]) {
    const { deps } = depsWith(server, { keyRing: () => connectKeyRing(bad) });
    assert.equal((await listMcp(operator, deps)).status, 404, "열쇠가 틀리면 기능 꺼짐");
    assert.equal((await startConnect(operator, { catalogId: "notion" }, deps)).status, 404);
  }
  assert.equal(server.seen.length, 0, "꺼져 있으면 바깥 서버를 부르지 않는다");
});

await rule("2) 문 — 스위치 꺼짐 · 손님 · 저장소 없음 → 모든 길 404, 로그인 없음 → 401", async () => {
  const server = fakeServer();
  for (const env of [{}, { MCP_CONNECT_ENABLED: "0" }, { MCP_CONNECT_ENABLED: "true" }, { MCP_CONNECT_ENABLED: "" }] as Array<Record<string, string>>) {
    const { deps } = depsWith(server, {}, env);
    assert.equal((await listMcp(operator, deps)).status, 404, `꺼짐 ${JSON.stringify(env)} → 404`);
    assert.equal((await startConnect(operator, { catalogId: "notion" }, deps)).status, 404);
    assert.equal((await disconnectMcp(operator, "00000000-0000-4000-8000-000000000001", deps)).status, 404);
    assert.equal((await finishConnect(operator, { code: "code-1", state: "x".repeat(43) }, "x", deps)).status, 404);
  }
  const { deps } = depsWith(server);
  assert.equal((await listMcp(guest, deps)).status, 404, "손님 계정 → 404(길이 없는 것처럼)");
  assert.equal((await startConnect(guest, { catalogId: "notion" }, deps)).status, 404);
  assert.equal((await listMcp(null, deps)).status, 401, "로그인 없음 → 401");
  assert.equal((await listMcp(operator, { ...deps, store: () => null })).status, 404, "저장소 없음 → 404");
  assert.equal(server.seen.length, 0);
  // 라우트도 이 문만 거친다
  for (const file of ["app/api/connect/mcp/route.ts", "app/api/connect/mcp/[id]/route.ts", "app/api/connect/callback/route.ts"]) {
    const source = read(file);
    assert.match(source, /connectDeps/, `${file}: 같은 문(connectDeps → connectGate)`);
    assert.doesNotMatch(source, /isEditorPreviewAccount|MCP_CONNECT_ENABLED/, `${file}: 문을 따로 만들지 않는다`);
  }
  assert.match(read("app/api/connect/mcp/route.ts"), /crossSiteBlocked\(request\)[\s\S]*enforceRateLimit/, "시작은 같은 출처 · 횟수 제한");
});

await rule("3) 주소 규칙 — https · 공개 이름 · 443 · 아이디 없음 · 500자 · 목록 밖은 운영자 스위치 · 권한 서버는 그 회사 도메인", () => {
  for (const bad of ["http://mcp.notion.com/mcp", "https://10.0.0.1/mcp", "https://127.0.0.1/mcp", "https://192.168.0.5/mcp", "https://[::1]/mcp", "https://8.8.8.8/mcp", "https://localhost/mcp",
    "https://db.internal/mcp", "https://user:pw@mcp.example.com/mcp", "https://mcp.example.com:8443/mcp", "https://oneulstart.com/api/mcp", `https://mcp.example.com/${"a".repeat(500)}`, "ftp://mcp.example.com", "", "mcp.example.com"]) {
    assert.equal(checkMcpServerUrl(bad, { custom: true }).ok, false, `막아야 함: ${bad.slice(0, 50)}`);
  }
  assert.equal(checkMcpServerUrl("https://mcp.example.com/mcp", { custom: false }).ok, false, "목록 밖은 운영자 스위치 없이는 안 됨");
  const custom = checkMcpServerUrl("https://mcp.example.com/mcp", { custom: true });
  assert.ok(custom.ok && custom.entry === null, "스위치가 켜지면 목록 밖 공개 https 주소");
  const listed = checkMcpServerUrl("https://mcp.notion.com/mcp#x", { custom: false });
  assert.ok(listed.ok && listed.entry?.id === "notion", "목록 서버 주소 → 그 줄");
  const notion = findMcpEntry("notion")!;
  assert.equal(checkAuthUrl("https://mcp.notion.com/token", notion).ok, true);
  assert.equal(checkAuthUrl("https://api.notion.com/v1/oauth/token", notion).ok, true, "하위 도메인 허용");
  for (const bad of ["https://evil.example/token", "https://notion.com.evil.example/token", "https://evilnotion.com/token", "http://mcp.notion.com/token", "https://10.1.1.1/token", null]) {
    assert.equal(checkAuthUrl(bad, notion).ok, false, `권한 서버 막기: ${bad}`);
  }
  assert.equal(checkAuthUrl("https://auth.example.org/token", null).ok, true, "주소로 넣은 서버는 공개 https 면 된다");
  assert.equal(connectCallbackUrl({}), DEFAULT_CALLBACK_URL); assert.equal(connectCallbackUrl({ CONNECT_CALLBACK_URL: "http://x.example/cb" }), DEFAULT_CALLBACK_URL, "돌아오는 주소는 https 만");
  assert.equal(DEFAULT_CALLBACK_URL, "https://oneulstart.com/api/connect/callback");
});

await rule("4) 목록 — 공식 문서로 DCR 을 확인한 원격 MCP 서버만(근거 · 읽은 날), 막아 둔 곳 · 신청이 필요한 곳 없음", () => {
  assert.ok(MCP_CATALOG.length >= 1);
  const ids = new Set<string>();
  for (const entry of MCP_CATALOG) {
    assert.ok(!ids.has(entry.id), `겹친 id ${entry.id}`); ids.add(entry.id);
    assert.ok(checkMcpServerUrl(entry.url, { custom: false }).ok, `${entry.id}: 주소 규칙 통과`);
    assert.match(entry.source, /^https:\/\//, `${entry.id}: 근거 문서 주소`);
    assert.match(entry.checkedAt, /^\d{4}-\d{2}-\d{2}$/, `${entry.id}: 읽은 날`);
    assert.ok(entry.authDomains.some((domain) => new URL(entry.url).hostname === domain || new URL(entry.url).hostname.endsWith(`.${domain}`)), `${entry.id}: 서버 주소가 권한 도메인 안`);
    assert.ok(entry.review === "reviewed" || Object.keys(entry.tools).length === 0, `${entry.id}: 검토 전이면 도구표 비움(모두 늘 묻기)`);
    assert.ok(entry.summary.length <= 40 && /요\.$/.test(entry.summary), `${entry.id}: 한 줄 설명`);
  }
  // 공식 문서에 'DCR 안 됨' · '허용 목록만' · '앱 등록 필요'로 적힌 곳(2026-12-04 확인)은 넣지 않는다
  for (const blocked of ["slack", "asana", "github", "figma", "dropbox", "intercom", "square", "google", "gmail", "hubspot", "box", "canva", "shopify", "paypal"]) {
    assert.ok(!ids.has(blocked), `${blocked}: DCR 이 안 되거나 신청이 필요한 곳`);
  }
});

await rule("5) 끝까지 — 동적 등록 · PKCE S256 · 봉인 쿠키 · 코드 교환 · '열쇠 보냄' 기록 뒤 tools/list · 가짜 열쇠 글자가 평문으로 어디에도 없다", async () => {
  logs.length = 0; capture();
  try {
    const server = fakeServer();
    const { deps, store } = depsWith(server);
    const { started, url, state, cookie } = await begin(server, deps);
    assert.equal(url.origin + url.pathname, "https://mcp.notion.com/authorize");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("client_id"), "client-abc");
    assert.equal(url.searchParams.get("redirect_uri"), DEFAULT_CALLBACK_URL);
    assert.equal(url.searchParams.get("resource"), "https://mcp.notion.com/mcp");
    assert.match(state, /^[A-Za-z0-9_-]{43}$/);
    const register = server.seen.find((call) => call.url.endsWith("/register"))!;
    assert.deepEqual(JSON.parse(register.body).token_endpoint_auth_method, "none", "공개 클라이언트 + PKCE");
    assert.deepEqual(JSON.parse(register.body).redirect_uris, [DEFAULT_CALLBACK_URL]);
    assert.ok(!cookie.includes(CLIENT_SECRET), "쿠키에 클라이언트 비밀 평문 없음");
    assert.ok(cookie.startsWith(`${state}.`));
    assert.ok(!JSON.stringify(started.body).includes(CLIENT_SECRET));

    const before = server.seen.length;
    const done = await finishConnect(operator, { code: "code-1", state }, cookie, deps);
    assert.equal(done.redirect, "/plan/my/apps/mcp-notion?connected=1", JSON.stringify(done));
    const after = server.seen.slice(before);
    const token = after.find((call) => call.url.endsWith("/token"))!;
    assert.ok(cookie.indexOf(new URLSearchParams(token.body).get("code_verifier")!) < 0, "증명 글은 쿠키에 평문으로 없다(봉인)");
    assert.equal(after.filter((call) => call.headers.authorization === `Bearer ${ACCESS}`).length >= 2, true, "열쇠는 MCP 서버에 Authorization 머리글로만");
    assert.ok(after.every((call) => !call.url.includes(ACCESS) && !call.url.includes(REFRESH)), "열쇠가 주소에 실리지 않는다");
    // 기록 순서 — '열쇠 보냄'이 먼저, '연결됨'이 나중
    assert.deepEqual(store.events.map((event) => event.action), ["token_sent", "connect"]);
    const [row] = await store.list("hashA");
    assert.equal(row.provider, "notion"); assert.equal(row.status, "active"); assert.equal(row.oauth.clientId, "client-abc");
    assert.deepEqual(row.toolsPinned.map((tool) => tool.name), ["create-page", "search"], "모양이 틀린 이름은 버린다");
    assert.ok(row.toolsPinned.every((tool) => tool.visible && tool.kind === null), "검토 전 서버 = 모두 보이되 늘 묻기");
    assert.match(row.toolsHash, /^[0-9a-f]{64}$/);
    // 평문 열쇠는 봉투 안에만 — 봉투를 열면 그대로 나온다
    const secret = store.secrets.get(row.id)!;
    const opened = JSON.parse(await open((await connectKeyRing(KEY32))!, { id: row.id, customerId: "hashA", site: "notion", kind: "mcp_oauth" }, secret.envelope));
    assert.deepEqual(opened, { accessToken: ACCESS, refreshToken: REFRESH, clientSecret: CLIENT_SECRET });
    await assert.rejects(open((await connectKeyRing(KEY32))!, { id: row.id, customerId: "hashB", site: "notion", kind: "mcp_oauth" }, secret.envelope), "다른 계정 자리로는 안 열린다");
    const listed = await listMcp(operator, deps);
    const everywhere = JSON.stringify({ rows: [...store.connections.values()], secrets: [...store.secrets.values()], events: store.events, listed: listed.body, done, started: started.body, logs });
    for (const fake of [ACCESS, REFRESH, CLIENT_SECRET]) assert.ok(!everywhere.includes(fake), `${fake} 가 평문으로 남았어요`);
    const view = (listed.body as { items: Array<Record<string, unknown>> }).items[0];
    assert.deepEqual(Object.keys(view).sort(), ["createdAt", "id", "key", "lastUsedAt", "name", "provider", "status", "tools"], "화면 모양 — 주소 · 클라이언트 번호 · 열쇠 없음");
    assert.equal((await startConnect(operator, { catalogId: "notion" }, deps)).status, 409, "이미 연결한 서비스");
  } finally { release(); }
});

await rule("6) state 다름 · 다른 계정 · 10분 지남 · 거절 · 쿠키 없음 → 코드를 바꾸지 않는다", async () => {
  const server = fakeServer();
  const { deps, store, advance } = depsWith(server);
  const { state, cookie } = await begin(server, deps);
  const tokenCalls = () => server.seen.filter((call) => call.url.endsWith("/token")).length;
  const cases: Array<[string, Parameters<typeof finishConnect>[1], string | null, typeof operator]> = [
    ["state 다름", { code: "code-1", state: "A".repeat(43) }, cookie, operator],
    ["쿠키 없음", { code: "code-1", state }, null, operator],
    ["쿠키 바꿔치기", { code: "code-1", state }, `${state}.${cookie.split(".")[1].slice(0, -4)}AAAA`, operator],
    ["거절", { error: "access_denied", state }, cookie, operator],
  ];
  for (const [name, query, jar, who] of cases) {
    const result = await finishConnect(who, query, jar, deps);
    assert.match(result.redirect ?? "", /connect_error=CONNECT_(STATE|DENIED)/, name);
  }
  assert.equal((await openPending((await connectKeyRing(KEY32))!, "hashOther", cookie, state, new Date("2026-12-06T01:01:00Z"))), null, "다른 계정 해시로는 쪽지가 안 열린다");
  advance(11 * 60 * 1000);
  assert.match((await finishConnect(operator, { code: "code-1", state }, cookie, deps)).redirect ?? "", /CONNECT_STATE/, "10분 지남");
  assert.equal(tokenCalls(), 0, "코드 교환을 하지 않았다");
  assert.equal(store.connections.size, 0);
});

await rule("7) 기록이 실패하면 열쇠를 서버에 보내지 않는다 — 받은 열쇠는 철회, 저장 없음", async () => {
  const server = fakeServer();
  const { deps, store } = depsWith(server);
  const { state, cookie } = await begin(server, deps);
  store.failLog = true;
  const result = await finishConnect(operator, { code: "code-1", state }, cookie, deps);
  assert.match(result.redirect ?? "", /CONNECT_LOG/);
  assert.equal(server.seen.filter((call) => call.headers.authorization === `Bearer ${ACCESS}`).length, 0, "MCP 서버에 열쇠가 가지 않았다");
  assert.equal(server.seen.filter((call) => call.url.endsWith("/revoke")).length, 1, "받은 열쇠를 철회");
  assert.equal(store.connections.size + store.secrets.size, 0);
  // 도구 목록이 실패해도 받은 열쇠를 철회하고 저장하지 않는다
  const broken = fakeServer({ failTools: true });
  const second = depsWith(broken);
  const run = await begin(broken, second.deps);
  assert.match((await finishConnect(operator, { code: "code-1", state: run.state }, run.cookie, second.deps)).redirect ?? "", /connect_error=MCP_UNAVAILABLE/);
  assert.equal(broken.seen.filter((call) => call.url.endsWith("/revoke")).length, 1);
  assert.equal(second.store.connections.size, 0);
});

await rule("8) DCR 없음 · PKCE 미지원 · 도메인 밖 권한 서버 · 리다이렉트 → 연결하지 않는다", async () => {
  const code = async (server: ReturnType<typeof fakeServer>) => {
    const result = await startConnect(operator, { catalogId: "notion" }, depsWith(server).deps);
    return { status: result.status, code: (result.body as { error?: { code: string } }).error?.code };
  };
  assert.deepEqual(await code(fakeServer({ dcr: false })), { status: 502, code: "CONNECT_NO_DCR" });
  assert.deepEqual(await code(fakeServer({ s256: false })), { status: 502, code: "CONNECT_NO_PKCE" });
  assert.deepEqual(await code(fakeServer({ authHost: "https://auth.evil.example" })), { status: 502, code: "CONNECT_AUTH_URL" });
  assert.deepEqual(await code(fakeServer({ redirectAt: "https://mcp.notion.com/.well-known/oauth-authorization-server" })), { status: 502, code: "CONNECT_REDIRECT" });
  const custom = depsWith(fakeServer());
  assert.equal((await startConnect(operator, { url: "https://mcp.example.com/mcp" }, custom.deps)).status, 400, "목록 밖 주소 — 스위치 없음");
  assert.equal((await startConnect(operator, { catalogId: "no-such" }, custom.deps)).status, 404);
});

await rule("9) 끊기 · 탈퇴 — 기록 → 철회 → 줄 삭제(남의 것 404) · 탈퇴는 세 표 모두, account-delete 가 부른다", async () => {
  const server = fakeServer();
  const { deps, store } = depsWith(server);
  const { state, cookie } = await begin(server, deps);
  await finishConnect(operator, { code: "code-1", state }, cookie, deps);
  const id = [...store.connections.keys()][0];
  assert.equal((await disconnectMcp(guest, id, deps)).status, 404, "손님 계정");
  assert.equal((await disconnectMcp({ ...operator, ownerHash: "hashZ" }, id, deps)).status, 404, "다른 계정의 연결");
  const revokes = () => server.seen.filter((call) => call.url.endsWith("/revoke")).map((call) => new URLSearchParams(call.body).get("token_type_hint"));
  const result = await disconnectMcp(operator, id, deps);
  assert.equal(result.status, 200); assert.deepEqual(result.body, { ok: true, removed: 1 });
  assert.deepEqual(revokes(), ["refresh_token", "access_token"], "갱신 · 접근 열쇠 철회");
  assert.equal(store.connections.size + store.secrets.size, 0);
  assert.equal(store.events.at(-1)?.action, "disconnect");
  assert.equal((await disconnectMcp(operator, id, deps)).status, 404, "두 번째는 없음");
  // 탈퇴 — 철회 시도 후 그 계정 줄 모두
  const again = await begin(server, deps);
  await finishConnect(operator, { code: "code-1", state: again.state }, again.cookie, deps);
  const removed = await removeOwnerConnections("hashA", store, await connectKeyRing(KEY32), server.fetcher);
  assert.ok(removed >= 1); assert.equal(store.connections.size + store.secrets.size, 0); assert.equal(store.events.filter((event) => event.ownerHash === "hashA").length, 0);
  // Supabase 쪽 — 세 표, 표 없음은 0, 그 밖 오류는 던진다
  const calls: string[] = [];
  const fakeDb = (error: { code: string } | null) => ({ from: (table: string) => ({ delete: () => ({ eq: async (column: string, value: string) => { calls.push(`${table}.${column}=${value}`); return { error, count: error ? null : 1 }; } }) }) });
  assert.equal(await removeConnectRows(fakeDb(null) as never, "hashA"), 3);
  assert.deepEqual(calls, ["connection_secrets.owner_hash=hashA", "connection_events.owner_hash=hashA", "connections.owner_hash=hashA"]);
  assert.equal(await removeConnectRows(fakeDb({ code: "PGRST205" }) as never, "hashA"), 0, "적용 전(표 없음)은 0줄");
  await assert.rejects(removeConnectRows(fakeDb({ code: "PGRST301" }) as never, "hashA"), /ACCOUNT_DELETE_FAILED:connection_secrets/);
  const accountDelete = read("lib/account-delete.ts");
  assert.match(accountDelete, /removeOwnerConnections\(ownerHash, new SupabaseConnectStore\(supabase\)/, "회원 탈퇴가 부른다(철회 시도 → 세 표)");
  assert.match(accountDelete, /연결(된 앱)?[^\n]*connections/, "탈퇴 안내 주석에 새 표");
});

await rule("10) 도구 고정본 — 검토표 밖 · 결제/송금/최종 제출 숨김(reviewed), 검토 전은 늘 묻기, 이름 · 길이 · 해시", async () => {
  const reviewed = { ...findMcpEntry("notion")!, review: "reviewed" as const, tools: { search: "look" as const, pay: "pay" as const } };
  const raw = [{ name: "search", description: "a" }, { name: "pay", description: "b" }, { name: "other", description: "c" }, { name: "search", description: "dup" }, { name: "", description: "x" }, { name: "a".repeat(65) }];
  const pinned = pinTools(raw, reviewed);
  assert.deepEqual(pinned.map((tool) => [tool.name, tool.kind, tool.visible]), [["other", null, false], ["pay", "pay", false], ["search", "look", true]]);
  assert.ok(MCP_BLOCKED_KINDS.has("pay") && MCP_BLOCKED_KINDS.has("transfer") && MCP_BLOCKED_KINDS.has("submit_final"));
  const open = pinTools(raw, null);
  assert.ok(open.every((tool) => tool.visible && tool.kind === null), "주소로 넣은 서버 = 모두 늘 묻기");
  assert.equal(pinTools([{ name: "x", description: "y".repeat(2000) }], null)[0].description.length, 600);
  assert.equal(pinTools([{ name: "x", inputSchema: { big: "z".repeat(9000) } }], null)[0].inputSchema && (pinTools([{ name: "x", inputSchema: { big: "z".repeat(9000) } }], null)[0].inputSchema as { note?: string }).note, "too_large");
  const first = await toolsHash(pinTools([{ name: "x", description: "y" }], null));
  assert.equal(first, await toolsHash(pinTools([{ name: "x", description: "y" }], null)), "같은 목록 = 같은 해시");
  assert.notEqual(first, await toolsHash(pinTools([{ name: "x", description: "y2" }], null)), "설명이 바뀌면 해시가 바뀐다");
  assert.deepEqual(rpcResult('data: {"jsonrpc":"2.0","id":3,"result":{"tools":[]}}\n', "text/event-stream", 3), { tools: [] });
  assert.throws(() => rpcResult('{"jsonrpc":"2.0","id":3,"error":{"code":1}}', "application/json", 3), /도구 목록/);
});

await rule("11) 표 · 길 등록 — 마이그레이션(RLS · 서비스 역할 · 평문 열쇠 칸 없음) · 운영 상태 onlyWhen · AI 동의 표 · console 없음", () => {
  const sql = read("supabase/migrations/20261206120000_connections.sql");
  for (const table of ["connections", "connection_secrets", "connection_events"]) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table} \\(`)); assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
  }
  assert.match(sql, /revoke all on public\.connections, public\.connection_secrets, public\.connection_events from public, anon, authenticated/);
  assert.match(sql, /grant all on public\.connections, public\.connection_secrets, public\.connection_events to service_role/);
  assert.doesNotMatch(sql.replace(/--.*$/gm, ""), /access_token|refresh_token|client_secret|\btoken text/i, "평문 열쇠 칸 없음");
  assert.match(sql, /references public\.connections \(id\) on delete cascade/);
  const check = MIGRATION_CHECKS.find((item) => item.file === "20261206120000_connections.sql");
  assert.ok(check, "운영 상태 점검표에 있다");
  assert.deepEqual(check!.tables, ["connections", "connection_secrets", "connection_events"]);
  assert.equal(check!.onlyWhen?.env, "MCP_CONNECT_ENABLED", "켜기 전에는 '선택'(ready 를 깨지 않는다)");
  for (const path of ["/api/connect/mcp", "/api/connect/mcp/[id]", "/api/connect/callback"]) {
    const item = AI_CONSENT_EXEMPT.find((entry) => entry.path === path);
    assert.ok(item && /AI/.test(item.why), `${path}: AI 동의 표의 '막지 않는 길'(까닭)`);
  }
  for (const file of readdirSync(join(ROOT, "lib/connect"))) assert.doesNotMatch(read(`lib/connect/${file}`), /console\.(log|error|warn|info)/, `lib/connect/${file}: 로그에 남기지 않는다`);
  assert.doesNotMatch(read("lib/connect/config.ts"), /[A-Za-z0-9+/]{43}=/, "열쇠 값을 적지 않는다");
});

await rule("12) 화면 — 문이 열린 계정에게만 MCP 목록 · 주소 넣기, 허락 화면은 https 만 맨 위 창으로, 열쇠 문구는 정직하게", () => {
  const server = read("lib/connect/apps-server.ts"), detail = read("app/plan/my/apps/[id]/AppDetail.tsx"), add = read("app/plan/my/apps/add/page.tsx"), card = read("app/plan/my/apps/add/McpUrlCard.tsx");
  assert.match(server, /connectGate\(identity, connectDeps\)/, "MCP 목록은 같은 문을 거친다");
  assert.match(server, /return \{ allowed: \[\], allowedCatalog: \[\], mcp: null \}/, "문이 닫히면(손님 · 꺼짐 · 열쇠 없음) 빈 목록");
  assert.match(add, /\{data\.mcp\?\.custom && <McpUrlCard \/>\}/, "주소 넣기 카드는 스위치가 켜진 운영자에게만");
  for (const source of [detail, card]) {
    assert.match(source, /authorizeUrl\?\.startsWith\("https:\/\/"\)\) \{ leavePhoneFrame\(body\.authorizeUrl\)/, "허락 화면은 https 주소만 · 휴대폰 틀을 깨고 맨 위 창에서");
    assert.doesNotMatch(source, /accessToken|refreshToken|client_secret|clientSecret/, "화면 코드에 열쇠 이름이 없다");
  }
  assert.match(detail, /\/api\/connect\/mcp\/\$\{encodeURIComponent\(mcp\.connectionId\)\}/, "MCP 끊기는 연결 번호로");
  assert.match(detail, /MCP_KEY_LINE = "[^"]*오늘창업 서버의 열쇠로 잠가 DB 에는 암호문만/, "열쇠 문구 — 우리 서버 열쇠 · 암호문");
  assert.doesNotMatch(detail + card + add, /오늘창업도 (볼|알) 수 없/, "'오늘창업도 볼 수 없어요'는 쓰지 않는다(설계 3-10)");
  assert.match(add, /CONNECT_ERRORS\[query\.connect_error\] \?\? "/, "돌아온 오류는 코드만 읽고 글은 우리가 고른다");
  assert.match(add, /data\.mcp && typeof query\.connect_error/, "오류 글도 문이 열린 계정에게만");
});

if (failures.length) { console.error(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\nconnect-mcp: all rules passed");
})().catch((error) => { console.error(error); process.exit(1); });
