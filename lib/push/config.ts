/*
 * 앱 푸시 설정(2026-12-06) — 스위치와 애플 푸시(APNs) 열쇠 이름. 값은 코드 · 저장소 · 로그에 없다.
 *   PUSH_ENABLED     워커 설정 — '1' 일 때만 기기 등록 길이 열리고 보낸다(기본 꺼짐 · 운영자 계정만)
 *   APNS_AUTH_KEY    워커 비밀값 — 애플 개발자 화면에서 만든 푸시 인증 키(.p8 파일 내용 전체)
 *   APNS_KEY_ID      워커 비밀값 — 그 키의 Key ID(10글자)
 *   APNS_TEAM_ID     워커 비밀값 — 애플 개발자 팀 ID
 *   APNS_TOPIC       (선택) 앱 번들 ID — 없으면 com.oneulstart.app
 *   APNS_SANDBOX     (선택) '1' 이면 개발용 서버(Xcode 로 직접 설치한 앱) — 없으면 운영 서버(TestFlight · App Store)
 */
export const PUSH_ENABLED_ENV = "PUSH_ENABLED";
export const APNS_SECRET_NAMES = ["APNS_AUTH_KEY", "APNS_KEY_ID", "APNS_TEAM_ID"] as const;
export const APP_BUNDLE_ID = "com.oneulstart.app";

type Env = Record<string, string | undefined>;
const on = (value: string | undefined) => Boolean(value?.trim()) && value!.trim() !== "0" && value!.trim().toLowerCase() !== "false";

export function pushEnabled(env: Env = process.env): boolean { return on(env[PUSH_ENABLED_ENV]); }

export type ApnsConfig = { privateKeyPem: string; keyId: string; teamId: string; topic: string; host: string };
const KEY_ID = /^[A-Z0-9]{10}$/;

/** 열쇠 셋이 다 있고 모양이 맞을 때만 — 아니면 null(보내지 않는다). 값은 오류에 넣지 않는다 */
export function apnsConfig(env: Env = process.env): ApnsConfig | null {
  const pem = env.APNS_AUTH_KEY?.trim().replace(/\\n/g, "\n"), keyId = env.APNS_KEY_ID?.trim(), teamId = env.APNS_TEAM_ID?.trim();
  if (!pem || !/BEGIN PRIVATE KEY/.test(pem) || !keyId || !KEY_ID.test(keyId) || !teamId || !KEY_ID.test(teamId)) return null;
  const topic = env.APNS_TOPIC?.trim() || APP_BUNDLE_ID;
  return { privateKeyPem: pem, keyId, teamId, topic, host: on(env.APNS_SANDBOX) ? "https://api.sandbox.push.apple.com" : "https://api.push.apple.com" };
}
