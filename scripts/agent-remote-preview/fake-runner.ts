import { createServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { AGENT_KEY_HEADER, runnerKeyMatches, usableRunnerKey, verifyLiveToken } from "../../lib/agent/remote/token";
import type { AgentVault } from "../../lib/agent/types";
import { startRunner } from "../agent-runner/server";

/*
 * 약속대로 답하는 얇은 가짜 작업 서버(시험 도구 · 이 Mac 에서만) — 웹 쪽 연결(/api/agent/* · 작업 카드)을 눌러 확인할 때 쓴다. 운영에 배포되지 않는다.
 * 속에서는 개발용 작업 서버(scripts/agent-runner/server.ts — 가짜 두뇌 · 가짜 신청 사이트 · 이 Mac 의 크롬)를 그대로 띄우고, 겉만 약속 모양으로 바꾼다:
 *   POST /runs {owner, planId, recipeId, vault, viewport} → { runId }   · GET /runs/:id → 상태 + owner   · POST /runs/:id/stop · POST /runs/:id/answer {requestId, answer}      (머리글 x-agent-key 필수)
 *   WS   /runs/:id/live?token=<입장권>   작업 서버 → { event, data } · 손님 → { type: "input", input } | { type: "resume", saveLogin }
 * 받은 vault(글만) · viewport(휴대폰 범위)는 속 서버의 그 작업에 그대로 넘긴다 — 준비 화면에서 본 값이 신청서에 들어가는지 볼 수 있다.
 * 거절도 약속대로: 손님의 작업이 이미 돌고 있으면 409 { reason: "owner_active", runId }, 하루 상한(AGENT_DAILY_RUN_LIMIT, 없으면 세지 않는다)을 넘으면 429 { reason: "daily_limit" }.
 * 열쇠는 환경값 AGENT_RUNNER_KEY 로만 받는다(파일 · 출력에 쓰지 않는다). 실제 AI · 유료 서비스를 부르지 않는다.
 *   AGENT_RUNNER_KEY=<32자 이상> node --import tsx scripts/agent-remote-preview/fake-runner.ts [포트=60242] [속 서버 포트=60243] [가짜 사이트 포트=60312]
 */
export async function startFakeRunner(options: { key: string; port?: number; innerPort?: number; fakeSitePort?: number; dailyLimit?: number; stepDelayMs?: number }) {
  const PORT = options.port ?? 60242, INNER_PORT = options.innerPort ?? 60243, KEY = options.key, LIMIT = options.dailyLimit ?? Infinity;
  const INNER = `http://127.0.0.1:${INNER_PORT}`;
  if (!usableRunnerKey(KEY)) throw new Error("AGENT_RUNNER_KEY(32자 이상)가 필요해요");
  const inner = await startRunner({ port: INNER_PORT, stepDelayMs: options.stepDelayMs ?? 700, ...(options.fakeSitePort ? { fakeSitePort: options.fakeSitePort } : {}) });
  const ENDED = new Set(["done", "failed", "stopped"]);
  const textVault = (raw: unknown): AgentVault => Object.fromEntries(Object.entries(raw && typeof raw === "object" ? raw as Record<string, unknown> : {}).filter(([name, value]) => /^[a-zA-Z]{1,20}$/.test(name) && typeof value === "string" && value.length <= 200)) as AgentVault;
  const size = (raw: unknown) => { const value = raw && typeof raw === "object" ? raw as Record<string, unknown> : {}; return typeof value.width === "number" && typeof value.height === "number" && value.width >= 320 && value.width <= 480 && value.height >= 480 && value.height <= 900 ? { width: Math.round(value.width), height: Math.round(value.height) } : undefined; };
  const owners = new Map<string, string>();
  const started = new Map<string, number>();
  const innerPost = (path: string, body: unknown = {}) => fetch(`${INNER}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  const server = createServer(async (req, res) => {
    const reply = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
    try {
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`), parts = url.pathname.split("/").filter(Boolean);
      if (req.method === "GET" && url.pathname === "/health") return reply(200, { ok: true });
      if (!runnerKeyMatches(KEY, req.headers[AGENT_KEY_HEADER] as string | undefined)) return reply(401, { error: "unauthorized" });
      let raw = ""; for await (const chunk of req) { raw += chunk; if (raw.length > 50_000) return reply(413, { error: "too large" }); }
      const body = raw ? JSON.parse(raw) as Record<string, unknown> : {};
      if (req.method === "POST" && parts.length === 1 && parts[0] === "runs") {
        const owner = typeof body.owner === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(body.owner) ? body.owner : null;
        if (!owner || typeof body.planId !== "string" || body.recipeId !== "biz-registration") return reply(400, { error: "bad request" });
        const active = [...owners].find(([id, who]) => who === owner && !ENDED.has(inner.state(id)?.status ?? "done"))?.[0];
        if (active) return reply(409, { reason: "owner_active", runId: active });
        if ((started.get(owner) ?? 0) >= LIMIT) return reply(429, { reason: "daily_limit" });
        started.set(owner, (started.get(owner) ?? 0) + 1);
        const id = await inner.createRun("fake", owner, { vault: textVault(body.vault), viewport: size(body.viewport) });
        owners.set(id, owner);
        return reply(200, { runId: id });
      }
      const runId = parts[0] === "runs" ? parts[1] : "", owner = owners.get(runId);
      if (!owner) return reply(404, { error: "not found" });
      if (req.method === "GET" && parts.length === 2) return reply(200, { ...inner.state(runId), owner });
      if (req.method === "POST" && parts[2] === "stop") { await innerPost(`/runs/${runId}/stop`); return reply(200, { ok: true }); }
      // 승인 요청 카드의 답 — 대기 중인 그 요청일 때만 먹고, 아니면 not_pending(작업 서버 core.ts 와 같은 약속)
      if (req.method === "POST" && parts[2] === "answer") {
        const pending = inner.state(runId)?.request;
        if (!pending || pending.status !== "pending" || pending.id !== body.requestId) return reply(200, { ok: false, error: "not_pending" });
        await innerPost(`/runs/${runId}/answer`, body);
        return reply(200, { ok: true });
      }
      reply(404, { error: "not found" });
    } catch { if (!res.headersSent) reply(500, { error: "server error" }); else res.end(); }
  });

  // 손님 기기가 직접 붙는 길 — 입장권(그 작업 · 그 손님 · 만료 전)으로만. 열쇠 머리글은 보지 않는다
  const sockets = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    void (async () => {
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`), parts = url.pathname.split("/").filter(Boolean);
      const runId = parts[0] === "runs" && parts[2] === "live" ? parts[1] : "", owner = owners.get(runId);
      const claims = owner ? await verifyLiveToken(KEY, url.searchParams.get("token") ?? "", { runId }) : null;
      if (!owner || !claims || claims.owner !== owner) { socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n"); socket.destroy(); return; }
      sockets.handleUpgrade(req, socket, head, (ws) => bridge(ws, runId, claims.exp));
    })();
  });
  function bridge(ws: WebSocket, runId: string, exp: number) {
    const abort = new AbortController();
    // 입장권이 만료되면 끊는다 — 손님 기기는 새 입장권을 받아 다시 붙는다
    const expire = setTimeout(() => ws.close(4401, "expired"), Math.max(0, exp * 1000 - Date.now()));
    ws.on("close", () => { clearTimeout(expire); abort.abort(); });
    ws.on("message", (data) => {
      let message: Record<string, unknown>;
      try { message = JSON.parse(String(data)) as Record<string, unknown>; } catch { return; }
      if (message.type === "input") void innerPost(`/runs/${runId}/input`, message.input).catch(() => undefined);
      else if (message.type === "resume") void innerPost(`/runs/${runId}/resume`, { saveLogin: message.saveLogin === true }).catch(() => undefined);
    });
    void (async () => {
      const res = await fetch(`${INNER}/runs/${runId}/events`, { signal: abort.signal });
      const decoder = new TextDecoder(); let buffer = "";
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true });
        for (let cut = buffer.indexOf("\n\n"); cut >= 0; cut = buffer.indexOf("\n\n")) {
          const block = buffer.slice(0, cut); buffer = buffer.slice(cut + 2);
          const event = /^event: (.*)$/m.exec(block)?.[1], payload = /^data: (.*)$/m.exec(block)?.[1];
          if (event && payload && ws.readyState === ws.OPEN) ws.send(`{"event":${JSON.stringify(event)},"data":${payload}}`);
        }
      }
    })().catch(() => undefined).finally(() => { if (ws.readyState === ws.OPEN) ws.close(); });
  }
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(PORT, "127.0.0.1", resolve); });
  return { port: PORT, inner, async close() { for (const ws of sockets.clients) ws.terminate(); server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); await inner.close(); } };
}

// 직접 실행
if (process.argv[1] && /agent-remote-preview\/fake-runner\.ts$/.test(process.argv[1])) {
  const limit = process.env.AGENT_DAILY_RUN_LIMIT ?? "";
  startFakeRunner({ key: process.env.AGENT_RUNNER_KEY ?? "", port: Number(process.argv[2] || 60242), innerPort: Number(process.argv[3] || 60243), ...(process.argv[4] ? { fakeSitePort: Number(process.argv[4]) } : {}), dailyLimit: /^\d+$/.test(limit) ? Number(limit) : undefined }).then((runner) => {
    console.log(`가짜 작업 서버(약속 모양): http://127.0.0.1:${runner.port}`);
    const bye = () => { void runner.close().then(() => process.exit(0)); };
    process.on("SIGINT", bye); process.on("SIGTERM", bye);
  }).catch((error) => { console.error(error instanceof Error ? error.message : "가짜 작업 서버를 시작하지 못했어요"); process.exit(1); });
}
