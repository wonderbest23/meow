/*
 * 새 소개 화면(앱 내려받기 전용 첫 화면 · 스위치 뒤) — 휴대폰 폭에서 375 · 412 를 잰다. 값 · 순서는 scripts/ui-rules-intro-site.mjs 맨 위 설명.
 * 폴더 규칙(scripts/ui-rules-folder.mjs — #620)이 이 파일을 부른다. 소스 쪽 값은 scripts/intro-site-measured.test.ts · 막는 길은 scripts/web-app-only.test.ts.
 */
import { introSiteRule } from "../ui-rules-intro-site.mjs";

export default async function introSite({ page, BASE, width, mobile, check, violations, sleep }) {
  if (!mobile) return;
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await introSiteRule({ page, BASE, width, check, violations, sleep });
}
