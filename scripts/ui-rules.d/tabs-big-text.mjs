/*
 * 화면 규칙 tabs-big-text — 탭 화면(둘러보기 · 사람 · 사람 프로필 · 사업 구경 상세)이 큰 글씨(200%)에서 잘리거나 겹치지 않는다.
 * 까닭(2026-12-07 사이트 점검 B-76 · 77 · 79 · 80 · B-20): 칸 높이 · 폭을 박아 큰 글씨에서 [시작] 글자가 반쯤 잘리고, 이모지가 제목 위로 겹치고,
 *   묶음 접기 화살표가 화면 밖으로 나가고, 프로필 값이 이름을 덮었다. 사업 구경 상세는 질문 칸을 펴면 [질문 남기기]가 아래 고정 막대 밑에 걸렸다.
 * 큰 글씨 흉내: 아이폰 글자 크기처럼 화면 안 모든 글자를 두 배로(계산된 글자 크기 · 줄 높이 × 2, 뿌리 글자 크기만이 아니라 px 글자도).
 * 375px 휴대폰 폭에서만. 재는 것:
 *   a) 화면 폭을 넘는 것이 없다
 *   b) 단추 · 링크 안 글자가 그 상자 밖으로 넘치지 않는다(일부러 말줄임 … 한 글은 뺀다)
 *   c) 둘러보기 줄의 그림 칸과 제목이 겹치지 않는다
 *   d) 사업 구경 상세 — 질문 칸을 펴면 [질문 남기기]가 아래 고정 막대 위에 보인다(보통 글씨 · 큰 글씨 둘 다)
 * 소스 쪽 규칙: scripts/site-check-tabs.test.ts
 */
const BIG = `(() => {
  const all = [...document.querySelectorAll("body *")];
  const sizes = all.map((el) => { const s = getComputedStyle(el); return [parseFloat(s.fontSize), s.lineHeight.endsWith("px") ? parseFloat(s.lineHeight) : null]; });
  all.forEach((el, i) => { const [f, l] = sizes[i]; if (f) el.style.fontSize = f * 2 + "px"; if (l) el.style.lineHeight = l * 2 + "px"; });
  return all.length;
})()`;
const MEASURE = `(() => {
  const out = [];
  const limit = document.documentElement.clientWidth + 0.5;
  const name = (el) => (el.textContent || el.getAttribute("aria-label") || el.tagName).trim().replace(/\\s+/g, " ").slice(0, 24);
  const root = document.querySelector("[data-side-screen], [data-showcase-screen]") || document.body;
  for (const el of root.querySelectorAll("*")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > limit) { out.push("화면 폭을 넘어요: " + name(el)); break; }
  }
  for (const el of root.querySelectorAll("button, a, [role=button]")) {
    const s = getComputedStyle(el);
    if (s.textOverflow === "ellipsis" || s.display === "none" || s.visibility === "hidden") continue;
    if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2) out.push("글자가 상자 밖으로 넘쳐요: " + name(el));
  }
  for (const row of root.querySelectorAll("[data-explore-row], [data-explore-task]")) {
    const kids = [...row.children].map((el) => el.getBoundingClientRect()).filter((r) => r.width > 0);
    for (let i = 0; i + 1 < kids.length; i++) {
      const a = kids[i], b = kids[i + 1];
      if (a.right > b.left + 0.5 && a.bottom > b.top + 0.5 && a.top < b.bottom - 0.5 && a.left < b.right - 0.5) { out.push("둘러보기 줄 칸이 겹쳐요: " + name(row)); break; }
    }
  }
  return out.slice(0, 6);
})()`;
const DOCK = `(() => {
  const press = document.querySelector('[data-showcase-panel="question"] [data-showcase-action="question"]');
  const dock = document.querySelector("[data-showcase-dock]");
  if (!press) return "질문 칸이 펴지지 않았어요";
  if (!dock || !dock.firstElementChild) return null;
  const p = press.getBoundingClientRect(), d = dock.firstElementChild.getBoundingClientRect();
  return p.bottom > d.top + 0.5 ? "[질문 남기기]가 아래 고정 막대 밑에 걸려요(" + Math.round(p.bottom - d.top) + "px)" : null;
})()`;

export default async function tabsBigText({ page, BASE, mobile, violations, sleep }) {
  if (!mobile) return;
  const say = (where, line) => violations.push(`375px · 큰 글씨 · ${where} · ${line}`);
  const go = (path) => page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  const press = (selector) => page.evaluate((s) => { const el = document.querySelector(s); if (!el) return false; el.scrollIntoView({ block: "center" }); el.click(); return true; }, selector).catch(() => false);
  const measure = async (where) => {
    for (const big of [false, true]) {
      if (big) { await page.evaluate(BIG).catch(() => null); await sleep(300); }
      const found = await page.evaluate(MEASURE).catch(() => null);
      if (!Array.isArray(found)) continue;
      for (const line of found) say(`${where}${big ? " 200%" : " 100%"}`, line);
    }
  };
  await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true }).catch(() => null);
  await go(`/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/explore")}`);
  await sleep(800);
  await measure("둘러보기");

  // 사람 — 큰 글씨 전에 한 사람을 더해 묶음 · 프로필까지 본다(이 기기 저장 · 계정 표시가 이미 찍힌 뒤)
  await go("/plan/people");
  await sleep(800);
  const hasPerson = await page.evaluate(`Boolean(document.querySelector("[data-person]"))`).catch(() => false);
  if (!hasPerson && await press("[data-people-add]")) {
    await sleep(400);
    await page.evaluate(`(() => { const el = document.querySelector('[data-people-form] input[name="name"]'); if (!el) return; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "큰글씨 확인용 아주 긴 거래처 이름 주식회사"); el.dispatchEvent(new Event("input", { bubbles: true })); })()`).catch(() => null);
    await sleep(200);
    await press('[data-people-form] button[type="submit"]');
    await sleep(500);
  }
  await go("/plan/people");
  await sleep(800);
  await measure("사람");
  await go("/plan/people");
  await sleep(600);
  const href = await page.evaluate(`document.querySelector("[data-person]")?.getAttribute("href") ?? null`).catch(() => null);
  if (typeof href === "string" && href) { await go(href); await sleep(800); await measure("사람 프로필"); }

  // 사업 구경 상세 — 질문 칸을 펴면 [질문 남기기]가 막대 위에(보통 · 큰 글씨)
  for (const big of [false, true]) {
    await go("/plan/explore/showcase/alley-lunchbox");
    if (!(await page.waitForSelector?.("[data-showcase-toggle=question]", { timeout: 30000 }).then(() => true).catch(() => false))) { say("사업 구경 상세", "검사 못 함: 상세가 뜨지 않았어요"); break; }
    if (big) { await page.evaluate(BIG).catch(() => null); await sleep(300); }
    await press("[data-showcase-toggle=question]");
    await sleep(700);
    const covered = await page.evaluate(DOCK).catch(() => null);
    if (typeof covered === "string") say(`사업 구경 상세${big ? " 200%" : " 100%"}`, covered);
    if (big) { const found = await page.evaluate(MEASURE).catch(() => null); if (Array.isArray(found)) for (const line of found) say("사업 구경 상세 200%", line); }
  }
}
