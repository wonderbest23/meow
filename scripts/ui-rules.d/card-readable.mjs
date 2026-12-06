/*
 * 카드에서 손님이 읽어야 할 것은 온전히 보인다 — 운영 앱 실제 AI 3건 시험(2026-12-06)에서 찾은 카드 문제 셋을 계산된 화면에서 잰다(단위 규칙 scripts/talk-card-readable.test.ts).
 *   장면: /dev/talk-cards(합성 미리보기 전용 · 대화와 같은 틀 · 값은 가짜)
 *   G  결과 표(엔진이 본보기 결과 글로 만든 표 — data-table-fixture=result): 줄마다 이름 칸이 보인다(값이 이름을 0 으로 밀지 않는다 —
 *      이름이 짧으면 다 보이고, 길어도 줄 폭 × (1 − 실측 표 compare/row.valueMaxShare) − 사이 만큼은 보인다) · 값은 잘리지 않고 줄 안에 있다
 *   J  손님에게 넘기는 카드(browser-live): 카드 안 한 줄은 실측대로 한 줄 · 할 일 문장 전체가 카드 다음 말풍선에 그대로 있고 잘리지 않는다
 *   J2 넘겨받기 전체 화면(?handover=1)의 ··· 판: 위 원(← · ? · ···)과 겹치지 않고, ··· 원 아래끝에서 실측 표 틈(handover/morePanel.gapBelowButton)만큼 아래 · 화면 안
 */
import { mv } from "../../lib/measured/index.mjs";

const SHARE = mv("compare/row.valueMaxShare");
const GAP = mv("handover/morePanel.gapBelowButton");

export default async function cardReadable({ page, BASE, width, violations, sleep }) {
  if (typeof page.waitForSelector !== "function") return;
  const bad = (text) => violations.push(`${width}px · 카드 읽힘 · ${text}`);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/dev/talk-cards")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-table-fixture=result] [data-talk-compare-row]", { timeout: 20000 }).catch(() => {});
  await page.waitForSelector("[data-card-fixture=browser-live] [data-agent-browser]", { timeout: 20000 }).catch(() => {});

  // G — 결과 표 줄
  const table = await page.evaluate((share) => {
    const rows = [...document.querySelectorAll("[data-table-fixture=result] [data-talk-compare-row]")];
    return rows.map((row) => {
      const [key, value] = row.querySelectorAll("[role=cell]"), r = row.getBoundingClientRect(), k = key.getBoundingClientRect(), v = value.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
      return { key: key.textContent ?? "", value: value.textContent ?? "", keyShown: k.width, keyNeeds: Math.min(key.scrollWidth, r.width * (1 - share) - gap), valueCut: value.scrollWidth > value.clientWidth + 1 || value.scrollHeight > value.clientHeight + 1, valueInRow: v.left >= r.left - 0.5 && v.right <= r.right + 0.5 };
    });
  }, SHARE).catch(() => []);
  if (table.length < 2) bad(`검사 못 함: 결과 표 줄이 ${table.length}개`);
  for (const row of table) {
    if (!row.key.trim()) bad(`표 줄에 이름이 없어요(값 '${row.value}')`);
    if (row.keyShown + 1 < row.keyNeeds) bad(`값 '${row.value}' 이 이름 '${row.key}' 칸을 밀어내요(보이는 폭 ${Math.round(row.keyShown)} < ${Math.round(row.keyNeeds)})`);
    if (row.valueCut || !row.valueInRow) bad(`값 '${row.value}' 이 잘리거나 줄 밖으로 나가요`);
  }

  // J — 넘겨받는 카드의 할 일 문장
  const live = await page.evaluate(() => {
    const turn = document.querySelector("[data-card-fixture=browser-live]"), card = turn?.querySelector("[data-agent-browser]"), line = card?.querySelector("[data-agent-browser-line] span"), say = turn?.querySelector("[data-agent-browser-say]");
    if (!card || !line) return null;
    const lineBox = card.querySelector("[data-agent-browser-line]").getBoundingClientRect();
    return { line: line.textContent ?? "", oneLine: lineBox.height < 30, say: say?.textContent ?? null, sayCut: say ? say.scrollWidth > say.clientWidth + 1 || say.scrollHeight > say.clientHeight + 1 || getComputedStyle(say).textOverflow === "ellipsis" : false,
      after: say ? say.getBoundingClientRect().top >= card.getBoundingClientRect().bottom - 0.5 : false, inside: say ? card.contains(say) : false };
  }).catch(() => null);
  if (!live) bad("검사 못 함: 넘겨받는 카드가 없어요");
  else {
    if (!live.oneLine) bad("넘겨받는 카드 안 한 줄이 여러 줄이에요(실측: 한 줄)");
    if (live.say !== live.line) bad(`할 일 문장 전체가 카드 다음 말풍선에 없어요(말풍선 '${live.say}' · 카드 줄 '${live.line}')`);
    if (live.sayCut) bad("할 일 말풍선이 잘려요");
    if (!live.after || live.inside) bad("할 일 말풍선이 카드 다음(카드 밖 아래)이 아니에요");
  }

  // J2 — 넘겨받기 ··· 판
  await page.goto(`${BASE}/dev/talk-cards?handover=1`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-handover=menu]", { timeout: 20000 }).catch(() => {});
  await page.evaluate(() => document.querySelector("[data-handover=menu]")?.click()).catch(() => {});
  await page.waitForSelector("[role=menu]", { timeout: 5000 }).catch(() => {});
  await sleep(200);
  const menu = await page.evaluate(() => {
    const box = (el) => { const b = el?.getBoundingClientRect(); return b ? { left: b.left, right: b.right, top: b.top, bottom: b.bottom } : null; };
    return { panel: box(document.querySelector("[role=menu]")), circles: ["back", "help", "menu"].map((name) => ({ name, box: box(document.querySelector(`[data-handover=${name}]`)) })), view: innerWidth,
      rows: ["trackpad", "recenter"].map((name) => { const row = document.querySelector(`[role=menu] [data-handover=${name}]`), b = row?.getBoundingClientRect(); return { name, shown: Boolean(row && b && row.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))) }; }) };
  }).catch(() => null);
  if (!menu?.panel || menu.circles.some((circle) => !circle.box)) bad(`검사 못 함: 넘겨받기 ··· 판이 열리지 않았어요(${JSON.stringify(menu)})`);
  else {
    for (const { name, box } of menu.circles) {
      const across = menu.panel.left < box.right - 0.5 && box.left < menu.panel.right - 0.5 && menu.panel.top < box.bottom - 0.5 && box.top < menu.panel.bottom - 0.5;
      if (across) bad(`··· 판이 ${name} 원과 겹쳐요(판 위 ${Math.round(menu.panel.top)} · 원 아래 ${Math.round(box.bottom)})`);
    }
    const dots = menu.circles.find((circle) => circle.name === "menu").box;
    if (Math.abs(menu.panel.top - dots.bottom - GAP) > 0.6) bad(`··· 판 위끝 ${Math.round(menu.panel.top * 10) / 10} ≠ ··· 원 아래끝 ${Math.round(dots.bottom * 10) / 10} + 틈 ${GAP}`);
    if (menu.panel.left < -0.5 || menu.panel.right > menu.view + 0.5) bad("··· 판이 화면 밖으로 나가요");
    for (const row of menu.rows) if (!row.shown) bad(`··· 판의 ${row.name} 줄이 없거나 그 위를 다른 것이 덮어요`);
  }
}
