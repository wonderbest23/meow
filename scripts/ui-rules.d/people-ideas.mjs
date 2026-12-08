/*
 * 사람 탭 · 직원 연결 아이디어 시안(lib/people/ideas.ts · 스위치 PEOPLE_IDEAS_ENABLED) — 375 · 412px. 소스 쪽 규칙: scripts/people-ideas.test.ts
 *   · 모든 카드의 [해 보기] 는 눌리고 그 카드 이름의 첫 화면(시트)이 열린다 — 조각이 하나 이상 · 큰 단추를 누르면 시안 안내 한 줄 · 막을 누르면 닫힌다
 *   · 목록 · 열린 첫 화면마다 공통 check(가로 넘침 · 대비) · 카드와 시트 안 무엇도 화면 폭을 넘지 않는다
 *   · 꼬리표 칩으로 고르면 그 꼬리표 카드만 남고 '전체' 로 돌아온다
 *   · (2026-12-08 갈래) 갈래 칩마다 그 갈래 카드만 · 머리 숫자 = 카드 수 · 갈래 × 꼬리표 모든 짝이 맞거나 안내 한 줄 · '전체' 로 돌아온다
 *     '전체' 에서는 묶음마다 3장 + [더 보기] — 시험은 [더 보기] 를 모두 눌러 펼친 뒤 카드를 센다(펼치면 묶음 카드 수 = 묶음 숫자, 접기로 돌아온다)
 *     갈래 칩 줄은 가로로 밀어 보는 줄이라 그 안의 칩이 화면 밖에 있는 것은 넘침이 아니다(공통 check 와 같은 판정) — 그 줄 자체는 화면 폭 안
 * 스위치가 꺼진 서버면(카드 묶음이 없으면) 건너뛴다. 아이디어 번호는 적지 않는다 — 화면에 있는 카드를 모두 누른다.
 */
