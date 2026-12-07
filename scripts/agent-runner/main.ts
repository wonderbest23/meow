import { RUNNER_MODE_ENV } from "./remote/core";

/*
 * 작업 서버를 띄우는 하나뿐인 입구 — 환경값 AGENT_RUNNER_MODE 로 고른다.
 *   dev(기본)  이 Mac 의 개발용 서버(server.ts): 127.0.0.1 전용 · 열쇠 없음 · 가짜 사이트 · 대본 두뇌. 지금까지와 같다
 *   server     실제 서버용(remote/): 열쇠 · 입장권 · 상한 · 비용 장부. 열쇠가 없거나 짧으면, Claude 열쇠가 없으면 시작하지 않는다
 *   node --import tsx scripts/agent-runner/main.ts
 */
async function main() {
  const mode = process.env[RUNNER_MODE_ENV] ?? "dev";
  if (mode !== "dev" && mode !== "server") { console.error(`${RUNNER_MODE_ENV} 는 dev 또는 server 예요`); process.exit(78); }
  let close: () => Promise<void>;
  // 정리가 걸려도 이 시간 안에는 내려간다 — 개발 모드 10초, server 모드는 내려가기 한도 + 정리 여유(remote/core.ts DRAIN · compose stop_grace_period 보다 짧다)
  let within = 10_000;
  if (mode === "server") {
    const { startRemote } = await import("./remote/main");
    const remote = await startRemote();
    // 78: 설정이 틀려 시작하지 않음 — 다시 띄워도 같으므로 로그에서 까닭을 보고 고친다
    if (!remote) process.exit(78);
    close = remote.close;
    within = remote.closeWithinMs;
  } else {
    const { startRunner } = await import("./server");
    const runner = await startRunner();
    console.log(`에이전트 서버(개발 모드): http://127.0.0.1:${runner.port} — 끄려면 Ctrl+C`);
    close = runner.close;
  }
  let closing = false;
  const bye = () => {
    if (closing) return;
    closing = true;
    setTimeout(() => process.exit(1), within).unref();
    void close().then(() => process.exit(0), () => process.exit(1));
  };
  process.on("SIGINT", bye); process.on("SIGTERM", bye);
}

main().catch(() => { console.error("에이전트 서버를 시작하지 못했어요"); process.exit(1); });
