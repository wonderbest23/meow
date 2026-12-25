/*
 * 첫 화면에서 고를 것이 적다 — 일반 규칙: 찾아보기의 모든 칸은 들어갔을 때 보이는 첫 화면(375×812)에 '고르는 것'이 lib/look/editorial.json explore.choices 개까지다.
 * 까닭(2026-12-25 사장님, 사업 구경 캡처와 함께): "이거 너무복잡해보이지않니? 쉬운것도아니고 선택을 너무많이해야하는것같은데" — 그때 사업 구경 · 창업 정보 모두 11개였다.
 * 고르는 것 = 탭 · 눌림 단추 · 창을 여는 단추 · 고르기 상자 · 적는 칸(보이는 것만). 목록 줄 자체(일감 · 사업 · 공고)와 틀의 ☰ · 아래 탭은 빼고 센다.
 * 함께 본다: ① 첫 내용이 화면 위쪽 절반 안에서 시작한다 ② 어느 칸에서도 '지금 보는 것'과 '맞추기' 둘이 같은 자리에 있다 ③ 창 안의 줄은 이름과 한 줄 설명, 누르는 자리 44 이상
 *           ④ 고른 것이 있으면 '맞추기' 자리에 고른 말이 보인다(왜 줄었는지) · [지우기]로 처음으로 돌아온다 ⑤ 목록 끝에 다른 칸이 보인다(창을 안 열어도 있다는 것을 안다)
 * 소스 쪽 규칙: scripts/explore-easy.test.ts
 */
import { readFileSync } from "node:fs";
import { openParts, openTune, partNames, pickPart, pickPartNamed, tune } from "../explore-pick.mjs";
const MOST = JSON.parse(readFileSync(new URL("../../lib/look/editorial.json", import.meta.url), "utf8")).explore.choices;
const VIEWS = [["맡길 일", "/plan/explore", false], ["사업 구경", "/plan/explore#showcase", true], ["창업 정보", "/plan/explore#startup", true]];

const look = () => {
  const root = document.querySelector("[data-explore-screen]"), bar = document.querySelector("[data-explore-bar]");
  if (!root || !bar) return null;
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== "hidden"; };
  const choices = [...root.querySelectorAll("[role=tab], [aria-pressed], [aria-haspopup], select, input, textarea")].filter((el) => seen(el) && !el.closest("li, article"));
  const box = (selector) => { const r = document.querySelector(selector)?.getBoundingClientRect(); return r ? [Math.round(r.left), Math.round(r.top), Math.round(innerWidth - r.right)] : null; };
  const barBottom = bar.getBoundingClientRect().bottom;
  const first = [...root.querySelectorAll("li, article, img, h2, details, [data-open-share], [data-showcase-mine-empty]")].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 4 && r.top >= barBottom - 1).sort((a, b) => a.top - b.top)[0];
  return { names: choices.map((el) => (el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 14)), part: box("[data-explore-part-open]"), tune: box("[data-startup-match-open]"), first: first ? Math.round(first.top) : null, half: innerHeight / 2, wide: document.documentElement.scrollWidth - innerWidth };
};

export default async function exploreFewChoices({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  const bad = (line) => violations.push(`${width}px · 고를 것 수 · ${line}`), places = new Set();
  for (const [name, path, inner] of VIEWS) {
    await page.goto("about:blank").catch(() => null);
    await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    const parts = await partNames(page);
    if (parts.length < 2) { bad(`${name} · 검사 못 함: 고르는 창이 안 열려요`); continue; }
    if (await openParts(page)) {
      const rows = await page.$$eval("dialog[data-explore-parts] li button", (list) => list.map((el) => ({ name: el.querySelector("b")?.textContent, line: el.querySelector("small")?.textContent ?? "", h: el.getBoundingClientRect().height })));
      for (const row of rows) if (row.h < 44 || (inner && row.line.length < 6)) bad(`${name} · 창의 '${row.name}' 줄 ${Math.round(row.h)} · 설명 '${row.line}'`);
      await page.keyboard.press("Escape"); await sleep(200);
    }
    for (const part of inner ? parts : parts.slice(0, 1)) {
      const where = `${name} › ${part}`;
      if (!(await pickPartNamed(page, part))) { bad(`${where} · 창에서 못 골랐어요`); continue; }
      await page.evaluate(() => document.querySelector("[data-side-screen]")?.scrollTo(0, 0)); await sleep(300);
      const got = await page.evaluate(look);
      if (!got) { bad(`${where} · 검사 못 함: '지금 보는 것' 줄이 없어요`); continue; }
      if (got.names.length > MOST) bad(`${where} · 첫 화면에서 고를 것이 ${got.names.length}개(${MOST}까지): ${got.names.join(" / ")}`);
      if (got.names.length < 5) bad(`${where} · 검사 못 함: 탭 셋과 단추 둘을 다 못 셌어요(${got.names.join(" / ")})`);
      if (got.first === null || got.first > got.half) bad(`${where} · 첫 내용이 ${got.first}에서 시작해요(${got.half} 안)`);
      if (got.wide > 0) bad(`${where} · 옆으로 ${got.wide} 넘쳐요`);
      places.add(`${got.part?.slice(0, 2)}|${got.tune?.slice(1)}`);
      if (inner && !(await page.$$eval("[data-explore-others] li", (list) => list.length === 0 ? false : list.length))) bad(`${where} · 목록 끝에 '다른 것도 보기'가 없어요`);
    }
  }
  if (places.size > 1) bad(`한 줄의 자리가 칸마다 달라요: ${[...places].join(" · ")}`);
  // 고른 말이 보이고, 지우면 처음으로
  await page.goto("about:blank").catch(() => null);
  await page.goto(`${BASE}/plan/explore#showcase`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
  // 앞에서 마지막으로 본 칸을 기억하므로 예시 사업으로 먼저 돌아간다
  if (!(await pickPart(page, "[data-showcase-purpose=idea]")) || !(await page.waitForSelector("[data-showcase-card]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: 사업 구경이 안 떴어요"); return; }
  const said = () => page.evaluate(() => document.querySelector("[data-startup-match-open]")?.textContent.trim() ?? ""), before = await said();
  if (!(await tune(page, "[data-showcase-filter=category]", "pet"))) bad("[맞추기]에 업종 고르기가 없어요");
  if (!(await said()).includes("반려동물")) bad(`고른 말이 안 보여요(지금 '${await said()}')`);
  if (!(await openTune(page))) bad("[맞추기]가 다시 안 열려요");
  await page.evaluate(() => { document.querySelector("[data-explore-tune-clear]")?.click(); }); await sleep(200);
  await page.evaluate(() => { document.querySelector("[data-explore-tune-done]")?.click(); }); await sleep(300);
  if ((await said()) !== before) bad(`[지우기]를 눌러도 고른 것이 남아요('${await said()}')`);
}
