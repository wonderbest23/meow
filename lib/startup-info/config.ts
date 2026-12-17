import { syntheticPreviewEnabled } from "../synthetic-preview";

/*
 * 창업 정보(찾아보기의 세 번째 보기)를 켜는 곳 한 군데 — 서버 전용. 기본 꺼짐: 꺼져 있으면 탭이 아예 없고 화면 · 주소 규칙이 예전과 같다.
 *   STARTUP_INFO_ENABLED="1"   켜짐(그 밖의 값은 모두 꺼짐)
 *   DATA_GO_KR_SERVICE_KEY     K-Startup(창업진흥원) 공고 API 열쇠 — 사업자 확인(lib/business-check)과 같은 공공데이터포털 열쇠 이름을 같이 쓴다
 *   BIZINFO_API_KEY            기업마당(중소벤처기업부) 지원사업 API 열쇠
 *   STARTUP_INFO_ENGINE="fake" 가짜 공고(개발 · 시험) — 바깥을 부르지 않는다. 운영(NODE_ENV production · 합성 미리보기 아님)에서는 무시한다
 * 판정: 합성 미리보기이거나 (운영이 아닌 곳의) fake → 가짜 · 스위치 + 열쇠 하나 이상 → 실제(열쇠가 있는 출처만 부른다) · 그 밖에는 꺼짐.
 * 열쇠 값은 여기서도 기록 · 응답에 내보내지 않는다. 스위치 표: ops/feature-switches.ts · 규칙 시험: scripts/startup-info.test.ts
 */
export const STARTUP_INFO_SWITCH = "STARTUP_INFO_ENABLED";
export const KSTARTUP_KEY_ENV = "DATA_GO_KR_SERVICE_KEY";
export const BIZINFO_KEY_ENV = "BIZINFO_API_KEY";
export const STARTUP_INFO_ENGINE_ENV = "STARTUP_INFO_ENGINE";

type Env = Record<string, string | undefined>;
export type StartupInfoKeys = { kstartup?: string; bizinfo?: string };
export type StartupInfoMode = { kind: "off" } | { kind: "fake" } | { kind: "live"; keys: StartupInfoKeys };

/** 운영인가 — lib/landing/ai-photos-config.ts 와 같은 판정(NODE_ENV 는 빌드 때 박힌 값을 그대로 읽는다) */
function productionRuntime(env: Env): boolean {
  const nodeEnv = env === process.env ? process.env.NODE_ENV : env.NODE_ENV;
  return nodeEnv === "production" && !syntheticPreviewEnabled(env);
}

export function startupInfoMode(env: Env = process.env, synthetic: boolean = syntheticPreviewEnabled(env)): StartupInfoMode {
  if (synthetic) return { kind: "fake" };
  if (env[STARTUP_INFO_ENGINE_ENV]?.trim() === "fake" && !productionRuntime(env)) return { kind: "fake" };
  if (env[STARTUP_INFO_SWITCH] !== "1") return { kind: "off" };
  const keys: StartupInfoKeys = {};
  const kstartup = env[KSTARTUP_KEY_ENV]?.trim(), bizinfo = env[BIZINFO_KEY_ENV]?.trim();
  if (kstartup) keys.kstartup = kstartup;
  if (bizinfo) keys.bizinfo = bizinfo;
  return keys.kstartup || keys.bizinfo ? { kind: "live", keys } : { kind: "off" };
}

/** 창업 정보 탭을 보일까 — 화면(page.tsx)과 서버 길이 같이 보는 한 곳 판정. 공고를 받지 않고 설정만 본다(기다림 없음) */
export function startupInfoAvailable(env: Env = process.env, synthetic: boolean = syntheticPreviewEnabled(env)): boolean {
  return startupInfoMode(env, synthetic).kind !== "off";
}
