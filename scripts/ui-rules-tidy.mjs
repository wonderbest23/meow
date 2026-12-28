/*
 * 동의 받는 줄 재기(표 consent) — 보이는 동의 목록마다: 표시 → 이름 → 체크의 자리 · 체크는 한 줄로 오른쪽 끝 · 줄 높이 · 표시와 이름의 색 ·
 * 처음엔 빈 칸 · '전체동의'는 셋부터. after 는 동의 없이 다음 단추를 누른 뒤 — 빈 필수 칸이 모두 빨갛고, 짧은 표시는 하나, 목록이 아래 단추에 가리지 않는다.
 */
export function measureConsents({ table, after }) {
  const out = [], near = (a, b) => Math.abs(a - b) <= 1, box = (el) => el?.getBoundingClientRect();
  const lists = [...document.querySelectorAll("[data-consent-list]")].filter((el) => el.checkVisibility() && box(el).height > 2);
  if (!lists.length) return ["검사 못 함: 동의 목록이 없어요"];
  for (const list of lists) {
    const rows = [...list.querySelectorAll("[data-consent-row]")], all = list.querySelector("[data-consent-all]");
    if (!rows.length) out.push("검사 못 함: 동의 줄이 없어요");
    if (Boolean(all) !== rows.length >= table.consent.allFrom) out.push(`동의 ${rows.length}줄인데 '전체동의'가 ${all ? "있어요" : "없어요"}`);
    const mark = (row) => row.querySelector("[aria-hidden=true]");
    for (const row of rows) {
      const tag = row.querySelector("em"), name = row.querySelector("[data-consent-name]"), words = name?.textContent.trim() ?? "?", seen = document.createRange(); if (!tag || !name) { out.push("검사 못 함: 표시나 이름이 없어요"); continue; }
      seen.selectNodeContents(name); const first = seen.getClientRects()[0];
      if (!(box(tag).right <= first.left && box(name).right <= box(mark(row)).left + 1)) out.push(`‘${words}’ — 표시 · 이름 · 체크 순서가 아니에요`);
      if (Math.abs((box(tag).top + box(tag).bottom) / 2 - (first.top + first.bottom) / 2) > 2) out.push(`‘${words}’ — 표시와 이름의 높이가 달라요`);
      if (getComputedStyle(tag).color === getComputedStyle(name).color) out.push(`‘${words}’ — 표시와 이름이 같은 색이에요`);
      if (box(row).height < table.consent.height - .5) out.push(`‘${words}’ — 줄 높이 ${Math.round(box(row).height)}`);
      if (!near(box(mark(row)).right, box(list).right) || !near(box(row).width, box(list).width)) out.push(`‘${words}’ — 체크가 오른쪽 끝이 아니에요`);
    }
    if (all && !near(box(mark(all)).right, box(list).right)) out.push("‘전체동의’ 체크가 오른쪽 끝이 아니에요");
    if (list.querySelector("input:checked")) out.push("처음부터 체크된 동의가 있어요");
    if (!after) continue;
    const line = (el) => getComputedStyle(el).borderTopColor, plain = all ? line(mark(all)) : null, need = rows.filter((row) => !row.querySelector("em[data-optional]"));
    if (need.some((row) => line(mark(row)) === plain)) out.push("빠진 필수 칸이 빨갛지 않아요");
    if (list.querySelectorAll("[role=alert]").length !== 1) out.push(`빠졌다는 표시가 ${list.querySelectorAll("[role=alert]").length}개`);
    const bar = box(document.querySelector(after)); if (!bar) out.push("검사 못 함: 아래 단추가 없어요");
    else if (box(list).bottom > bar.top + 1 || (box(list).height < bar.top - 72 && box(list).top < 0)) out.push(`누른 뒤 동의 목록이 가려요(${Math.round(box(list).top)}~${Math.round(box(list).bottom)}, 단추 ${Math.round(bar.top)})`);
  }
  return out;
}
/*
 * 가지런한 화면 재기 — 표는 lib/look/tidy.json, 부르는 곳은 scripts/ui-rules.d/tidy-screens.mjs.
 * 창 안에서 도는 함수 하나(page.evaluate 로 넘긴다). 어긴 것을 한국어 한 줄씩 돌려준다.
 *   root  잴 칸(여럿이면 하나로 본다)  ·  skip  재지 않을 칸(손님 홈페이지 미리보기처럼 우리 화면이 아닌 것)
 */
