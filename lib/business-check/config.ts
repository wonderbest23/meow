import { odcloudBusinessCheck } from "./odcloud";
import type { BusinessCheckPort } from "./port";

/*
 * 사업자 확인을 켜는 곳 한 군데 — 스위치 BUSINESS_CHECK_ENABLED("1") + 비밀값 DATA_GO_KR_SERVICE_KEY(공공데이터포털에서 사장님이 발급) 둘 다 있을 때만.
 * 하나라도 없으면 null → 도구가 AI 에게 가지 않는다(ops/feature-switches.ts 의 secret 줄). 열쇠 값은 여기서도 내보내지 않는다.
 */
export const BUSINESS_CHECK_KEY_NAME = "DATA_GO_KR_SERVICE_KEY";
export const BUSINESS_CHECK_SWITCH = "BUSINESS_CHECK_ENABLED";

export function businessCheckEnabled(env: Record<string, string | undefined> = process.env): boolean {
  const on = env[BUSINESS_CHECK_SWITCH] === "1" || env[BUSINESS_CHECK_SWITCH] === "true";
  return on && Boolean(env[BUSINESS_CHECK_KEY_NAME]?.trim());
}

export function businessCheckFromEnv(env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = (...args) => fetch(...args)): BusinessCheckPort | null {
  if (!businessCheckEnabled(env)) return null;
  return odcloudBusinessCheck({ key: env[BUSINESS_CHECK_KEY_NAME]!.trim(), fetch: fetchImpl });
}
