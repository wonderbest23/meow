/*
 * 표 카드 [모두 보기] 를 실제로 눌러 본다(2026-12-06 참고 앱 실측 — 측정 폴더 02 · 08-long, 값은 lib/measured/registry.json compare-all/* · 단위 규칙 scripts/talk-compare-all.test.ts).
 *   확인 화면 /dev/talk-cards 의 비교 카드(상품 다섯): 카드에는 상품 셋 + 맨 아래 흰 알약(높이 · 위 간격 실측, 카드 안쪽 폭 가득)
 *   → 누르면 화면 전체를 덮는 새 화면(표 줄 전부 · 상품 다섯이 두 칸 격자 · 그림 높이 · 칸 사이 실측 · 가로 넘침 없음 · 초점이 새 화면 안)
 *   → Esc 로 닫힘(뒤로 표 — 안드로이드 뒤로 단추와 같은 길) · 다시 열어 ‹ 로 닫힘 → 카드 그대로.
 * 1440 은 휴대폰 틀 안에서 잰다(새 화면이 틀 안 전체를 덮는다).
 */
import { CORNER } from "../../lib/look/editorial.mjs";
import { tlRgb } from "../../lib/look/toss.mjs";
import { mv } from "../../lib/measured/index.mjs";

export default async function compareAll({ page, BASE, width, check, violations, sleep }) {
  const bad = (text) => violations.push(`${width}px · 표 카드 모두 보기 · ${text}`);
  await page.goto(`${BASE}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  if (!(await page.waitForSelector("[data-compare-fixture] [data-talk-compare]", { timeout: 20000 }).catch(() => null))) { bad("검사 못 함: /dev/talk-cards 에 비교 카드가 없어요"); return; }
  const card = await page.evaluate(() => {
    const host = document.querySelector("[data-compare-fixture] [data-talk-compare]"), pill = host.querySelector("[data-talk-compare-all-open]");
    const items = [...host.querySelectorAll("[data-talk-compare-item]")], last = items.at(-1)?.getBoundingClientRect(), cs = getComputedStyle(host), outer = host.getBoundingClientRect(), edge = parseFloat(cs.borderLeftWidth) /* 카드 테 안쪽에서 잰다 */, c = { left: outer.left + edge, right: outer.right - edge, bottom: outer.bottom - edge };
    const p = pill?.getBoundingClientRect(), ps = pill ? getComputedStyle(pill) : null;
    return { items: items.length, rows: host.querySelectorAll("[data-talk-compare-row]").length, total: Number(host.getAttribute("data-talk-compare-total") ?? 0), pill: p ? { h: p.height, gap: p.top - last.bottom, left: p.left - (c.left + parseFloat(cs.paddingLeft)), right: c.right - parseFloat(cs.paddingRight) - p.right, bottom: c.bottom - parseFloat(cs.paddingBottom) - p.bottom, bg: ps.backgroundColor, color: ps.color, radius: ps.borderTopLeftRadius, text: pill.textContent.trim() } : null };
  });
  if (card.items !== Math.min(card.total, mv("compare-all/card.items")) || card.total <= card.items) bad(`카드 상품 줄 ${card.items} ≠ ${mv("compare-all/card.items")}(실측 — 자료는 ${card.total}, 확인 화면은 카드보다 많아야 해요)`);
  const p = card.pill;
  if (!p) { bad("카드 맨 아래 [모두 보기]가 없어요"); return; }
  if (Math.abs(p.h - mv("compare-all/pill.height")) > 0.5 || Math.abs(p.gap - mv("compare-all/pill.gap")) > 0.5) bad(`알약 높이 ${p.h} · 위 간격 ${p.gap} ≠ ${mv("compare-all/pill.height")} · ${mv("compare-all/pill.gap")}`);
  if (Math.abs(p.left) > 0.5 || Math.abs(p.right) > 0.5 || Math.abs(p.bottom) > 0.5) bad(`알약이 카드 안쪽 폭 가득 · 맨 아래가 아니에요(왼 ${p.left} · 오른 ${p.right} · 아래 ${p.bottom})`);
  // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게: 흰 카드 위 옅은 회색 알약(lib/look/ours.json toss --tl-inset · 실측 흰 바탕은 registry 에 그대로)
  if (p.bg !== tlRgb("--tl-inset") || p.color !== "rgb(0, 0, 0)" || p.radius !== CORNER || p.text !== "모두 보기") bad(`알약 ${JSON.stringify(p)} ≠ 토스식 --tl-inset 바탕 · 검은 글 · 둥근 끝 · '모두 보기'`);

  const open = async () => {
    await page.evaluate(() => document.querySelector("[data-compare-fixture] [data-talk-compare-all-open]")?.click());
    const shown = await page.waitForSelector("[data-talk-compare-all]", { timeout: 8000 }).catch(() => null);
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))).catch(() => {});
    await sleep(200);
    return shown;
  };
  if (!(await open())) { bad("[모두 보기]를 눌러도 새 화면이 열리지 않아요"); return; }
  const all = await page.evaluate(() => {
    const root = document.querySelector("[data-talk-compare-all]"), r = root.getBoundingClientRect();
    const grid = root.querySelector("[data-talk-compare-all-grid]"), items = [...root.querySelectorAll("[data-talk-compare-all-item]")];
    const boxes = items.map((item) => { const b = item.getBoundingClientRect(), photo = item.querySelector("[class*=photo]")?.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, photo: photo?.height ?? 0 }; });
    const back = root.querySelector("[data-talk-compare-all-back]")?.getBoundingClientRect(), table = root.querySelector("[data-talk-compare-all-table]")?.getBoundingClientRect();
    const hit = back ? document.elementFromPoint(back.left + back.width / 2, back.top + back.height / 2) : null;
    return {
      cover: { left: r.left, top: r.top, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight },
      rows: root.querySelectorAll("[data-talk-compare-all-row]").length, items: boxes, grid: grid ? getComputedStyle(grid).gridTemplateColumns.split(" ").length : 0,
      side: table ? table.left - r.left : -1, sideRight: table ? r.right - table.right - (root.scrollHeight > root.clientHeight ? root.offsetWidth - root.clientWidth : 0) : -1,
      backHit: !!hit && !!hit.closest("[data-talk-compare-all-back]"), focusIn: root.contains(document.activeElement),
      title: root.querySelector("[data-talk-compare-all-title]")?.textContent ?? "", count: [...root.querySelectorAll("header p, header h2")].filter((el) => /개 항목/.test(el.textContent ?? "")).length,
      overflow: root.scrollWidth - root.clientWidth, docOverflow: document.scrollingElement.scrollWidth - innerWidth,
    };
  });
  const c = all.cover;
  if (Math.abs(c.left) > 0.5 || Math.abs(c.top) > 0.5 || Math.abs(c.w - c.vw) > 0.5 || Math.abs(c.h - c.vh) > 0.5) bad(`새 화면이 화면 전체를 덮지 않아요(${JSON.stringify(c)})`);
  if (all.rows !== card.rows || all.items.length !== card.total) bad(`새 화면 표 줄 ${all.rows} · 상품 ${all.items.length} ≠ ${card.rows} · ${card.total}(자료 전부)`);
  if (all.grid !== mv("compare-all/grid.columns")) bad(`상품 격자 ${all.grid}칸 ≠ ${mv("compare-all/grid.columns")}칸`);
  const [a, b, d] = all.items;
  if (a && b && Math.abs(b.left - a.right - mv("compare-all/grid.columnGap")) > 0.5) bad(`격자 칸 사이 ${b.left - a.right} ≠ ${mv("compare-all/grid.columnGap")}`);
  if (a && d && Math.abs(d.top - Math.max(a.bottom, b.bottom) - mv("compare-all/grid.rowGap")) > 0.5) bad(`격자 줄 사이 ${d.top - Math.max(a.bottom, b.bottom)} ≠ ${mv("compare-all/grid.rowGap")}`);
  if (!all.items.every((item) => Math.abs(item.photo - mv("compare-all/grid.image")) <= 0.5)) bad(`상품 그림 높이 ${all.items.map((item) => item.photo).join(",")} ≠ ${mv("compare-all/grid.image")}(그림 없는 상품도 같은 자리)`);
  if (Math.abs(all.side - mv("compare-all/page.side")) > 0.5 || Math.abs(all.sideRight - mv("compare-all/page.side")) > 0.5) bad(`좌우 ${all.side} · ${all.sideRight} ≠ ${mv("compare-all/page.side")}`);
  if (!all.backHit) bad("‹ 단추가 가려져 있어요");
  if (!all.focusIn) bad("새 화면이 열렸는데 초점이 새 화면 밖이에요");
  // 머리는 제목 하나 — 'n개 항목' 줄은 없다(2026-12-11 사장님 '쓸데없는 문구는 없어졌으면' · data/talk/card-text.json)
  if (!/생수/.test(all.title) || all.count !== 0) bad(`머리 '${all.title}' · 'n개 항목' 줄 ${all.count} ≠ 제목 하나`);
  if (all.overflow > 0 || all.docOverflow > 0) bad(`가로 넘침(${all.overflow} · ${all.docOverflow})`);
  await check(page, "표 카드 모두 보기", width);

  // Esc(뒤로 표 — 안드로이드 뒤로 단추와 같은 길) → 닫힘 · ‹ → 닫힘
  await page.keyboard.press("Escape");
  if (!(await page.waitForFunction(() => !document.querySelector("[data-talk-compare-all]"), { timeout: 5000 }).then(() => true).catch(() => false))) bad("Esc(뒤로)로 새 화면이 닫히지 않아요");
  if (!(await open())) { bad("다시 눌러도 새 화면이 열리지 않아요"); return; }
  await page.evaluate(() => document.querySelector("[data-talk-compare-all-back]")?.click());
  if (!(await page.waitForFunction(() => !document.querySelector("[data-talk-compare-all]"), { timeout: 5000 }).then(() => true).catch(() => false))) bad("‹ 로 새 화면이 닫히지 않아요");
  const after = await page.evaluate(() => !!document.querySelector("[data-compare-fixture] [data-talk-compare-all-open]"));
  if (!after) bad("닫은 뒤 카드의 [모두 보기]가 사라졌어요");
}
