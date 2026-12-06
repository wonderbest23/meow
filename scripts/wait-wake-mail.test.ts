import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { secretsIn } from "./lib/no-secrets";

/*
 * 규칙 시험 — 답을 받는 길 넓히기: 연결된 메일(MCP)에서 그 스레드의 새 답만 읽기(표 lib/rules/wait-wake.json 의 확인 길 mail · 읽는 도구 표 mailReaders).
 * 실제 메일 서버 · 실제 AI 없음 — 가짜 MCP 서버(JSON-RPC)와 메모리 연결 저장소.
 *   ① 읽을 수 있을 때만 메일 길: 연결의 문(MCP 연결을 쓸 수 있는 계정) · 연결 살아 있음 · 읽는 도구 표에 그 서버 줄 · 연결 목록에서 검토됨 · 고정본에서 보이고 읽기(look) 종류.
 *      하나라도 아니면 만들 때 지금 길(손님 말 inbox) 그대로. 운영의 읽는 도구 표는 비어 있다 → 지금은 늘 손님 말 길
 *   ② 부르는 것은 표의 그 읽기 도구 하나 · 입력은 스레드 번호 하나. 열쇠를 보내기 전에 연결 사용 기록(token_sent · context wait) — 기록이 안 되면 부르지 않는다
 *   ③ 새 답만: 기다림을 만든 뒤 · 손님이 보낸 것 아님. 남기는 것은 '누구에게서 · 언제'뿐 — 본문 · 제목은 확인 결과 · 저장 줄 어디에도 없다
 *   ④ 막힘(channel): 문이 닫힘 · 연결 없어짐 · 다시 연결 필요 · 열쇠 기간 끝 · 401 · 오류 답 · 읽지 못한 답 — 막힌 동안은 부르지 않거나 한 번만, 다음 확인에서 풀리면 recovered
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const strip = (code: string) => code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");

(async () => {
  const { mailProbe, mailReady, MAIL_READERS } = await import("../lib/wait/mail-probe");
  const { WAIT_TABLE } = await import("../lib/rules/wait-wake");
  const { MemoryConnectStore, sealSecret } = await import("../lib/connect/store");
  const { ephemeralKeyRing } = await import("../lib/agent/vault-sealed/crypto");
  const { memoryWaitStore } = await import("../lib/wait/store");
  const { createWait } = await import("../lib/wait/service");
  const { sweepWaits } = await import("../lib/wait/sweep");
  const { waitLimits } = await import("../lib/wait/config");
  type Wait = import("../lib/wait/machine").Wait;
  type ConnectionRecord = import("../lib/connect/store").ConnectionRecord;
  type McpCatalogEntry = import("../lib/connect/mcp-catalog").McpCatalogEntry;
  type MemoryStore = InstanceType<typeof MemoryConnectStore>;

  const START = Date.parse("2026-12-10T00:00:00Z");
  const OWNER = "h".repeat(64);
  const READER = { provider: "mailtest", tool: "get_thread", thread: "threadId", list: "messages", from: "from", at: "date", mine: "fromMe", source: "https://example.com/docs/mcp", checkedAt: "2026-12-06" };
  const ENTRY: McpCatalogEntry = { id: "mailtest", name: "시험 메일", summary: "메일", url: "https://mcp.example.com/mcp", authDomains: ["example.com"], review: "reviewed", tools: { get_thread: "look", send_email: "send" }, status: "ready", source: "https://example.com/docs/mcp", checkedAt: "2026-12-06" };

  const ring = await ephemeralKeyRing();
  async function setup(patch: Partial<ConnectionRecord> = {}, expiresAt: string | null = new Date(START + 3_600_000).toISOString()) {
    const store = new MemoryConnectStore();
    const record: ConnectionRecord = {
      id: "connection-1", ownerHash: OWNER, kind: "mcp_oauth", provider: "mailtest", label: "시험 메일", serverUrl: "https://mcp.example.com/mcp", status: "active", scopes: [],
      toolsPinned: [{ name: "get_thread", description: "Read a thread", inputSchema: {}, kind: "look", visible: true }, { name: "send_email", description: "Send", inputSchema: {}, kind: "send", visible: true }],
      toolsHash: "x", oauth: { issuer: "https://example.com", tokenEndpoint: "https://example.com/token", revocationEndpoint: null, clientId: "c", resource: "https://mcp.example.com/mcp" },
      createdAt: new Date(START - 86_400_000).toISOString(), lastUsedAt: null, ...patch,
    };
    await store.insert(record, await sealSecret(ring, record, { accessToken: "access-token-value", refreshToken: null, clientSecret: null }, expiresAt));
    return store;
  }
  const createdAt = new Date(START).toISOString();
  const MESSAGES = [
    { from: "Old Friend <old@example.com>", date: new Date(START - 3_600_000).toISOString(), subject: "예전 메일", body: "지난 이야기", fromMe: false },
    { from: "Me <me@example.com>", date: new Date(START + 60_000).toISOString(), subject: "보낸 메일", body: "제가 보낸 글", fromMe: true },
    { from: "Kim <kim@example.com>", date: new Date(START + 120_000).toISOString(), subject: "회신 제목 비밀", body: "회신 본문 비밀 내용 계좌 123-456", fromMe: false },
  ];
  function mcpServer(reply: { status?: number; rpcError?: boolean; result?: unknown } = {}) {
    const calls: Array<{ method: string; params?: unknown; auth?: string }> = [];
    const fn = async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      calls.push({ method: body.method, params: body.params, auth: (init.headers as Record<string, string>).authorization });
      if (reply.status && body.method === "tools/call") return new Response("no", { status: reply.status });
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      const result = body.method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "t" } } : reply.result ?? { structuredContent: { messages: MESSAGES } };
      const message = reply.rpcError && body.method === "tools/call" ? { jsonrpc: "2.0", id: body.id, error: { code: -1, message: "bad" } } : { jsonrpc: "2.0", id: body.id, result };
      return new Response(JSON.stringify(message), { status: 200, headers: { "content-type": "application/json", "mcp-session-id": "s-1" } });
    };
    return { calls, fn: fn as unknown as typeof fetch, toolCalls: () => calls.filter((call) => call.method === "tools/call") };
  }
  const wait = { id: "0123abcd-0000-4000-8000-000000000002", ownerHash: OWNER, route: "sealed", name: "회신 기다림", kind: "reply", createdAt, check: { how: "mail", need: 1, of: 1, from: [], connection: "connection-1", thread: "thread-1" } } as unknown as Wait;
  const deps = (store: MemoryStore, server: ReturnType<typeof mcpServer>, patch: Record<string, unknown> = {}) => ({
    store, ring, fetch: server.fn, now: () => new Date(START + 300_000), allowed: async () => true, readers: [READER], catalog: (id: string) => (id === ENTRY.id ? ENTRY : undefined), ...patch,
  });

  // ① 읽을 수 있을 때만 메일 길
  {
    const store = await setup(), server = mcpServer();
    assert.equal(await mailReady(deps(store, server))(OWNER, "connection-1"), true, "모두 갖추면 메일 길");
    const no = async (why: string, d: Parameters<typeof mailReady>[0], id = "connection-1") => assert.equal(await mailReady(d)(OWNER, id), false, why);
    await no("연결의 문이 닫힘(운영자 · MCP_CONNECT_ENABLED)", deps(store, server, { allowed: async () => false }));
    await no("없는 연결", deps(store, server), "connection-9");
    await no("읽는 도구 표에 그 서버 줄 없음", deps(store, server, { readers: [] }));
    await no("운영의 읽는 도구 표(지금 비어 있음)", deps(store, server, { readers: undefined }));
    await no("연결 목록에서 검토 전(pending)", deps(store, server, { catalog: () => ({ ...ENTRY, review: "pending" }) }));
    await no("연결 목록에 없는 서버(주소로 넣은 서버)", deps(store, server, { catalog: () => undefined }));
    await no("다시 연결 필요", deps(await setup({ status: "needs_reauth" }), server));
    await no("고정본에서 안 보임", deps(await setup({ toolsPinned: [{ name: "get_thread", description: "", inputSchema: {}, kind: "look", visible: false }] }), server));
    await no("읽기 종류가 아님", deps(await setup({ toolsPinned: [{ name: "get_thread", description: "", inputSchema: {}, kind: "send", visible: true }] }), server));
    await no("연결 목록의 검토표가 읽기가 아니라고 함", deps(store, server, { catalog: () => ({ ...ENTRY, tools: { get_thread: "send" } }) }));
    assert.equal(server.calls.length, 0, "길을 고르는 동안 메일 서버를 부르지 않는다");
  }
  assert.deepEqual([...MAIL_READERS], WAIT_TABLE.mailReaders, "읽는 도구 표는 규칙 표 한 곳");
  assert.equal(MAIL_READERS.length, 0, "지금은 메일 MCP 서버가 연결 목록에 없다 — 운영은 손님 말 길");

  // ② · ③ 부르는 것 · 새 답만 · 누구에게서 · 언제만
  {
    const store = await setup(), server = mcpServer();
    const result = await mailProbe(deps(store, server))(wait);
    assert.deepEqual(result, { state: "answers", answers: [{ from: "Kim", at: MESSAGES[2].date }] }, "만든 뒤 · 손님이 보내지 않은 답만, 이름과 시각만");
    const calls = server.toolCalls();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].params, { name: "get_thread", arguments: { threadId: "thread-1" } }, "표의 읽기 도구 하나 · 입력은 스레드 번호 하나");
    assert.equal(calls[0].auth, "Bearer access-token-value", "열쇠는 머리글에만");
    assert.ok(!server.calls.some((call) => JSON.stringify(call.params ?? {}).includes("send_email")), "보내기 도구는 부르지 않는다");
    assert.deepEqual(store.events.map((event) => [event.action, event.tool, event.context, event.result]), [["token_sent", "get_thread", "wait", "pending"]], "보내기 전에 사용 기록(무엇을 읽었는지 · 결과 내용은 없음)");
    assert.deepEqual(secretsIn(result, ["비밀", "본문", "제목", "계좌", "123-456", "kim@example"]), [], "본문 · 제목 · 계좌 번호 · 주소는 결과에 없다");
  }
  // 글로 온 답(content text JSON) · 이름 없는 보낸 사람 · 목록 밖 모양
  {
    const store = await setup();
    const text = mcpServer({ result: { content: [{ type: "text", text: JSON.stringify({ messages: [{ from: "lee@example.com", date: new Date(START + 200_000).toISOString(), fromMe: false, body: "내용" }] }) }] } });
    const out = await mailProbe(deps(store, text))(wait);
    assert.equal(out.state, "answers");
    assert.equal((out as { answers: Array<{ from: string | null }> }).answers[0].from, "lee", "이름이 없으면 주소의 앞부분만(도메인 · 전체 주소를 남기지 않는다)");
    const odd = mcpServer({ result: { content: [{ type: "text", text: "not json" }] } });
    assert.deepEqual(await mailProbe(deps(await setup(), odd))(wait), { state: "blocked", reason: "channel" }, "읽지 못한 답은 막힘");
    const none = mcpServer({ result: { structuredContent: { messages: [MESSAGES[0], MESSAGES[1]] } } });
    assert.deepEqual(await mailProbe(deps(await setup(), none))(wait), { state: "not_yet" }, "새 답이 없으면 아직");
  }

  // ④ 막힘(channel)
  const blockedWith = async (why: string, store: MemoryStore, server: ReturnType<typeof mcpServer>, patch: Record<string, unknown> = {}, calls = 0) => {
    assert.deepEqual(await mailProbe(deps(store, server, patch))(wait), { state: "blocked", reason: "channel" }, why);
    assert.equal(server.toolCalls().length, calls, `${why}: 도구 부름 ${calls}`);
  };
  await blockedWith("연결의 문이 닫힘", await setup(), mcpServer(), { allowed: async () => false });
  await blockedWith("연결 없어짐", new MemoryConnectStore(), mcpServer());
  await blockedWith("다시 연결 필요", await setup({ status: "needs_reauth" }), mcpServer());
  await blockedWith("열쇠 기간 끝(갱신하지 않는다)", await setup({}, new Date(START).toISOString()), mcpServer());
  await blockedWith("읽는 도구 표에서 빠짐", await setup(), mcpServer(), { readers: [] });
  { const store = await setup(); store.failLog = true; await blockedWith("사용 기록이 안 되면 부르지 않는다", store, mcpServer()); }
  await blockedWith("401", await setup(), mcpServer({ status: 401 }), {}, 1);
  await blockedWith("오류 답", await setup(), mcpServer({ rpcError: true }), {}, 1);

  // 5분 실행으로 끝까지 — 저장되는 줄에도 '누구에게서 · 언제'뿐
  {
    const connect = await setup(), server = mcpServer();
    let t = START;
    const store = memoryWaitStore();
    const mail = { store: connect, ring, fetch: server.fn, now: () => new Date(t), allowed: async () => true, readers: [READER], catalog: (id: string) => (id === ENTRY.id ? ENTRY : undefined) };
    const svc = { env: { TALK_WAIT_ENABLED: "1" }, now: () => new Date(t), store, limits: waitLimits({}), countStart: async () => true, mailReady: (owner: string, id: string) => mailReady(mail)(owner, id), probes: { mail: mailProbe(mail) } };
    const made = await createWait(svc, { ownerHash: OWNER, planId: null, route: null }, { name: "회신 기다림", kind: "reply", check: { need: 1, of: 1, from: [], mail: { connection: "connection-1", thread: "thread-1" } }, resume: { do: "notify" } });
    assert.ok(made.ok && made.wait.check.how === "mail");
    t = START + 300_000;
    await sweepWaits(svc);
    const saved = (await store.get(made.wait.id))!;
    assert.equal(saved.status, "woke");
    assert.deepEqual(saved.got, [{ from: "Kim", at: MESSAGES[2].date }]);
    assert.ok(!/비밀|본문|제목|계좌|kim@example/.test(JSON.stringify(saved)), "저장 줄에 본문 · 제목 · 주소 없음");
    const notes = await store.notices(OWNER, 5);
    assert.ok(!/비밀|본문|계좌/.test(JSON.stringify(notes)), "알림 줄에도 없음");
  }

  const code = strip(read("lib/wait/mail-probe.ts"));
  assert.match(code, /"tools\/call"/);
  assert.match(code, /name: reader\.tool/, "부르는 도구는 표의 줄에서만");
  assert.ok(!/refreshTokens|"send"|send_email/.test(code), "열쇠 갱신 · 보내기 없음");
  assert.match(code, /action: "token_sent"/);
  // 메일 연결의 문 = 연결 화면의 문 그대로(MCP_CONNECT_ENABLED + 운영자 — lib/connect/service.ts connectGate) · 기존 규칙을 빌려 쓰는 한 파일에
  const gates = strip(read("lib/wait/borrowed-gates.ts"));
  assert.match(gates, /mcpConnectEnabled\(/); assert.match(gates, /connectDeps\.isOperator\(/);
  assert.match(strip(read("lib/wait/server.ts")), /mail: mailProbe\(/, "5분 실행이 메일 확인 함수를 넘긴다");

  console.log("wait-wake-mail: 메일 길 고르기 11갈래 · 새 답만 4 · 막힘 8 · 5분 실행 끝까지 통과(운영 읽는 도구 표 0줄 → 손님 말 길)");
})().catch((error) => { console.error(error); process.exit(1); });
