import { mkdir, readdir, rm, rmdir } from "node:fs/promises";
import { createServer, type IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { createClaudeBrain } from "../../../lib/agent/run/claude-brain";
import { createScriptedBrain, scriptFor } from "../../../lib/agent/run/scripted-brain";
import type { SealedAccess } from "../../../lib/agent/run/types";
import { keyRingFrom, VAULT_KEY_ENV } from "../../../lib/agent/vault-sealed/crypto";
import { MemorySealedStore, type SealedStore } from "../../../lib/agent/vault-sealed/store";
import { SealedVault } from "../../../lib/agent/vault-sealed/vault";
import { claudeCall } from "../claude-client";
import { FAKE_SITE, FAKE_SITE_PORT, startFakeSite } from "../fake-site";
import { LocalChromeDriver } from "../local-chrome-driver";
import { createWorkspace, WORKSPACE_ROOT } from "../workspace";
import { kstDay, readConfig, RunnerCore, VERIFY_ENV, type Env, type LiveSink } from "./core";
import { dayLedgers, fileSummaries, pruneLedgers } from "./files";

/*
 * 작업 서버(server 모드)를 실제로 띄우는 자리 — HTTP · WebSocket · 크롬 · 디스크를 core.ts 의 규칙에 끼운다.
 * 컨테이너(ops/agent-runner) 안에서 돈다. TLS 는 앞의 nginx 가 끝낸다.
 * 이 파일은 요청 본문 · 화면 프레임 · 손님 입력 · 열쇠 · 입장권을 console · 디스크에 쓰지 않는다.
 */

/**
 * 금고 저장소를 만드는 자리 — 갈아 끼우는 곳은 여기 하나다.
 * 지금은 메모리(프로세스가 내려가면 사라진다). 오늘창업 서버 API 를 거쳐 DB 에 두는 저장소는 다음 조각이다(ops/agent-runner/README.md '금고').
 */
export function createSealedStore(): SealedStore {
  return new MemorySealedStore();
}

/** 컨테이너에서 꼭 필요한 크롬 실행 옵션만 — 위장 옵션은 없다. 샌드박스는 AGENT_CHROME_SANDBOX=off 일 때만 끈다(README '크롬 샌드박스') */
export function chromeArgs(env: Env): string[] {
  // --lang: 창 없는 크롬은 기본이 영어라 사이트가 영어 화면을 줄 수 있다 — 손님의 말(한국어)로 맞춘다
  return ["--lang=ko-KR", ...(env.AGENT_CHROME_SANDBOX === "off" ? ["--no-sandbox"] : [])];
}

/** 금고 열쇠 — 'v1:<base64>' 모양, 또는 값만 있고 버전이 AGENT_VAULT_KEY_VERSION 에 따로 있는 모양 */
async function vaultFrom(env: Env): Promise<{ vault: SealedVault | null; warning?: string }> {
  const raw = env[VAULT_KEY_ENV];
  if (!raw) return { vault: null };
  const version = env.AGENT_VAULT_KEY_VERSION;
  const text = /^v[0-9]{1,6}:/.test(raw) || !version ? raw : `${/^v/.test(version) ? version : `v${version}`}:${raw}`;
  try { return { vault: new SealedVault(createSealedStore(), await keyRingFrom(text)) }; }
  catch { return { vault: null, warning: `${VAULT_KEY_ENV} 모양이 올바르지 않아요 — 로그인 저장(금고)은 꺼 두고 작업만 돌아요` }; }
}

/**
 * 작업 하나의 임시 폴더(브라우저 프로필) — 폴더 이름에 손님 번호를 쓰지 않는다(디스크에 손님 번호가 남지 않게).
 * 지울 때는 작업 폴더를 통째로 지우고, 비었으면 윗폴더도 지운다 — 작업이 없을 때 /work 는 비어 있다.
 */
const WORK_GROUP = "run";
async function runWorkspace(root: string, runId: string) {
  const workspace = await createWorkspace(WORK_GROUP, runId, root);
  return { ...workspace, dispose: async () => { await workspace.dispose(); await rmdir(`${root.replace(/\/+$/, "")}/${WORK_GROUP}`).catch(() => {}); } };
}

/** 크롬이 이 서버에서 뜨는지 한 번 본다 — 샌드박스가 안 켜지는 서버면 여기서 알 수 있다 */
async function chromeStarts(root: string, env: Env): Promise<boolean> {
  const workspace = await runWorkspace(root, "boot-probe");
  const driver = new LocalChromeDriver({ profileDir: workspace.profileDir, extraArgs: chromeArgs(env) });
  try { await driver.open(); await driver.url(); return true; } catch { return false; }
  finally { await driver.close(); await workspace.dispose().catch(() => {}); }
}

const reject = (socket: Duplex, status: number) => { socket.write(`HTTP/1.1 ${status} ${status === 403 ? "Forbidden" : status === 404 ? "Not Found" : status === 429 ? "Too Many Requests" : "Unauthorized"}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); };

export async function startRemote(env: Env = process.env): Promise<{ close(): Promise<void>; port: number } | null> {
  const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
  const read = readConfig(env);
  if (!read.ok) { for (const reason of read.reasons) console.error(`시작하지 않아요: ${reason}`); return null; }
  const { config } = read;
  // 개발용 오류 자세히 보기는 서버에서 쓰지 않는다(AI 서버의 답 글이 로그에 나갈 수 있다)
  delete env.CLAUDE_DEBUG_ERRORS;
  const warnings = [...read.warnings];
  const { vault, warning } = await vaultFrom(env);
  if (warning) warnings.push(warning);
  if (config.verify) console.warn(`\n${"!".repeat(78)}\n!!  검증 전용 스위치 ${VERIFY_ENV}=1 — 가짜 사이트로만 가요. 운영 서버라면 지금 끄세요.\n${"!".repeat(78)}\n`);
  for (const text of warnings) console.warn(`주의: ${text}`);

  const dataDir = env.AGENT_DATA_DIR || "/data";
  const workRoot = WORKSPACE_ROOT;
  // 지난 프로세스가 남긴 브라우저 프로필은 모두 지운다 — 프로필은 작업이 도는 동안에만 있다
  await mkdir(workRoot, { recursive: true });
  for (const name of await readdir(workRoot)) await rm(`${workRoot}/${name}`, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });
  pruneLedgers(dataDir, kstDay(Date.now()));

  if (!await chromeStarts(workRoot, env)) {
    console.error(`시작하지 않아요: 크롬이 뜨지 않아요(${env.AGENT_CHROME_SANDBOX === "off" ? "샌드박스 끔" : "샌드박스 켬 — 이 서버에서 샌드박스가 막혔을 수 있어요. ops/agent-runner/README.md '크롬 샌드박스'"})`);
    return null;
  }
  const fake = config.verify ? await startFakeSite(FAKE_SITE_PORT) : null;
  const call = config.brain === "claude" ? claudeCall() : null;
  const sealedFor = vault ? (owner: string): SealedAccess => vault.forCustomer(owner) : undefined;

  const core = new RunnerCore({
    config, log, ledgerFor: dayLedgers(dataDir), summaries: fileSummaries(dataDir), sealedFor,
    verifyTarget: fake ? { allow: [FAKE_SITE], start: `http://${FAKE_SITE}/` } : undefined,
    async createDriver({ runId, viewport, onFrame }) {
      const workspace = await runWorkspace(workRoot, runId);
      return { driver: new LocalChromeDriver({ profileDir: workspace.profileDir, viewport, onFrame, extraArgs: chromeArgs(env) }), dispose: workspace.dispose };
    },
    createBrain: ({ recipe, allow, start, screen, meter }) => call
      ? createClaudeBrain({ call, meter, allow, start, screen })
      : createScriptedBrain(start ? { start } : scriptFor(recipe)),
  });
  const recovered = core.recover();

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://runner");
    const reply = await core.handle({
      method: req.method ?? "", path: url.pathname, headers: req.headers,
      body: async () => {
        let raw = "";
        for await (const chunk of req as AsyncIterable<Buffer>) { raw += chunk.toString("utf8"); if (raw.length > 20_000) return null; }
        try { return raw ? JSON.parse(raw) as unknown : null; } catch { return null; }
      },
    });
    res.writeHead(reply.status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    res.end(JSON.stringify(reply.body));
  });
  server.headersTimeout = 10_000; server.requestTimeout = 15_000; server.keepAliveTimeout = 5_000; server.maxHeadersCount = 60;

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://runner");
      const auth = await core.authorizeLive({ path: url.pathname, token: url.searchParams.get("token"), origin: req.headers.origin });
      if (!auth.ok) return reject(socket, auth.status);
      sockets.handleUpgrade(req, socket, head, (ws: WebSocket) => {
        const sink: LiveSink = {
          send(message) {
            if (ws.readyState !== ws.OPEN) return;
            // 손님 쪽이 느리면 화면 그림은 건너뛴다(다음 그림이 곧 온다) — 상태는 빠뜨리지 않는다
            if (message.event === "frame" && ws.bufferedAmount > 1_000_000) return;
            ws.send(JSON.stringify(message));
          },
          close(code, reason) { if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) ws.close(code, reason); },
        };
        const session = core.attach(auth.runId, auth.exp, sink);
        ws.on("message", (data, isBinary) => {
          if (isBinary) return;
          let parsed: unknown = null;
          try { parsed = JSON.parse(String(data)); } catch { return; }
          session.onMessage(parsed);
        });
        ws.on("close", () => session.detach());
        ws.on("error", () => session.detach());
      });
    })().catch(() => socket.destroy());
  });

  await new Promise<void>((resolve, rejectListen) => { server.once("error", rejectListen); server.listen(config.port, config.host, resolve); });
  const sweeper = setInterval(() => { core.sweep(); pruneLedgers(dataDir, kstDay(Date.now())); }, 3_600_000);
  sweeper.unref();
  log(`agent runner up mode=server brain=${config.brain} port=${config.port} max=${config.maxConcurrent} vault=${vault ? "on" : "off"} sandbox=${env.AGENT_CHROME_SANDBOX === "off" ? "off" : "on"} verify=${config.verify ? "ON" : "off"} interrupted=${recovered.interrupted}`);

  return {
    port: config.port,
    async close() {
      clearInterval(sweeper);
      await core.shutdown();
      for (const ws of sockets.clients) ws.terminate();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fake?.close();
      await rm(workRoot, { recursive: true, force: true }).catch(() => {});
    },
  };
}
