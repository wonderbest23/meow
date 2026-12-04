import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { findRecipe } from "../../lib/agent/recipes";
import { AgentRun, type RunLimits } from "../../lib/agent/run/runner";
import { cleanAnswer } from "../../lib/agent/run/requests";
import { createScriptedBrain, scriptFor } from "../../lib/agent/run/scripted-brain";
import type { Brain, HumanInput, RunState } from "../../lib/agent/run/types";
import type { AgentVault } from "../../lib/agent/types";
import { ephemeralKeyRing, keyRingFrom, VAULT_KEY_ENV } from "../../lib/agent/vault-sealed/crypto";
import { MemorySealedStore } from "../../lib/agent/vault-sealed/store";
import { SealedVault } from "../../lib/agent/vault-sealed/vault";
import { FAKE_SITE, FAKE_SITE_PORT, startFakeSite, type FakeVariant } from "./fake-site";
import { LocalChromeDriver, type Frame64 } from "./local-chrome-driver";
import { createWorkspace } from "./workspace";

/*
 * 이 Mac 에서 도는 개발용 에이전트 서버 — 운영에 배포되지 않는다(scripts/ 안, 앱 코드가 import 하지 않는다).
 *   POST /runs {demo, customer}      작업 시작 → { id }
 *   GET  /runs/:id                   지금 상태
 *   GET  /runs/:id/events            상태 · 화면 프레임 · 입력칸 자리(SSE). 끊었다가 다시 붙으면 지금 상태부터 다시 받는다
 *   POST /runs/:id/input             넘겨받기 입력(사람이 필요한 순간에만) — 좌표는 0~1 비율
 *   POST /runs/:id/resume {saveLogin} 넘겨받기 끝 · POST /runs/:id/stop 중지
 *   GET  /vault?customer= · DELETE /vault/:id?customer=   저장한 로그인 보기(겉모습만) · 지우기
 * 작업은 이 프로세스에서 돈다 — 손님 화면이 끊겨도 계속 간다.
 * 프레임과 손님 입력은 메모리로만 지나간다. 이 파일은 요청 본문 · 프레임을 console · 디스크에 쓰지 않는다.
 * 127.0.0.1 에서만 듣는다. 운영으로 갈 때는 손님 인증(누구의 작업인가)이 이 자리에 붙어야 한다.
 */
export const RUNNER_PORT = 60311;
const ORIGIN_OK = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

/** 시연에 쓰는 손님 사업 정보(지어낸 예시 — 실제 손님 정보 아님) */
export const DEMO_VAULT: AgentVault = { bizName: "달빛 반찬", industry: "반찬 제조 · 온라인 판매", items: "수제 반찬 세트", address: "서울 마포구 시험로 12, 3층", premises: "home", openDate: "2027-01-15", employees: "0명(혼자)", mallName: "달빛 반찬 스토어", mallUrl: "https://example.com/dalbit" };

type Demo = "fake" | "hometax";
type Live = { run: AgentRun; driver: LocalChromeDriver; listeners: Set<ServerResponse>; customer: string; fieldsTimer: NodeJS.Timeout | null; lastFields: string };

export type BrainContext = { id: string; allow: readonly string[]; /** 처음 열 주소(가짜 사이트일 때) */ start?: string; screen: { width: number; height: number } };
export type RunnerOptions = {
  port?: number; stepDelayMs?: number; fakeSite?: boolean; fakeVariant?: FakeVariant;
  /** 가짜 신청 사이트 포트(기본 60312) — 여러 시험이 한 컴퓨터에서 같이 돌 때 겹치지 않게 */
  fakeSitePort?: number;
  /** 두뇌 갈아 끼우기 — 기본은 대본 */
  brain?: (demo: Demo, context: BrainContext) => Brain;
  /** 손님 사업 정보(기본은 시연용) · 걸음 · 시간 상한 */
  vault?: AgentVault; limits?: Partial<RunLimits>;
};

