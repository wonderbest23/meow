/*
 * 대화 카드 글 규칙(2026-12-11 사장님 '믿을수있는픽 이게 옆에 그냥 카테고리 하나로 제목 옆에 표시되고 쓸데없는 문구는 없어졌으면' · '가독성이 떨어지잖아') — 단위 규칙 scripts/rule-card-text-plain.test.ts.
 *   장면: /dev/talk-cards 의 카드 모두([data-card-fixture] · [data-rest-fixture] · [data-pick-fixture] · [data-compare-fixture] · [data-table-fixture]) + 픽이 있는 [모두 보기] 화면. 휴대폰 폭 375 · 320.
 *   ① 카드 안 어느 글 줄도 되풀이 도움 문장 꼴(data/talk/card-text.json helper — 'n개 항목' · 누르면 … 가요 · 채워 뒀어요 · 확인만 해 주세요 · 만들어 둔 … 있어요)이 아니다
 *   ② 한 카드 안에 같은 문장(…요 · …다로 끝나는 글 줄)이 두 번 있지 않다 — 줄마다 다른 값(가격 · 출처 사이트 · 같은 단추)은 되풀이가 아니다.
 *      카드 밖 대화 말풍선(장면 바로 아래 p · [data-talk-bubble] · 말풍선 class '…ai')은 보지 않는다(카드 글만)
 *   ③ 상태 · 종류 표(픽 알약 [data-talk-compare-pick] · 서명 상태 [data-sign-tag])는 제목(줄 이름) 칸 안, 제목 글 바로 뒤 같은 줄(표만 홀로 줄을 차지하지 않는다) · 카드 안 · 한 줄
 *   ④ 카드 · 화면 가로 넘침 없음
 */
import { readFileSync } from "node:fs";

const TABLE = JSON.parse(readFileSync(new URL("../../data/talk/card-text.json", import.meta.url), "utf8"));
const HELPERS = TABLE.helper.map((row) => row.pattern);
const HOSTS = "[data-card-fixture],[data-rest-fixture],[data-pick-fixture],[data-compare-fixture],[data-table-fixture]";

