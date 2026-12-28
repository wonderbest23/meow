/*
 * 찾아보기 · 사업 구경 '눌러서 보이는 화면' — 누르면 뜨는 화면이 비거나 막히지 않는다(2026-12-08 사장님: "눌러서 보이는 화면들도 운영에 바로 도입할 수 있게").
 *   일감 시트   지금 되는 일: ① 해 드리는 일 ② 미리 알려 주시면 좋아요 ③ 받는 것(실제로 맡겨 받은 결과, 없으면 글) ⑤ 쓰는 도구가 보인다
 *               준비 중인 일: 왜 아직인지 + 대신 할 일 단추 → 누르면 그 일의 시트로 바뀌고 [이 일 맡기기]가 있다
 *   예시 참여   단추 → 확인 시트(금액) → [확인] → 결과(바뀐 것) → [내 참여 보기] → '내 참여 · 저장'에 그 사업 줄이 있다
 *   돌아오기    펀딩 칸에서 상세로 갔다 ←로 오면 같은 칸
 *   없는 번호   공통 404 가 아니라 '찾는 사업이 없어요' + 사업 구경으로 돌아가는 단추
 * 소스 쪽 규칙: scripts/explore-tasks.test.ts (h) · scripts/explore-showcase.test.ts (l). 휴대폰 폭(375)에서만.
 */
import { nowPart, pickPart } from "../explore-pick.mjs";

