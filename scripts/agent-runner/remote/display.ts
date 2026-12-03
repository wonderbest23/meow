import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, rmSync } from "node:fs";

/*
 * 가상 화면(Xvfb) — 서버(컨테이너)에는 모니터가 없어서, 화면 있는 보통 크롬을 띄우려면 메모리 안의 화면이 필요하다.
 * 환경값 AGENT_CHROME_HEADLESS=0 일 때만 쓴다(기본은 창 없는 크롬). 크롬은 아무것도 숨기거나 바꾸지 않은 보통 브라우저 그대로다 —
 * 창 없는 크롬을 막는 사이트(쿠팡 판매자센터 …)가 있어서 화면만 준다. 그래도 막는 사이트는 열지 않는다.
 *   · 작업 서버 프로세스가 직접 띄우고, 내려갈 때 직접 끈다(프로세스 한 줄기 — 남는 것이 없다)
 *   · TCP 로 열지 않는다(-nolisten tcp) — 컨테이너 안 유닉스 소켓(/tmp/.X11-unix)만
 *   · 이미 DISPLAY 가 있으면(이 Mac · 화면 있는 서버) 그대로 쓴다. 리눅스가 아니면 운영체제의 화면을 쓴다
 */
export const HEADLESS_ENV = "AGENT_CHROME_HEADLESS";
export const DISPLAY_NUMBER = 99;
/** 화면 있는 크롬으로 띄우라는 설정인가 — "0" 일 때만(없거나 다른 값이면 창 없는 크롬) */
export const wantsHeaded = (env: Record<string, string | undefined>): boolean => env[HEADLESS_ENV] === "0";

export type VirtualDisplay = { display: string; pid: number | null; stop(): Promise<void> };

export async function startDisplay(env: Record<string, string | undefined> = process.env, binary = "Xvfb"): Promise<VirtualDisplay | null> {
  if (env.DISPLAY) return { display: env.DISPLAY, pid: null, async stop() {} };
  if (process.platform !== "linux") return { display: "", pid: null, async stop() {} };
  const name = `:${DISPLAY_NUMBER}`, socket = `/tmp/.X11-unix/X${DISPLAY_NUMBER}`, lock = `/tmp/.X${DISPLAY_NUMBER}-lock`;
  // 지난 프로세스가 남긴 잠금 파일(갑자기 꺼졌을 때) — 이 화면 번호는 이 프로세스만 쓴다
  rmSync(lock, { force: true }); rmSync(socket, { force: true });
  let child: ChildProcess;
  // 화면 크기: 손님 화면(가로 1280 · 세로 1600 까지) + 크롬의 주소창 자리
  try { child = spawn(binary, [name, "-screen", "0", "1280x1760x24", "-nolisten", "tcp"], { stdio: "ignore" }); } catch { return null; }
  let exited = false;
  child.once("exit", () => { exited = true; });
  child.once("error", () => { exited = true; });
  for (let i = 0; i < 100 && !exited && !existsSync(socket); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  if (exited || !existsSync(socket)) { try { child.kill("SIGKILL"); } catch { /* 이미 끝남 */ } return null; }
  env.DISPLAY = name;
  return {
    display: name, pid: child.pid ?? null,
    async stop() {
      if (exited) return;
      const gone = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      try { child.kill("SIGTERM"); } catch { return; }
      await Promise.race([gone, new Promise<void>((resolve) => setTimeout(resolve, 3000))]);
      if (!exited) { try { child.kill("SIGKILL"); } catch { /* 이미 끝남 */ } }
      delete env.DISPLAY;
    },
  };
}
