/*
 * 계정 보호 스위치 — 값은 코드 · 로그 · 응답에 쓰지 않는다.
 *   ACCOUNT_SECURITY_ENABLED   "1" 일 때만 열린다(운영자만). 기본 꺼짐
 *   ACCOUNT_SECURITY_KEY       인증 앱 비밀 글 · 전화번호를 봉인하는 열쇠(모양은 AGENT_VAULT_KEY 와 같다). 없으면 스위치를 켜도 닫혀 있다
 *   문자 업체(아직 고르기 전 — 사장님 차례): ACCOUNT_SMS_PROVIDER · ACCOUNT_SMS_API_KEY · ACCOUNT_SMS_SENDER. 없으면 문자 길은 '업체 연결 전'으로 멈추고 인증 앱 길만 돈다
 */
type Env = Record<string, string | undefined>;
export const ACCOUNT_SECURITY_ENABLED_ENV = "ACCOUNT_SECURITY_ENABLED";
export const ACCOUNT_SECURITY_KEY_ENV = "ACCOUNT_SECURITY_KEY";
export const ACCOUNT_SMS_ENV = ["ACCOUNT_SMS_PROVIDER", "ACCOUNT_SMS_API_KEY", "ACCOUNT_SMS_SENDER"] as const;
export const accountSecurityEnabled = (env: Env = process.env) => env[ACCOUNT_SECURITY_ENABLED_ENV]?.trim() === "1" && Boolean(env[ACCOUNT_SECURITY_KEY_ENV]?.trim());
