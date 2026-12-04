/*
 * 화면 규칙 ⑯ — 나 탭 › 앱 · 서비스 연결 · 연결 상세(scripts/ui-rules.mjs 가 부른다. 소스 쪽은 scripts/connect-apps.test.ts).
 *   기준 = lib/connect/apps-measured.json(참고 앱 12-12-a 실측 · 대입 값 한 곳). 계산된 상자 · 스타일로 잰다:
 *   머리줄 ← · + 원 44(좌우 16) · 제목 19 / 보안 상자 60 r20(원 아래 20 · 좌우 16 · 타일 36 왼 14 · 글 78) / 알약 29 · 사이 8 · 고른 칸 검정 /
 *   첫 묶음 머리 가운데 = 알약 아래 30 · 머리 → 첫 아이콘 29 · 줄 간격 59 · 아이콘 40 r10 · 글 68 · + 24(오른 18) · 마지막 아이콘 → 다음 머리 42 · 묶음마다 3줄 + 전체 보기 /
 *   떠 있는 검색 56 · 좌우 32 · 아래 40.
 *   동작: + → 검색 칸 · 전체 보기 → 그 분류 알약 · 검색 '네이버' → 목록의 네이버 서비스 셋(한 번씩) · 목록 밖 '토스' → '연결 추가' 줄 → 대화 입력창 초안(보내지 않음) · 상세 ← · 목록 밖 키 404 · [+] 메뉴 줄.
 *   합성 미리보기에는 작업 서버 · 금고가 없어 '연결됨' 줄 · [연결 끊기] 확인 창은 소스 시험이 본다. 375 · 412 넘침 없음 · 대비(check)
 */
const MEASURED = JSON.parse((await import("node:fs")).readFileSync(new URL("../lib/connect/apps-measured.json", import.meta.url), "utf8"));

