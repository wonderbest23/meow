/*
 * 믿을 수 있는 픽(2026-12-10 사장님) — 가격 비교 카드의 픽 줄을 휴대폰 폭 320 · 375 에서 잰다(단위 규칙 scripts/rule-trusted-pick.test.ts).
 *   장면: /dev/talk-cards 의 [data-pick-fixture] 넷 — reviews(후기 있음) · plain(후기 없음) · tie(같은 값) · none(한 사이트 시세 · 픽 없음)
 *   ① 픽 줄은 reviews · plain · tie 에 하나씩, none 에는 없다 · 픽은 첫 줄(1️⃣)에만
 *   ② '믿을 수 있는 픽' 알약은 한 줄(줄이 바뀌지 않는다) · 카드 안에 있다 · 이유 글이 알약 옆 · 아래에 보인다(잘리지 않음)
 *   ③ 픽이 아닌 줄의 '후기 N개'는 reviews 장면에 보인다 · 카드 · 화면 가로 넘침 없음
 *   ④ 픽이 있는 장면만 카드 다음 말풍선에 픽 한 문장('가장 저렴한')
 *   ⑤ brand(한 업체의 지점들이 같은 값 · 2026-12-11 점검 30차 10): 알약 줄은 업체 한 줄(이름 '… · 지점 N곳') · 그 아래 지점 링크 줄 N개(카드 안 · 잘림 없음 · 서로 다른 주소) ·
 *      줄 전체는 링크가 아니다(링크 안 링크 없음) · 카드 다음 말풍선이 그 업체 이름을 말한다
 * 1440 은 휴대폰 틀이 같은 카드를 그리므로 휴대폰 폭에서만 잰다.
 */
const CASES = ["reviews", "plain", "tie", "brand", "none"];

