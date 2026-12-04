/*
 * 금고의 주소 · 전화번호 · 카드 이름표 스위치 — 값은 코드 · 로그 · 응답에 쓰지 않는다.
 *   VAULT_INFO_ENABLED   "1" 일 때만 열린다(운영자만). 기본 꺼짐
 *   PROFILE_VAULT_KEY    줄마다 봉인하는 열쇠 — 모양은 AGENT_VAULT_KEY 와 같다("v1:<base64 32바이트>"). 없으면 스위치를 켜도 닫혀 있다
 */
type Env = Record<string, string | undefined>;
export const VAULT_INFO_ENABLED_ENV = "VAULT_INFO_ENABLED";
export const PROFILE_VAULT_KEY_ENV = "PROFILE_VAULT_KEY";
export const vaultInfoEnabled = (env: Env = process.env) => env[VAULT_INFO_ENABLED_ENV]?.trim() === "1" && Boolean(env[PROFILE_VAULT_KEY_ENV]?.trim());
