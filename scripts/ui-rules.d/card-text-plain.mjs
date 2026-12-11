/*
 * 대화 카드 글 규칙(2026-12-11 사장님 '믿을수있는픽 이게 옆에 그냥 카테고리 하나로 제목 옆에 표시되고 쓸데없는 문구는 없어졌으면' · '가독성이 떨어지잖아') — 단위 규칙 scripts/rule-card-text-plain.test.ts.
 *   장면: /dev/talk-cards 의 카드 모두([data-card-fixture] · [data-rest-fixture] · [data-pick-fixture] · [data-compare-fixture] · [data-table-fixture]) + 픽이 있는 [모두 보기] 화면. 휴대폰 폭 375 · 320.
 *   ① 카드 안 어느 글 줄도 되풀이 도움 문장 꼴(data/talk/card-text.json helper — 'n개 항목' · 누르면 … 가요 · 채워 뒀어요 · 확인만 해 주세요 · 만들어 둔 … 있어요)이 아니다
 *   ② 한 카드 안에 같은 문장(…요 · …다로 끝나는 글 줄)이 두 번 있지 않다 — 줄마다 다른 값(가격 · 출처 사이트 · 같은 단추)은 되풀이가 아니다.
 *      카드 밖 대화 말풍선(장면 바로 아래 p · [data-talk-bubble] · 말풍선 class '…ai')은 보지 않는다(카드 글만)
 *   ③ 상태 · 종류 표(픽 알약 [data-talk-compare-pick] · 서명 상태 [data-sign-tag])는 제목(줄 이름) 칸 안, 제목 글 바로 뒤 같은 줄(표만 홀로 줄을 차지하지 않는다) · 카드 안 · 한 줄
 *   ④ 카드 · 화면 가로 넘침 없음
 *   ⑤ 카드 종류 표(data/talk/card-text.json kinds — 대화가 그릴 수 있는 모든 종류)의 장면이 모두 화면에 있고 보인다(장면 없는 종류는 아무도 본 적이 없었다 — 2026-12-11 사장님 "비슷한 문제가 더 없을까?")
 *   ⑥ 비교 카드의 요약 설명 줄([data-talk-compare-line] — ' · '로 이은 기준 · 곳 수 · 순서)은 375 폭에서 한 줄(2026-12-11 '월 기장료 · 5곳 · 저렴한 순 · 값이' / '같으면 후기 많은 순').
 *      뺀 것 하나 — 문장 설명 줄(' · ' 없이 '…예요'로 끝나는 작업 서버 결과 설명, 참고 앱 실측 16-3 의 두 줄 설명 그대로)은 두 줄을 허용. 나머지 ①~⑤ 는 그 카드에도 그대로 돈다
 *   ⑦ (3차 · 2026-12-11 사장님 '상태는 제목 옆 작은 표') 어느 카드에도 '상태' 이름 칸(dt)이 없다 — 상태는 ③ 의 표([data-card-tag] — data/talk/card-text.json status).
 *      상태 문장('… 전 대기 중 (아직 …)' · '맡기신 일을 마쳤어요' · '준비 n/m' 줄)은 ① 의 꼴 표가 잡는다. 표 안 글은 표 자체라 ① 이 보지 않는다
 */
import { readFileSync } from "node:fs";

const TABLE = JSON.parse(readFileSync(new URL("../../data/talk/card-text.json", import.meta.url), "utf8"));
const HELPERS = TABLE.helper.map((row) => row.pattern);
const HOSTS = "[data-card-fixture],[data-rest-fixture],[data-pick-fixture],[data-compare-fixture],[data-table-fixture],[data-kind-fixture]";
/** 종류 ↔ 장면 — 'card:apply-office' → [data-card-fixture="apply-office"] */
const SCENES = Object.entries(TABLE.kinds).flatMap(([kind, list]) => list.map((scene) => { const [attr, value = ""] = scene.split(":"); return { kind, scene, selector: `[data-${attr}-fixture="${value}"]` }; }));

