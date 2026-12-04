/*
 * 첫 화면(로그인 전)을 412px 휴대폰 폭에서도 본다 — 본 고리는 375 · 1440 만 본다. 입력칸에 글을 쓴 상태로 공통 check(입력칸 대비 · 가로 넘침).
 * 폴더 규칙의 예시(scripts/ui-rules-folder.mjs) — 새 규칙은 이 파일처럼 이름 한 파일로 넣는다.
 */
export default async function home412({ page, BASE, mobile, check, sleep }) {
  if (!mobile) return;
  await page.setViewport({ width: 412, height: 915, isMobile: true, hasTouch: true });
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 });
  await sleep(1500);
  if (await page.$("#home-idea")) { await page.type("#home-idea", "동네 반찬가게 하고 싶어요"); await sleep(300); }
  await check(page, "홈(412)", 412);
}
