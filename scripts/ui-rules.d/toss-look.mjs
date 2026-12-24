/*
 * 토스식 2차 생김새(2026-12-12 사장님 승인 그림 · 전 · 후 사진 → "응 적용하고") — 단위 규칙 scripts/rule-toss-look.test.ts.
 *   값은 lib/look/ours.json toss(밝은 vars · 어두운 varsDark) — 참고 앱 실측과 일부러 다르다. 대화 틀([data-look=toss])에 깔린 변수를 화면에서 풀어 견준다.
 *   장면: /dev/talk-cards(모든 카드 장면) · 휴대폰 폭 375 · 320 · 밝은 화면 · 어두운 화면.
 *   ① 대화 바탕 = --tl-screen 이고 카드 색과 다르다
 *   ② 우리 카드 틀은 흰 판(= --tl-card, 답한 승인 카드는 --tl-answered) · 가는 테 하나(--tl-card-border — 흰 바탕 위 흰 카드는 테로만 구별된다) · 그림자 없음 · 모서리 = --tl-card-radius
 *   ③ 작은 표(상태 · 준비 수 · 서류 줄 · 믿을 수 있는 픽)는 짙은 초록 한 가지(--tl-tag-*) 또는 끝남 회색 — 초록 · 살구 · 검정 알약 없음 · 글자 대비 4.5 이상
 *   ④ 가격 비교 줄의 가격은 --tl-price-size 이상 · 굵기 --tl-price-weight 이상, 출처 주소는 후기 수와 같은 묶음에 보인다
 *   ⑤ 글자 대비 4.5 이상 — AI 말풍선 · 카드 제목 · 토스식 부가 글(설명 줄 · 후기 수 · 출처 · 서류 줄 아래 글)
 *   ⑥ 흰 AI 말풍선과 흰 카드가 붙은 곳은 --tl-bubble-card-gap 이상 떨어진다
 */
import { readFileSync } from "node:fs";

const TOSS = JSON.parse(readFileSync(new URL("../../lib/look/ours.json", import.meta.url), "utf8")).toss;