const LIST = (M) => `((M) => {
  const out = [], W = innerWidth, H = innerHeight, q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)], cs = el => getComputedStyle(el), box = el => el.getBoundingClientRect();
  const v = (g, n) => M[g][n].v, near = (a, b, d = 1) => Math.abs(a - b) <= d, mid = el => { const r = box(el); return r.top + r.height / 2; };
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  scrollTo(0, 0);
  const back = q("[data-apps-back]"), plus = q("[data-apps-plus]"), title = q("[data-apps-title]");
  if (!back || !plus || !title) return ["머리줄 ← · 제목 · + 중 없는 것이 있어요"];
  const b = box(back), p = box(plus);
  if (!near(b.width, v("head", "circle")) || !near(b.height, v("head", "circle")) || !near(b.left, v("head", "side"))) out.push("← 원 " + b.width + "×" + b.height + " · 왼 " + b.left + " ≠ 44 · 16");
  if (!near(p.width, v("head", "circle")) || !near(W - p.right, v("head", "side")) || !near(p.top, b.top)) out.push("+ 원 " + p.width + " · 오른 " + (W - p.right) + " ≠ 44 · 16");
  if (cs(back).borderTopColor !== rgb(v("head", "ring"))) out.push("원 테두리 " + cs(back).borderTopColor);
  if (cs(title).fontSize !== v("head", "titleSize") + "px" || cs(title).fontWeight !== String(v("head", "titleWeight")) || !near(mid(title), mid(back), 1.5)) out.push("제목 " + cs(title).fontSize + " · " + cs(title).fontWeight + " ≠ 19 · 500 · 원 가운데");
  const s = q("[data-apps-secure]");
  if (!s) out.push("보안 안내 상자가 없어요");
  else {
    const r = box(s), tile = s.querySelector("span"), text = s.querySelector("b");
    if (!near(r.top - b.bottom, v("box", "top")) || !near(r.height, v("box", "height")) || !near(r.left, v("box", "side")) || !near(W - r.right, v("box", "side"))) out.push("보안 상자 위 " + Math.round(r.top - b.bottom) + " · 높이 " + r.height + " · 좌우 " + r.left + "/" + (W - r.right) + " ≠ 20 · 60 · 16");
    if (cs(s).borderTopLeftRadius !== v("box", "radius") + "px" || cs(s).backgroundColor !== rgb(v("box", "background"))) out.push("보안 상자 r" + cs(s).borderTopLeftRadius + " · " + cs(s).backgroundColor);
    if (!tile || !near(box(tile).width, v("box", "tile")) || !near(box(tile).left - r.left, v("box", "tileLeft"))) out.push("자물쇠 타일 " + (tile ? box(tile).width + " · 왼 " + (box(tile).left - r.left) : "없음") + " ≠ 36 · 14");
    if (!text || !near(box(text).left, v("box", "side") + v("box", "textLeft")) || cs(text).fontSize !== v("box", "titleSize") + "px") out.push("보안 상자 글 시작 " + (text ? box(text).left : "없음") + " ≠ 78");
    if (s.querySelectorAll("b, span > span").length < 2) out.push("보안 상자가 두 줄(제목 · 설명)이 아니에요");
  }
  const pills = qa("[data-apps-pill]");
  if (pills.length < 3) out.push("분류 알약이 " + pills.length + "개");
  else {
    const a = box(pills[0]), c = box(pills[1]);
    if (pills[0].getAttribute("data-apps-pill") !== "all" || pills[0].getAttribute("aria-selected") !== "true") out.push("첫 알약이 고른 '전체'가 아니에요");
    if (s && !near(a.top - box(s).bottom, v("pills", "top"))) out.push("알약 위 " + Math.round(a.top - box(s).bottom) + " ≠ 18");
    if (!near(a.height, v("pills", "height")) || !near(a.left, v("pills", "side")) || !near(c.left - a.right, v("pills", "gap"))) out.push("알약 높이 " + a.height + " · 왼 " + a.left + " · 사이 " + (c.left - a.right) + " ≠ 29 · 16 · 8");
    if (cs(pills[0]).backgroundColor !== rgb(v("pills", "on")) || cs(pills[0]).color !== rgb(v("pills", "onText")) || cs(pills[1]).backgroundColor !== rgb(v("pills", "off"))) out.push("알약 색 " + cs(pills[0]).backgroundColor + " / " + cs(pills[1]).backgroundColor);
    if (cs(pills[0]).fontSize !== v("pills", "size") + "px") out.push("알약 글 " + cs(pills[0]).fontSize);
  }
  const groups = qa("[data-apps-group]").filter(g => g.querySelector("h2"));
  if (!groups.length) { out.push("분류 묶음이 없어요"); return out; }
  const head = g => g.querySelector("h2"), pillBottom = pills.length ? box(pills[0]).bottom : 0;
  const con = q("[data-apps-connected]");
  if (!con && !near(mid(head(groups[0])) - pillBottom, v("group", "connectedCenter"), 1.5)) out.push("첫 묶음 머리 가운데 " + Math.round(mid(head(groups[0])) - pillBottom) + " ≠ 알약 아래 30");
  if (con) {
    const faces = [...con.querySelectorAll("[data-apps-tile=face]")];
    if (!near(mid(con) - pillBottom, v("group", "connectedCenter"), 1.5)) out.push("'연결됨' 줄 가운데 " + Math.round(mid(con) - pillBottom) + " ≠ 알약 아래 30");
    if (!near(mid(head(groups[0])) - mid(con), v("group", "connectedToNext"), 1.5)) out.push("'연결됨' → 첫 묶음 머리 " + Math.round(mid(head(groups[0])) - mid(con)) + " ≠ 57");
    if (!faces.length || faces.some(f => !near(box(f).width, v("group", "face")) || cs(f).borderTopLeftRadius !== "50%")) out.push("'연결됨' 원이 24 동그라미가 아니에요");
    if (faces.length > 1 && !near(box(faces[0]).right - box(faces[1]).left, v("group", "faceOverlap"))) out.push("'연결됨' 원 겹침 " + (box(faces[0]).right - box(faces[1]).left) + " ≠ 8");
  }
  for (const g of groups) {
    const h = head(g), t = h.querySelector("b"), rows = [...g.querySelectorAll("[data-apps-row]")];
    if (!t || cs(t).fontSize !== v("group", "headSize") + "px" || cs(t).fontWeight !== "700" || !near(box(t).left, v("group", "headSide"))) out.push(g.dataset.appsGroup + " 머리 " + (t ? cs(t).fontSize + " · " + cs(t).fontWeight + " · 왼 " + box(t).left : "없음"));
    if (rows.length > v("group", "rowsPerGroup")) out.push(g.dataset.appsGroup + " 줄 " + rows.length + "개 > 3(전체에서는 3줄)");
    if (!rows.length) continue;
    const icon = r => r.querySelector("[data-apps-tile]");
    if (!near(box(icon(rows[0])).top - mid(h), v("group", "headToIcon"), 1.5)) out.push(g.dataset.appsGroup + " 머리 가운데 → 첫 아이콘 " + Math.round(box(icon(rows[0])).top - mid(h)) + " ≠ 29");
    rows.forEach((row, i) => {
      const ic = icon(row), name = row.querySelector("[data-apps-row-name]"), line = row.querySelector("[data-apps-row-line]"), mark = row.querySelector("svg"), ri = box(ic);
      if (!near(ri.width, v("row", "icon")) || !near(ri.height, v("row", "icon")) || !near(ri.left, v("row", "side")) || cs(ic).borderTopLeftRadius !== v("row", "iconRadius") + "px") out.push(row.dataset.appsRow + " 아이콘 " + ri.width + " · 왼 " + ri.left + " · r" + cs(ic).borderTopLeftRadius + " ≠ 40 · 16 · 10");
      if (!name || !near(box(name).left, v("row", "textLeft")) || cs(name).fontSize !== v("row", "nameSize") + "px" || cs(name).color !== rgb(v("row", "nameColor"))) out.push(row.dataset.appsRow + " 이름 " + (name ? box(name).left + " · " + cs(name).fontSize : "없음") + " ≠ 68 · 16");
      if (!line || cs(line).fontSize !== v("row", "lineSize") + "px" || cs(line).color !== rgb(v("row", "lineColor")) || cs(line).whiteSpace !== "nowrap" || cs(line).textOverflow !== "ellipsis") out.push(row.dataset.appsRow + " 설명이 15 · 회색 · 한 줄 … 이 아니에요");
      if (!mark || !near(box(mark).width, v("row", "plus")) || !near(W - box(mark).right, v("row", "plusRight"))) out.push(row.dataset.appsRow + " 오른쪽 표시 " + (mark ? box(mark).width + " · 오른 " + (W - box(mark).right) : "없음") + " ≠ 24 · 18");
      if (row.dataset.state !== "connected" && !row.querySelector("[data-apps-row-plus]")) out.push(row.dataset.appsRow + " 연결 전인데 + 가 없어요");
      if (i && !near(ri.top - box(icon(rows[i - 1])).top, v("row", "pitch"))) out.push(row.dataset.appsRow + " 줄 간격 " + Math.round(ri.top - box(icon(rows[i - 1])).top) + " ≠ 59");
      if (cs(row).borderTopWidth !== "0px" || cs(row).borderBottomWidth !== "0px") out.push(row.dataset.appsRow + " 구분선이 있어요(참고 앱에 없다)");
    });
    const next = groups[groups.indexOf(g) + 1];
    if (next && !near(mid(head(next)) - box(icon(rows[rows.length - 1])).bottom, v("group", "lastToHead"), 1.5)) out.push(g.dataset.appsGroup + " 마지막 아이콘 → 다음 머리 가운데 " + Math.round(mid(head(next)) - box(icon(rows[rows.length - 1])).bottom) + " ≠ 42");
    const all = h.querySelector("[data-apps-all]");
    if (all && (cs(all).fontSize !== v("group", "allSize") + "px" || cs(all).color !== rgb(v("group", "allColor")) || !near(W - box(all).right, v("group", "headSide")))) out.push(g.dataset.appsGroup + " '전체 보기' " + cs(all).fontSize + " · " + cs(all).color + " · 오른 " + (W - box(all).right));
  }
  const search = q("[data-apps-search]");
  if (!search) out.push("떠 있는 검색이 없어요");
  else {
    const r = box(search);
    if (cs(search).position !== "fixed" || !near(r.height, v("search", "height")) || !near(r.left, v("search", "side")) || !near(W - r.right, v("search", "side")) || !near(H - r.bottom, v("search", "bottom"))) out.push("검색 " + cs(search).position + " · " + r.height + " · 좌우 " + r.left + "/" + (W - r.right) + " · 아래 " + (H - r.bottom) + " ≠ fixed · 56 · 32 · 40");
    if (cs(search).backgroundColor !== rgb(v("search", "background")) || parseFloat(cs(search).borderTopLeftRadius) < r.height / 2) out.push("검색 바탕 " + cs(search).backgroundColor + " · 알약 아님");
    const input = search.querySelector("input"), icon = search.querySelector("svg");
    if (!input || cs(input).fontSize !== v("search", "size") + "px") out.push("검색 글 " + (input ? cs(input).fontSize : "없음") + " ≠ 17");
    if (!icon || !near(box(icon).width, v("search", "icon")) || !near(box(icon).left - r.left, v("search", "iconLeft"))) out.push("돋보기 " + (icon ? box(icon).width + " · 왼 " + (box(icon).left - r.left) : "없음") + " ≠ 16 · 20");
  }
  if (getComputedStyle(document.querySelector("[data-my-apps]")).backgroundColor !== rgb(v("page", "background"))) out.push("바탕이 흰색이 아니에요");
  return out;
})(${JSON.stringify(M)})`;

