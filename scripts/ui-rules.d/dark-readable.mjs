/*
 * 어두운 화면에서도 글이 읽힌다 — 일반 규칙: 다섯 탭과 찾아보기 세 보기 · 사업 상세에서, 보이는 모든 글이 실제로 그려진 바탕과 대비 4.5 이상(큰 글자 3).
 * 까닭(2026-12-25): 밝은 화면용 바탕 규칙(.page[data-screen-bg="white"]:has(…))이 어두운 화면 규칙보다 세서 사람 화면이 흰 바탕에 흰 글이었다.
 *   소스만 보는 시험(scripts/rule-dark-theme-colors.test.ts)은 색 이름만 봐서 못 잡았다 — 그래서 계산된 색으로 잰다.
 * 재는 법: 글마다 위로 올라가며 겹친 바탕색을 쌓아 실제 바탕을 구한다. 그림 · 번짐 위의 글과 못 누르는 단추(disabled)는 뺀다(대비 규칙의 예외).
 * 화면이 안 뜨면 '검사 못 함'으로 남긴다.
 */
const SCREENS = [["대화", "/plan/talk", "[data-talk-composer]"], ["맡길 일", "/plan/explore", "[data-explore-task]"], ["사업 구경", "/plan/explore#showcase", "[data-showcase-card]"], ["창업 정보", "/plan/explore#startup", "[data-startup-card], [data-startup-item], [data-explore-screen] article"], ["사업 상세", "/plan/explore/showcase/alley-lunchbox", "[data-showcase-detail]"], ["사람", "/plan/people", "[data-people]"], ["모음함", "/plan/files", "h1"], ["내 설정", "/plan/my", "h1"]];

export function unreadable() {
  const parse = (value) => { const m = value.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0]; return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const lum = ({ r, g, b }) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const out = [], seen = new Set();
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const text = node.data.replace(/\s+/g, " ").trim(), el = node.parentElement;
    if (!text || !el || seen.has(el)) continue;
    seen.add(el);
    if (el.closest("script, style, noscript, nextjs-portal, [aria-hidden=true], :disabled, [aria-disabled=true], option")) continue;
    const box = el.getBoundingClientRect(), style = getComputedStyle(el);
    if (box.width < 2 || box.height < 2 || style.visibility === "hidden" || style.clipPath !== "none") continue;
    const layers = []; let opacity = 1, skip = false;
    for (let at = el; at; at = at.parentElement) {
      const c = getComputedStyle(at); opacity *= Number(c.opacity);
      if (c.backgroundImage !== "none" || c.display === "none") { skip = true; break; }
      const bg = parse(c.backgroundColor); if (bg.a > 0) layers.push(bg); if (bg.a === 1) break;
    }
    if (skip || opacity < 0.99) continue;
    const back = layers.reduceRight((under, top) => over(top, under), { r: 255, g: 255, b: 255, a: 1 }), ink = over(parse(style.color), back);
    const [hi, lo] = [lum(ink), lum(back)].sort((a, b) => b - a), ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(style.fontSize), large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) out.push(`'${text.slice(0, 18)}' 대비 ${ratio.toFixed(1)}(글 ${style.color} · 바탕 rgb(${[back.r, back.g, back.b].map(Math.round).join(", ")}))`);
  }
  return out;
}

export default async function darkReadable({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  const theme = (value) => page.evaluate((v) => (v ? localStorage.setItem("oneul-theme", v) : localStorage.removeItem("oneul-theme")), value).catch(() => null);
  await page.goto(`${BASE}/plan/my`, { waitUntil: "domcontentloaded", timeout: 120000 }).catch(() => null);
  await theme("dark");
  try {
    for (const [name, path, ready] of SCREENS) {
      await page.goto("about:blank").catch(() => null); // 같은 길의 #만 다른 주소도 새로 연다
      await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
      const bad = (text) => violations.push(`${width}px · 어두운 화면 · ${name} · ${text}`);
      if (!(await page.waitForSelector(ready, { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: 화면이 안 떴어요"); continue; }
      await sleep(900);
      if ((await page.evaluate(() => document.documentElement.getAttribute("data-app-theme"))) !== "dark") { bad("검사 못 함: 어두운 화면이 아니에요"); continue; }
      const list = await page.evaluate(unreadable);
      for (const line of list.slice(0, 5)) bad(line);
      if (list.length > 5) bad(`안 읽히는 글이 ${list.length - 5}개 더 있어요`);
    }
  } finally { await page.goto(`${BASE}/plan/my`, { waitUntil: "domcontentloaded", timeout: 120000 }).catch(() => null); await theme(null); }
}
