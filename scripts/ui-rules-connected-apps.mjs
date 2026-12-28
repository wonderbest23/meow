/*
 * 화면 규칙 ⑯ — 나 탭 › 앱 · 서비스 연결 · 연결 상세(scripts/ui-rules.mjs 가 부른다. 소스 쪽은 scripts/connect-apps.test.ts).
 *   기준 = lib/connect/apps-measured.json(참고 앱 12-12-a 실측 · 대입 값 한 곳). 계산된 상자 · 스타일로 잰다:
 *   새 모양(사장님 2026-12-16 2차 시안 — 우리가 정한 값 lib/look/sub-v2-apps.json 의 seen, 소스 쪽은 scripts/rule-sub-v2-apps.test.ts):
 *   머리줄 ← · + 원 44(좌우 16) · 제목 19 / 검색 칸은 머리줄 아래(떠 있지 않다 · 높이 44 · 좌우 16 · r12) / 그 아래 옅은 파란 안내 띠 60 r20(좌우 16 · 타일 36 왼 14 · 글 78 — 연결한 것이 있을 때만) /
 *   알약 29 · 사이 8 · 고른 칸은 옅은 파랑 + 파란 글 / 첫 묶음 머리 가운데 = 알약 아래 30 · 묶음마다 세 칸 타일(앱 칸 40 r10 + 아래 이름 가운데 · 연결됨은 파란 체크, 연결 전은 +) 3개까지 + 전체 보기.
 *   찾는 동안은 예전 줄 모양(ROWS): 머리 → 첫 아이콘 29 · 줄 간격 59 · 아이콘 40 r10 · 글 68 · + 24(오른 18) · 마지막 아이콘 → 다음 머리 42.
 *   동작: + → 검색 칸 · 전체 보기 → 그 분류 알약 · 검색 '네이버' → 목록의 네이버 서비스 셋(한 번씩) · 목록 밖 '토스' → '연결 추가' 줄 → 대화 입력창 초안(보내지 않음) · 상세 ← · 목록 밖 키 404 · [+] 메뉴 줄.
 *   합성 미리보기에는 작업 서버 · 금고가 없어 '연결됨' 줄 · [연결 끊기] 확인 창은 소스 시험이 본다. 375 · 412 넘침 없음 · 대비(check)
 */
import { CORNER } from "../lib/look/editorial.mjs";
const MEASURED = JSON.parse((await import("node:fs")).readFileSync(new URL("../lib/connect/apps-measured.json", import.meta.url), "utf8"));
const SEEN = JSON.parse((await import("node:fs")).readFileSync(new URL("../lib/look/sub-v2-apps.json", import.meta.url), "utf8")).seen;