export async function connectedAppsRule({ page, BASE, width, check, violations, sleep }) {
  const at = `${width}px · 앱 · 서비스 연결`;
  const rule = async (name, script) => { for (const line of await page.evaluate(script).catch(error => [`검사 실패 ${String(error).slice(0, 100)}`])) violations.push(`${width}px · ${name} · 실측: ${line}`); };
  const open = async () => {
    await page.goto(`${BASE}/plan/my/apps`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    await page.waitForSelector("[data-my-apps] [data-apps-row]", { timeout: 20000 }).catch(() => {});
  };
  await open();
  if (!(await page.$("[data-my-apps] [data-apps-row]"))) { violations.push(`${at} · 검사 못 함: 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`); return; }
  await check(page, "앱 · 서비스 연결", width);
  await rule("앱 · 서비스 연결", LIST(MEASURED));
  if (await page.evaluate(`document.querySelector("[data-apps-back]")?.getAttribute("href")`) !== "/plan/my") violations.push(`${at} · ← 가 내 설정으로 가지 않아요`);
  // + → 검색 칸
  await page.evaluate(`document.querySelector("[data-apps-plus]").click()`); await sleep(150);
  if (!(await page.evaluate(`document.activeElement === document.querySelector("[data-apps-search] input")`))) violations.push(`${at} · 머리줄 + 를 눌러도 검색 칸에 들어가지 않아요`);
  // 전체 보기 → 그 분류 알약
  const more = await page.evaluate(`document.querySelector("[data-apps-all]")?.getAttribute("data-apps-all") ?? null`);
  if (!more) violations.push(`${at} · 줄이 3개 넘는 묶음에 '전체 보기'가 없어요`);
  else {
    await page.evaluate(`document.querySelector("[data-apps-all]").click()`); await sleep(200);
    const picked = await page.evaluate(`({ pill: document.querySelector("[data-apps-pill][aria-selected=true]")?.getAttribute("data-apps-pill"), groups: [...document.querySelectorAll("[data-apps-group]")].map(g => g.dataset.appsGroup), rows: document.querySelectorAll("[data-apps-row]").length })`);
    if (picked.pill !== more || picked.groups.join() !== more || picked.rows <= 3) violations.push(`${at} · '전체 보기'를 눌러도 '${more}' 알약 · 그 분류 전부가 아니에요(${JSON.stringify(picked)})`);
    await check(page, "앱 · 서비스 연결(분류 고름)", width);
    await page.evaluate(`document.querySelector("[data-apps-pill=all]").click()`); await sleep(150);
  }
  // 검색
  const type = async (text) => {
    await page.evaluate(`(() => { const input = document.querySelector("[data-apps-search] input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ""); input.dispatchEvent(new Event("input", { bubbles: true })); })()`); await sleep(100);
    await page.type("[data-apps-search] input", text); await sleep(250);
  };
  await type("네이버");
  const naver = await page.evaluate(`[...document.querySelectorAll("[data-apps-row]")].map(a => a.getAttribute("data-apps-row")).join(",")`);
  // 연결 목록(lib/agent/connection-catalog.ts — 명세 03 사이트 표)에 네이버 · 네이버 캘린더 · 네이버웍스가 따로 있다 — 셋이 한 번씩, 네이버가 맨 위
  if (naver !== "naver,naver-calendar,naver-works") violations.push(`${at} · '네이버'를 찾으면 목록의 네이버 서비스 셋이 한 번씩이어야 해요(${naver})`);
  if (await page.$("[data-apps-pill][aria-selected=true]")) violations.push(`${at} · 찾는 동안에는 고른 알약이 없어야 해요`);
  await type("토스");
  if (await page.$("[data-apps-row]")) violations.push(`${at} · 목록에 없는 '토스'에 서비스 줄이 보여요`);
  if (!(await page.$("[data-apps-ask]"))) violations.push(`${at} · 목록에 없는 검색어에 '연결 추가' 줄(대화로 넘기기)이 없어요`);
  else {
    await check(page, "앱 · 서비스 연결(목록에 없음)", width);
    const sent = [];
    const watch = request => { if (request.method() === "POST" && /\/api\/talk(\?|$)/.test(request.url())) sent.push(request.url()); };
    page.top.on("request", watch);
    await page.evaluate(`document.querySelector("[data-apps-ask]").click()`);
    await page.waitForFunction(`location.pathname === "/plan/talk" && document.querySelector("[data-talk-composer] textarea")?.value === "토스 연결하고 싶어"`, { timeout: 20000 }).catch(() => {});
    const value = await page.evaluate(`document.querySelector("[data-talk-composer] textarea")?.value ?? null`);
    if (value !== "토스 연결하고 싶어") violations.push(`${at} → 대화 · 입력창 초안이 '토스 연결하고 싶어'가 아니에요(${value})`);
    if (/[?&]connect=/.test(await page.evaluate(`location.search`))) violations.push(`${at} → 대화 · 주소에 connect 가 남았어요`);
    await sleep(500);
    if (sent.length) violations.push(`${at} → 대화 · 초안을 넣기만 해야 하는데 보냈어요`);
    page.top.off("request", watch);
    await page.evaluate(`document.querySelector("[data-talk-composer] button[aria-label='첨부']")?.click()`); await sleep(200);
    if (await page.evaluate(`document.querySelector("[data-talk-attach-apps]")?.getAttribute("href") ?? ""`) !== "/plan/my/apps") violations.push(`${width}px · 대화 [+] 메뉴 · '연결된 앱' 줄이 앱 · 서비스 연결로 가지 않아요`);
  }
  // 연결 상세
  await page.goto(`${BASE}/plan/my/apps/naver`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-apps-detail]", { timeout: 20000 }).catch(() => {});
  if (!(await page.$("[data-apps-detail]"))) violations.push(`${width}px · 연결 상세 · 검사 못 함: 화면이 뜨지 않았어요(${page.url().replace(BASE, "")})`);
  else {
    await check(page, "연결 상세(네이버)", width);
    const d = await page.evaluate(`(() => { const q = s => document.querySelector(s), cs = el => getComputedStyle(el), box = el => el.getBoundingClientRect(); const back = q("[data-apps-back]"), top = q("[data-apps-detail-top]"), name = q("[data-apps-detail-name]"), facts = q("[data-apps-detail-facts]");
      return { state: q("[data-apps-detail]").getAttribute("data-state"), connect: !!q("[data-apps-connect]"), back: back?.getAttribute("href"), backW: back ? box(back).width : 0, topGap: top && back ? box(top).top - box(back).bottom : -1, name: name ? cs(name).fontSize + " " + cs(name).fontWeight : "", rows: facts ? [...facts.children].map(el => Math.round(box(el).height)) : [] }; })()`);
    if (d.state !== "ready" && d.connect) violations.push(`${width}px · 연결 상세 · 지금 시작할 수 없는데(${d.state}) [연결하기]가 있어요`);
    if (d.back !== "/plan/my/apps" || Math.abs(d.backW - MEASURED.head.circle.v) > 1) violations.push(`${width}px · 연결 상세 · ← 가 앱 · 서비스 연결로 가는 44 원이 아니에요(${d.back} · ${d.backW})`);
    if (Math.abs(d.topGap - MEASURED.detail.headTop.v) > 1) violations.push(`${width}px · 연결 상세 · 위 칸이 원 아래 ${MEASURED.detail.headTop.v} 에 있지 않아요(${d.topGap})`);
    if (d.name !== `${MEASURED.detail.nameSize.v}px 700`) violations.push(`${width}px · 연결 상세 · 이름이 19 굵게가 아니에요(${d.name})`);
    if (!d.rows.length || d.rows.some(h => h < MEASURED.detail.rowHeight.v - 1)) violations.push(`${width}px · 연결 상세 · 사실 줄 높이가 ${MEASURED.detail.rowHeight.v} 보다 작아요(${d.rows})`);
  }
  // 목록에 없는 키 → '찾을 수 없어요'(흐름 응답이라 상태 번호 대신 화면 내용으로)
  await page.goto(`${BASE}/plan/my/apps/no-such-app`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("#not-found-title", { timeout: 15000 }).catch(() => {});
  const missing = await page.evaluate(`({ title: !!document.querySelector("#not-found-title"), detail: !!document.querySelector("[data-apps-detail]") })`);
  if (!missing.title || missing.detail) violations.push(`${width}px · 연결 상세 · 목록에 없는 키가 '찾을 수 없어요'가 아니에요`);
}