/** 브라우저 안에서 — root 들의 글 줄 · 표 위치를 잰다 */
function measure([hostSelector, helpers, sheet, scenes, narrow]) {
  const helperRes = helpers.map((pattern) => new RegExp(pattern, "i"));
  const clean = (text) => (text ?? "").replace(/⁠/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
  const out = [];
  const roots = sheet ? [...document.querySelectorAll("[data-talk-compare-all]")].map((el) => ({ key: "모두 보기", el })) : [...document.querySelectorAll(hostSelector)].map((el) => ({ key: [...el.attributes].filter((a) => /^data-(card|rest|pick|compare|table|kind)-fixture$/.test(a.name)).map((a) => `${a.name.slice(5, -8)}:${a.value || "main"}`)[0] ?? "?", el }));
  let lines = 0, tags = 0;
  for (const { key, el } of roots) {
    // 글 줄 = 바로 아래 글자가 있는 상자(줄 하나 · 칸 하나 · 단추 하나)
    const seen = new Map();
    for (const box of el.querySelectorAll("*")) {
      if (box.closest("[hidden],[aria-hidden=true]") || getComputedStyle(box).display === "none") continue;
      // 묶음 조각(data-nobreak · data-gap)은 줄의 한 조각 — 그 조각을 품은 상자를 한 줄로 본다
      if (box.closest("[data-nobreak],[data-gap]")) continue;
      // 상태 · 종류 표 안 글은 표 자체(③ 이 잰다)
      if (box.closest("[data-card-tag],[data-sign-tag],[data-talk-compare-pick]")) continue;
      // 카드 밖 대화 말풍선은 보지 않는다(카드 글만)
      const bubble = box.closest("[data-talk-bubble],[data-talk-message]") ?? [...el.querySelectorAll(":scope > p, :scope > div > p")].find((p) => p.contains(box) && [...p.classList].some((name) => /(^|_)ai$/.test(name)));
      if (bubble) continue;
      const own = [...box.childNodes].some((node) => (node.nodeType === Node.TEXT_NODE && clean(node.data)) || (node.nodeType === Node.ELEMENT_NODE && node.matches("[data-nobreak],[data-gap]")));
      if (!own) continue;
      const tagText = [...box.querySelectorAll("[data-card-tag],[data-sign-tag],[data-talk-compare-pick]")].map((tag) => clean(tag.textContent));
      let text = clean(box.innerText ?? box.textContent);
      for (const label of tagText) if (label && text.endsWith(label)) text = clean(text.slice(0, -label.length));
      if (!text) continue;
      lines++;
      const helper = helperRes.find((re) => re.test(text));
      if (helper) out.push(`${key}: 되풀이 도움 문장 '${text.slice(0, 40)}'`);
      if (text.length >= 4 && /[요다][.!?]?$/.test(text)) { if (seen.has(text) && seen.get(text) !== box && !seen.get(text).contains(box) && !box.contains(seen.get(text))) out.push(`${key}: 같은 글 줄이 두 번 '${text.slice(0, 30)}'`); else seen.set(text, box); }
    }
    // 표 — 제목(줄 이름) 칸 안, 제목 글 바로 뒤 같은 줄
    const card = el.getBoundingClientRect();
    // ⑦ '상태' 이름 칸 없음
    for (const dt of el.querySelectorAll("dt")) if (clean(dt.textContent) === "상태") out.push(`${key}: '상태' 이름 칸이 있어요(상태는 제목 옆 작은 표)`);
    for (const tag of el.querySelectorAll("[data-talk-compare-pick],[data-sign-tag],[data-card-tag]")) {
      tags++;
      const holder = tag.closest("[data-talk-compare-name],[data-card-title]") ?? tag.parentElement?.closest("span, p, h2, h3");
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
    // ⑥ 설명 줄 한 줄(375 폭 — 320 은 좁아 두 줄을 허용)
    if (!narrow) for (const line of el.querySelectorAll("[data-talk-compare-line]")) { if (!clean(line.textContent).includes(" · ")) continue; const h = line.getBoundingClientRect().height, lh = parseFloat(getComputedStyle(line).lineHeight) || 17; if (h > lh * 1.5) out.push(`${key}: 설명 줄이 두 줄이에요 '${clean(line.textContent).slice(0, 40)}'`); }
  }
  // ⑤ 종류 표의 장면 — 있고 보인다
  let shown = 0;
  for (const { kind, scene, selector } of scenes ?? []) { const host = document.querySelector(selector); const r = host?.getBoundingClientRect(); if (!host || !r || r.height < 8) out.push(`카드 종류 '${kind}' 장면 ${scene}이 화면에 없어요`); else shown++; }
  return { out, roots: roots.length, lines, tags, shown, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
}

export default async function cardTextPlain({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 카드 글 규칙 · ${text}`);
    if (at !== width) await page.setViewport({ width: at, height: 900, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector("[data-pick-fixture=sheet] [data-talk-compare-all-open]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards 에 픽 장면(sheet)이 없어요"); continue; }
    await sleep(300);
    const cards = await page.evaluate(measure, [HOSTS, HELPERS, false, SCENES, at < 375]).catch((error) => ({ out: [`검사 못 함: ${String(error).slice(0, 120)}`], roots: 0, lines: 0, tags: 0, shown: 0, over: 0 }));
    for (const line of cards.out) bad(line);
    // 장면 수 · 표 수가 줄면 검사가 빈 것 — 카드 장면 45 이상(종류 장면 포함) · 표(픽 넷 + 서명 셋 이상) · 종류 표의 장면 모두
    if (cards.roots < 45 || cards.lines < 150 || cards.tags < 7 || cards.shown !== SCENES.length) bad(`검사 못 함: 카드 ${cards.roots} · 글 줄 ${cards.lines} · 표 ${cards.tags} · 종류 장면 ${cards.shown}/${SCENES.length}`);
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
