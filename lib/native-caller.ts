/*
 * 앱 부품(OneulPush · OneulVault)을 불러도 되는 출처 — 앱(아이폰 OneulLinks.isTrustedCaller · 안드로이드 OneulLinks.kt)과 같은 목록.
 * 앱은 이 밖의 화면이 부르면 not_allowed 로 거절하고, 거절은 Capacitor 다리가 console.error 로 남긴다.
 * 개발 서버(앱 자동 시험 127.0.0.1)에서는 그 오류 알림이 아래 탭 위에 떠 탭을 가로챘다(#602, 375 의 08 단계) — 그래서 거절될 호출은 처음부터 하지 않는다.
 * 규칙 시험: scripts/native-caller-gate.test.ts(앱 두 곳의 목록과 이 목록이 같은지 · 그 밖 출처에서 호출 0)
 */
export const TRUSTED_CALLER_HOSTS = ["oneulstart.com", "www.oneulstart.com"] as const;
/** 개발 빌드 앱만 받아 주는 곳(웹은 앱이 개발 빌드인지 모르므로 함께 연다 — 운영 앱은 localhost 를 열지 않는다) */
export const DEV_CALLER_HOSTS = ["localhost"] as const;

export function trustedNativeCaller(location: { protocol: string; hostname: string } | null | undefined): boolean {
  if (!location) return false;
  const host = location.hostname.toLowerCase();
  if ((DEV_CALLER_HOSTS as readonly string[]).includes(host)) return true;
  return location.protocol === "https:" && (TRUSTED_CALLER_HOSTS as readonly string[]).includes(host);
}
