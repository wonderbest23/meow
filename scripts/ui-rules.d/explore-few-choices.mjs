/*
 * 첫 화면에서 고를 것이 적다 — 일반 규칙: 찾아보기의 모든 칸은 들어갔을 때 보이는 첫 화면(375×812)에 '고르는 것'이 lib/look/editorial.json explore.choices 개까지다.
 * 까닭(2026-12-25 사장님, 사업 구경 캡처와 함께): "이거 너무복잡해보이지않니? 쉬운것도아니고 선택을 너무많이해야하는것같은데" — 그때 사업 구경 · 창업 정보 모두 11개였다.
 * 고르는 것 = 탭 · 눌림 단추 · 창을 여는 단추 · 고르기 상자 · 적는 칸(보이는 것만). 목록 줄 자체(일감 · 사업 · 공고)와 틀의 ☰ · 아래 탭은 빼고 센다.
 * 함께 본다: ① 첫 내용이 화면 위쪽 절반 안에서 시작한다 ② 어느 칸에서도 '지금 보는 것'과 '필터' 둘이 같은 자리에 있다 ③ 창 안의 줄은 이름과 한 줄 설명, 누르는 자리 44 이상
 *           ④ 고른 것이 있으면 '필터' 자리에 고른 말이 보인다(왜 줄었는지) · [지우기]로 처음으로 돌아온다 ⑤ 목록 끝에 다른 칸이 보인다(창을 안 열어도 있다는 것을 안다)
 *           ⑥ 내 조건을 넣었으면 고르기가 있는 칸이든 없는 칸이든 [필터]에 그 말이 보이고, 창 안 '내 조건' 줄도 같은 말이다(2026-12-25 대조: 지원사업 칸만 비어 보였다)
 *           ⑦ 표시(aria)를 안 단 단추를 늘어놓아도 센다 — 탭과 첫 내용 사이에서 누를 수 있는 것은 모두 고를 것이다
 *           ⑧ 창을 닫으면 초점이 연 단추로 돌아온다 ⑨ 작은 휴대폰(375×667)에서도 '예시 · 사진은 AI' 안내가 첫 화면에 보인다
 * 소스 쪽 규칙: scripts/explore-easy.test.ts
 */
import { readFileSync } from "node:fs";
import { appValues } from "../ui-rules-app-value.mjs";
import { openParts, openTune, partNames, pickPart, pickPartNamed, tune } from "../explore-pick.mjs";
const MOST = JSON.parse(readFileSync(new URL("../../lib/look/editorial.json", import.meta.url), "utf8")).explore.choices;
const { STARTUP_PROFILE_STORAGE_KEY: PROFILE_KEY } = appValues("lib/startup-info/match.ts", ["STARTUP_PROFILE_STORAGE_KEY"]);
const SMALL = 667; // 아이폰 SE 높이 — 우리가 받치는 가장 낮은 화면
const VIEWS = [["맡길 일", "/plan/explore", false], ["사업 구경", "/plan/explore#showcase", true], ["창업 정보", "/plan/explore#startup", true]];

