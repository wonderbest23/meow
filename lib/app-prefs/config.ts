/* 앱 설정 동작(언어 · 탭 순서 · 안내 · 대화방 · 문제 신고 · 복사 · 공유) 스위치 — APP_PREFS_ENABLED "1" 일 때만(운영자만). 기본 꺼짐 */
type Env = Record<string, string | undefined>;
export const APP_PREFS_ENABLED_ENV = "APP_PREFS_ENABLED";
export const appPrefsEnabled = (env: Env = process.env) => env[APP_PREFS_ENABLED_ENV]?.trim() === "1";