export default async function trustedPick({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 믿을 수 있는 픽 · ${text}`);
    if (at !== width) await page.setViewport({ width: at, height: 900, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector("[data-pick-fixture=reviews] [data-talk-compare]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards 에 픽 장면이 없어요"); continue; }
    await sleep(200);
    const seen = await page.evaluate((cases) => cases.map((key) => {
      const host = document.querySelector(`[data-pick-fixture=${key}]`), card = host?.querySelector("[data-talk-compare]");
      if (!card) return { key, missing: true };
      const c = card.getBoundingClientRect();
      const items = [...card.querySelectorAll("[data-talk-compare-item]")];
      const picks = [...card.querySelectorAll("[data-talk-compare-pick]")];
      const badge = picks[0]?.querySelector("b"), b = badge?.getBoundingClientRect(), p = picks[0]?.getBoundingClientRect();
      const lineH = badge ? parseFloat(getComputedStyle(badge).lineHeight) : 0;
      const reviews = [...card.querySelectorAll("[data-talk-compare-reviews]")].map((el) => el.textContent?.trim() ?? "");
      const after = (host.querySelector(":scope > p")?.textContent ?? "").replace(/\u2060/g, "").replace(/\u00a0/g, " ");
      const branches = [...(items[0]?.querySelectorAll("[data-talk-compare-branch]") ?? [])].map((el) => { const r = el.getBoundingClientRect(); return { href: el.getAttribute("href") ?? "", tag: el.tagName, inCard: r.left >= c.left - 0.5 && r.right <= c.right + 0.5, cut: el.scrollWidth > el.clientWidth + 1, nested: Boolean(el.parentElement?.closest("a")) }; });
      const firstName = items[0]?.querySelector("[data-talk-compare-name]")?.textContent?.replace(/\u2060/g, "").replace(/\u00a0/g, " ").replace(/^\S+\s/, "").trim() ?? "";
      return {
        key, picks: picks.length, pickInFirst: picks.length ? items[0]?.contains(picks[0]) ?? false : true,
        badge: badge ? { text: badge.textContent?.trim(), h: b.height, lineH, inCard: b.left >= c.left - 0.5 && b.right <= c.right + 0.5 } : null,
        pick: p ? { inCard: p.left >= c.left - 0.5 && p.right <= c.right + 0.5, cut: picks[0].scrollWidth > picks[0].clientWidth + 1, text: picks[0].textContent?.trim() ?? "" } : null,
        reviews, after, branches, firstName, firstIsLink: items[0]?.tagName === "A", cardOver: card.scrollWidth - card.clientWidth, right: c.right, view: document.documentElement.clientWidth,
      };
    }), CASES).catch(() => []);
    const docOver = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth).catch(() => 0);
    if (docOver > 1) bad(`화면이 옆으로 ${docOver}px 넘쳐요`);
    for (const m of seen) {
      if (m.missing) { bad(`${m.key} 장면이 없어요`); continue; }
      const want = m.key === "none" ? 0 : 1;
      if (m.picks !== want) bad(`${m.key}: 픽 줄 ${m.picks} ≠ ${want}`);
      if (!m.pickInFirst) bad(`${m.key}: 픽이 첫 줄이 아니에요`);
      if (want && (!m.badge || m.badge.text !== "믿을 수 있는 픽")) bad(`${m.key}: 알약 글 ${m.badge?.text}`);
      if (m.badge && m.badge.h > m.badge.lineH + 1) bad(`${m.key}: 알약이 두 줄이에요(높이 ${m.badge.h} > ${m.badge.lineH})`);
      if (m.badge && !m.badge.inCard) bad(`${m.key}: 알약이 카드 밖이에요`);
      if (m.pick && (!m.pick.inCard || m.pick.cut)) bad(`${m.key}: 픽 줄이 카드 밖 · 잘림(${m.pick.text})`);
      if (m.cardOver > 1 || m.right > m.view + 0.5) bad(`${m.key}: 카드가 옆으로 넘쳐요(${m.cardOver} · ${m.right}/${m.view})`);
      if (m.key === "reviews" && !(m.reviews.length >= 1 && m.reviews.every((text) => /^후기 [\d,]+개$/.test(text)))) bad(`reviews: 다른 줄의 '후기 N개' ${JSON.stringify(m.reviews)}`);
      if (want ? !m.after.includes("가장 저렴한") : m.after.includes("가장 저렴한")) bad(`${m.key}: 카드 다음 픽 문장 ${JSON.stringify(m.after)}`);
      if (m.key === "brand") {
        const brand = m.firstName.split(" · ")[0] ?? "";
        if (!/ · 지점 \d+곳$/.test(m.firstName) || !brand) bad(`brand: 알약 줄 이름이 업체 한 줄이 아니에요(${m.firstName})`);
        if (brand && !m.after.includes(`인 ${brand}`)) bad(`brand: 말풍선이 알약 줄 업체(${brand})를 말하지 않아요 ${JSON.stringify(m.after)}`);
        // 지점 링크 줄 수 = 업체 줄 이름이 말하는 지점 수(서로 다른 주소)
        const said = Number(/ · 지점 (\d+)곳$/.exec(m.firstName)?.[1] ?? NaN);
        if (!(said >= 2) || m.branches.length !== said || new Set(m.branches.map((b) => b.href)).size !== said) bad(`brand: 지점 링크 줄 ${m.branches.length} ≠ ${said} · ${JSON.stringify(m.branches.map((b) => b.href))}`);
        if (m.firstIsLink || m.branches.some((b) => b.tag !== "A" || b.nested)) bad("brand: 줄 전체가 링크이거나 링크 안에 링크");
        if (m.branches.some((b) => !b.inCard || b.cut)) bad("brand: 지점 줄이 카드 밖 · 잘림");
      } else if (m.branches.length) bad(`${m.key}: 지점 줄이 있어요`);
    }
  }
  await page.setViewport({ width, height: 900, isMobile: true, hasTouch: true }).catch(() => {});
}