const look = () => {
  const root = document.querySelector("[data-explore-screen]"), bar = document.querySelector("[data-explore-bar]");
  if (!root || !bar) return null;
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(el).visibility !== "hidden"; };
  const choices = [...root.querySelectorAll("[role=tab], [aria-pressed], [aria-haspopup], select, input, textarea")].filter((el) => seen(el) && !el.closest("li, article"));
  const box = (selector) => { const r = document.querySelector(selector)?.getBoundingClientRect(); return r ? [Math.round(r.left), Math.round(r.top), Math.round(innerWidth - r.right)] : null; };
  const barBottom = bar.getBoundingClientRect().bottom, tabTop = root.querySelector("[role=tablist]")?.getBoundingClientRect().top ?? 0;
  // 첫 내용 = 높이가 있는 줄 · 사진 · 제목. 납작한 li(60 못 되는 것)는 단추 줄일 수 있어 내용으로 치지 않는다 — 일감 줄([data-explore-task])은 한 줄짜리라도 내용이다.
  // 최근에 본 일([data-explore-recent])도 일감 하나다 — 앞에서 일감을 열어 본 계정이면 이것이 첫 내용이다
  const body = [...root.querySelectorAll("li, article, img, h2, details, [data-explore-recent], [data-open-share], [data-showcase-mine-empty]")].filter((el) => !el.matches("li, article") || el.matches("[data-explore-task]") || el.getBoundingClientRect().height >= 60).map((el) => el.getBoundingClientRect()).filter((r) => r.height > 4 && r.top >= barBottom - 1).sort((a, b) => a.top - b.top)[0]?.top ?? innerHeight;
  const above = [...root.querySelectorAll("button, a[href], select, input, textarea, [role=button], [role=tab], [tabindex='0']")].filter((el) => seen(el) && el.getBoundingClientRect().top >= tabTop - 1 && el.getBoundingClientRect().top < body);
  const first = [...root.querySelectorAll("li, article, img, h2, details, [data-open-share], [data-showcase-mine-empty]")].map((el) => el.getBoundingClientRect()).filter((r) => r.height > 4 && r.top >= barBottom - 1).sort((a, b) => a.top - b.top)[0];
  return { above: above.map((el) => (el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 14)), names: choices.map((el) => (el.getAttribute("aria-label") ?? el.textContent).trim().slice(0, 14)), part: box("[data-explore-part-open]"), tune: box("[data-startup-match-open]"), first: first ? Math.round(first.top) : null, half: innerHeight / 2, wide: document.documentElement.scrollWidth - innerWidth };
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
      if (got.above.length > MOST) bad(`${where} · 탭과 첫 내용 사이에 누를 것이 ${got.above.length}개(${MOST}까지): ${got.above.join(" / ")}`);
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
  if (!(await tune(page, "[data-showcase-filter=category]", "pet"))) bad("[필터]에 업종 고르기가 없어요");
  if (!(await said()).includes("반려동물")) bad(`고른 말이 안 보여요(지금 '${await said()}')`);
  if (!(await openTune(page))) bad("[필터]가 다시 안 열려요");
  await page.evaluate(() => { document.querySelector("[data-explore-tune-clear]")?.click(); }); await sleep(200);
  await page.evaluate(() => { document.querySelector("[data-explore-tune-done]")?.click(); }); await sleep(300);
  if ((await said()) !== before) bad(`[지우기]를 눌러도 고른 것이 남아요('${await said()}')`);

  // ⑧ 창을 닫으면 연 단추로
  for (const [open, selector] of [[openParts, "[data-explore-part-open]"], [openTune, "[data-startup-match-open]"]]) {
    await page.focus(selector); if (!(await open(page))) { bad(`${selector} 창이 안 열려요`); continue; }
    await page.keyboard.press("Escape"); await sleep(250);
    if (!(await page.evaluate((s) => document.activeElement === document.querySelector(s), selector))) bad(`창을 닫아도 초점이 연 단추로 안 돌아와요(${selector})`);
  }
  // ⑨ 작은 휴대폰
  const view = page.viewport();
  await page.setViewport({ ...view, height: SMALL }); await page.evaluate(() => document.querySelector("[data-side-screen]")?.scrollTo(0, 0)); await sleep(300);
  const note = await page.evaluate(() => { const r = document.querySelector("[data-showcase-example]")?.getBoundingClientRect(), nav = [...document.querySelectorAll("nav")].map((el) => el.getBoundingClientRect()).filter((n) => n.height > 30 && n.bottom >= innerHeight - 2).map((n) => n.top); return r ? { bottom: Math.round(r.bottom), floor: Math.round(Math.min(innerHeight, ...nav)) } : null; });
  if (!note || note.bottom > note.floor) bad(`작은 휴대폰(${SMALL})에서 '예시 · 사진은 AI' 안내가 첫 화면에 안 보여요(${JSON.stringify(note)})`);
  await page.setViewport(view);
  // ⑥ 내 조건 — 이 기기에 적힌 것을 넣고 모든 칸을 돈다. 끝나면 되돌린다(다음 규칙이 같은 계정을 쓴다)
  const kept = await page.evaluate((key) => { const old = localStorage.getItem(key); localStorage.setItem(key, JSON.stringify({ region: "서울" })); return old; }, PROFILE_KEY);
  for (const [name, path, inner] of VIEWS) {
    await page.goto("about:blank").catch(() => null); await page.goto(`${BASE}${path}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => null);
    const parts = await partNames(page); if (!parts.length) { bad(`내 조건 · ${name} · 검사 못 함`); continue; }
    for (const part of inner ? parts : parts.slice(0, 1)) {
      if (!(await pickPartNamed(page, part))) { bad(`내 조건 · ${name} › ${part} · 창에서 못 골랐어요`); continue; }
      const button = await page.evaluate(() => { const el = document.querySelector("[data-startup-match-open]"); return { text: el?.textContent.trim() ?? "", on: el?.hasAttribute("data-on") ?? false }; });
      if (!button.on || !button.text.includes("서울")) bad(`내 조건 · ${name} › ${part} · [필터]에 넣은 조건이 안 보여요('${button.text}')`);
      if (await openTune(page).catch(() => false)) { const own = await page.evaluate(() => document.querySelector("dialog[data-explore-tune] [data-explore-own] small")?.textContent ?? ""); if (!own.includes("서울")) bad(`내 조건 · ${name} › ${part} · 창의 '내 조건' 줄이 '${own}'`); }
      await page.keyboard.press("Escape"); await sleep(250);
    }
  }
  await page.evaluate((key, old) => { if (old === null) localStorage.removeItem(key); else localStorage.setItem(key, old); }, PROFILE_KEY, kept);
}
