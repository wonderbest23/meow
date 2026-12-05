/*
 * 알림 틀(규칙 시험 ⑤) — 알림 자료 표(lib/notice/table.ts)의 모든 줄 + 표에 없는 열쇠를 세 틀로 그린 확인 화면 /dev/notice-frames 를
 * 휴대폰 폭 375 · 412 에서 본다: 공통 check(가로 넘침) + 틀마다 화면 밖으로 나가지 않는가 + 빈 제목 · 본문 · 안 채워진 {칸} 없음 + 손님 손이 필요한 줄은 단추가 있다.
 * 가운데 창(dialog)은 여는 단추를 눌러 열린 창이 화면 안에 들어오는지, 단추가 둘인지 본다. 소스 쪽 규칙은 scripts/notice-table.test.ts.
 */
export default async function noticeFrames({ page, BASE, mobile, check, violations, sleep }) {
  if (!mobile) return;
  for (const at of [375, 412]) {
    await page.setViewport({ width: at, height: 915, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/dev/notice-frames`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-notice-frame]", { timeout: 20000 }).catch(() => {});
    await sleep(400);
    const where = `${at}px · 알림 틀`;
    const seen = await page.evaluate(() => {
      const view = document.documentElement.clientWidth;
      return [...document.querySelectorAll("[data-notice-frame]")].map((el) => {
        const box = el.getBoundingClientRect(), title = el.querySelector("strong")?.textContent ?? "", body = el.querySelector("[role=status]")?.textContent ?? "";
        const inside = [...el.querySelectorAll("*")].every((child) => { const r = child.getBoundingClientRect(); return r.width === 0 || (r.left >= -0.5 && r.right <= view + 0.5); });
        return { key: el.getAttribute("data-notice-key"), frame: el.getAttribute("data-notice-frame"), hand: el.hasAttribute("data-turn"), buttons: el.querySelectorAll("[data-notice-act]").length, title, body, left: box.left, right: box.right, view, inside, text: el.textContent ?? "" };
      });
    }).catch(() => null);
    if (!seen || !seen.length) { violations.push(`${where} · 검사 못 함: /dev/notice-frames 에 알림 틀이 없어요`); continue; }
    for (const item of seen) {
      const name = `${where} · ${item.key}(${item.frame})`;
      if (item.left < -0.5 || item.right > item.view + 0.5 || !item.inside) violations.push(`${name} · 화면 밖으로 넘쳐요(${Math.round(item.left)} ~ ${Math.round(item.right)} / ${item.view})`);
      if (!item.title.trim() || !item.body.trim()) violations.push(`${name} · 제목이나 본문이 비었어요`);
      if (/[{}]/.test(item.text)) violations.push(`${name} · 안 채워진 {칸}이 보여요: ${item.text.slice(0, 80)}`);
      if (item.hand && !item.buttons) violations.push(`${name} · 손님 손이 필요한 줄인데 단추가 없어요`);
    }
    if (!seen.some((item) => item.key === "notice")) violations.push(`${where} · 표에 없는 열쇠가 기본 줄로 그려지지 않았어요`);
    await check(page, "알림 틀", at);
    // 가운데 창 — 여는 단추마다 눌러 본다
    const openers = await page.$$eval("[data-notice-open]", (list) => list.map((el) => [el.getAttribute("data-notice-open"), Number(el.getAttribute("data-notice-buttons"))])).catch(() => []);
    if (!openers.length) violations.push(`${where} · 가운데 창을 여는 단추가 없어요`);
    for (const [key, want] of openers) {
      await page.click(`[data-notice-open="${key}"]`).catch(() => {});
      await sleep(400);
      const box = await page.evaluate(() => {
        const dialog = [...document.querySelectorAll("dialog[open]")].pop();
        if (!dialog) return null;
        const r = dialog.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, view: document.documentElement.clientWidth, height: innerHeight, buttons: dialog.querySelectorAll("button").length, title: dialog.querySelector("h2")?.textContent ?? "", scroll: dialog.scrollWidth > dialog.clientWidth + 1 };
      }).catch(() => null);
      const name = `${where} · ${key}(dialog)`;
      if (!box) { violations.push(`${name} · 단추를 눌러도 창이 열리지 않아요`); continue; }
      if (box.left < -0.5 || box.right > box.view + 0.5 || box.scroll) violations.push(`${name} · 창이 화면 밖으로 넘쳐요(${Math.round(box.left)} ~ ${Math.round(box.right)} / ${box.view})`);
      if (box.buttons !== want || !box.title.trim()) violations.push(`${name} · 제목이 없거나 단추 수가 표와 달라요(창 ${box.buttons} · 표 ${want})`);
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(300);
    }
  }
}
