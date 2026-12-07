import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

/*
 * 앱 자동 시험(scripts/app-e2e/run.sh)이 띄우는 이 Mac 의 시험 서버 — 운영 DB · 실제 AI · 실제 사이트 0.
 *   화면 서버  합성 미리보기(scripts/preview/env.sh — 가짜 AI · 메모리 DB · 합성 로그인)를 next dev 로.
 *             운영 빌드(start.sh)는 이 Mac 의 작업 서버 주소(http://127.0.0.1)를 받지 않아서(lib/agent/remote/config.ts) 넘겨받기 단계가 돌 수 없다.
 *   작업 서버  진짜 작업 서버 코드를 검증 전용 스위치로(대본 두뇌 + 가짜 가게 — scripts/talk-preview/flow-shots.ts 와 같은 설정).
 *             '넘겨받기 시험 화면'은 이 가짜 가게(https://dalbit.example/ → 이 Mac 의 가짜 사이트)에서 나온다.
 *   준비되면 READY_FILE 에 화면 서버 주소를 쓰고, 끌 때(SIGTERM · SIGINT)까지 떠 있는다.
 * 실행: .env.local 이 없고 node_modules 가 진짜 폴더인 복제본(run.sh 가 만든다)에서
 *   APP_PORT=60481 READY_FILE=<파일> node --import tsx scripts/app-e2e/server.ts
 */
const APP_PORT = Number(process.env.APP_PORT || 60481), RUNNER_PORT = APP_PORT + 1, FAKE_PORT = APP_PORT + 2;
const APP = `http://127.0.0.1:${APP_PORT}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const key = randomBytes(32).toString("base64url");
  const data = mkdtempSync(`${tmpdir()}/oneul-app-e2e-`);
  process.env.AGENT_RUNNER_TMP = `${data}/work`;
  const { startRemote } = await import("../agent-runner/remote/main");
  const runner = await startRemote({
    ...process.env, AGENT_RUNNER_KEY: key, AGENT_BRAIN: "scripted", AGENT_VERIFY_FAKE_SITE: "1", AGENT_FAKE_APPROVE: "manual", AGENT_ALLOWED_ORIGINS: APP, AGENT_PORT: String(RUNNER_PORT), AGENT_LISTEN_HOST: "127.0.0.1",
    AGENT_DATA_DIR: `${data}/data`, AGENT_VAULT_KEY: `v1:${randomBytes(32).toString("base64")}`, AGENT_VAULT_API_URL: `${APP}/api/agent/vault`, AGENT_FAKE_SITE_PORT: String(FAKE_PORT), ANTHROPIC_API_KEY: undefined,
    // 미리보기를 끌 때 돌던 일을 기다리지 않는다(내려가기 한도 — core.ts DRAIN)
    AGENT_DRAIN_MAX_MINUTES: "0",
  });
  if (!runner?.fake) throw new Error("작업 서버(검증 전용)가 뜨지 않았어요");
  const command = `source scripts/preview/env.sh && exec node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${APP_PORT}`;
  const app = spawn("bash", ["-c", command], {
    env: { ...process.env, AGENT_RUNNER_URL: `http://127.0.0.1:${RUNNER_PORT}`, AGENT_RUNNER_KEY: key, TALK_ENABLED: "1", SYNTHETIC_TALK_DELAY_MS: process.env.SYNTHETIC_TALK_DELAY_MS || "350" },
    stdio: ["ignore", "inherit", "inherit"],
  });
  let closing = false;
  const close = async (code: number) => {
    if (closing) return; closing = true;
    app.kill("SIGTERM");
    await runner.close().catch(() => undefined);
    rmSync(data, { recursive: true, force: true });
    process.exit(code);
  };
  process.on("SIGTERM", () => void close(0));
  process.on("SIGINT", () => void close(0));
  app.on("exit", (code) => { if (!closing) { console.error(`화면 서버가 멈췄어요(${code})`); void close(1); } });

  const end = Date.now() + 240_000;
  for (;;) {
    const ok = await fetch(`${APP}/api/agent/status`).then((res) => res.ok).catch(() => false);
    if (ok) break;
    if (Date.now() > end) { console.error("화면 서버가 4분 안에 뜨지 않았어요"); return close(1); }
    await sleep(1000);
  }
  // 앱이 열 화면을 한 번씩 불러 둔다(next dev 는 처음 여는 화면을 그때 만든다) — 앱 시험의 기다림 안에 뜨게. 합성 로그인 쿠키로 운영자 화면을 연다
  const cookie = { cookie: "syn_uid=syn-1" };
  for (const path of ["/api/dev/synthetic-login?uid=syn-warm&next=%2Fplan", "/plan/talk", "/plan/explore", "/plan/people", "/plan/files", "/plan/my", "/plan/my/autonomy", "/api/talk/status"]) {
    await fetch(`${APP}${path}`, { headers: cookie, redirect: "manual" }).catch(() => undefined);
  }
  if (process.env.READY_FILE) writeFileSync(process.env.READY_FILE, `${APP}\n`);
  console.log(`[app-e2e] 시험 서버 준비: ${APP} (화면 next dev · 작업 서버 ${RUNNER_PORT} · 가짜 가게 ${FAKE_PORT})`);
}

main().catch((error) => { console.error(error); process.exit(1); });