/** 브라우저 안에서 — root 들의 글 줄 · 표 위치를 잰다 */
function measure([hostSelector, helpers, sheet]) {
  const helperRes = helpers.map((pattern) => new RegExp(pattern, "i"));
  const clean = (text) => (text ?? "").replace(/⁠/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  const out = [];
  const roots = sheet ? [...document.querySelectorAll("[data-talk-compare-all]")].map((el) => ({ key: "모두 보기", el })) : [...document.querySelectorAll(hostSelector)].map((el) => ({ key: [...el.attributes].filter((a) => /^data-(card|rest|pick|compare|table)-fixture$/.test(a.name)).map((a) => `${a.name.slice(5, -8)}:${a.value || "main"}`)[0] ?? "?", el }));
  let lines = 0, tags = 0;
  for (const { key, el } of roots) {
    // 글 줄 = 바로 아래 글자가 있는 상자(줄 하나 · 칸 하나 · 단추 하나)
    const seen = new Map();
    for (const box of el.querySelectorAll("*")) {
      if (box.closest("[hidden],[aria-hidden=true]") || getComputedStyle(box).display === "none") continue;
      // 묶음 조각(data-nobreak · data-gap)은 줄의 한 조각 — 그 조각을 품은 상자를 한 줄로 본다
      if (box.closest("[data-nobreak],[data-gap]")) continue;
      // 카드 밖 대화 말풍선은 보지 않는다(카드 글만)
      const bubble = box.closest("[data-talk-bubble],[data-talk-message]") ?? [...el.querySelectorAll(":scope > p, :scope > div > p")].find((p) => p.contains(box) && [...p.classList].some((name) => /(^|_)ai$/.test(name)));
      if (bubble) continue;
      const own = [...box.childNodes].some((node) => (node.nodeType === Node.TEXT_NODE && clean(node.data)) || (node.nodeType === Node.ELEMENT_NODE && node.matches("[data-nobreak],[data-gap]")));
      if (!own) continue;
      const text = clean(box.innerText ?? box.textContent);
      if (!text) continue;
      lines++;
      const helper = helperRes.find((re) => re.test(text));
      if (helper) out.push(`${key}: 되풀이 도움 문장 '${text.slice(0, 40)}'`);
      if (text.length >= 4 && /[요다][.!?]?$/.test(text)) { if (seen.has(text) && seen.get(text) !== box && !seen.get(text).contains(box) && !box.contains(seen.get(text))) out.push(`${key}: 같은 글 줄이 두 번 '${text.slice(0, 30)}'`); else seen.set(text, box); }
    }
    // 표 — 제목(줄 이름) 칸 안, 제목 글 바로 뒤 같은 줄
    const card = el.getBoundingClientRect();
    for (const tag of el.querySelectorAll("[data-talk-compare-pick],[data-sign-tag]")) {
      tags++;
      const holder = tag.closest("[data-talk-compare-name]") ?? tag.parentElement?.closest("span, p, h2, h3");
      const b = tag.getBoundingClientRect(), lineH = parseFloat(getComputedStyle(tag).lineHeight) || b.height;
      let last = null;
      if (holder) { const walk = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT); for (let node = walk.nextNode(); node; node = walk.nextNode()) { if (tag.contains(node) || !clean(node.data)) continue; const range = document.createRange(); range.selectNodeContents(node); const rects = [...range.getClientRects()].filter((r) => r.width > 0); if (rects.length) last = rects.at(-1); } }
      const label = clean(tag.textContent);
      if (!holder || !last) out.push(`${key}: 표 '${label}'가 제목 · 이름 칸 안에 없어요`);
      else if (Math.abs((last.top + last.bottom) / 2 - (b.top + b.bottom) / 2) > lineH / 2 || last.right > b.left + 1) out.push(`${key}: 표 '${label}'가 제목 글 바로 뒤 같은 줄이 아니에요(홀로 줄을 차지)`);
      if (b.height > lineH + 1) out.push(`${key}: 표 '${label}'가 두 줄이에요`);
      if (b.left < card.left - 0.5 || b.right > card.right + 0.5) out.push(`${key}: 표 '${label}'가 카드 밖이에요`);
    }
    if (el.scrollWidth > el.clientWidth + 1) out.push(`${key}: 카드가 옆으로 ${el.scrollWidth - el.clientWidth}px 넘쳐요`);
  }
  return { out, roots: roots.length, lines, tags, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
}

export default async function cardTextPlain({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 카드 글 규칙 · ${text}`);
    if (at !== width) await page.setViewport({ width: at, height: 900, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector("[data-pick-fixture=sheet] [data-talk-compare-all-open]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards 에 픽 장면(sheet)이 없어요"); continue; }
    await sleep(300);
    const cards = await page.evaluate(measure, [HOSTS, HELPERS, false]).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], roots: 0, lines: 0, tags: 0, over: 0 }));
    for (const line of cards.out) bad(line);
    // 장면 수 · 표 수가 줄면 검사가 빈 것 — 카드 장면 30 이상 · 표(픽 넷 + 서명 셋 이상)
    if (cards.roots < 30 || cards.lines < 150 || cards.tags < 7) bad(`검사 못 함: 카드 ${cards.roots} · 글 줄 ${cards.lines} · 표 ${cards.tags}`);
    if (cards.over > 1) bad(`화면이 옆으로 ${cards.over}px 넘쳐요`);
    // 픽이 있는 [모두 보기] — 머리 · 목록도 같은 규칙
    await page.evaluate(() => document.querySelector("[data-pick-fixture=sheet] [data-talk-compare-all-open]")?.click());
    if (!(await page.waitForSelector("[data-talk-compare-all]", { timeout: 8000 }).catch(() => null))) { bad("[모두 보기]가 열리지 않아요"); continue; }
    await sleep(400);
    const all = await page.evaluate(measure, [HOSTS, HELPERS, true]).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], roots: 0, lines: 0, tags: 0, over: 0 }));
    for (const line of all.out) bad(line);
    if (all.roots !== 1 || all.tags !== 1) bad(`모두 보기: 화면 ${all.roots} · 픽 알약 ${all.tags} ≠ 1 · 1`);
    await page.keyboard.press("Escape").catch(() => {});
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});
}