function measure([want]) {
  const out = [];
  const out0 = [];
  // 틀이 표를 깔지 않았으면 그 사실을 적고, 값은 표에서 바로 읽어 화면을 그대로 잰다(무엇이 다른지 다 보이게)
  let page = document.querySelector('[data-look="toss"]');
  if (!page) { out0.push("대화 틀에 [data-look=toss](토스식 표)가 없어요"); page = document.querySelector("main") ?? document.body; }
  if (!document.querySelector("[data-row-tag]")) out0.push("서류 줄 끝 표(data-row-tag)가 없어요");
  const probe = document.createElement("div");
  page.appendChild(probe);
  const color = (name) => { probe.style.background = `var(${name}, ${want.vars[name]})`; return getComputedStyle(probe).backgroundColor; };
  const len = (name) => { probe.style.width = `var(${name}, ${want.vars[name]})`; return parseFloat(getComputedStyle(probe).width); };
  const v = { screen: color("--tl-screen"), card: color("--tl-card"), answered: color("--tl-answered"), tagBg: color("--tl-tag-bg"), quietBg: color("--tl-tag-quiet-bg"), tagInk: color("--tl-tag-ink"), quietInk: color("--tl-tag-quiet-ink"), sub: color("--tl-sub"), radius: len("--tl-card-radius"), line: (probe.style.border = `var(--tl-card-border, ${want.vars["--tl-card-border"]})`, getComputedStyle(probe).borderTopColor), price: len("--tl-price-size"), gap: len("--tl-bubble-card-gap") };
  const parse = (c) => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return [0, 0, 0, 0]; const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const over = (top, under) => { const [r, g, b, a] = parse(top), [R, G, B] = parse(under); return `rgb(${Math.round(r * a + R * (1 - a))}, ${Math.round(g * a + G * (1 - a))}, ${Math.round(b * a + B * (1 - a))})`; };
  const lum = (c) => { const [r, g, b] = parse(c).slice(0, 3).map((x) => { const s = x / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  /** 글 뒤에 실제로 보이는 바탕 — 위로 올라가며 반투명 바탕을 겹친다 */
  const backOf = (el) => { const layers = []; for (let n = el; n && n !== document.documentElement; n = n.parentElement) { const bg = getComputedStyle(n).backgroundColor; if (parse(bg)[3] > 0) { layers.push(bg); if (parse(bg)[3] >= 1) break; } } let base = "rgb(255, 255, 255)"; for (const layer of layers.reverse()) base = over(layer, base); return base; };
  const shown = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const name = (el) => (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 18);
  // ①
  if (getComputedStyle(page).backgroundColor !== v.screen) out.push(`대화 바탕 ${getComputedStyle(page).backgroundColor} ≠ --tl-screen ${v.screen}`);
  probe.remove();
  // ②
  const CARD = ["section[data-agent-approval]", "[data-card-fixture=plan-confirm] > section", "[data-card-fixture=plan-offer] > section", "section[data-agent-choice]", "section[data-agent-browser]", "form[data-vault-login-card]", "section[data-talk-card]", "[data-talk-compare]", "form[data-rest-card]", "div[data-rest-card]", "form[data-agent-identity-card]"];
  let cards = 0;
  // 신청 카드는 표식 없는 승인 카드 틀 — [신청서 열기] 단추에서 위로 올라가 첫 둥근 판
  const applies = [...document.querySelectorAll("[data-apply-open]")].map((button) => { let n = button.parentElement; while (n && !(parseFloat(getComputedStyle(n).borderTopLeftRadius) > 0)) n = n.parentElement; return n; }).filter(Boolean);
  for (const el of [...document.querySelectorAll(CARD.join(",")), ...applies]) {
    if (!shown(el)) continue;
    const s = getComputedStyle(el);
    cards++;
    const where = `카드 '${name(el)}'`;
    const want = el.hasAttribute("data-answered") ? v.answered : v.card;
    if (s.backgroundColor !== want) out.push(`${where}: 바탕 ${s.backgroundColor} ≠ ${want}`);
    for (const side of ["Top", "Right", "Bottom", "Left"]) if (s[`border${side}Width`] !== "1px" || s[`border${side}Style`] !== "solid" || s[`border${side}Color`] !== v.line) { out.push(`${where}: 테 ${side} ${s[`border${side}Width`]} ${s[`border${side}Color`]} ≠ 1px ${v.line}`); break; }
    if (s.boxShadow !== "none") out.push(`${where}: 그림자 ${s.boxShadow}`);
    if (Math.abs(parseFloat(s.borderTopLeftRadius) - v.radius) > 0.5) out.push(`${where}: 모서리 ${s.borderTopLeftRadius} ≠ ${v.radius}`);
  }
  // ③
  let tags = 0;
  for (const el of document.querySelectorAll("[data-card-tag], [data-talk-compare-pick], [data-row-tag]")) {
    if (!shown(el)) continue;
    tags++;
    const s = getComputedStyle(el);
    const where = `표 '${name(el)}'`;
    const transparent = parse(s.backgroundColor)[3] === 0;
    // 접힌 한 줄(지난 일 · 준비 n/m)의 표는 판 없는 옅은 글 — 판 있는 표와 서류 줄 끝 표만 색을 본다(대비는 모두 본다)
    if (transparent && !el.hasAttribute("data-row-tag")) { const r0 = ratio(s.color, backOf(el)); if (r0 < 4.5) out.push(`${where}: 글자 대비 ${r0.toFixed(2)} < 4.5`); continue; }
    if (!transparent && ![v.tagBg, v.quietBg].includes(s.backgroundColor)) out.push(`${where}: 바탕 ${s.backgroundColor} — 표 바탕(${v.tagBg}) 또는 끝남 회색(${v.quietBg})만`);
    if (![v.tagInk, v.quietInk, v.sub].includes(s.color)) out.push(`${where}: 글자 ${s.color} — 짙은 초록(${v.tagInk}) 또는 회색(${v.quietInk} · ${v.sub})만`);
    const r = ratio(s.color, backOf(el));
    if (r < 4.5) out.push(`${where}: 글자 대비 ${r.toFixed(2)} < 4.5`);
  }
  // ④
  let prices = 0;
  for (const row of document.querySelectorAll("[data-plain-row]")) {
    const key = row.querySelector("[data-talk-compare-price] [data-key-value=price]");
    if (!key) continue;
    prices++;
    const s = getComputedStyle(key);
    if (parseFloat(s.fontSize) < v.price - 0.5) out.push(`가격 '${name(key)}' 글 ${s.fontSize} < ${v.price}px`);
    if (Number(s.fontWeight) < Number(want.priceWeight)) out.push(`가격 '${name(key)}' 굵기 ${s.fontWeight} < ${want.priceWeight}`);
    const source = row.querySelector("[data-talk-compare-source]"), reviews = row.querySelector("[data-talk-compare-reviews]");
    if (reviews && source && (source.parentElement !== reviews.parentElement || !shown(source))) out.push(`가격 줄 '${name(row)}': 출처 주소가 후기 수와 같은 묶음에 보이지 않아요`);
  }
  // ⑤
  let texts = 0;
  const TEXT = ["[data-talk-message=assistant] > p", "[data-talk-bubble]", "[data-agent-approval-question]", "[data-plain-row] [data-talk-compare-reviews]", "[data-plain-row] [data-talk-compare-source]", "[data-talk-compare-line]", "[data-work-row] small", "[data-card-title]"];
  for (const el of document.querySelectorAll(TEXT.join(","))) {
    if (!shown(el) || !(el.textContent ?? "").trim()) continue;
    texts++;
    const r = ratio(getComputedStyle(el).color, backOf(el));
    if (r < 4.5) out.push(`글 '${name(el)}': 대비 ${r.toFixed(2)} < 4.5`);
  }
  // ⑥ 흰 말풍선 ↔ 카드
  let gaps = 0;
  for (const bubble of document.querySelectorAll("[data-talk-bubble], [data-agent-approval-question], [data-agent-browser-say]")) {
    for (const [a, b] of [[bubble.previousElementSibling, bubble], [bubble, bubble.nextElementSibling]]) {
      if (!a || !b || !shown(a) || !shown(b)) continue;
      const other = a === bubble ? b : a;
      if (other.className === bubble.className || other.matches("[data-talk-thinking]")) continue;
      gaps++;
      const gap = b.getBoundingClientRect().top - a.getBoundingClientRect().bottom;
      if (gap < v.gap - 0.5) out.push(`말풍선 '${name(bubble)}' ↔ 카드 사이 ${gap.toFixed(1)} < ${v.gap}`);
    }
  }
  return { out: [...out0, ...out], cards, tags, prices, texts, gaps };
}

export default async function tossLook({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  const want = { priceWeight: TOSS?.vars?.["--tl-price-weight"] ?? "700" };
  for (const at of [width, 320]) {
    if (at !== width) await page.setViewport({ width: at, height: 900, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector("[data-kind-fixture=documents-live]", { timeout: 20000 }).catch(() => null))) { violations.push(`${at}px · 토스식 2차 · 검사 못 함: /dev/talk-cards 의 서류 장면이 없어요`); continue; }
    for (const theme of ["light", "dark"]) {
      const bad = (text) => violations.push(`${at}px · ${theme === "dark" ? "어두운 화면" : "밝은 화면"} · 토스식 2차 · ${text}`);
      await page.evaluate((dark) => document.documentElement.setAttribute("data-app-theme", dark ? "dark" : "light"), theme === "dark");
      await sleep(300);
      const got = await page.evaluate(measure, [{ ...want, vars: theme === "dark" ? { ...TOSS.vars, ...TOSS.varsDark } : TOSS.vars }]).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], cards: 0, tags: 0, prices: 0, texts: 0, gaps: 0 }));
      for (const line of got.out) bad(line);
      // 잰 것이 줄면 검사가 빈 것
      if (got.cards < 20 || got.tags < 8 || got.prices < 6 || got.texts < 20 || got.gaps < 3) bad(`검사 못 함: 카드 ${got.cards} · 표 ${got.tags} · 가격 ${got.prices} · 글 ${got.texts} · 말풍선 사이 ${got.gaps}`);
    }
    await page.evaluate(() => document.documentElement.setAttribute("data-app-theme", "light")).catch(() => {});
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
}
