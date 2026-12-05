/*
 * 새 소개 화면(앱 내려받기 전용 첫 화면 · 스위치 뒤) — 휴대폰 폭에서 375 · 412 를 재고, 넓은 화면(1440)에서는 QR 카드를 연다. 값 · 순서는 scripts/ui-rules-intro-site.mjs 맨 위 설명.
 * 폴더 규칙(scripts/ui-rules-folder.mjs — #620)이 이 파일을 부른다. 소스 쪽 값은 scripts/intro-site-measured.test.ts · 막는 길은 scripts/web-app-only.test.ts.
 */
import { introQrWideRule, introSiteRule } from "../ui-rules-intro-site.mjs";

export default async function introSite({ page, BASE, width, mobile, check, contrastProbe, violations, sleep }) {
  // 스크롤 · 키보드 · 기다리기가 있는 진짜 브라우저 창에서만 잰다(폴더 시험 scripts/ui-rules-folder.test.ts 의 가짜 창은 goto · $ · evaluate 뿐)
  if (typeof page.waitForSelector !== "function" || !page.keyboard) return;
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  // 넓은 화면은 QR 카드만(PC 표시에서만 열린다)
  if (!mobile) { await introQrWideRule({ page, BASE, width, check, contrastProbe, violations, sleep }); return; }
  await introSiteRule({ page, BASE, width, check, violations, sleep });
}
