/*
 * 머리줄의 단추 모양 = 링크 · 단추(검사 몸통 scripts/ui-rules-head-look.mjs).
 *   기억 꺼짐 — /dev/talk-cards(합성 미리보기 전용 · 기억 스위치 없이 그린 대화 틀 = 손님이 보는 머리줄)
 *   기억 켜짐 — /plan/talk(운영자 syn-1 · 미리보기는 기억 스위치가 켜져 있다) — 가운데 로고 · 이름은 프로필 링크
 * 소개 화면 휴대폰 속 머리줄은 scripts/ui-rules.d/intro-phone-fit.mjs 가 같은 검사로 본다.
 */
import { HEAD_LOOK } from "../ui-rules-head-look.mjs";

export default async function headButtonLook({ page, BASE, width, violations, sleep }) {
  const run = async (label, path, ready) => {
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (typeof page.waitForSelector === "function") await page.waitForSelector(ready, { timeout: 20000 }).catch(() => {});
    await sleep(300);
    const found = await page.evaluate(HEAD_LOOK, "[data-talk-head]").catch((error) => [`검사 실패 ${String(error).slice(0, 100)}`]);
    for (const line of found) violations.push(`${width}px · 머리줄 단추 모양(${label}) · ${line}`);
  };
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await run("기억 꺼짐", "/dev/talk-cards", "[data-talk-head]");
  await run("기억 켜짐", "/plan/talk?new=1", "[data-talk-head] [data-talk-profile-link]");
  const link = await page.evaluate(`document.querySelector("[data-talk-head] [data-talk-profile-link]")?.getAttribute("href") ?? null`).catch(() => null);
  if (link !== "/plan/talk/profile") violations.push(`${width}px · 머리줄 단추 모양(기억 켜짐) · 가운데가 프로필 링크가 아니에요(${link})`);
}
