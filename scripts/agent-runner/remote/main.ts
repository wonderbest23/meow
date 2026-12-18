import { spawnSync } from "node:child_process";
import { lookup } from "node:dns/promises";
import { mkdir, readdir, rm, rmdir, writeFile } from "node:fs/promises";
import { POST_LIMITS } from "../../../lib/agent/run/prepared-post";
import { createServer, type IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import type { IdentityFacts } from "../../../lib/agent/identity";
import { createClaudeBrain } from "../../../lib/agent/run/claude-brain";
import { createScriptedBrain, scriptFor } from "../../../lib/agent/run/scripted-brain";
import { createRequestGate } from "../request-gate";
import type { SealedAccess } from "../../../lib/agent/run/types";
import { keyRingFrom, VAULT_KEY_ENV } from "../../../lib/agent/vault-sealed/crypto";
import { RemoteSealedStore, vaultApiUrl } from "../../../lib/agent/vault-sealed/remote-store";
import { MemorySealedStore, type SealedStore } from "../../../lib/agent/vault-sealed/store";
import { SealedVault } from "../../../lib/agent/vault-sealed/vault";
import { VAULT_LOGIN_ENV, vaultLoginEnabled } from "../../../lib/agent/vault-login/items";
import { saveVaultItemOnRunner } from "../../../lib/agent/vault-login/runner-save";
import { TRANSIT_PRIVATE_ENV, transitPrivateKey } from "../../../lib/agent/vault-login/transit";
import { VAULT_LOG_ENV, vaultLogEnabled } from "../../../lib/agent/vault-log";
import { loggedAccess, loggedSaveIdentity, remoteVaultLog, type VaultLogSink } from "../../../lib/agent/vault-log-access";
import { PhoneKeyManager, phoneCustody } from "../../../lib/agent/vault-phone/runner-keys";
import { ownerAlias } from "../../../lib/agent/remote/token";
import { claudeCall } from "../claude-client";
import { FAKE_SITE_PORT, startFakeSite } from "../fake-site";
import { LocalChromeDriver } from "../local-chrome-driver";
import { createWorkspace, WORKSPACE_ROOT } from "../workspace";
import { DRAIN, kstDay, readConfig, RunnerCore, VERIFY_ENV, type Env, type LiveSink, type RunEventOut } from "./core";
import { startDisplay, wantsHeaded } from "./display";
import { createRtcFactory, readRtcConfig } from "./rtc";
import { readPaymentSwitch } from "../../../lib/agent/run/payment-guard";
import { DEVICE_LIMITS } from "../../../lib/agent/device/protocol";
import { dayLedgers, fileSummaries, pruneLedgers } from "./files";

/*
 * 작업 서버(server 모드)를 실제로 띄우는 자리 — HTTP · WebSocket · 크롬 · 디스크를 core.ts 의 규칙에 끼운다.
 * 컨테이너(ops/agent-runner) 안에서 돈다. TLS 는 앞의 nginx 가 끝낸다.
 * 이 파일은 요청 본문 · 화면 프레임 · 손님 입력 · 열쇠 · 입장권을 console · 디스크에 쓰지 않는다.
 */

export const VAULT_API_URL_ENV = "AGENT_VAULT_API_URL";
/** 손님 기기 → 작업 서버 웹소켓 한 줄의 상한(바이트) */
export const LIVE_MAX_PAYLOAD = 8192;
/**
 * 붙는 통로 고르기 — 기기 안 브라우저 작업에 그것을 돌리는 앱(device=1)이 붙을 때만 기기 답(화면 읽기 · 화면 그림)이 지나는 큰 통로(DEVICE_LIMITS.replyBytes).
 * 그 밖(보기만 하는 화면 · 서버 브라우저 작업)은 LIVE_MAX_PAYLOAD 그대로. 2026-12-07 운영: 기기 답이 8KB 통로에 막혀 통로가 끊기기를 되풀이했다
 */
export function liveDoor(wantsDevice: boolean, deviceRun: boolean): "device" | "plain" { return wantsDevice && deviceRun ? "device" : "plain"; }
/**
 * 금고 저장소를 만드는 자리 — 갈아 끼우는 곳은 여기 하나다.
 *   AGENT_VAULT_API_URL 이 있으면  오늘창업 서버의 금고 API(예: https://oneulstart.com/api/agent/vault)를 거쳐 운영 DB 에 둔다 — 다시 떠도 남는다.
 *                                  작업 서버는 DB 열쇠를 갖지 않는다. 오가는 것은 암호문뿐이고, 잠금은 AGENT_RUNNER_KEY(머리글 x-agent-key)
 *   없으면                         메모리(프로세스가 내려가면 사라진다)
 * 주소 모양이 틀리면 null — 시작하지 않는다(https 만. 검증 전용 스위치에서만 http).
 */
export function createSealedStore(env: Env = {}): { store: SealedStore; kind: "remote" | "memory" } | null {
  const raw = env[VAULT_API_URL_ENV];
  if (!raw) return { store: new MemorySealedStore(), kind: "memory" };
  const url = vaultApiUrl(raw, env[VERIFY_ENV] === "1");
  return url && env.AGENT_RUNNER_KEY ? { store: new RemoteSealedStore({ url, key: env.AGENT_RUNNER_KEY }), kind: "remote" } : null;
}

/** 금고 사용 기록을 보낼 곳 — 금고 API 와 같은 주소 아래 /log(AGENT_VAULT_API_URL + 같은 열쇠). 주소가 없으면 null */
export function createVaultLogSink(env: Env = {}, fetcher?: typeof fetch): VaultLogSink | null {
  const url = vaultApiUrl(env[VAULT_API_URL_ENV], env[VERIFY_ENV] === "1");
  return url && env.AGENT_RUNNER_KEY ? remoteVaultLog({ url, key: env.AGENT_RUNNER_KEY, ...(fetcher ? { fetch: fetcher } : {}) }) : null;
}

export const EVENT_API_URL_ENV = "AGENT_EVENT_API_URL";
/**
 * 작업 상태가 바뀌었다고 오늘창업 서버에 알리는 길 — AGENT_EVENT_API_URL(예: https://oneulstart.com/api/agent/runs)이 있으면 POST <주소>/<작업 번호>/event.
 * 잠금은 금고 API 와 같은 AGENT_RUNNER_KEY(머리글 x-agent-key). 없으면 알리지 않는다. 모양이 틀리면 알리지 않고 경고만 한다(작업은 돈다).
 * 한 번만 보내고(5초) 기다리지 않는다. 로그에는 작업 번호와 상태 번호만.
 */
export function createEventPoster(env: Env, log: (line: string) => void, fetcher: typeof fetch = fetch): { notify?: (event: RunEventOut) => void; warning?: string } {
  const raw = env[EVENT_API_URL_ENV];
  if (!raw) return {};
  const url = vaultApiUrl(raw, env[VERIFY_ENV] === "1");
  const key = env.AGENT_RUNNER_KEY;
  if (!url || !key) return { warning: `${EVENT_API_URL_ENV} 모양이 올바르지 않아요(https 주소 — 예: https://oneulstart.com/api/agent/runs) — 작업 알림은 꺼 두고 작업만 돌아요` };
  return {
    notify(event) {
      void fetcher(`${url}/${encodeURIComponent(event.runId)}/event`, {
        method: "POST", headers: { "content-type": "application/json", "x-agent-key": key }, body: JSON.stringify(event.body),
        redirect: "manual", signal: AbortSignal.timeout(5000),
      }).then((res) => { if (res.status !== 200) log(`event post ${res.status} run=${event.runId}`); }, () => log(`event post failed run=${event.runId}`));
    },
  };
}

/** 컨테이너에서 꼭 필요한 크롬 실행 옵션만 — 위장 옵션은 없다(화면 있는 크롬으로 띄울 때도 같다 — 더하는 옵션이 없다). 샌드박스는 AGENT_CHROME_SANDBOX=off 일 때만 끈다(README '크롬 샌드박스') */
export function chromeArgs(env: Env): string[] {
  // --lang: 창 없는 크롬은 기본이 영어라 사이트가 영어 화면을 줄 수 있다 — 손님의 말(한국어)로 맞춘다
  return ["--lang=ko-KR", ...(env.AGENT_CHROME_SANDBOX === "off" ? ["--no-sandbox"] : [])];
}

/**
 * 휴대폰 금고 열쇠 관리자 — PHONE_VAULT_ENABLED 와 신원 키(AGENT_RUNNER_IDENTITY_KEY, X25519 비밀키 32바이트 base64)가 있을 때만.
 * 신원 키의 공개키는 앱 안 허용 목록(mobile/ios/App/App/OneulVaultPlugin.swift RUNNER_SEAL_KEYS)에 올라가야 앱이 허락을 보낸다.
 */
export function phoneKeysFrom(env: Env, runnerKey: string | undefined): { keys: PhoneKeyManager | null; warning?: string } {
  if (!env.PHONE_VAULT_ENABLED?.trim() || env.PHONE_VAULT_ENABLED.trim() === "0") return { keys: null };
  const raw = env.AGENT_RUNNER_IDENTITY_KEY?.trim();
  const bytes = raw && /^[A-Za-z0-9+/]{43}=$/.test(raw) ? Buffer.from(raw, "base64") : null;
  if (!bytes || bytes.length !== 32 || !runnerKey) return { keys: null, warning: "AGENT_RUNNER_IDENTITY_KEY 모양이 올바르지 않아요 — 휴대폰 금고는 꺼 두고 돌아요" };
  return { keys: new PhoneKeyManager(bytes, env.AGENT_RUNNER_NODE_ID?.trim() || "seoul-1", (userId) => ownerAlias(runnerKey, userId)) };
}

/** 금고 열쇠 — 'v1:<base64>' 모양, 또는 값만 있고 버전이 AGENT_VAULT_KEY_VERSION 에 따로 있는 모양 */
async function vaultFrom(env: Env, store: SealedStore, phone: PhoneKeyManager | null = null): Promise<{ vault: SealedVault | null; warning?: string }> {
  const raw = env[VAULT_KEY_ENV];
  if (!raw) return { vault: null };
  const version = env.AGENT_VAULT_KEY_VERSION;
  const text = /^v[0-9]{1,6}:/.test(raw) || !version ? raw : `${/^v/.test(version) ? version : `v${version}`}:${raw}`;
  try { return { vault: new SealedVault(store, await keyRingFrom(text), undefined, phone ? phoneCustody(phone) : null) }; }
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
  const driver = new LocalChromeDriver({ profileDir: workspace.profileDir, headless: !wantsHeaded(env), extraArgs: chromeArgs(env) });
  try { await driver.open(); await driver.url(); return true; } catch { return false; }
  finally { await driver.close(); await workspace.dispose().catch(() => {}); }
}

const reject = (socket: Duplex, status: number) => { socket.write(`HTTP/1.1 ${status} ${status === 403 ? "Forbidden" : status === 404 ? "Not Found" : status === 429 ? "Too Many Requests" : "Unauthorized"}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); socket.destroy(); };

export async function startRemote(env: Env = process.env): Promise<{ close(): Promise<void>; /** close() 가 늦어도 이 시간 안에는 내려간다(내려가기 한도 + 정리 여유 — core.ts DRAIN) */ closeWithinMs: number; port: number; fake: Awaited<ReturnType<typeof startFakeSite>> | null } | null> {
  const log = (line: string) => console.log(`${new Date().toISOString()} ${line}`);
  const read = readConfig(env);
  if (!read.ok) { for (const reason of read.reasons) console.error(`시작하지 않아요: ${reason}`); return null; }
  const { config } = read;
  // 개발용 오류 자세히 보기는 서버에서 쓰지 않는다(AI 서버의 답 글이 로그에 나갈 수 있다)
  delete env.CLAUDE_DEBUG_ERRORS;
  const warnings = [...read.warnings];
  const sealedStore = createSealedStore(env);
  if (!sealedStore) { console.error(`시작하지 않아요: ${VAULT_API_URL_ENV} 모양이 올바르지 않아요(https 주소 — 예: https://oneulstart.com/api/agent/vault)`); return null; }
  const phone = phoneKeysFrom(env, config.runnerKey);
  if (phone.warning) warnings.push(phone.warning);
  const { vault, warning } = await vaultFrom(env, sealedStore.store, phone.keys);
  if (warning) warnings.push(warning);
  const events = createEventPoster(env, log);
  if (events.warning) warnings.push(events.warning);
  // 실시간 영상(WebRTC) — 기본 꺼짐. 켜도 모양이 틀리거나 ffmpeg 가 없으면 끄고 경고만(손님 기기는 JPEG 로 본다)
  const rtcConfig = readRtcConfig(env);
  if (rtcConfig.why) warnings.push(`${rtcConfig.why} 모양이 올바르지 않아 실시간 영상을 껐어요(JPEG 화면만)`);
  if (rtcConfig.enabled && spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status !== 0) { rtcConfig.enabled = false; warnings.push("ffmpeg 가 없어 실시간 영상을 껐어요(JPEG 화면만)"); }
  if (rtcConfig.enabled && !rtcConfig.publicIp) warnings.push("AGENT_RTC_PUBLIC_IP 가 없어요 — 서버 밖의 손님 기기는 실시간 영상이 서지 않고 JPEG 로 봐요");
  const createRtc = createRtcFactory(rtcConfig);
  if (vault && sealedStore.kind === "memory") warnings.push(`${VAULT_API_URL_ENV} 가 없어요 — 저장한 로그인은 메모리에만 있고 다시 뜨면 사라져요`);
  // 화면 있는 보통 크롬(AGENT_CHROME_HEADLESS=0) — 서버에는 모니터가 없으니 가상 화면을 먼저 띄운다
  const headed = wantsHeaded(env);
  const display = headed ? await startDisplay(env) : null;
  if (headed && !display) { console.error("시작하지 않아요: 가상 화면(Xvfb)이 뜨지 않아요 — AGENT_CHROME_HEADLESS=0 을 빼면 창 없는 크롬으로 돌아요"); return null; }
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
    await display?.stop();
    return null;
  }
  // 검증 전용 가짜 사이트의 포트 — 이 Mac 에서 다른 작업과 겹치지 않게 바꿀 수 있다(컨테이너 안에서는 기본값)
  const fakePort = config.verify && /^\d{4,5}$/.test(env.AGENT_FAKE_SITE_PORT ?? "") ? Number(env.AGENT_FAKE_SITE_PORT) : FAKE_SITE_PORT;
  const fakeHost = `127.0.0.1:${fakePort}`;
  // 검증 전용: AGENT_FAKE_APPROVE=manual 이면 가짜 간편인증이 저절로 승인되지 않는다(시험이 fake.approve() 로 승인한다)
  const fake = config.verify ? await startFakeSite(fakePort, "plain", { autoApprove: env.AGENT_FAKE_APPROVE !== "manual" }) : null;
  const call = config.brain === "claude" ? claudeCall() : null;
  // 금고 사용 기록(AGENT_VAULT_LOG_ENABLED=1 · 기본 꺼짐) — 값을 쓰기 전에 오늘창업 서버에 한 줄, 못 남기면 금고를 쓰지 않는다(lib/agent/vault-log-access.ts)
  const vaultLog = vault ? createVaultLogSink(env) : null;
  if (vault && vaultLogEnabled(env) && !vaultLog) console.warn(`주의: ${VAULT_LOG_ENV}=1 인데 ${VAULT_API_URL_ENV} 가 없어요 — 사용 기록을 남길 곳이 없어 금고를 쓰지 않아요`);
  const sealedFor = vault ? (owner: string, runId?: string): SealedAccess => {
    const access = vault.forCustomer(owner);
    if (!vaultLogEnabled(env)) return access;
    return loggedAccess(access, vaultLog ?? (async () => { throw new Error("no log"); }), { owner, runId: runId ?? null });
  } : undefined;
  // 금고형 로그인 — 스위치(AGENT_VAULT_LOGIN_ENABLED=1) · 금고 · 상자 여는 개인키(AGENT_VAULT_TRANSIT_KEY)가 모두 있을 때만 받는다
  let transitKey: CryptoKey | null = null;
  if (vault && vaultLoginEnabled(env)) {
    try { transitKey = await transitPrivateKey(env[TRANSIT_PRIVATE_ENV]); }
    catch { console.warn(`${TRANSIT_PRIVATE_ENV} 가 없거나 모양이 올바르지 않아요 — ${VAULT_LOGIN_ENV} 를 켰지만 금고형 로그인은 받지 않아요`); }
  }

  // 주소 규칙 — 글자(https 공개 주소만) + 이름 풀이(내부 주소로 풀리는 이름은 막는다). 검증 전용 스위치에서는 가짜 사이트(내 컴퓨터)만 더 열린다
  const gate = { local: fake ? [fakeHost] : [], self: [...(config.selfHosts ?? []), ...config.allowedOrigins.map((origin) => origin.replace(/^https?:\/\//, "").replace(/:\d+$/, "")).filter((host) => host.includes(".") && !/^[\d.]+$/.test(host))] };
  const resolveHost = async (host: string) => (await lookup(host, { all: true })).map((item) => item.address);
  // 문서 요청 문지기 — 공개 사이트의 http 이동은 https 로 올리고, 이름 풀이 실패는 30초만 기억한다(scripts/agent-runner/request-gate.ts)
  const allowRequest = createRequestGate({ gate, resolveHost });

  const core = new RunnerCore({
    config, log, ledgerFor: dayLedgers(dataDir), summaries: fileSummaries(dataDir), sealedFor, ...(phone.keys ? { phoneKeys: phone.keys } : {}), resolveHost,
    // 본인확인 정보 — 금고가 켜져 있을 때만 받는다(잠그는 열쇠는 이 서버에만 있다)
    ...(vault ? { saveIdentity: (() => {
      const save = async (owner: string, facts: IdentityFacts) => { await vault.putIdentity(owner, facts); };
      return vaultLogEnabled(env) ? loggedSaveIdentity(save, vaultLog ?? (async () => { throw new Error("no log"); })) : save;
    })() } : {}),
    ...(vault && transitKey ? { saveVaultItem: (owner: string, item: unknown) => saveVaultItemOnRunner(vault, transitKey!, owner, item) } : {}),
    // 카드 값은 먼저 그 일의 메모리 금고에(같은 상자 · 같은 개인키) — 사이트가 로그인을 받아 주면 위 saveVaultItem 으로 저장(lib/agent/vault-login/trial.ts)
    ...(vault && transitKey ? { openVaultItem: (into: SealedVault, owner: string, item: unknown) => saveVaultItemOnRunner(into, transitKey!, owner, item) } : {}),
    verifyTarget: fake ? { allow: [fakeHost], start: `http://${fakeHost}/` } : undefined,
    ...(events.notify ? { notify: events.notify } : {}),
    ...(createRtc ? { createRtc } : {}),
    // 결제 지킴이 — 기본 꺼짐(AGENT_PAYMENT_GUARD=1 만 켬)
    ...(readPaymentSwitch(env) ? { paymentGuard: true } : {}),
    async createDriver({ runId, viewport, onFrame, onGone, onBlocked }) {
      const workspace = await runWorkspace(workRoot, runId);
      // 막은 문서 요청은 기록 한 줄(호스트 + 경로 + 까닭 — 쿼리 · 값 없이) + 일의 상태 글로(core → runner.pageBlocked)
      const blocked = (where: { host: string; path: string; why: string }) => { log(`document blocked run=${runId} host=${where.host} path=${where.path} why=${where.why}`); onBlocked?.(where.why); };
      return { driver: new LocalChromeDriver({ profileDir: workspace.profileDir, viewport, onFrame, onGone, onBlocked: blocked, headless: !headed, extraArgs: chromeArgs(env), allowRequest }), dispose: workspace.dispose, filesDir: workspace.dir };
    },
    // 준비된 게시물의 사진 — 주소 모양(우리 보관소 · https · .jpg)은 core 의 cleanPost 가 이미 봤다. 여기서는 다른 곳으로 넘기지 않기 · 크기 상한 · JPEG 머리 두 바이트만
    ...(config.postHosts?.length ? { fetchPostFile: async (url: string, into: string) => {
      const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(20_000) });
      if (!res.ok || Number(res.headers.get("content-length") ?? 0) > POST_LIMITS.fileBytesMax) return false;
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length < 4 || bytes.length > POST_LIMITS.fileBytesMax || bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
      await writeFile(into, bytes, { mode: 0o600 });
      return true;
    } } : {}),
    // 작업 설명서는 참고 메모 — 자유 과제에는 없다(두뇌는 목표와 시작 주소로 돈다)
    createBrain: ({ recipe, allow, start, screen, meter, onTrace }) => call
      ? createClaudeBrain({ call, meter, allow, start, screen, ...(onTrace ? { onTrace } : {}) })
      : createScriptedBrain(start ? { start } : recipe ? scriptFor(recipe) : {}),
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

  // 손님 기기에서 오는 한 줄의 상한 — 붙여넣기 1000자(한글 3바이트) + 모양이 들어가는 크기(lib/agent/remote/input.ts)
  const sockets = new WebSocketServer({ noServer: true, maxPayload: LIVE_MAX_PAYLOAD, perMessageDeflate: false });
  const deviceSockets = new WebSocketServer({ noServer: true, maxPayload: DEVICE_LIMITS.replyBytes, perMessageDeflate: false });
  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://runner");
      const auth = await core.authorizeLive({ path: url.pathname, token: url.searchParams.get("token"), origin: req.headers.origin });
      if (!auth.ok) return reject(socket, auth.status);
      const door = liveDoor(url.searchParams.get("device") === "1", core.deviceRun(auth.runId)) === "device" ? deviceSockets : sockets;
      door.handleUpgrade(req, socket, head, (ws: WebSocket) => {
        const sink: LiveSink = {
          send(message) {
            if (ws.readyState !== ws.OPEN) return;
            // 손님 쪽이 느리면 화면 그림은 건너뛴다(다음 그림이 곧 온다) — 상태는 빠뜨리지 않는다
            if (message.event === "frame" && ws.bufferedAmount > 1_000_000) return;
            ws.send(JSON.stringify(message));
          },
          close(code, reason) { if (ws.readyState === ws.OPEN || ws.readyState === ws.CONNECTING) ws.close(code, reason); },
          // 이진 그림(frames=bin 을 알린 기기) — 흐름 조절은 core 의 그림 문이 한다(확인 안 된 64KB 넘으면 최신 한 장만)
          binary(bytes) { if (ws.readyState === ws.OPEN) ws.send(bytes, { binary: true }); },
        };
        // device=1: 기기 안 브라우저를 돌릴 수 있는 앱(lib/agent/device) — 기기 작업이면 엔진의 걸음을 이 기기가 실행한다
        const wants = { frames: url.searchParams.get("frames"), view: url.searchParams.get("view"), device: url.searchParams.get("device") === "1" };
        const session = core.attach(auth.runId, auth.exp, sink, wants.frames === "bin" ? { bin: true, view: wants.view !== "0", device: wants.device } : wants.device ? { bin: false, view: true, device: true } : undefined);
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
  log(`agent runner up mode=server brain=${config.brain} port=${config.port} max=${config.maxConcurrent} vault=${vault ? sealedStore.kind : "off"} events=${events.notify ? "on" : "off"} chrome=${headed ? "headed" : "headless"} sandbox=${env.AGENT_CHROME_SANDBOX === "off" ? "off" : "on"} verify=${config.verify ? "ON" : "off"} rtc=${createRtc ? `on ports=${rtcConfig.ports.join("-")}` : "off"} interrupted=${recovered.interrupted}`);

  return {
    port: config.port, fake,
    closeWithinMs: (config.drainMaxMs ?? 0) + DRAIN.exitMarginMs,
    async close() {
      clearInterval(sweeper);
      // 새 일은 받지 않고 돌던 일이 끝나기를 한도까지 기다린다 — 그동안 HTTP · 화면 통로는 그대로 열려 있다(답 · 넘겨받기 · 상태 조회)
      await core.drain();
      for (const ws of [...sockets.clients, ...deviceSockets.clients]) ws.terminate();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await fake?.close();
      await display?.stop();
      await rm(workRoot, { recursive: true, force: true }).catch(() => {});
    },
  };
}