const LIST = (M, S) => `((M, S) => {
  const out = [], W = innerWidth, H = innerHeight, q = s => document.querySelector(s), qa = s => [...document.querySelectorAll(s)], cs = el => getComputedStyle(el), box = el => el.getBoundingClientRect();
  const v = (g, n) => M[g][n].v, near = (a, b, d = 1) => Math.abs(a - b) <= d, mid = el => { const r = box(el); return r.top + r.height / 2; };
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  // 토큰을 섞은 색(color-mix)은 계산된 값이 color(srgb …) 꼴이라 rgb 세 수로 풀어 ±2 로 견준다
  const tone = c => { const m = /^color\\(srgb ([\\d.]+) ([\\d.]+) ([\\d.]+)/.exec(c || ""); if (m) return [m[1], m[2], m[3]].map(x => Math.round(x * 255)); const r = /^rgba?\\((\\d+), (\\d+), (\\d+)/.exec(c || ""); return r ? [+r[1], +r[2], +r[3]] : null; };
  const hue = (c, want) => { const t = tone(c); return !!t && t.every((x, i) => Math.abs(x - want[i]) <= 2); };
  const hex3 = hex => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  scrollTo(0, 0);
  const back = q("[data-apps-back]"), plus = q("[data-apps-plus]"), title = q("[data-apps-title]");
  if (!back || !plus || !title) return ["머리줄 ← · 제목 · + 중 없는 것이 있어요"];
  const b = box(back), p = box(plus);
  if (!near(b.width, v("head", "circle")) || !near(b.height, v("head", "circle")) || !near(b.left, v("head", "side"))) out.push("← 원 " + b.width + "×" + b.height + " · 왼 " + b.left + " ≠ 44 · 16");
  if (!near(p.width, v("head", "circle")) || !near(W - p.right, v("head", "side")) || !near(p.top, b.top)) out.push("+ 원 " + p.width + " · 오른 " + (W - p.right) + " ≠ 44 · 16");
  if (cs(back).borderTopColor !== rgb(v("head", "ring"))) out.push("원 테두리 " + cs(back).borderTopColor);
  if (cs(title).fontSize !== v("head", "titleSize") + "px" || cs(title).fontWeight !== String(v("head", "titleWeight")) || !near(mid(title), mid(back), 1.5)) out.push("제목 " + cs(title).fontSize + " · " + cs(title).fontWeight + " ≠ 19 · 700 · 원 가운데");
  const search = q("[data-apps-search]");
  if (!search) out.push("검색 칸이 없어요");
  else {
    const r = box(search);
    if (cs(search).position === "fixed" || !near(r.top - b.bottom, S.searchTop) || !near(r.height, S.searchHeight) || !near(r.left, v("search", "side")) || !near(W - r.right, v("search", "side"))) out.push("검색 " + cs(search).position + " · 머리줄 아래 " + Math.round(r.top - b.bottom) + " · 높이 " + r.height + " · 좌우 " + r.left + "/" + (W - r.right) + " ≠ 떠 있지 않음 · " + S.searchTop + " · " + S.searchHeight + " · " + v("search", "side"));
    if (!hue(cs(search).backgroundColor, hex3(v("search", "background"))) || cs(search).borderTopLeftRadius !== S.searchRadius + "px" || cs(search).boxShadow !== "none") out.push("검색 바탕 " + cs(search).backgroundColor + " · r" + cs(search).borderTopLeftRadius + " · 그림자 " + cs(search).boxShadow);
    const input = search.querySelector("input"), icon = search.querySelector("svg");
    if (!input || cs(input).fontSize !== v("search", "size") + "px") out.push("검색 글 " + (input ? cs(input).fontSize : "없음") + " ≠ 17");
    if (!icon || !near(box(icon).width, v("search", "icon")) || !near(box(icon).left - r.left, v("search", "iconLeft"))) out.push("돋보기 " + (icon ? box(icon).width + " · 왼 " + (box(icon).left - r.left) : "없음") + " ≠ 16 · 20");
  }
  // 안내 띠는 연결한 것이 있을 때만 — 없는데 '보관 중'이라고 말하지 않는다
  const s = q("[data-apps-secure]"), kept = q("[data-apps-connected]");
  if (!s && kept) out.push("연결한 것이 있는데 보안 안내 띠가 없어요");
  if (s && !kept) out.push("연결한 것이 없는데 '보관 중' 안내 띠가 있어요");
  if (s) {
    const r = box(s), tile = s.querySelector("span"), text = s.querySelector("b"), above = search ? box(search).bottom : b.bottom;
    if (!near(r.top - above, v("box", "top")) || !near(r.height, v("box", "height")) || !near(r.left, v("box", "side")) || !near(W - r.right, v("box", "side"))) out.push("안내 띠 위(검색 칸 아래) " + Math.round(r.top - above) + " · 높이 " + r.height + " · 좌우 " + r.left + "/" + (W - r.right) + " ≠ " + v("box", "top") + " · 60 · 16");
    if (cs(s).borderTopLeftRadius !== ${JSON.stringify(CORNER)} || !hue(cs(s).backgroundColor, S.tint)) out.push("안내 띠 r" + cs(s).borderTopLeftRadius + " · " + cs(s).backgroundColor + " ≠ 새 모양(모서리 · 옅은 종이색)");
    if (!tile || !near(box(tile).width, v("box", "tile")) || !near(box(tile).left - r.left, v("box", "tileLeft"))) out.push("자물쇠 타일 " + (tile ? box(tile).width + " · 왼 " + (box(tile).left - r.left) : "없음") + " ≠ 36 · 14");
    if (tile && (!hue(cs(tile).backgroundColor, hex3(v("box", "tileBackground"))) || !hue(cs(tile).color, S.accent))) out.push("자물쇠 타일 색 " + cs(tile).backgroundColor + " · " + cs(tile).color + " ≠ 흰 칸 · 초록 자물쇠");
    if (!text || !near(box(text).left, v("box", "side") + v("box", "textLeft")) || cs(text).fontSize !== v("box", "titleSize") + "px") out.push("보안 상자 글 시작 " + (text ? box(text).left : "없음") + " ≠ 78");
    if (s.querySelectorAll("b, span > span").length < 2) out.push("보안 상자가 두 줄(제목 · 설명)이 아니에요");
  }
  const pills = qa("[data-apps-pill]");
  if (pills.length < 3) out.push("분류 알약이 " + pills.length + "개");
  else {
    const a = box(pills[0]), c = box(pills[1]);
    if (pills[0].getAttribute("data-apps-pill") !== "all" || pills[0].getAttribute("aria-selected") !== "true") out.push("첫 알약이 고른 '전체'가 아니에요");
    const over = s ?? search;
    if (over && !near(a.top - box(over).bottom, v("pills", "top"))) out.push("알약 위 " + Math.round(a.top - box(over).bottom) + " ≠ 18");
    if (!near(a.height, v("pills", "height")) || !near(a.left, v("pills", "side")) || !near(c.left - a.right, S.tabGap)) out.push("분류 높이 " + a.height + " · 왼 " + a.left + " · 사이 " + (c.left - a.right) + " ≠ 29 · 16 · 20(글자 탭)");
    if (cs(pills[0]).backgroundColor !== "rgba(0, 0, 0, 0)" || Number(cs(pills[0]).fontWeight) < 700 || Number(cs(pills[1]).fontWeight) >= 700 || cs(pills[0]).boxShadow === "none" || cs(pills[1]).boxShadow !== "none") out.push("분류 " + cs(pills[0]).fontWeight + " · " + cs(pills[0]).boxShadow + " / " + cs(pills[1]).fontWeight + " · " + cs(pills[1]).boxShadow + " ≠ 고른 칸만 굵은 글 + 밑줄(상자 없음)");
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
    const h = head(g), t = h.querySelector("b"), grid = g.querySelector("[data-apps-grid]"), cells = [...g.querySelectorAll("[data-apps-cell]")];
    if (!t || cs(t).fontSize !== v("group", "headSize") + "px" || cs(t).fontWeight !== "700" || !near(box(t).left, v("group", "headSide"))) out.push(g.dataset.appsGroup + " 머리 " + (t ? cs(t).fontSize + " · " + cs(t).fontWeight + " · 왼 " + box(t).left : "없음"));
    if (!grid || !cells.length || g.querySelector("[data-apps-row]:not([data-apps-cell])")) { out.push(g.dataset.appsGroup + " 묶음이 세 칸 타일이 아니에요"); continue; }
    if (cells.length > v("group", "rowsPerGroup")) out.push(g.dataset.appsGroup + " 타일 " + cells.length + "개 > 3(전체에서는 3개)");
    const gr = box(grid), first = box(cells[0]);
    if (cs(grid).gridTemplateColumns.split(" ").length !== S.columns) out.push(g.dataset.appsGroup + " 타일이 " + cs(grid).gridTemplateColumns.split(" ").length + "칸 ≠ " + S.columns + "칸");
    if (!near(gr.top - box(h).bottom, S.gridTop) || !near(first.left, v("row", "side")) || !near(first.width, (W - 2 * v("row", "side") - (S.columns - 1) * S.gridGap) / S.columns)) out.push(g.dataset.appsGroup + " 타일 위 " + Math.round(gr.top - box(h).bottom) + " · 왼 " + first.left + " · 폭 " + Math.round(first.width) + " ≠ " + S.gridTop + " · 16 · 세 칸 고른 폭");
    cells.forEach((cell, i) => {
      const key = cell.dataset.appsRow, r = box(cell), ic = cell.querySelector("[data-apps-tile]"), name = cell.querySelector("[data-apps-row-name]");
      if (i && (!near(r.top, first.top) || !near(r.left - box(cells[i - 1]).right, S.gridGap))) out.push(key + " 칸이 한 줄 · 사이 " + S.gridGap + " 이 아니에요(" + Math.round(r.top - first.top) + " · " + Math.round(r.left - box(cells[i - 1]).right) + ")");
      if (cs(cell).borderTopLeftRadius !== S.cellRadius + "px" || cs(cell).borderTopWidth !== "1px" || r.height < S.cellMin - 1) out.push(key + " 칸 r" + cs(cell).borderTopLeftRadius + " · 선 " + cs(cell).borderTopWidth + " · 높이 " + Math.round(r.height) + " ≠ " + S.cellRadius + " · 1 · " + S.cellMin + " 이상");
      if (cell.tagName !== "A" || !(cell.getAttribute("href") || "").startsWith("/plan/my/apps/")) out.push(key + " 칸 전체가 연결 상세 링크가 아니에요");
      if (!ic || !near(box(ic).width, v("row", "icon")) || !near(box(ic).height, v("row", "icon")) || cs(ic).borderTopLeftRadius !== ${JSON.stringify(CORNER)} || !near(box(ic).left + box(ic).width / 2, r.left + r.width / 2, 1.5) || !hue(cs(ic).backgroundColor, S.tint)) out.push(key + " 앱 칸 " + (ic ? box(ic).width + " · r" + cs(ic).borderTopLeftRadius + " · " + cs(ic).backgroundColor : "없음") + " ≠ 40 · 10 · 가운데 · 옅은 파랑");
      if (!name || cs(name).fontSize !== S.nameSize + "px" || cs(name).textAlign !== "center" || cs(name).whiteSpace === "nowrap" || (ic && !near(box(name).top - box(ic).bottom, S.nameTop)) || box(name).left < r.left - 0.5 || box(name).right > r.right + 0.5 || box(name).bottom > r.bottom + 0.5) out.push(key + " 이름 " + (name ? cs(name).fontSize + " · " + cs(name).textAlign + " · 앱 칸 아래 " + (ic ? Math.round(box(name).top - box(ic).bottom) : "?") : "없음") + " ≠ " + S.nameSize + " · 가운데 · " + S.nameTop + " · 칸 안(줄바꿈)");
      if (cell.querySelector("[data-apps-row-line]")) out.push(key + " 타일 칸에 설명 줄이 있어요(설명은 연결 상세에)");
      const done = cell.querySelector("[data-apps-cell-done]");
      if (cell.dataset.state === "connected") { if (!done || !near(box(done).width, S.badge) || cs(done).borderTopLeftRadius !== "50%" || !hue(cs(done).backgroundColor, S.accent) || !hue(cs(done).color, S.white) || !done.getAttribute("aria-label") || !near(r.right - box(done).right, S.badgeInset + 1)) out.push(key + " 연결됨인데 파란 체크(" + S.badge + " 동그라미 · 읽어 주는 이름)가 없어요"); }
      else if (done || cell.querySelectorAll("svg").length) out.push(key + " 연결 전인 칸에 표시가 붙었어요(칸 전체가 누르는 자리)");
    });
    const next = groups[groups.indexOf(g) + 1];
    if (next && !near(box(head(next)).top - gr.bottom, S.groupGap, 1.5)) out.push(g.dataset.appsGroup + " 타일 아래 → 다음 묶음 머리 " + Math.round(box(head(next)).top - gr.bottom) + " ≠ " + S.groupGap);
    const all = h.querySelector("[data-apps-all]");
    if (all && (cs(all).fontSize !== v("group", "allSize") + "px" || cs(all).color !== rgb(v("group", "allColor")) || !near(W - box(all).right, v("group", "headSide")))) out.push(g.dataset.appsGroup + " '전체 보기' " + cs(all).fontSize + " · " + cs(all).color + " · 오른 " + (W - box(all).right));
  }
  if (getComputedStyle(document.querySelector("[data-my-apps]")).backgroundColor !== rgb(v("page", "background"))) out.push("바탕이 흰색이 아니에요");
  return out;
})(${JSON.stringify(M)}, ${JSON.stringify(S)})`;

