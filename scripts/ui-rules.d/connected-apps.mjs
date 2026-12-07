/*
 * 나 탭 › 앱 · 서비스 연결 · 연결 상세(참고 앱 12-12-a 한 화면 구조 · 값 표 lib/connect/apps-measured.json — 소스 쪽은 scripts/connect-apps.test.ts).
 * 검사 몸통은 scripts/ui-rules-connected-apps.mjs(#586). 폴더 규칙은 새 창이라 합성 로그인부터, 휴대폰 375 · 412(본 고리에서 부르던 폭 그대로).
 */
import { connectedAppsRule } from "../ui-rules-connected-apps.mjs";

export default async function connectedApps({ page, BASE, mobile, check, violations, sleep }) {
  if (!mobile) return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  for (const at of [375, 412]) {
    await page.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
    await connectedAppsRule({ page, BASE, width: at, check, violations, sleep });
  }
}
