/*
 * 지역 고르기 카드(2026-12-22 사장님 "소호오피스를 찾을 때 지역을 고르게 해 줘야 하는 거 아니야?") — 단위 규칙 scripts/rule-region-pick.test.ts · 표 data/providers/region-tree.json.
 * 가짜 AI 미리보기에서 휴대폰 폭으로(375 · 320):
 *   ① 카드 장면(/dev/talk-cards region-pick) — 칩 = 표의 시도 전부(순서 그대로) · 한 줄 5개 · 누르는 크기(높이 · 너비 44 이상) · 칩 사이가 붙지 않는다 · 글이 잘리지 않는다 · 카드가 화면을 넘지 않는다
 *   ② 칩을 누르면 그 시도 이름이 제목인 아래 시트 — 줄 = '○○ 전체' + 그 시도의 시군구 전부(표 순서) · 맨 위 줄만 굵다 · 줄 높이 44 이상 · 좌우 넘침 없음 · 줄 말고 다른 단추(저장 등) 없음 · 마지막 줄까지 스크롤로 닿는다
 *   ③ 줄을 누르면 시트가 닫히고 그 줄에 적힌 글 그대로 손님 말 한 개(보이는 이름 = 보내는 지역)
 *   ④ 시군구가 없는 시도(세종)는 시트 없이 곧바로 · Esc 는 보내지 않고 닫는다 · 곧바로 한 번 더 눌러도 두 번 보내지 않는다
 *   ⑤ 대화 화면(새 합성 계정 · 사업 없음): 동네에서 찾는 일을 지역 없이 부탁하면 답은 묻는 한 줄(서비스 표 askRegion) + 그 말풍선 바로 아래(우리 모양 표의 말풍선 ↔ 카드 간격) 지역 카드 한 장.
 *      고르면 그 글이 손님 말풍선이 되고 카드는 걷히며, 다음 답은 다시 묻지 않는다(지역 카드 0장) · 다시 열어도(새로 고침) 걷힌 카드는 돌아오지 않는다
 *   ⑥ 혜택이 실린 카드 장면(region-pick-benefit — 사업장 주소를 고르는 일 · 2026-12-22 사장님 "사업자를 어디에 내야에 따라 … 디테일하게 우리가 알려줘야"):
 *      칩 아래 옅은 한 줄(견본의 summary 그대로 · 카드 안 · 3줄 이하 · 칩 글보다 작게) · 시트 맨 위 설명 한 줄(견본의 legend · 375 에서 두 줄까지 — 설명이 줄 목록을 밀어내지 않게 · 320 은 세 줄까지) · 줄마다 이름(왼쪽)과 꼬리표(오른쪽 · 'N%' 또는 'N~M%' · 굵지 않게)
 *      이름과 꼬리표는 한 줄에서 겹치지 않고(사이 8 이상), 꼬리표 값은 견본의 값 · 구역 표와 맞는다. 줄을 누르면 꼬리표 글 없이 그 지역 글만 보낸다. 혜택이 없는 카드에는 아무것도 붙지 않는다
 * REGION_PICK_SHOTS=폴더 를 주면 장면마다 캡처를 남긴다(사장님 보고용 — 저장소에 올리지 않는다)
 */
import { readFileSync } from "node:fs";
import { mv } from "../../lib/measured/index.mjs";
import { tl } from "../../lib/look/toss.mjs";

const TREE = JSON.parse(readFileSync(new URL("../../data/providers/region-tree.json", import.meta.url), "utf8")).tree;
const ASK_REGION = JSON.parse(readFileSync(new URL("../../data/providers/services.json", import.meta.url), "utf8")).askRegion;
const SIDOS = Object.keys(TREE);
/** 혜택이 실린 견본 카드 · 수도권 구역 표(꼬리표 값을 견줄 때) */
const BENEFIT = JSON.parse(readFileSync(new URL("../../lib/talk/card-fixture-samples.json", import.meta.url), "utf8")).kinds.find((item) => item.key === "region-pick-benefit")?.card.benefit;
const ZONES = JSON.parse(readFileSync(new URL("../../data/facts/place-zones.json", import.meta.url), "utf8"));
/** 누르는 크기 — 하위 화면 ← 단추와 같은 값(실측 표 lib/measured/registry.json) */
const TOUCH = mv("mv5/subScreen.back");
const PER_ROW = 5;
const UID = "syn-region-pick";
/** 사장님이 본 말 — 가격 페이지가 없는 종류(1인 소호 자리)라 미리보기에서 바깥 사이트를 읽지 않는다 */
const ASK = "소호 오피스 찾아 줘";

