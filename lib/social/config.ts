/* 사람끼리 · 가입 · 프로필 스위치 — SOCIAL_ENABLED "1" 일 때만(운영자만). 기본 꺼짐.
 * 바깥 연결 열쇠(이름만): 초대 문자 SOCIAL_SMS_PROVIDER · SOCIAL_SMS_API_KEY · SOCIAL_SMS_SENDER(없으면 휴대폰 공유창), X 프로필 읽기 X_BEARER_TOKEN(없으면 'X 연결을 먼저') */
type Env = Record<string, string | undefined>;
export const SOCIAL_ENABLED_ENV = "SOCIAL_ENABLED";
export const SOCIAL_KEY_NAMES = ["SOCIAL_SMS_PROVIDER", "SOCIAL_SMS_API_KEY", "SOCIAL_SMS_SENDER", "X_BEARER_TOKEN"] as const;
export const socialEnabled = (env: Env = process.env) => env[SOCIAL_ENABLED_ENV]?.trim() === "1";
