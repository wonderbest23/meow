/*
 * 사람 탭 · 직원 연결 아이디어 시안(lib/people/ideas.ts · 스위치 PEOPLE_IDEAS_ENABLED) — 375 · 412px. 소스 쪽 규칙: scripts/people-ideas.test.ts
 *   · 모든 카드의 [해 보기] 는 눌리고 그 카드 이름의 첫 화면(시트)이 열린다 — 조각이 하나 이상 · 큰 단추를 누르면 시안 안내 한 줄 · 막을 누르면 닫힌다
 *   · 목록 · 열린 첫 화면마다 공통 check(가로 넘침 · 대비) · 카드와 시트 안 무엇도 화면 폭을 넘지 않는다
 *   · 꼬리표 칩으로 고르면 그 꼬리표 카드만 남고 '전체' 로 돌아온다
 * 스위치가 꺼진 서버면(카드 묶음이 없으면) 건너뛴다. 아이디어 번호는 적지 않는다 — 화면에 있는 카드를 모두 누른다.
 */
export default async function peopleIdeas({ page, BASE, mobile, check, sleep, violations }) {
  if (!mobile) return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Fpeople`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  for (const width of [375, 412]) {
    await page.setViewport({ width, height: 860, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    await page.waitForSelector("[data-people]", { timeout: 20000 }).catch(() => null);
    const ids = await page.evaluate(`[...document.querySelectorAll("[data-people-ideas] [data-people-idea]")].map((el) => el.getAttribute("data-people-idea"))`).catch(() => []);
    if (!ids.length) continue;
    const say = (what) => violations.push(`${width}px · 직원 연결 아이디어 · ${what}`);
    await check(page, `직원 연결 아이디어(목록 ${width})`, width);
    const wide = (root) => page.evaluate(`(() => { const box = document.querySelector(${JSON.stringify(root)}); if (!box) return ["없음"]; const limit = document.documentElement.clientWidth + 0.5; return [...box.querySelectorAll("*")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > limit || r.left < -0.5); }).slice(0, 3).map((el) => el.className || el.tagName); })()`);
    const over = await wide("[data-people-ideas]");
    if (over.length) say(`목록에서 화면 폭을 넘는 것: ${over.join(", ")}`);
    const count = await page.evaluate(`Number(document.querySelector("[data-people-ideas-count]")?.textContent)`);
    if (count !== ids.length) say(`머리 숫자 ${count} ≠ 카드 ${ids.length}`);

    for (const id of ids) {
      const name = await page.evaluate(`(() => { const card = document.querySelector('[data-people-idea="${id}"]'); const button = card?.querySelector("[data-people-idea-open]"); if (!button || button.disabled) return null; button.scrollIntoView({ block: "center" }); button.click(); return card.querySelector("[data-people-idea-name]")?.textContent ?? ""; })()`);
      if (name === null) { say(`'${id}' 카드에 [해 보기] 가 없거나 눌리지 않아요`); continue; }
      await sleep(650);
      const seen = await page.evaluate(`(() => { const sheet = document.querySelector("[data-people-idea-sheet]"); if (!sheet) return null; const first = sheet.querySelector("[data-people-idea-first]"); return { label: sheet.getAttribute("aria-label"), title: sheet.querySelector("h2")?.textContent ?? "", first: first?.getAttribute("data-people-idea-first") ?? "", blocks: sheet.querySelectorAll("[data-idea-block]").length, action: Boolean(sheet.querySelector("[data-people-idea-action]")) }; })()`);
      if (!seen) { say(`'${name}' [해 보기] 를 눌러도 첫 화면이 열리지 않아요`); continue; }
      if (seen.title !== name || seen.first !== id) say(`'${name}' 을 눌렀는데 다른 첫 화면이 열렸어요(${seen.title})`);
      if (!seen.blocks || !seen.action) say(`'${name}' 첫 화면이 비었어요(조각 ${seen.blocks} · 단추 ${seen.action})`);
      await check(page, `직원 연결 아이디어(${name} ${width})`, width);
      const out = await wide("[data-people-idea-sheet]");
      if (out.length) say(`'${name}' 첫 화면에서 화면 폭을 넘는 것: ${out.join(", ")}`);
      const moved = await page.evaluate(`(() => { const sheet = document.querySelector("[data-people-idea-sheet]"); const item = sheet.querySelector('[data-idea-side="left"] [data-idea-move]'); if (!item) return null; const text = item.textContent; item.click(); return text; })()`);
      if (moved !== null) { await sleep(150); if (!(await page.evaluate(`[...document.querySelectorAll('[data-people-idea-sheet] [data-idea-side="right"] [data-idea-move]')].some((el) => el.textContent === ${JSON.stringify(moved)})`))) say(`'${name}' 판에서 줄을 눌러도 반대쪽으로 가지 않아요`); }
      await page.evaluate(`document.querySelector("[data-people-idea-sheet] [data-people-idea-action]")?.click()`); await sleep(150);
      if (!(await page.evaluate(`(document.querySelector("[data-people-idea-sheet] [data-people-idea-draft]")?.textContent ?? "").trim().length > 0`))) say(`'${name}' 큰 단추를 눌러도 시안 안내가 없어요`);
      await page.evaluate(`document.querySelector("[data-people-idea-scrim]")?.click()`); await sleep(200);
      if (await page.evaluate(`Boolean(document.querySelector("[data-people-idea-sheet]"))`)) say(`'${name}' 첫 화면이 막을 눌러도 닫히지 않아요`);
    }

    const filters = await page.evaluate(`[...document.querySelectorAll("[data-people-idea-filter]")].map((el) => el.getAttribute("data-people-idea-filter")).filter((id) => id !== "all")`);
    for (const filter of filters) {
      await page.evaluate(`document.querySelector('[data-people-idea-filter="${filter}"]')?.click()`); await sleep(150);
      const tags = await page.evaluate(`[...document.querySelectorAll("[data-people-idea] [data-people-idea-tag]")].map((el) => el.getAttribute("data-people-idea-tag"))`);
      if (!tags.length || tags.some((tag) => tag !== filter)) say(`'${filter}' 로 골랐는데 다른 꼬리표 카드가 보여요`);
    }
    await page.evaluate(`document.querySelector('[data-people-idea-filter="all"]')?.click()`); await sleep(150);
    if ((await page.evaluate(`document.querySelectorAll("[data-people-idea]").length`)) !== ids.length) say("'전체' 로 돌아와도 카드 수가 달라요");
  }
}