export default async function peopleIdeas({ page, BASE, mobile, check, sleep, violations }) {
  if (!mobile) return;
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Fpeople`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  for (const width of [375, 412]) {
    await page.setViewport({ width, height: 860, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/plan/people`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    await page.waitForSelector("[data-people]", { timeout: 20000 }).catch(() => null);
    if (!(await page.evaluate(`Boolean(document.querySelector("[data-people-ideas] [data-people-idea]"))`).catch(() => false))) continue;
    const say = (what) => violations.push(`${width}px · 직원 연결 아이디어 · ${what}`);
    // 접힌 묶음 — 묶음마다 3장 이하가 보이고, 묶음 숫자보다 적으면 [더 보기] 가 있다
    const folded = await page.evaluate(`[...document.querySelectorAll("[data-people-idea-group]")].map((group) => ({ id: group.getAttribute("data-people-idea-group"), shown: group.querySelectorAll("[data-people-idea]").length, total: Number(group.querySelector("h3 span")?.textContent), more: Boolean(group.querySelector("[data-people-idea-more]")) }))`);
    for (const group of folded) {
      if (group.shown > 3) say(`'${group.id}' 묶음이 접혀 있는데 ${group.shown}장이 보여요`);
      if (group.total > group.shown && !group.more) say(`'${group.id}' 묶음에 [더 보기] 가 없어요(${group.shown}/${group.total})`);
    }
    await expandAll();
    for (const group of await page.evaluate(`[...document.querySelectorAll("[data-people-idea-group]")].map((group) => ({ id: group.getAttribute("data-people-idea-group"), shown: group.querySelectorAll("[data-people-idea]").length, total: Number(group.querySelector("h3 span")?.textContent) }))`))
      if (group.shown !== group.total) say(`'${group.id}' 묶음을 펼쳐도 ${group.shown}/${group.total}장`);
    const ids = (await cards()).map((card) => card.id);
    await check(page, `직원 연결 아이디어(목록 ${width})`, width);
    // 가로로 밀어 보는 줄(overflow-x auto · scroll) 안의 것만 뺀다 — 공통 check(scripts/ui-rules.mjs)와 같은 판정. 그 줄 자체는 그대로 잰다
    const wide = (root) => page.evaluate(`(() => { const box = document.querySelector(${JSON.stringify(root)}); if (!box) return ["없음"]; const limit = document.documentElement.clientWidth + 0.5; const scrolled = (el) => { for (let node = el.parentElement; node && node !== box.parentElement; node = node.parentElement) if (/(auto|scroll)/.test(getComputedStyle(node).overflowX)) return true; return false; }; return [...box.querySelectorAll("*")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > limit || r.left < -0.5) && !scrolled(el); }).slice(0, 3).map((el) => el.className || el.tagName); })()`);
    const expandAll = async () => { await page.evaluate(`document.querySelectorAll('[data-people-idea-more][aria-expanded="false"]').forEach((el) => el.click())`); await sleep(150); };
    const cards = () => page.evaluate(`[...document.querySelectorAll("[data-people-ideas] [data-people-idea]")].map((el) => ({ id: el.getAttribute("data-people-idea"), cat: el.getAttribute("data-people-idea-category"), tag: el.querySelector("[data-people-idea-tag]")?.getAttribute("data-people-idea-tag") }))`);
    const headCount = () => page.evaluate(`Number(document.querySelector("[data-people-ideas-count]")?.textContent)`);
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
      await page.evaluate(`document.querySelector('[data-people-idea-filter="${filter}"]')?.click()`); await sleep(150); await expandAll();
      const tags = (await cards()).map((card) => card.tag);
      if (!tags.length || tags.some((tag) => tag !== filter)) say(`'${filter}' 로 골랐는데 다른 꼬리표 카드가 보여요`);
      if ((await headCount()) !== tags.length) say(`'${filter}' 로 골랐는데 머리 숫자가 카드 수와 달라요`);
    }
    await page.evaluate(`document.querySelector('[data-people-idea-filter="all"]')?.click()`); await sleep(150); await expandAll();
    if ((await cards()).length !== ids.length) say("'전체' 로 돌아와도 카드 수가 달라요");

    // 갈래 칩 — 줄은 화면 폭 안 · 갈래마다 그 갈래 카드만(접기 없이 모두) · 갈래 × 꼬리표 모든 짝 · '전체' 로 돌아온다
    const row = await page.evaluate(`(() => { const el = document.querySelector("[data-people-idea-cats]"); if (!el) return null; const r = el.getBoundingClientRect(); return { right: r.right, left: r.left, limit: document.documentElement.clientWidth, overflow: getComputedStyle(el).overflowX }; })()`);
    if (!row) say("갈래 칩 줄이 없어요");
    else if (row.right > row.limit + 0.5 || row.left < -0.5) say("갈래 칩 줄이 화면 폭을 넘어요");
    const cats = await page.evaluate(`[...document.querySelectorAll("[data-people-idea-cat]")].map((el) => el.getAttribute("data-people-idea-cat")).filter((id) => id !== "all")`);
    for (const cat of cats) {
      await page.evaluate(`(() => { const chip = document.querySelector('[data-people-idea-cat="${cat}"]'); chip?.scrollIntoView({ block: "nearest", inline: "center" }); chip?.click(); })()`); await sleep(150);
      const mine = await cards();
      if (mine.length < 3 || mine.some((card) => card.cat !== cat)) say(`갈래 '${cat}' 를 골랐는데 카드가 ${mine.length}장이거나 다른 갈래가 섞였어요`);
      if ((await headCount()) !== mine.length) say(`갈래 '${cat}' 머리 숫자가 카드 수와 달라요`);
      if (await page.evaluate(`Boolean(document.querySelector("[data-people-idea-more]"))`)) say(`갈래 '${cat}' 를 골랐는데 [더 보기] 가 남아 있어요(모두 보여야)`);
      const over = await wide("[data-people-ideas]");
      if (over.length) say(`갈래 '${cat}' 에서 화면 폭을 넘는 것: ${over.join(", ")}`);
      for (const filter of filters) {
        await page.evaluate(`document.querySelector('[data-people-idea-filter="${filter}"]')?.click()`); await sleep(100);
        const both = await cards(), none = await page.evaluate(`Boolean(document.querySelector("[data-people-ideas-none]"))`);
        if (both.some((card) => card.cat !== cat || card.tag !== filter)) say(`'${cat}' × '${filter}' 에 다른 카드가 섞였어요`);
        if (!both.length && !none) say(`'${cat}' × '${filter}' 가 비었는데 안내 한 줄이 없어요`);
        if ((await headCount()) !== both.length) say(`'${cat}' × '${filter}' 머리 숫자가 카드 수와 달라요`);
      }
      await page.evaluate(`document.querySelector('[data-people-idea-filter="all"]')?.click()`); await sleep(100);
    }
    await page.evaluate(`document.querySelector('[data-people-idea-cat="all"]')?.click()`); await sleep(150); await expandAll();
    if ((await cards()).length !== ids.length || (await headCount()) !== ids.length) say("갈래를 '전체' 로 돌려도 카드 수가 달라요");
    await page.evaluate(`document.querySelectorAll('[data-people-idea-more][aria-expanded="true"]').forEach((el) => el.click())`); await sleep(150);
    if (await page.evaluate(`[...document.querySelectorAll("[data-people-idea-group]")].some((group) => group.querySelectorAll("[data-people-idea]").length > 3)`)) say("[접기] 를 눌러도 묶음이 3장으로 돌아가지 않아요");
  }
}
