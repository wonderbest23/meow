import { SYNTHETIC_UID_COOKIE, SYNTHETIC_UID_PATTERN, syntheticPreviewEnabled } from "../synthetic-preview";

/*
 * 앱 안 · 로그인 전 첫 화면(규칙 lib/talk/entry.ts appSignedOutHome)의 로그인 여부 — 쿠키가 있는지만 본다(네트워크 없음).
 * 미들웨어(middleware.ts — 그리기 전에 / · /plan 을 307 로 보낸다)가 부르므로 node 전용 모듈을 가져오지 않는다(lib/identity-tokens.ts 는 node:crypto).
 * 그래서 쿠키 이름을 여기 다시 적고, 같은 값인지는 시험(scripts/app-first-screen.test.ts)이 본다.
 * 로그인 확인 · 갱신(getAuthenticatedUser)은 하지 않는다 — 쿠키는 있는데 로그인이 풀린 경우(낡은 쿠키)는 화면(app/plan/PlanHome.tsx)이 같은 규칙으로 보낸다.
 * 합성 미리보기 로그인은 syn_uid 쿠키 하나뿐(lib/account-auth.ts 와 같은 판단).
 */
export const APP_HOME_SESSION_COOKIES = ["venture_access", "venture_refresh"] as const;

type Jar = { get(name: string): { value: string } | undefined };

/** 이 요청의 쿠키로 본 로그인 여부 — 미리보기면 합성 계정 쿠키, 아니면 로그인 쿠키(액세스 · 갱신) 하나라도 */
export function signedInByCookies(jar: Jar, synthetic = syntheticPreviewEnabled()): boolean {
  if (synthetic) return SYNTHETIC_UID_PATTERN.test(jar.get(SYNTHETIC_UID_COOKIE)?.value ?? "");
  return APP_HOME_SESSION_COOKIES.some((name) => Boolean(jar.get(name)?.value));
}