/* 찾는 동안의 줄 모양(예전 목록 줄 그대로 — 참고 앱 12-12-b 실측): 검색어를 친 화면에서 잰다 */
const ROWS = (M) => `((M) => {
  const out = [], W = innerWidth, qa = s => [...document.querySelectorAll(s)], cs = el => getComputedStyle(el), box = el => el.getBoundingClientRect();
  const v = (g, n) => M[g][n].v, near = (a, b, d = 1) => Math.abs(a - b) <= d, mid = el => { const r = box(el); return r.top + r.height / 2; };
  const rgb = hex => { const n = parseInt(hex.slice(1), 16); return "rgb(" + ((n >> 16) & 255) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ")"; };
  const groups = qa("[data-apps-group]").filter(g => g.querySelector("h2")), head = g => g.querySelector("h2");
  if (!groups.length) return ["찾은 묶음이 없어요"];
  if (document.querySelector("[data-apps-cell]")) out.push("찾는 동안인데 타일 칸이 보여요(줄 모양이어야 해요)");
  for (const g of groups) {
    const h = head(g), rows = [...g.querySelectorAll("[data-apps-row]")];
    if (!rows.length) continue;
    const icon = r => r.querySelector("[data-apps-tile]");
    if (!near(box(icon(rows[0])).top - mid(h), v("group", "headToIcon"), 1.5)) out.push(g.dataset.appsGroup + " 머리 가운데 → 첫 아이콘 " + Math.round(box(icon(rows[0])).top - mid(h)) + " ≠ 29");
    rows.forEach((row, i) => {
      const ic = icon(row), name = row.querySelector("[data-apps-row-name]"), line = row.querySelector("[data-apps-row-line]"), mark = row.querySelector("svg"), ri = box(ic);
      if (!near(ri.width, v("row", "icon")) || !near(ri.height, v("row", "icon")) || !near(ri.left, v("row", "side")) || cs(ic).borderTopLeftRadius !== ${JSON.stringify(CORNER)}) out.push(row.dataset.appsRow + " 아이콘 " + ri.width + " · 왼 " + ri.left + " · r" + cs(ic).borderTopLeftRadius + " ≠ 40 · 16 · 10");
      if (!name || !near(box(name).left, v("row", "textLeft")) || cs(name).fontSize !== v("row", "nameSize") + "px" || cs(name).color !== rgb(v("row", "nameColor"))) out.push(row.dataset.appsRow + " 이름 " + (name ? box(name).left + " · " + cs(name).fontSize : "없음") + " ≠ 68 · 16");
      if (!line || cs(line).fontSize !== v("row", "lineSize") + "px" || cs(line).color !== rgb(v("row", "lineColor")) || cs(line).whiteSpace !== "nowrap" || cs(line).textOverflow !== "ellipsis") out.push(row.dataset.appsRow + " 설명이 15 · 회색 · 한 줄 … 이 아니에요");
      if (!mark || !near(box(mark).width, v("row", "plus")) || !near(W - box(mark).right, v("row", "plusRight"))) out.push(row.dataset.appsRow + " 오른쪽 표시 " + (mark ? box(mark).width + " · 오른 " + (W - box(mark).right) : "없음") + " ≠ 24 · 18");
      if (i && !near(ri.top - box(icon(rows[i - 1])).top, v("row", "pitch"))) out.push(row.dataset.appsRow + " 줄 간격 " + Math.round(ri.top - box(icon(rows[i - 1])).top) + " ≠ 59");
      if (cs(row).borderTopWidth !== "0px" || cs(row).borderBottomWidth !== "0px") out.push(row.dataset.appsRow + " 구분선이 있어요(참고 앱에 없다)");
    });
    const next = groups[groups.indexOf(g) + 1];
    if (next && !near(mid(head(next)) - box(icon(rows[rows.length - 1])).bottom, v("group", "lastToHead"), 1.5)) out.push(g.dataset.appsGroup + " 마지막 아이콘 → 다음 머리 가운데 " + Math.round(mid(head(next)) - box(icon(rows[rows.length - 1])).bottom) + " ≠ 42");
  }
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
  await rule("앱 · 서비스 연결", LIST(MEASURED, SEEN));
  if (await page.evaluate(`document.querySelector("[data-apps-back]")?.getAttribute("href")`) !== "/plan/my") violations.push(`${at} · ← 가 내 설정으로 가지 않아요`);
  // 화면은 하나 — 옛 실행판 연결 목록 주소(이미 보낸 금고 옮기기 알림 · 북마크)는 값을 모두 들고 이 화면으로, ← 는 그 사업의 실행판(소스 쪽 scripts/rule-apps-one-screen.test.ts)
  await page.goto(`${BASE}/plan/agent/connections?planId=plan-x1&vault=transfer&id=tr-x1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-my-apps] [data-apps-row]", { timeout: 20000 }).catch(() => {});
  const moved = await page.evaluate(`({ path: location.pathname, query: Object.fromEntries(new URLSearchParams(location.search)), back: document.querySelector("[data-apps-back]")?.getAttribute("href") ?? null })`).catch(() => null);
  if (!moved || moved.path !== "/plan/my/apps" || moved.query.planId !== "plan-x1" || moved.query.vault !== "transfer" || moved.query.id !== "tr-x1") violations.push(`${at} · 옛 주소가 값을 그대로 들고 이 화면으로 오지 않았어요(${JSON.stringify(moved)})`);
  else if (moved.back !== "/plan/agent?planId=plan-x1") violations.push(`${at} · 실행판에서 왔는데 ← 가 그 실행판이 아니에요(${moved.back})`);
  await open();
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
  await rule("앱 · 서비스 연결(찾는 중 · 줄 모양)", ROWS(MEASURED));
  await check(page, "앱 · 서비스 연결(찾는 중)", width);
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
      return { state: q("[data-apps-detail]").getAttribute("data-state"), connect: !!q("[data-apps-connect]"), back: back?.getAttribute("href"), backW: back ? box(back).width : 0, topGap: top && back ? box(top).top - box(back).bottom : -1, name: name ? cs(name).fontSize + " " + cs(name).fontWeight : "", named: name ? q("[data-apps-detail]").innerText.split("\\n").filter(line => line.trim() === name.textContent.trim()).length : 0, rows: facts ? [...facts.children].map(el => Math.round(box(el).height)) : [] }; })()`);
    if (d.state !== "ready" && d.connect) violations.push(`${width}px · 연결 상세 · 지금 시작할 수 없는데(${d.state}) [연결하기]가 있어요`);
    if (d.back !== "/plan/my/apps" || Math.abs(d.backW - MEASURED.head.circle.v) > 1) violations.push(`${width}px · 연결 상세 · ← 가 앱 · 서비스 연결로 가는 44 원이 아니에요(${d.back} · ${d.backW})`);
    if (Math.abs(d.topGap - MEASURED.detail.headTop.v) > 1) violations.push(`${width}px · 연결 상세 · 위 칸이 원 아래 ${MEASURED.detail.headTop.v} 에 있지 않아요(${d.topGap})`);
    if (d.name !== `${MEASURED.detail.nameSize.v}px 700`) violations.push(`${width}px · 연결 상세 · 이름이 19 굵게가 아니에요(${d.name})`);
    if (d.named !== 1) violations.push(`${width}px · 연결 상세 · 앱 이름이 ${d.named}번 적혀 있어요(한 번만)`);
    if (!d.rows.length || d.rows.some(h => h < MEASURED.detail.rowHeight.v - 1)) violations.push(`${width}px · 연결 상세 · 사실 줄 높이가 ${MEASURED.detail.rowHeight.v} 보다 작아요(${d.rows})`);
  }
  // 목록에 없는 키 → '찾을 수 없어요'(흐름 응답이라 상태 번호 대신 화면 내용으로)
  await page.goto(`${BASE}/plan/my/apps/no-such-app`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("#not-found-title", { timeout: 15000 }).catch(() => {});
  const missing = await page.evaluate(`({ title: !!document.querySelector("#not-found-title"), detail: !!document.querySelector("[data-apps-detail]") })`);
  if (!missing.title || missing.detail) violations.push(`${width}px · 연결 상세 · 목록에 없는 키가 '찾을 수 없어요'가 아니에요`);
}
