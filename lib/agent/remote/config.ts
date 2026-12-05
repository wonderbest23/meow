import { usableRunnerKey } from "./token";

/*
 * 작업 서버(서버 가상 브라우저) 연결 설정 — 워커 비밀값 두 개를 읽는다. 값은 코드 · 로그 · 응답 어디에도 쓰지 않는다.
 *   AGENT_RUNNER_URL  작업 서버 주소(https). 내 컴퓨터 주소(http://127.0.0.1 · localhost)는 운영 빌드가 아닐 때만 받는다(미리보기용)
 *   AGENT_RUNNER_KEY  서버끼리 나눠 갖는 열쇠(32자 이상)
 * 둘 중 하나라도 없거나 모양이 틀리면 null — 기능이 꺼진 것으로 본다(지금 운영이 이 상태).
 */
type Env = Record<string, string | undefined>;
export type RunnerConfig = { url: string; key: string; liveBase: string };

export const AGENT_RUNNER_URL_ENV = "AGENT_RUNNER_URL";
export const AGENT_RUNNER_KEY_ENV = "AGENT_RUNNER_KEY";
export const AGENT_DAILY_RUN_LIMIT_ENV = "AGENT_DAILY_RUN_LIMIT";
export const AGENT_DAILY_RUN_LIMIT_DEFAULT = 10;
export const AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV = "AGENT_OPERATOR_DAILY_RUN_LIMIT";
export const AGENT_OPERATOR_DAILY_RUN_LIMIT_DEFAULT = 60;

export function runnerConfig(env: Env = process.env): RunnerConfig | null {
  const raw = env[AGENT_RUNNER_URL_ENV]?.trim();
  const key = env[AGENT_RUNNER_KEY_ENV]?.trim();
  if (!raw || !usableRunnerKey(key)) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.username || url.password || url.search || url.hash) return null;
  const loopback = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback && env.NODE_ENV !== "production")) return null;
  const base = `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  return { url: base, key, liveBase: base.replace(/^http/, "ws") };
}

/** 하루에 시작할 수 있는 횟수 — 값이 없거나 이상하면 기본 10, 0 이면 아무도 시작하지 못한다 */
export function dailyRunLimit(env: Env = process.env): number {
  const raw = env[AGENT_DAILY_RUN_LIMIT_ENV]?.trim();
  if (!raw || !/^\d{1,3}$/.test(raw)) return AGENT_DAILY_RUN_LIMIT_DEFAULT;
  return Math.min(Number(raw), 100);
}

/** 운영자 계정이 하루에 시작할 수 있는 횟수 — 정수 1~200 만 받고, 없거나 그 밖이면 기본 60. 누가 운영자인지는 여기서 보지 않는다(service.ts startLimit) */
export function operatorDailyRunLimit(env: Env = process.env): number {
  const raw = env[AGENT_OPERATOR_DAILY_RUN_LIMIT_ENV]?.trim();
  if (!raw || !/^\d{1,3}$/.test(raw)) return AGENT_OPERATOR_DAILY_RUN_LIMIT_DEFAULT;
  const value = Number(raw);
  return value >= 1 && value <= 200 ? value : AGENT_OPERATOR_DAILY_RUN_LIMIT_DEFAULT;
}