export async function startRunner(options: RunnerOptions = {}) {
  const port = options.port ?? RUNNER_PORT;
  const runs = new Map<string, Live>();
  // 금고 열쇠: 환경 바인딩이 있으면 그것, 없으면 이 프로세스 안에서만 사는 임시 열쇠(끄면 저장한 로그인도 사라진다)
  const ring = process.env[VAULT_KEY_ENV] ? await keyRingFrom(process.env[VAULT_KEY_ENV]) : await ephemeralKeyRing();
  const vault = new SealedVault(new MemorySealedStore(), ring);
  const fakeSite = options.fakeSitePort ? `127.0.0.1:${options.fakeSitePort}` : FAKE_SITE;
  const fake = options.fakeSite === false ? null : await startFakeSite(options.fakeSitePort ?? FAKE_SITE_PORT, options.fakeVariant);

  const send = (res: ServerResponse, event: string, data: unknown) => { res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };
  const broadcast = (live: Live, event: string, data: unknown) => { for (const res of live.listeners) send(res, event, data); };

  /** 사람이 필요한 동안만 입력칸 자리를 알려 준다 — 카드가 그 자리를 누르면 휴대폰 키보드를 띄운다 */
  function watchFields(live: Live, state: RunState) {
    if (state.status === "needs_human" && !live.fieldsTimer) {
      const tick = async () => {
        const rects = await live.driver.editableRects().catch(() => []);
        const text = JSON.stringify(rects);
        if (text !== live.lastFields) { live.lastFields = text; broadcast(live, "fields", rects); }
      };
      live.fieldsTimer = setInterval(() => void tick(), 500);
      void tick();
    } else if (state.status !== "needs_human" && live.fieldsTimer) {
      clearInterval(live.fieldsTimer); live.fieldsTimer = null; live.lastFields = "";
      broadcast(live, "fields", []);
    }
  }

  /** given: 이 작업에만 쓸 사업 정보 · 화면 크기 — 약속 모양의 가짜 작업 서버(scripts/agent-remote-preview)가 받은 것을 그대로 넘긴다 */
  async function createRun(demo: Demo, customer: string, given: { vault?: AgentVault; viewport?: { width: number; height: number } } = {}): Promise<string> {
    const recipe = findRecipe("biz-registration")!;
    const id = `run-${randomBytes(6).toString("hex")}`;
    const workspace = await createWorkspace(customer, id);
    const live = { listeners: new Set<ServerResponse>(), customer, fieldsTimer: null, lastFields: "" } as unknown as Live;
    live.driver = new LocalChromeDriver({ profileDir: workspace.profileDir, onFrame: (frame: Frame64) => broadcast(live, "frame", frame), ...(given.viewport ? { viewport: given.viewport } : {}) });
    const script = demo === "fake" ? { start: `http://${fakeSite}/` } : scriptFor(recipe);
    const allow = demo === "fake" ? [fakeSite] : ["hometax.go.kr"];
    live.run = new AgentRun({
      id, recipe, vault: given.vault ?? options.vault ?? DEMO_VAULT, driver: live.driver, brain: options.brain?.(demo, { id, allow, start: script.start, screen: live.driver.size }) ?? createScriptedBrain(script),
      allow, limits: options.limits,
      sealed: vault.forCustomer(customer), stepDelayMs: options.stepDelayMs ?? 700,
      onChange: (state) => { broadcast(live, "state", state); watchFields(live, state); },
      // 끝나면 프로필 · 작업 폴더를 지운다. 로그인 상태는 손님이 동의했을 때만 금고에 남는다
      onEnd: async () => { if (live.fieldsTimer) clearInterval(live.fieldsTimer); await workspace.dispose().catch(() => {}); },
    });
    runs.set(id, live);
    void live.run.start();
    return id;
  }

  async function json(req: IncomingMessage): Promise<Record<string, unknown>> {
    let raw = "";
    for await (const chunk of req) { raw += chunk; if (raw.length > 20_000) throw new Error("too large"); }
    try { const parsed: unknown = raw ? JSON.parse(raw) : {}; return parsed && typeof parsed === "object" ? parsed as Record<string, unknown> : {}; } catch { return {}; }
  }
  const safeCustomer = (value: unknown) => (typeof value === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(value) ? value : "demo-customer");

  /** 비율 좌표(0~1)를 화면 픽셀로 — 모양이 틀린 입력은 버린다 */
  function toHumanInput(body: Record<string, unknown>, size: { width: number; height: number }): HumanInput | null {
    const unit = (value: unknown) => (typeof value === "number" && value >= 0 && value <= 1 ? value : null);
    if (body.type === "tap") { const x = unit(body.x), y = unit(body.y); return x === null || y === null ? null : { type: "tap", x: Math.round(x * size.width), y: Math.round(y * size.height) }; }
    if (body.type === "text") return typeof body.text === "string" && body.text.length > 0 && body.text.length <= 200 ? { type: "text", text: body.text } : null;
    if (body.type === "key") return typeof body.key === "string" && body.key.length <= 20 ? { type: "key", key: body.key } : null;
    if (body.type === "scroll") { const x = unit(body.x) ?? 0.5, y = unit(body.y) ?? 0.5; const dx = typeof body.dx === "number" && Math.abs(body.dx) <= 5000 ? body.dx : 0; return typeof body.dy === "number" && Math.abs(body.dy) <= 5000 ? { type: "scroll", dy: body.dy, dx, x: Math.round(x * size.width), y: Math.round(y * size.height) } : null; }
    return null;
  }

  const server: Server = createServer(async (req, res) => {
    const origin = req.headers.origin ?? "";
    const cors: Record<string, string> = ORIGIN_OK.test(origin) ? { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type", "access-control-allow-methods": "GET,POST,DELETE,OPTIONS", vary: "origin" } : {};
    const reply = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...cors }); res.end(JSON.stringify(body)); };
    try {
      // 다른 사이트의 화면이 이 서버를 부르지 못하게 — 내 컴퓨터의 화면만
      if (origin && !ORIGIN_OK.test(origin)) return reply(403, { error: "forbidden" });
      if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
      const parts = url.pathname.split("/").filter(Boolean);
      if (req.method === "GET" && url.pathname === "/health") return reply(200, { ok: true, runs: runs.size });
      if (req.method === "POST" && url.pathname === "/runs") {
        const body = await json(req);
        return reply(200, { id: await createRun(body.demo === "hometax" ? "hometax" : "fake", safeCustomer(body.customer)) });
      }
      if (parts[0] === "vault") {
        const customer = safeCustomer(url.searchParams.get("customer"));
        if (req.method === "GET" && parts.length === 1) return reply(200, { items: await vault.refs(customer) });
        if (req.method === "DELETE" && parts.length === 2) return reply(200, { removed: await vault.remove(customer, parts[1]) });
        if (req.method === "DELETE" && parts.length === 1) return reply(200, { removed: await vault.removeAll(customer) });
      }
      const live = parts[0] === "runs" && parts[1] ? runs.get(parts[1]) : undefined;
      if (!live) return reply(404, { error: "not found" });
      if (req.method === "GET" && parts.length === 2) return reply(200, live.run.state);
      if (req.method === "GET" && parts[2] === "events") {
        res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive", ...cors });
        send(res, "state", live.run.state);
        if (live.driver.lastFrame) send(res, "frame", live.driver.lastFrame);
        if (live.lastFields) send(res, "fields", JSON.parse(live.lastFields));
        live.listeners.add(res);
        // 손님이 끊어도 작업은 그대로 돈다 — 듣는 사람 목록에서만 뺀다
        req.on("close", () => live.listeners.delete(res));
        return;
      }
      if (req.method === "POST" && parts[2] === "input") {
        const input = toHumanInput(await json(req), live.driver.size);
        if (!input) return reply(400, { error: "bad input" });
        return (await live.run.humanInput(input)) ? reply(200, { ok: true }) : reply(409, { error: "not waiting" });
      }
      if (req.method === "POST" && parts[2] === "answer") { const body = await json(req); const answer = cleanAnswer(body.answer); if (typeof body.requestId === "string" && answer) void live.run.answer(body.requestId, answer, { saveLogin: body.saveLogin === true }); return reply(200, { ok: true }); }
      if (req.method === "POST" && parts[2] === "resume") { const body = await json(req); void live.run.resume({ saveLogin: body.saveLogin === true }); return reply(200, { ok: true }); }
      if (req.method === "POST" && parts[2] === "stop") { void live.run.stop(); return reply(200, { ok: true }); }
      reply(404, { error: "not found" });
    } catch {
      // 오류 내용은 내보내지 않는다(요청 본문이 섞였을 수 있다)
      if (!res.headersSent) reply(500, { error: "server error" }); else res.end();
    }
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(port, "127.0.0.1", resolve); });

  return {
    port, vault, fake, runs, createRun,
    state: (id: string) => runs.get(id)?.run.state ?? null,
    async close() {
      for (const live of runs.values()) { for (const res of live.listeners) res.end(); await live.run.stop().catch(() => {}); }
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fake?.close();
    },
  };
}

// 직접 실행: node --import tsx scripts/agent-runner/server.ts
if (process.argv[1] && /agent-runner\/server\.ts$/.test(process.argv[1])) {
  startRunner().then((runner) => {
    console.log(`에이전트 서버: http://127.0.0.1:${runner.port}  ·  가짜 신청 사이트: http://127.0.0.1:${FAKE_SITE_PORT}`);
    console.log("화면: 개발 서버를 띄운 뒤 /dev/agent-run 을 연다. 끄려면 Ctrl+C");
    const bye = () => { void runner.close().then(() => process.exit(0)); };
    process.on("SIGINT", bye); process.on("SIGTERM", bye);
  }).catch(() => { console.error("에이전트 서버를 시작하지 못했어요(포트 60311 · 60312 를 다른 프로그램이 쓰고 있는지 확인)"); process.exit(1); });
}
