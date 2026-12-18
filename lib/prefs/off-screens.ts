import { appLockOn } from "../app-lock";
import { appPrefsEnabled } from "../app-prefs/config";
import { characterEnabled } from "../character/config";
import { socialEnabled } from "../social/config";
import { vaultInfoEnabled } from "../vault-info/config";
import { accountSecurityEnabled } from "../account-security/config";
import { accountProtectionEnabled } from "../account-protection";
import { vaultActivityEnabled } from "../agent/vault-activity-view";
import { runnerConfig } from "../agent/remote/config";

/*
 * 스위치로 꺼 둔 내 설정 하위 화면 — 꺼져 있으면 주소로 열어도 '없는 화면'이고, 응답 번호도 404 다.
 * 화면(page.tsx)의 notFound() 만으로는 200 이 나간다: /plan · /plan/my 의 loading.tsx 가 먼저 흘러 나가 머리(200)가 이미 보내진 뒤라서다
 * (2026-12-07 점검 C-40). 그래서 서버 앞단(middleware.ts)이 그리기 전에 이 표로 404 를 낸다 — /dev 를 닫는 길(lib/launch-scope.ts)과 같은 방법.
 * 스위치 판단은 그 화면이 쓰는 함수 그대로(새 판단을 만들지 않는다). 계정마다 다른 문(운영자 · 모두에게 열기)은 화면이 그대로 본다 — 여기서는 스위치만.
 * 규칙 시험 scripts/site-check-doors.test.ts — /plan/my 아래 스위치로 notFound() 하는 화면은 모두 이 표에 있고, 표의 함수가 화면의 함수와 같다.
 */
type Env = Record<string, string | undefined>;
export const OFF_SCREENS: ReadonlyArray<{ path: string; on: (env: Env) => boolean }> = [
  { path: "/plan/my/lock", on: (env) => appLockOn(true, env) },
  { path: "/plan/my/app-prefs", on: (env) => appPrefsEnabled(env) },
  { path: "/plan/my/character", on: (env) => characterEnabled(env) },
  { path: "/plan/my/social", on: (env) => socialEnabled(env) },
  { path: "/plan/my/vault-info", on: (env) => vaultInfoEnabled(env) },
  { path: "/plan/my/account-security", on: (env) => accountSecurityEnabled(env) },
  { path: "/plan/my/protection", on: (env) => accountProtectionEnabled(env) },
  // 금고 사용 기록 — 화면 문(vaultActivityDoor)의 스위치 · 작업 서버 부분(계정 · 저장소는 화면이 본다)
  { path: "/plan/my/activity", on: (env) => vaultActivityEnabled(env) && runnerConfig(env) !== null },
];

/** 이 주소가 스위치로 꺼 둔 화면(또는 그 아래)인가 */
export function switchedOffScreen(pathname: string, env: Env = process.env): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return OFF_SCREENS.some((screen) => (path === screen.path || path.startsWith(`${screen.path}/`)) && !screen.on(env));
}

/*
 * /plan/my 아래 있는 화면 주소 전부([id] = 한 칸 아무 값) — 이 밖의 주소는 없는 화면이고, 앞단이 404 를 낸다.
 * 없는 주소도 loading.tsx 때문에 '페이지를 찾을 수 없어요' + 200 이 나갔다(2026-12-07 점검 C-40).
 * 규칙 시험 scripts/site-check-doors.test.ts — 이 목록은 app/plan/my 아래 page.tsx 목록과 같다(화면을 더하면 여기도).
 */
export const MY_SCREEN_ROUTES: readonly string[] = [
  "/plan/my", "/plan/my/account-security", "/plan/my/activity", "/plan/my/ai-consent", "/plan/my/alerts", "/plan/my/app-lock", "/plan/my/app-prefs",
  "/plan/my/apps", "/plan/my/apps/[id]", "/plan/my/autonomy", "/plan/my/channel", "/plan/my/channel/[id]", "/plan/my/channel/[id]/text", "/plan/my/character", "/plan/my/connection-settings", "/plan/my/connection-settings/[id]",
  "/plan/my/lock", "/plan/my/privacy", "/plan/my/protection", "/plan/my/protection/devices", "/plan/my/protection/two-factor", "/plan/my/social",
  "/plan/my/vault-info", "/plan/my/widget",
];
const MY_ROUTE_PATTERNS = MY_SCREEN_ROUTES.map((route) => new RegExp(`^${route.replace(/\[id\]/g, "[^/]+")}$`));

/** /plan/my 아래인데 그런 화면이 없거나, 스위치로 꺼 둔 화면인가 — 앞단(middleware.ts)이 그리기 전에 404 를 낸다 */
export function closedMyScreen(pathname: string, env: Env = process.env): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path !== "/plan/my" && !path.startsWith("/plan/my/")) return false;
  if (!MY_ROUTE_PATTERNS.some((pattern) => pattern.test(path))) return true;
  return switchedOffScreen(path, env);
}
