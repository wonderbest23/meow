/*
 * 연결 권한 · 공유 / 금고 사용 기록 / 계정 보호 하위 화면 — 375 · 412px 에서 공통 check(가로 넘침 · 입력칸 대비)와 줄 높이 52(phone_region_row 대입 값)를 본다.
 * 스위치가 꺼진 서버면(404) 건너뛴다 — 미리보기(scripts/preview/env.sh)는 켠다. 폴더 규칙(scripts/ui-rules-folder.mjs) — 새 창이라 운영자(syn-1)로 먼저 들어간다.
 */
export default async function connectionSettings({ page, BASE, mobile, check, sleep, violations }) {
  if (!mobile) return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Fmy`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  for (const width of [375, 412]) {
    await page.setViewport({ width, height: 860, isMobile: true, hasTouch: true });
    for (const [path, name] of [["/plan/my/connection-settings/naver", "연결 권한 · 공유"], ["/plan/my/activity", "금고 사용 기록"], ["/plan/my/protection", "계정 보호"]]) {
      const res = await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      if (!res || res.status() === 404) continue;
      await sleep(800);
      await check(page, `${name}(${width})`, width);
      const short = await page.evaluate(`[...document.querySelectorAll("[data-permission],[data-protection-row]")].filter((el) => el.getBoundingClientRect().height < 52).length`);
      if (short && Array.isArray(violations)) violations.push(`${width}px · ${name} · 줄 ${short}개가 52 보다 낮아요(phone_region_row 대입 값)`);
    }
  }
}
