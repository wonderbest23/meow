/*
 * 대화 밖 탭 글 규칙(2026-12-11 사장님 '쓸데없는 문구는 없어졌으면' · '상태 · 종류는 제목 옆 작은 표' — 대화 카드 규칙 scripts/ui-rules.d/card-text-plain.mjs 와 같은 뜻) — 375 · 320px.
 * 단위 규칙: scripts/rule-card-text-plain.test.ts 15
 *   ① 모음함(/plan/files) 빈 상태 — [파일] · [미디어] 두 칸 모두 아이콘 · 제목 · (단추)뿐, 설명 글 줄이 없다(HANDOFF 빈 상태 = 제목 + 단추)
 *   ② 사람(/plan/people) 직원 연결 카드 — 제목 · [직원 연결]뿐, 설명 글 줄이 없다
 *   ③ 찾아보기(/plan/explore) 일감 줄 — 종류(문서 · 브라우저) · '준비 중'은 제목 칸 안 작은 표([data-card-tag]), 제목 글 바로 뒤 같은 줄 · 한 줄 · 줄 안.
 *      따로 한 줄(예전 [data-explore-tools] · 준비 중 알약)이 없다
 *   ④ 세 화면 모두 가로 넘침 없음
 * 합성 로그인(syn-1)으로 연다. 화면이 안 뜨면 '검사 못 함'으로 남긴다(빈 검사가 초록이 되지 않게).
 */

function emptyLines([selector]) {
  const host = document.querySelector(selector);
  if (!host) return null;
  const cleanIn = (text) => (text ?? "").replace(/\s+/g, " ").trim();
  // 글 줄 = 글자가 있는 p · span · small(단추 · 제목 안은 뺀다)
  const title = host.querySelector("[data-files-empty-title], h2");
  const lines = [...host.querySelectorAll("p, small, span")].filter((el) => !el.closest("a, button") && el !== title && !title?.contains(el) && cleanIn(el.textContent) && getComputedStyle(el).display !== "none").map((el) => cleanIn(el.textContent));
  return { title: cleanIn(title?.textContent), lines, buttons: host.querySelectorAll("a, button").length };
}

function exploreRows() {
  const cleanIn = (text) => (text ?? "").replace(/⁠/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  const rows = [...document.querySelectorAll("[data-explore-task]")];
  const out = [];
  for (const row of rows) {
    const id = row.getAttribute("data-explore-task");
    if (row.querySelector("[data-explore-tools]")) out.push(`${id}: 종류가 따로 한 줄이에요`);
    const title = row.querySelector("[data-explore-title]"), tag = title?.querySelector("[data-card-tag]");
    if (!tag) { out.push(`${id}: 제목 옆 종류 · 상태 표가 없어요`); continue; }
    const b = tag.getBoundingClientRect(), lineH = parseFloat(getComputedStyle(tag).lineHeight) || b.height;
    let last = null;
    const walk = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) { if (tag.contains(node) || !cleanIn(node.data)) continue; const range = document.createRange(); range.selectNodeContents(node); const rects = [...range.getClientRects()].filter((r) => r.width > 0); if (rects.length) last = rects.at(-1); }
    if (!last || Math.abs((last.top + last.bottom) / 2 - (b.top + b.bottom) / 2) > lineH / 2 || last.right > b.left + 1) out.push(`${id}: 표 '${cleanIn(tag.textContent)}'가 제목 글 바로 뒤 같은 줄이 아니에요`);
    if (b.height > lineH + 1) out.push(`${id}: 표가 두 줄이에요`);
    const box = row.getBoundingClientRect();
    if (b.right > box.right + 0.5) out.push(`${id}: 표가 줄 밖이에요`);
  }
  return { rows: rows.length, out };
}

export default async function tabTextPlain({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Ffiles`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 탭 글 규칙 · ${text}`);
    await page.setViewport({ width: at, height: 860, isMobile: true, hasTouch: true });
    const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    // ① 모음함 — 합성 계정은 만든 것이 없어 두 칸 모두 빈 상태
    await page.goto(`${BASE}/plan/files`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (!(await page.waitForSelector("[data-files-empty-title]", { timeout: 20000 }).catch(() => null))) bad("검사 못 함: 모음함 빈 상태가 없어요");
    else {
      for (const tab of ["파일", "미디어"]) {
        if (tab === "미디어") { await page.evaluate(() => [...document.querySelectorAll("[data-files-segment] button")][1]?.click()); await sleep(300); }
        const empty = await page.evaluate(emptyLines, ["[data-files-empty]"]);
        if (!empty || !empty.title) bad(`검사 못 함: 모음함 [${tab}] 빈 상태 제목이 없어요`);
        else if (empty.lines.length) bad(`모음함 [${tab}] 빈 상태에 설명 줄 '${empty.lines[0].slice(0, 30)}'`);
      }
      if ((await over()) > 1) bad("모음함이 옆으로 넘쳐요");
    }
    // ② 사람
    await page.goto(`${BASE}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (!(await page.waitForSelector("[data-people-empty]", { timeout: 20000 }).catch(() => null))) bad("검사 못 함: 사람 탭 직원 연결 카드가 없어요");
    else {
      const empty = await page.evaluate(emptyLines, ["[data-people-empty]"]);
      if (!empty?.title || empty.buttons < 1) bad(`검사 못 함: 직원 연결 카드 제목 · 단추(${JSON.stringify(empty)})`);
      else if (empty.lines.length) bad(`직원 연결 카드에 설명 줄 '${empty.lines[0].slice(0, 30)}'`);
      if ((await over()) > 1) bad("사람 탭이 옆으로 넘쳐요");
    }
    // ③ 찾아보기
    await page.goto(`${BASE}/plan/explore`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    if (!(await page.waitForSelector("[data-explore-task]", { timeout: 20000 }).catch(() => null))) bad("검사 못 함: 찾아보기 일감 줄이 없어요");
    else {
      await sleep(200);
      const list = await page.evaluate(exploreRows);
      for (const line of list.out) bad(`찾아보기 ${line}`);
      if (list.rows < 3) bad(`검사 못 함: 찾아보기 일감 줄 ${list.rows}`);
      if ((await over()) > 1) bad("찾아보기가 옆으로 넘쳐요");
    }
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
}