export default async function regionPick({ page, BASE, width, mobile, violations, sleep }) {
  if (!mobile || typeof page.waitForSelector !== "function") return;
  const shots = process.env.REGION_PICK_SHOTS;
  const until = async (what, probe, ms = 60000) => { const end = Date.now() + ms; for (;;) { const value = await probe().catch(() => null); if (value) return value; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(150); } };
  const said = () => page.evaluate(() => [...document.querySelectorAll("[data-region-said]")].map((el) => el.textContent));
  const sheetOpen = () => page.evaluate(() => Boolean(document.querySelector("[data-region-sheet]")));
  /** 시트가 다 올라와 멈출 때까지(올라오는 움직임 중에는 자리가 아직 화면 아래다) */
  const settled = async () => { let before = null; for (let i = 0; i < 20; i++) { await sleep(120); const now = await page.evaluate(() => { const r = document.querySelector("[data-region-sheet]")?.getBoundingClientRect(); return r ? `${Math.round(r.top)}:${Math.round(r.bottom)}` : ""; }); if (now && now === before) return; before = now; } };
  const tap = (selector) => page.evaluate((sel) => { const el = document.querySelector(sel); el?.scrollIntoView({ block: "center" }); el?.click(); return Boolean(el); }, selector);

  for (const at of [width, 320]) {
    const bad = (text) => violations.push(`${at}px · 지역 고르기 · ${text}`);
    const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}-${at}.png` }).catch(() => {}); };
    if (at !== width) await page.setViewport({ width: at, height: 812, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
    if (!(await page.waitForSelector('[data-kind-fixture="region-pick"] [data-region-card]', { timeout: 30000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards 에 지역 카드 장면(region-pick)이 없어요"); continue; }
    await sleep(300);

    // ① 칩
    const card = await page.evaluate(() => {
      const el = document.querySelector('[data-kind-fixture="region-pick"] [data-region-card]');
      el.scrollIntoView({ block: "center" });
      const box = el.getBoundingClientRect();
      const chips = [...el.querySelectorAll("[data-region-sido]")].map((button) => { const r = button.getBoundingClientRect(); return { name: button.textContent, sido: button.getAttribute("data-region-sido"), left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height, cut: button.scrollWidth > button.clientWidth + 1 || button.scrollHeight > button.clientHeight + 1 }; });
      return { left: box.left, right: box.right, view: document.documentElement.clientWidth, pageOver: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, chips, label: el.getAttribute("aria-label"), words: [...el.querySelectorAll("p, h2, h3, small")].map((node) => node.textContent).filter(Boolean) };
    });
    if (JSON.stringify(card.chips.map((chip) => chip.name)) !== JSON.stringify(SIDOS)) bad(`칩이 표의 시도와 달라요 — ${card.chips.map((chip) => chip.name).join(" ")}`);
    if (card.chips.some((chip) => chip.name !== chip.sido)) bad("칩에 보이는 이름과 보내는 시도가 달라요");
    if (!card.label) bad("카드에 이름(aria-label)이 없어요");
    if (card.words.length) bad(`카드 안에 도움 문장이 있어요(물음은 말풍선이 한다) — ${card.words.join(" / ")}`);
    if (card.left < 0 || card.right > card.view + 0.5 || card.pageOver) bad(`카드가 화면을 넘어요(${Math.round(card.left)}~${Math.round(card.right)} / ${card.view})`);
    for (const chip of card.chips) {
      if (chip.h < TOUCH - 0.5 || chip.w < TOUCH - 0.5) bad(`칩 '${chip.name}' 누르는 크기 ${Math.round(chip.w)}×${Math.round(chip.h)} < ${TOUCH}`);
      if (chip.cut) bad(`칩 '${chip.name}' 글이 잘려요`);
      if (chip.left < card.left - 0.5 || chip.right > card.right + 0.5) bad(`칩 '${chip.name}'이 카드 밖으로 나가요`);
    }
    const rows = new Map();
    for (const chip of card.chips) rows.set(Math.round(chip.top), [...(rows.get(Math.round(chip.top)) ?? []), chip]);
    const lines = [...rows.values()];
    if (lines.slice(0, -1).some((line) => line.length !== PER_ROW) || (lines.at(-1)?.length ?? 0) > PER_ROW) bad(`한 줄 ${PER_ROW}개가 아니에요 — ${lines.map((line) => line.length).join(" · ")}`);
    for (const line of lines) for (let i = 1; i < line.length; i++) if (line[i].left - line[i - 1].right < 4) bad(`칩 '${line[i - 1].name}' · '${line[i].name}' 사이 ${Math.round(line[i].left - line[i - 1].right)} < 4`);
    for (let i = 1; i < lines.length; i++) if (lines[i][0].top - lines[i - 1][0].bottom < 4) bad(`칩 줄 사이 ${Math.round(lines[i][0].top - lines[i - 1][0].bottom)} < 4`);
    if (card.chips.length !== SIDOS.length) { bad(`검사 못 함: 칩 ${card.chips.length}/${SIDOS.length}`); continue; }
    await shot("1-card");

    // ② 시트 — 시군구가 가장 많은 시도(긴 목록)와 첫 시도
    const longest = SIDOS.reduce((best, sido) => (TREE[sido].length > TREE[best].length ? sido : best), SIDOS[0]);
    for (const sido of [...new Set([SIDOS[0], longest])]) {
      await tap(`[data-region-sido="${sido}"]`);
      if (!(await page.waitForSelector("[data-region-sheet]", { timeout: 8000 }).catch(() => null))) { bad(`'${sido}'를 눌러도 시트가 열리지 않아요`); continue; }
      await settled();
      const sheet = await page.evaluate(() => {
        const el = document.querySelector("[data-region-sheet]");
        const box = el.getBoundingClientRect();
        const buttons = [...el.querySelectorAll("button")];
        const picks = buttons.filter((button) => button.hasAttribute("data-region-pick"));
        const rows = picks.map((button) => { const r = button.getBoundingClientRect(); return { text: button.textContent, said: button.getAttribute("data-region-pick"), h: r.height, left: r.left, right: r.right, weight: Number(getComputedStyle(button).fontWeight), cut: button.scrollWidth > button.clientWidth + 1 }; });
        el.scrollTop = el.scrollHeight;
        const last = picks.at(-1)?.getBoundingClientRect();
        return { title: el.querySelector("h2")?.textContent ?? "", left: box.left, right: box.right, top: box.top, bottom: box.bottom, view: document.documentElement.clientWidth, height: window.innerHeight, rows, others: buttons.length - picks.length, lastSeen: last ? last.top >= box.top - 1 && last.bottom <= Math.min(box.bottom, window.innerHeight) + 1 : false };
      });
      if (sheet.title !== sido) bad(`'${sido}' 시트 제목 '${sheet.title}'`);
      const want = [{ text: `${sido} 전체`, said: `${sido} 전체` }, ...TREE[sido].map((unit) => ({ text: unit, said: `${sido} ${unit}` }))];
      if (JSON.stringify(sheet.rows.map((row) => ({ text: row.text, said: row.said }))) !== JSON.stringify(want)) bad(`'${sido}' 시트 줄이 표와 달라요(줄 ${sheet.rows.length} / 표 ${want.length})`);
      if (sheet.rows[0] && sheet.rows[0].weight < 600) bad(`'${sido} 전체' 줄이 굵지 않아요(${sheet.rows[0].weight})`);
      if (sheet.rows.slice(1).some((row) => row.weight >= 600)) bad(`'${sido}' 시트에서 맨 위 줄 말고도 굵은 줄이 있어요`);
      for (const row of sheet.rows) {
        if (row.h < TOUCH - 0.5) bad(`'${sido}' 시트 줄 '${row.text}' 높이 ${Math.round(row.h)} < ${TOUCH}`);
        if (row.cut || row.left < sheet.left - 0.5 || row.right > sheet.right + 0.5) bad(`'${sido}' 시트 줄 '${row.text}'이 잘리거나 넘쳐요`);
      }
      if (sheet.others) bad(`'${sido}' 시트에 줄 말고 다른 단추 ${sheet.others}개(저장 단추 없음 — 누르면 곧바로)`);
      if (sheet.left < -0.5 || sheet.right > sheet.view + 0.5 || sheet.top < -0.5 || sheet.bottom > sheet.height + 1) bad(`'${sido}' 시트가 화면을 넘어요(가로 ${Math.round(sheet.left)}~${Math.round(sheet.right)} / ${sheet.view} · 세로 ${Math.round(sheet.top)}~${Math.round(sheet.bottom)} / ${sheet.height})`);
      if (!sheet.lastSeen) bad(`'${sido}' 시트의 마지막 줄까지 스크롤로 닿지 않아요`);
      if (sido === SIDOS[0]) { await page.evaluate(() => { document.querySelector("[data-region-sheet]").scrollTop = 0; }); await sleep(150); await shot("2-sheet"); }
      // ④ Esc — 보내지 않고 닫는다
      const before = (await said()).length;
      await page.keyboard.press("Escape").catch(() => {});
      await sleep(300);
      if (await sheetOpen()) { bad(`'${sido}' 시트가 Esc 로 닫히지 않아요`); await page.evaluate(() => document.querySelector("[data-region-scrim]")?.click()); await sleep(300); }
      if ((await said()).length !== before) bad(`'${sido}' 시트를 닫기만 했는데 말이 보내졌어요`);
    }

    // ③ 줄을 누르면 그 글 그대로 한 개
    const sido = SIDOS[0], unit = TREE[sido][Math.floor(TREE[sido].length / 2)];
    for (const want of [`${sido} ${unit}`, `${longest} 전체`]) {
      const before = await said();
      await tap(`[data-region-sido="${want.split(" ")[0]}"]`);
      await page.waitForSelector("[data-region-sheet]", { timeout: 8000 }).catch(() => null);
      await settled();
      if (!(await tap(`[data-region-pick="${want}"]`))) { bad(`시트에 '${want}' 줄이 없어요`); continue; }
      await sleep(400);
      const after = await said();
      if (await sheetOpen()) bad(`'${want}'을 눌렀는데 시트가 닫히지 않아요`);
      if (after.length !== before.length + 1 || after.at(-1) !== want) bad(`'${want}'을 눌렀는데 보낸 말이 '${after.slice(before.length).join(" / ")}'`);
      await sleep(1600);
    }
    // ④ 시군구가 없는 시도 — 곧바로 · 두 번 눌러도 한 번
    const bare = SIDOS.find((name) => !TREE[name].length);
    if (bare) {
      const before = await said();
      await tap(`[data-region-sido="${bare}"]`); await tap(`[data-region-sido="${bare}"]`);
      await sleep(400);
      const after = await said();
      if (await sheetOpen()) bad(`'${bare}'(시군구 없음)인데 시트가 열려요`);
      if (after.length !== before.length + 1 || after.at(-1) !== bare) bad(`'${bare}'을 두 번 눌렀는데 보낸 말이 '${after.slice(before.length).join(" / ")}'`);
    } else bad("검사 못 함: 시군구가 없는 시도가 표에 없어요(세종)");

    // ⑥ 혜택이 실린 카드 — 한 줄 · 시트 설명 · 줄 꼬리표
    if (!BENEFIT) { bad("검사 못 함: 견본에 혜택이 실린 지역 카드(region-pick-benefit)가 없어요"); continue; }
    await sleep(1600);
    const rich = await page.evaluate(() => {
      const plain = document.querySelector('[data-kind-fixture="region-pick"] [data-region-card]');
      const el = document.querySelector('[data-kind-fixture="region-pick-benefit"] [data-region-card]');
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const box = el.getBoundingClientRect(), note = el.querySelector("[data-region-benefit]"), chips = [...el.querySelectorAll("[data-region-sido]")];
      const r = note?.getBoundingClientRect(), style = note ? getComputedStyle(note) : null;
      return { plainNote: Boolean(plain?.querySelector("[data-region-benefit],[data-region-tag],[data-region-legend]")), text: note?.textContent ?? "", left: r?.left ?? 0, right: r?.right ?? 0, cardLeft: box.left, cardRight: box.right, lines: r && style ? Math.round(r.height / parseFloat(style.lineHeight)) : 0, size: style ? parseFloat(style.fontSize) : 0, chipSize: chips[0] ? parseFloat(getComputedStyle(chips[0]).fontSize) : 0, cut: note ? note.scrollWidth > note.clientWidth + 1 : false, below: Boolean(r && chips.length && r.top >= chips.at(-1).getBoundingClientRect().bottom - 0.5), chips: chips.length, pageOver: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 };
    });
    if (!rich) { bad("검사 못 함: /dev/talk-cards 에 혜택이 실린 지역 카드 장면(region-pick-benefit)이 없어요"); continue; }
    if (rich.plainNote) bad("혜택이 없는 카드에 혜택 글이 붙어 있어요");
    if (rich.chips !== SIDOS.length) bad(`혜택 카드의 칩 ${rich.chips}/${SIDOS.length}`);
    if (rich.text !== BENEFIT.summary) bad(`카드의 혜택 한 줄이 견본과 달라요 — '${rich.text}'`);
    if (rich.left < rich.cardLeft - 0.5 || rich.right > rich.cardRight + 0.5 || rich.cut || rich.pageOver) bad("혜택 한 줄이 카드 밖으로 나가거나 잘려요");
    if (rich.lines < 1 || rich.lines > 3) bad(`혜택 한 줄이 ${rich.lines}줄이에요(3줄 이하)`);
    if (!(rich.size >= 12 && rich.size < rich.chipSize)) bad(`혜택 한 줄 글 크기 ${rich.size}(12 이상 · 칩 글 ${rich.chipSize}보다 작게)`);
    if (!rich.below) bad("혜택 한 줄이 칩 아래에 있지 않아요");
    await shot("6-benefit-card");
    const tagOf = (rates) => (rates.length > 1 ? `${Math.min(...rates)}~${Math.max(...rates)}%` : `${rates[0]}%`);
    for (const sido of [...new Set([SIDOS[0], longest])]) {
      await tap(`[data-kind-fixture="region-pick-benefit"] [data-region-sido="${sido}"]`);
      if (!(await page.waitForSelector("[data-region-sheet]", { timeout: 8000 }).catch(() => null))) { bad(`혜택 카드에서 '${sido}'를 눌러도 시트가 열리지 않아요`); continue; }
      await settled();
      const sheet = await page.evaluate(() => {
        const el = document.querySelector("[data-region-sheet]"), legend = el.querySelector("[data-region-legend]");
        const box = el.getBoundingClientRect(), lr = legend?.getBoundingClientRect();
        const picks = [...el.querySelectorAll("[data-region-pick]")];
        const first = picks[0]?.getBoundingClientRect();
        const rows = picks.map((button) => {
          const name = button.querySelector("[data-region-name]"), tag = button.querySelector("[data-region-tag]");
          const b = button.getBoundingClientRect(), n = name?.getBoundingClientRect(), t = tag?.getBoundingClientRect();
          return { said: button.getAttribute("data-region-pick"), name: name?.textContent ?? "", tag: tag?.textContent ?? "", h: b.height, gap: n && t ? t.left - n.right : -1, inside: Boolean(n && t && n.left >= b.left - 0.5 && t.right <= b.right + 0.5), level: Boolean(n && t && Math.abs((n.top + n.bottom) / 2 - (t.top + t.bottom) / 2) <= 2 && n.height < 30 && t.height < 30), tagWeight: tag ? Number(getComputedStyle(tag).fontWeight) : 0, tagSize: tag ? parseFloat(getComputedStyle(tag).fontSize) : 0, nameSize: name ? parseFloat(getComputedStyle(name).fontSize) : 0 };
        });
        return { legend: legend?.textContent ?? "", legendIn: Boolean(lr && lr.left >= box.left - 0.5 && lr.right <= box.right + 0.5), legendAbove: Boolean(lr && first && lr.bottom <= first.top + 0.5), legendSize: legend ? parseFloat(getComputedStyle(legend).fontSize) : 0, legendLines: legend && lr ? Math.round(lr.height / parseFloat(getComputedStyle(legend).lineHeight)) : 0, rows, others: el.querySelectorAll("button").length - picks.length, right: box.right, view: document.documentElement.clientWidth };
      });
      if (sheet.legend !== BENEFIT.legend) bad(`'${sido}' 시트의 설명 한 줄이 견본과 달라요 — '${sheet.legend}'`);
      if (!sheet.legendIn || !sheet.legendAbove) bad(`'${sido}' 시트의 설명 한 줄이 줄 위에 있지 않거나 넘쳐요`);
      if (sheet.legendSize < 12) bad(`'${sido}' 시트의 설명 글 크기 ${sheet.legendSize} < 12`);
      // 설명이 줄 목록을 밀어내지 않게 — 재는 폭(375)에서 두 줄까지, 320 은 글 줄이 늘어 세 줄까지
      const legendMax = at === width ? 2 : 3;
      if (sheet.legendLines < 1 || sheet.legendLines > legendMax) bad(`'${sido}' 시트의 설명이 ${sheet.legendLines}줄이에요(${legendMax}줄까지)`);
      const want = [{ name: `${sido} 전체`, said: `${sido} 전체` }, ...TREE[sido].map((unit) => ({ name: unit, said: `${sido} ${unit}` }))];
      if (JSON.stringify(sheet.rows.map((row) => ({ name: row.name, said: row.said }))) !== JSON.stringify(want)) bad(`'${sido}' 시트(혜택)의 줄 이름 · 보내는 글이 표와 달라요(줄 ${sheet.rows.length} / 표 ${want.length})`);
      for (const row of sheet.rows) {
        if (!/^\d{1,3}(~\d{1,3})?%$/.test(row.tag)) bad(`'${row.said}' 꼬리표 꼴 '${row.tag}'`);
        if (row.h < TOUCH - 0.5) bad(`'${row.said}' 줄 높이 ${Math.round(row.h)} < ${TOUCH}`);
        if (row.gap < 8) bad(`'${row.said}' 이름과 꼬리표 사이 ${Math.round(row.gap)} < 8`);
        if (!row.inside || !row.level) bad(`'${row.said}' 이름 · 꼬리표가 줄 밖으로 나가거나 한 줄에 나란하지 않아요`);
        if (row.tagWeight >= 600 || row.tagSize > row.nameSize) bad(`'${row.said}' 꼬리표가 이름보다 굵거나 커요(이름이 먼저 읽혀야 한다)`);
      }
      // 값 — 구역 표만으로 알 수 있는 시도: 수도권 밖이면 모든 줄이 '밖' 값, 시도 전체가 과밀억제권역이면 모든 줄이 그 값. 구역이 갈리는 시도는 꼬리표가 여럿이고 '전체' 줄은 범위
      const flat = !ZONES.metro.includes(sido) ? BENEFIT.main.outside : ZONES.crowded[sido] === "*" ? BENEFIT.main.crowded : null;
      const tags = [...new Set(sheet.rows.map((row) => row.tag))];
      if (flat) { if (tags.length !== 1 || tags[0] !== tagOf(flat)) bad(`'${sido}' 시트 꼬리표가 견본 값(${tagOf(flat)})과 달라요 — ${tags.join(" ")}`); }
      else {
        if (tags.length < 2) bad(`'${sido}'(구역이 갈리는 시도)인데 꼬리표가 모두 같아요`);
        for (const unit of ZONES.crowded[sido] === "*" ? [] : ZONES.crowded[sido] ?? []) if (sheet.rows.find((row) => row.name === unit)?.tag !== tagOf(BENEFIT.main.crowded)) bad(`'${sido} ${unit}'(과밀억제권역) 꼬리표가 ${tagOf(BENEFIT.main.crowded)}가 아니에요`);
        for (const unit of ZONES.decline[sido] ?? []) if (sheet.rows.find((row) => row.name === unit)?.tag !== tagOf(BENEFIT.main.decline)) bad(`'${sido} ${unit}'(인구감소지역) 꼬리표가 ${tagOf(BENEFIT.main.decline)}가 아니에요`);
        if (!sheet.rows[0]?.tag.includes("~")) bad(`'${sido} 전체' 꼬리표가 범위가 아니에요 — ${sheet.rows[0]?.tag}`);
      }
      if (sheet.others) bad(`'${sido}' 시트(혜택)에 줄 말고 다른 단추 ${sheet.others}개`);
      if (sheet.right > sheet.view + 0.5) bad(`'${sido}' 시트(혜택)가 화면을 넘어요`);
      if (sido === longest) await shot("7-benefit-sheet");
      // 줄을 누르면 꼬리표 글 없이 그 지역 글만 한 개
      const pick = TREE[sido].length ? `${sido} ${TREE[sido][0]}` : `${sido} 전체`;
      const before = await said();
      await tap(`[data-region-sheet] [data-region-pick="${pick}"]`);
      await sleep(400);
      const after = await said();
      if (await sheetOpen()) { bad(`혜택 카드에서 '${pick}'을 눌렀는데 시트가 닫히지 않아요`); await page.keyboard.press("Escape").catch(() => {}); await sleep(300); }
      if (after.length !== before.length + 1 || after.at(-1) !== pick) bad(`혜택 카드에서 '${pick}'을 눌렀는데 보낸 말이 '${after.slice(before.length).join(" / ")}'`);
      await sleep(1600);
    }
  }
  await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }).catch(() => {});

  // ⑤ 대화 화면 — 물음 + 카드 → 고름 → 카드 걷힘 · 다시 묻지 않음
  const fail = (text) => violations.push(`${width}px · 지역 고르기 · 대화 · ${text}`);
  const shot = async (name) => { if (shots) await page.screenshot({ path: `${shots}/${name}-${width}.png` }).catch(() => {}); };
  const answers = () => page.evaluate(() => document.querySelectorAll("[data-talk-message=assistant]").length);
  const typed = () => page.evaluate(() => document.querySelector("[data-talk-composer] textarea")?.value ?? "");
  /** 친 글이 입력칸에 그대로 있는지 보고 보낸다 — 새 대화 준비가 끝나기 전에 치면 앞 글자가 지워져 다른 말이 간다(그러면 지우고 다시 친다) */
  const say = async (text) => {
    for (let tries = 0; tries < 4; tries++) {
      const box = await until("입력칸", () => page.$("[data-talk-composer] textarea"));
      await box.click(); await box.type(text, { delay: 1 });
      await sleep(150);
      if ((await typed()) === text) break;
      await box.click({ clickCount: 3 }).catch(() => {}); await page.keyboard.press("Backspace").catch(() => {});
      await sleep(400);
    }
    if ((await typed()) !== text) throw new Error(`입력칸에 '${text}'를 치지 못했어요('${await typed()}')`);
    await page.evaluate(() => document.querySelector("[data-talk-composer] button[type=submit]")?.click());
  };
  /** 새 답이 하나 늘고 차례가 끝날 때까지 */
  const quiet = async (before) => { await until("답이 온다", async () => (await answers()) > before && !(await page.$("[data-talk-thinking][data-state=live]")) && !(await page.$("[data-talk-receipt]"))); await sleep(600); };
  // 말풍선 ↔ 카드 사이 — 우리 모양 표(lib/look/ours.json toss · 2026-12-12 사장님 승인: 흰 말풍선과 흰 카드가 붙어 보이지 않게)
  const GAP = parseFloat(tl("--tl-bubble-card-gap"));
  const thread = () => page.evaluate(() => {
    const clean = (text) => (text ?? "").replace(/⁠/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
    const turns = [...document.querySelectorAll("[data-talk-message=assistant]")];
    const last = turns.at(-1);
    const bubbles = last ? [...last.querySelectorAll("[data-talk-bubble]")] : [];
    const card = last?.querySelector('[data-talk-card="region"]');
    const bubble = bubbles.at(-1);
    return {
      users: [...document.querySelectorAll("[data-talk-message=user]")].map((el) => clean(el.textContent)),
      lastText: bubbles.map((el) => clean(el.textContent)),
      regionCards: document.querySelectorAll("[data-region-card]").length,
      inLast: Boolean(card),
      after: Boolean(card && bubble && (bubble.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING)),
      gap: card && bubble ? card.getBoundingClientRect().top - bubble.getBoundingClientRect().bottom : null,
      leftSame: card && bubble ? Math.abs(card.getBoundingClientRect().left - bubble.getBoundingClientRect().left) : null,
    };
  });
  // 이 규칙만 쓰는 새 합성 계정(사업 없음 · 저장된 지역 없음)으로 — 손님이 계정을 바꾸는 길처럼 앱이 돌지 않는 주소에서 기기 저장본을 비우고 들어간다
  // (안 비우면 제품이 앞 계정의 저장본을 비우며 화면을 한 번 새로 불러와 재는 한가운데 끊긴다 — scripts/ui-rules-account.mjs)
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=${UID}&next=${encodeURIComponent("/data/kind-rules.json")}`, { waitUntil: "load", timeout: 120000 });
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  const agree = () => page.evaluate(`fetch("/api/consent/ai").then(r => r.json()).then(s => s.agreed ? 200 : fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: s.version }) }).then(r => r.status))`).catch(() => 0);
  const agreed = (await agree()) || (await sleep(1000), await agree());
  if (!(Number(agreed) >= 200 && Number(agreed) < 300)) { fail(`검사 못 함: AI 동의 기록이 안 됐어요(${agreed})`); return; }
  await page.goto(`${BASE}/plan/talk?new=1`, { waitUntil: "domcontentloaded", timeout: 120000 });
  await until("입력칸", () => page.$("[data-talk-composer] textarea"));
  await sleep(600);
  let seen = await answers();
  await say(ASK); await quiet(seen);
  const asked = await thread();
  if (asked.lastText.join(" ") !== ASK_REGION) fail(`'${ASK}'의 답이 묻는 한 줄이 아니에요 — ${asked.lastText.join(" / ")}`);
  if (asked.regionCards !== 1 || !asked.inLast) { fail(`묻는 답에 지역 카드 ${asked.regionCards}장(1장이어야 해요)`); return; }
  if (!asked.after) fail("지역 카드가 묻는 말풍선 아래가 아니에요");
  if (asked.gap === null || Math.abs(asked.gap - GAP) > 1) fail(`묻는 말풍선과 지역 카드 사이 ${asked.gap === null ? "?" : Math.round(asked.gap)} ≠ ${GAP}`);
  if (asked.leftSame === null || asked.leftSame > 1) fail(`지역 카드의 왼쪽이 묻는 말풍선과 ${asked.leftSame === null ? "?" : Math.round(asked.leftSame)} 어긋나요`);
  await page.evaluate(() => document.querySelector("[data-region-card]")?.scrollIntoView({ block: "center" }));
  await sleep(200); await shot("3-asked");
  // 고른다 — 시도 → 시군구
  const sido = SIDOS[0], unit = TREE[sido][Math.floor(TREE[sido].length / 2)], want = `${sido} ${unit}`;
  await tap(`[data-region-sido="${sido}"]`);
  if (!(await page.waitForSelector("[data-region-sheet]", { timeout: 8000 }).catch(() => null))) { fail("대화 화면에서 칩을 눌러도 시트가 열리지 않아요"); return; }
  await settled(); await shot("4-sheet");
  seen = await answers();
  await tap(`[data-region-pick="${want}"]`);
  await quiet(seen);
  const picked = await thread();
  // 손님 말은 부탁과 고른 지역, 그 둘뿐 — 한 번 누르면 한 번만 가고 다른 말이 끼지 않는다
  const saidAll = [ASK, want];
  if (JSON.stringify(picked.users) !== JSON.stringify(saidAll)) fail(`손님 말이 [${picked.users.join(" | ")}]예요([${saidAll.join(" | ")}]여야 해요)`);
  if (picked.regionCards) fail(`고른 뒤에도 지역 카드 ${picked.regionCards}장이 남아 있어요`);
  if (picked.lastText.join(" ").includes(ASK_REGION)) fail(`고른 뒤에 또 물었어요 — ${picked.lastText.join(" / ")}`);
  if (!picked.lastText.join(" ").includes(sido)) fail(`고른 지역이 다음 답에 없어요 — ${picked.lastText.join(" / ")}`);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await sleep(200); await shot("5-picked");
  // 다시 열어도 걷힌 카드는 돌아오지 않는다
  await page.goto(`${BASE}/plan/talk`, { waitUntil: "domcontentloaded", timeout: 120000 }).catch(() => {});
  await until("입력칸", () => page.$("[data-talk-composer] textarea"));
  await sleep(1500);
  const again = await thread();
  if (again.regionCards) fail(`다시 열었더니 걷힌 지역 카드 ${again.regionCards}장이 돌아왔어요`);
  if (again.users.at(-1) !== want) fail(`다시 열었더니 고른 말이 없어요 — '${again.users.at(-1)}'`);
}