export function measureTidy({ root, skip, table }) {
  const out = [], near = (a, b, by = 1) => Math.abs(a - b) <= by;
  const roots = [...document.querySelectorAll(root)];
  if (!roots.length) return [`잴 칸이 없어요(${root})`];
  const seen = (el) => { if ((skip && el.closest(skip)) || !el.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true, opacityProperty: true })) return false; const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
  const all = roots.flatMap((one) => [one, ...one.querySelectorAll("*")]).filter((el) => seen(el));
  const text = (el) => el.textContent.replace(/\s+/g, " ").trim();
  const name = (el) => `‘${(text(el) || el.getAttribute("aria-label") || el.tagName.toLowerCase()).slice(0, 22)}’`;
  const own = (el) => [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
  /* 묶음 입력칸(앞말 + 입력)은 칸 하나다 */
  const CONTROL = "button, select, [role=button], a[href][class], [data-app-field=group]";
  const control = (el) => el.matches(`${CONTROL}, input, textarea`);
  const inControl = (el) => el.parentElement?.closest(CONTROL);
  /* 색은 그려 보고 읽는다 — color-mix() 는 rgb() 가 아니라 color(srgb …) 로 적힌다 */
  const pen = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true }), known = new Map();
  const rgba = (color) => { if (!known.has(color)) { pen.clearRect(0, 0, 1, 1); pen.fillStyle = "#0000"; pen.fillStyle = color; pen.fillRect(0, 0, 1, 1); known.set(color, [...pen.getImageData(0, 0, 1, 1).data]); } return known.get(color); };
  const alpha = (color) => rgba(color)[3] / 255;
  const paper = (el) => { for (let at = el; at; at = at.parentElement) { const c = getComputedStyle(at).backgroundColor; if (alpha(c) > 0) return c; } return "rgb(255, 255, 255)"; };
  const say = (rule, list) => { const uniq = [...new Set(list)]; if (uniq.length) out.push(`${rule} — ${uniq.slice(0, 4).join(" · ")}${uniq.length > 4 ? ` 외 ${uniq.length - 4}` : ""}`); };
  const leaves = all.filter((el) => own(el).length && !el.matches("style, script, option"));

  /* 글자 크기 */
  say("표에 없는 글자 크기", leaves.filter((el) => !el.closest("svg")).flatMap((el) => { const px = parseFloat(getComputedStyle(el).fontSize); if (el.closest("[class*=status-badge]")) return near(px, 12, .1) ? [] : [`${name(el)} ${px}`]; return table.text.scale.some((one) => near(one, px, .1)) ? [] : [`${name(el)} ${px}`]; }));

  /* 모서리 — 칠이나 테가 보이는 것만 */
  const sides = (s) => ["Top", "Right", "Bottom", "Left"].filter((side) => parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== "none" && alpha(s[`border${side}Color`]) > 0).length;
  say("표에 없는 모서리", all.flatMap((el) => {
    const s = getComputedStyle(el), r = el.getBoundingClientRect(); if (!sides(s) && alpha(s.backgroundColor) === 0 && !el.matches("img")) return [];
    const raw = s.borderTopLeftRadius, px = raw.endsWith("%") ? parseFloat(raw) / 100 * Math.min(r.width, r.height) : parseFloat(raw);
    if (table.corner.px.some((one) => near(one, px, .1))) return [];
    return px >= Math.min(r.width, r.height) / 2 - 1 && near(r.width, r.height, 2) && r.width <= table.corner.circle ? [] : [`${name(el)} ${Math.round(px)}`];
  }));

  /* 상자 안 상자 */
  const box = (el) => { if (control(el) || el.matches("img, svg, i, iframe, label, summary")) return false; const s = getComputedStyle(el), r = el.getBoundingClientRect(); if (r.width < 120 || r.height < 40) return false;
    return sides(s) >= table.box.sides || (alpha(s.backgroundColor) > 0 && el.parentElement && s.backgroundColor !== paper(el.parentElement)); };
  const boxes = all.filter(box);
  say("상자 안에 상자", boxes.flatMap((el) => { let depth = 0; for (let at = el.parentElement; at; at = at.parentElement) if (boxes.includes(at)) depth++; return depth >= table.box.depth ? [name(el)] : []; }));

  /* 위아래로 놓인 형제 사이 */
  say("표에 없는 간격", all.filter((el) => !el.matches("svg, svg *, button, select, p, h1, h2, h3") && !inControl(el)).flatMap((el) => {
    const kids = [...el.children].filter((kid) => seen(kid) && !/^(?:inline|none|contents)/.test(getComputedStyle(kid).display) && !/absolute|fixed/.test(getComputedStyle(kid).position)).map((kid) => ({ kid, r: kid.getBoundingClientRect() })).sort((a, b) => a.r.top - b.r.top);
    return kids.slice(1).flatMap(({ kid, r }, index) => { const gap = r.top - kids[index].r.bottom; return gap < -.5 || table.space.scale.some((one) => near(one, gap, .7)) ? [] : [`${name(kids[index].kid)}와 ${name(kid)} 사이 ${Math.round(gap * 10) / 10}`]; });
  }));

  /* 줄이 시작하는 자리 · 양쪽 여백 */
  const lineRect = (el) => { const range = document.createRange(); range.setStartBefore(own(el)[0]); range.setEndAfter(own(el).at(-1)); return range.getClientRects()[0]; };
  const items = all.flatMap((el) => (control(el) || el.matches("img, svg")) && !inControl(el) ? [{ el, r: el.getBoundingClientRect() }] : leaves.includes(el) && !inControl(el) && !control(el) && !el.closest("svg") ? [{ el, r: lineRect(el) }] : []).filter((item) => item.r && item.r.width > 2);
  const starts = items.filter(({ el, r }) => !items.some((other) => other.el !== el && other.r.right <= r.left + 1 && Math.min(other.r.bottom, r.bottom) - Math.max(other.r.top, r.top) > Math.min(other.r.height, r.height) / 2));
  const lefts = []; for (const { el, r } of starts) { const same = lefts.find((one) => near(one.x, r.left, 1.5)); if (same) same.n++; else lefts.push({ x: r.left, n: 1, el }); }
  if (lefts.length > table.lines.lefts) out.push(`줄이 시작하는 자리가 ${lefts.length}곳 — ${lefts.map((one) => `${Math.round(one.x)}(${name(one.el)})`).slice(0, 6).join(" · ")}`);
  const W = document.documentElement.clientWidth, edge = Math.min(...lefts.map((one) => one.x));
  if (!near(edge, table.side.px, 1)) out.push(`화면 옆 여백 ${Math.round(edge)} — ${table.side.px} 이어야 해요`);
  say("왼쪽과 오른쪽 여백이 달라요", items.filter(({ el, r }) => el.matches("button, input, textarea, a[href][class], img") && r.width > W * .7).flatMap(({ el, r }) => near(r.left, W - r.right, 1.5) ? [] : [`${name(el)} ${Math.round(r.left)} · ${Math.round(W - r.right)}`]));
  say("가운데로 모은 글", leaves.filter((el) => !control(el) && !inControl(el) && getComputedStyle(el).textAlign === "center" && el.getBoundingClientRect().width > 48).map(name));

  /* 채운 단추 — 화면 전체에서. 키보드로 짚기 전에는 화면 밖에 있는 '본문 바로가기' 같은 것은 보이는 단추가 아니다 */
  const offscreen = (el) => { const r = el.getBoundingClientRect(); return r.bottom + scrollY <= 0 || r.right <= 0; };
  const dark = (el) => { const [r, g, b, a] = rgba(getComputedStyle(el).backgroundColor); return a > 250 && r + g + b < 180; };
  const filled = [...document.querySelectorAll("button, a[href]")].filter((el) => seen(el) && !el.closest("[inert]") && el.getBoundingClientRect().width >= 44 && dark(el) && !offscreen(el));
  if (filled.length > table.fill.count) out.push(`검게 채운 단추가 ${filled.length}개 — ${filled.map(name).join(" · ")}`);

  /* 넓은 단추의 높이 — 하나 */
  say("단추 높이가 달라요", all.filter((el) => el.matches("button, a[href]") && !el.querySelector("p, h2, h3, img") && el.getBoundingClientRect().width > W * .3 && (sides(getComputedStyle(el)) >= table.box.sides || alpha(getComputedStyle(el).backgroundColor) > 0)).flatMap((el) => near(el.getBoundingClientRect().height, table.button.height, 1) ? [] : [`${name(el)} ${Math.round(el.getBoundingClientRect().height)}`]));

  /* 같은 일을 하는 단추 — 묶음마다 하나 */
  const words = [...document.querySelectorAll("button, a[href]")].filter((el) => seen(el) && !el.closest("[inert]") && !offscreen(el)).map((el) => text(el) || (el.getAttribute("aria-label") ?? ""));
  for (const same of table.actions.same) { const shown = words.filter((one) => same.includes(one)); if (shown.length > 1) out.push(`같은 일을 하는 단추가 ${shown.length}개 — ${shown.join(" · ")}`); }

  /* 나란히 놓고 고르는 단추 — 한 줄까지(위아래로 하나씩 놓인 목록은 아니다) */
  say("고르는 단추가 두 줄", all.flatMap((el) => {
    const kids = [...el.children].filter((kid) => seen(kid) && (kid.matches("button, [role=radio], [role=button]") || kid.matches("label") && kid.querySelector("input[type=radio]")));
    if (kids.length < table.choices.from) return []; const rows = []; for (const kid of kids) { const top = kid.getBoundingClientRect().top; const row = rows.find((one) => near(one.top, top, 4)); if (row) row.n++; else rows.push({ top, n: 1 }); }
    return rows.length > table.choices.rows && rows.some((row) => row.n > 1) ? [name(el)] : [];
  }));

  /* 글 — 제목은 한 번만 · 제목 아래 설명은 한 줄 · 문단은 세 줄 · 외톨이 낱말 · 내부 번호 */
  const heads = all.filter((el) => el.matches("h1, h2, h3, legend, summary strong") && text(el)).map((el) => ({ el, t: text(el).replace(/\([^)]*\)/g, "").trim() }));
  say("같은 제목이 두 번", heads.flatMap((one, index) => heads.slice(index + 1).some((other) => one.t.length > 4 && other.t.length > 4 && (one.t.includes(other.t) || other.t.includes(one.t))) ? [name(one.el)] : []));
  /* 위아래로 절반 넘게 겹치면 같은 줄이다(큰 금액 옆의 작은 글씨) */
  const lineCount = (el) => { const rows = []; const range = document.createRange(); range.selectNodeContents(el); for (const r of range.getClientRects()) { if (r.width <= 1) continue; const row = rows.find((one) => Math.min(one.bottom, r.bottom) - Math.max(one.top, r.top) > Math.min(one.bottom - one.top, r.height) / 2); if (row) { row.top = Math.min(row.top, r.top); row.bottom = Math.max(row.bottom, r.bottom); } else rows.push({ top: r.top, bottom: r.bottom }); } return rows.length; };
  const written = (el) => el.closest("[data-said]"); // 손님이 적은 글은 세지 않는다
  say("제목 아래 설명이 길어요", all.filter((el) => el.matches("h1 + p, h2 + p, h3 + p") && !written(el) && lineCount(el) > table.words.underTitle).map(name));
  say("세 줄이 넘는 글", all.filter((el) => el.matches("p, small, li, dd") && !el.querySelector("p, small, ul, ol, input, button") && !written(el) && lineCount(el) > table.words.paragraph).map(name));
  say("마지막 줄에 낱말 하나", leaves.filter((el) => !inControl(el) && !control(el) && !written(el)).flatMap((el) => {
    const node = own(el).at(-1), words = node.textContent.trimEnd(), at = words.search(/\S+$/); if (own(el).length !== 1 || el.children.length || at <= 0) return [];
    const range = document.createRange(), whole = document.createRange(); range.setStart(node, at); range.setEnd(node, words.length); whole.selectNodeContents(el);
    const last = range.getClientRects()[0], before = [...whole.getClientRects()].filter((r) => r.width > 1 && r.top < last.top - r.height * .6); const lead = node.textContent.lastIndexOf(" ", at - 2);
    if (!before.length || words.length - at > table.words.orphan) return []; const prev = document.createRange(); prev.setStart(node, Math.max(0, lead)); prev.setEnd(node, Math.max(1, at - 1)); const p = [...prev.getClientRects()].at(-1);
    return p && p.top < last.top - last.height * .6 ? [`‘${words.slice(at)}’`] : [];
  }));
  const said = roots.map((one) => one.innerText).join("\n"); say("단추가 이미 말하는 상태를 글로 또 적었어요", table.state.never.filter((word) => said.includes(word)).map((word) => `‘${word}’`));
  /* 글이 단추를 대며 누르라고 하면 그 단추가 화면에 있어야 한다 — 제작을 맡긴 동안 없는 [새 버전 공개]를 누르라고 했다(2026-12-28 대조) */
  say("글이 말한 단추가 화면에 없어요", [...new Set([...said.matchAll(/[[‘'“]([^\]’'”\n]{2,14})[\]’'”]/g)].map(([, one]) => one).filter((one) => table.actions.same.flat().includes(one) && !words.includes(one)))].map((one) => `‘${one}’`));
  const ids = (roots.map((one) => one.innerText).join("\n").match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}|\b(?:PB|syn|plan|order|biz)[-_][\w-]{6,}/gi) ?? []).filter((one) => !/\.(?:kr|com)$/.test(one));
  say("내부 번호", ids);
  return out;
}
