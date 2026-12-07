/*
 * 화면 규칙 talk-press-while-typing — 입력칸에 초점이 있어도 말풍선 길게 누르기가 메뉴(답장 · 복사 · 선택)를 연다(2026-12-07 사이트 점검 A-41).
 *   까닭: 누르는 순간 입력칸 초점이 빠지며 아래 탭 줄이 다시 나와 말풍선이 밀렸고, 그 '벗어남(pointerleave)'이 길게 누르기를 취소했다.
 *   구조: lib/talk/press-hold.ts — 떼기 · 취소 · 8px 넘게 움직임만 취소(벗어남은 취소가 아니다) + 누른 요소가 포인터를 붙잡는다.
 * 재는 것: 초점 없음 · 입력칸 초점 두 칸 모두 450ms 넘게 누르면 [data-talk-menu] 가 보인다.
 * 단위 쪽: scripts/rule-press-any-focus.test.ts
 */
export default async function talkPressWhileTyping({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || width > 400 || typeof page.waitForSelector !== "function") return;
  const fail = (text) => violations.push(`${width}px · 말풍선 길게 누르기 · ${text}`);
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(150); } };
  try {
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/my")}`, { waitUntil: "networkidle2", timeout: 120000 });
    await page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => 0);
    await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
    const box = await until("입력칸", () => page.$("[data-talk-composer] textarea"));
    await box.click(); await box.type("안녕하세요", { delay: 1 });
    await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click());
    await until("내 말풍선", () => page.$('[data-talk-message="user"][data-talk-press]'));
    await sleep(800);
    const shown = () => page.evaluate(() => { const menu = document.querySelector("[data-talk-menu]"); return Boolean(menu && getComputedStyle(menu).visibility !== "hidden"); });
    for (const focused of [false, true]) {
      const where = focused ? "입력칸에 초점이 있을 때" : "초점이 없을 때";
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(300);
      if (focused) { await page.focus("[data-talk-composer] textarea"); await sleep(400); }
      else await page.evaluate(() => document.activeElement?.blur?.());
      const point = await page.evaluate(() => { const r = document.querySelector('[data-talk-message="user"][data-talk-press]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      await sleep(750);
      const open = await shown();
      await page.mouse.up();
      if (!open) fail(`${where} 메뉴가 열리지 않아요`);
    }
    await page.keyboard.press("Escape").catch(() => {});
  } catch (error) { fail(`검사 못 함: ${String(error?.message ?? error).slice(0, 120)}`); }
}