export default async function showcasePress({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile) return;
  const bad = (line) => violations.push(`${width}px · 찾아보기 눌러 보기 · ${line}`);
  const click = (selector) => page.evaluate((s) => { const el = document.querySelector(s); el?.click(); return Boolean(el); }, selector);
  const login = (next) => page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent(next)}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});

  // ── 일감 시트 ──
  await login("/plan/explore");
  if (!(await page.waitForSelector("[data-explore-task]", { timeout: 30000 }).then(() => true).catch(() => false))) { bad("검사 못 함: 찾아보기가 뜨지 않았어요"); return; }
  if (!(await pickPart(page, "[data-explore-chip=all]"))) bad("맡길 일에서 '전체'를 못 골랐어요");
  const openTask = async (id) => { await click(`[data-explore-open="${id}"]`); return page.waitForSelector(`dialog[data-explore-sheet="${id}"][open]`, { timeout: 5000 }).then(() => true).catch(() => false); };
  if (!(await openTask("market-check"))) bad("지금 되는 일(market-check) 시트가 열리지 않았어요");
  else {
    // 받는 것(예시)은 시트가 열린 뒤 받아 온다 — 온 뒤에 센다(안 오면 아래에서 빈칸으로 잡힌다)
    await page.waitForFunction(() => document.querySelector("dialog[open] [data-explore-sheet-part=get]")?.children.length, { timeout: 8000 }).catch(() => {});
    const parts = await page.evaluate(() => [...document.querySelectorAll("dialog[open] [data-explore-sheet-part]")].filter((el) => el.children.length).map((el) => el.dataset.exploreSheetPart));
    for (const part of ["does", "bring", "get", "tools"]) if (!parts.includes(part)) bad(`지금 되는 일 시트에 '${part}' 칸이 비었어요`);
    if (!(await page.$("dialog[open] [data-explore-sheet-start]"))) bad("지금 되는 일 시트에 [이 일 맡기기]가 없어요");
    await page.keyboard.press("Escape"); await sleep(300);
  }
  if (!(await openTask("brand-search"))) bad("준비 중인 일(brand-search) 시트가 열리지 않았어요");
  else {
    const why = await page.evaluate(() => document.querySelector("dialog[open] [data-explore-sheet-why]")?.innerText ?? "");
    if (why.trim().length < 10) bad("준비 중 시트에 왜 아직인지가 없어요");
    const alt = await page.evaluate(() => document.querySelector("dialog[open] [data-explore-sheet-instead]")?.dataset.exploreSheetInstead ?? "");
    if (!alt) bad("준비 중 시트에 대신 할 일 단추가 없어요");
    else {
      await click(`dialog[open] [data-explore-sheet-instead="${alt}"]`); await sleep(400);
      if (!(await page.$(`dialog[data-explore-sheet="${alt}"][open] [data-explore-sheet-start]`))) bad(`대신 할 일(${alt})을 눌러도 그 일의 시트(맡기기 단추)로 바뀌지 않았어요`);
    }
    await page.keyboard.press("Escape"); await sleep(300);
  }

  // ── 예시 참여 확인 → 내 참여 ──
  await login("/plan/explore/showcase/alley-lunchbox");
  if (!(await page.waitForSelector("[data-showcase-dock]", { timeout: 30000 }).then(() => true).catch(() => false))) { bad("검사 못 함: 사업 상세가 뜨지 않았어요"); return; }
  if (await page.$("[data-showcase-action=pledge-cancel]")) { await click("[data-showcase-action=pledge-cancel]"); await sleep(300); }
  if (!(await click("[data-showcase-action=pledge]"))) bad("모집 중 상세에 예시 참여 단추가 없어요");
  else {
    await sleep(400);
    if (!(await page.$("dialog[data-showcase-confirm-sheet=ask][open]"))) bad("예시 참여 단추를 눌러도 확인 시트가 뜨지 않았어요(한 번에 넣으면 안 돼요)");
    if (await page.$("[data-showcase-pledge]")) bad("확인 전에 예시 참여가 들어갔어요");
    await click("[data-showcase-confirm=ok]"); await sleep(400);
    const changed = await page.evaluate(() => document.querySelector("[data-showcase-confirm-changed]")?.innerText ?? "");
    if (!/→/.test(changed)) bad("확인 뒤 결과에 바뀐 것(전 → 후)이 없어요");
    await click("[data-showcase-confirm-mine]");
    const arrived = await page.waitForSelector("[data-showcase-mine-list=pledges] [data-showcase-pledge-row]", { timeout: 15000 }).then(() => true).catch(() => false);
    if (!arrived) bad("[내 참여 보기]를 눌러도 '내 참여 · 저장'에 넣은 사업이 보이지 않아요");
    // 치우기 — 다음 규칙이 깨끗한 상태로
    await login("/plan/explore/showcase/alley-lunchbox");
    await page.waitForSelector("[data-showcase-dock]", { timeout: 30000 }).catch(() => {});
    await click("[data-showcase-action=pledge-cancel]"); await sleep(300);
  }

  // ── 돌아오기 — 펀딩 칸을 지킨다 ──
  await login("/plan/explore#showcase");
  if (await pickPart(page, "[data-showcase-purpose=fund]")) {
    const card = await page.evaluate(() => { const a = document.querySelector("[data-showcase-card] a, a[data-showcase-card]"); return a?.getAttribute("href") ?? ""; });
    if (card) {
      await click("[data-showcase-card] a, a[data-showcase-card]");
      await page.waitForSelector("[data-showcase-screen]", { timeout: 20000 }).catch(() => {});
      await page.evaluate(() => history.back()); await sleep(1500);
      await page.waitForSelector("[data-explore-part-open]", { timeout: 20000 }).catch(() => {}); await sleep(500);
      const pressed = await nowPart(page);
      if (pressed !== "fund") bad(`상세에서 ←로 돌아오면 고른 칸(펀딩)이 풀려요(지금 '${pressed || "없음"}')`);
    }
  } else bad("사업 구경에서 펀딩을 못 골랐어요");

  // ── 없는 번호 ──
  await login("/plan/explore/showcase/no-such-business");
  if (!(await page.waitForSelector("[data-showcase-missing-back]", { timeout: 20000 }).then(() => true).catch(() => false))) bad("없는 사업 번호에서 '찾는 사업이 없어요' 화면이 뜨지 않았어요");
}
