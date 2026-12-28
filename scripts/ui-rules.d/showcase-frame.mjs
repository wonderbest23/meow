/*
 * 사업 구경(목록 · 상세) — 틀 안 화면은 틀 부품만: 화면에 실제로 그려진 값을 실측 표(lib/measured/registry.json)와 견준다. 소스 쪽은 scripts/frame-vocabulary.test.ts.
 * 까닭(2026-12-06): 이 화면이 예전 사이트 부품으로 그려져 참고 앱 규칙과 달랐는데, 그때 화면 규칙은 칩 · 알약 · 막대 몇 개만 쟀다. 이제 화면 전체를 본다.
 *   층      상자가 아니라 가는 줄 하나로 나눈다(2026-12-25 새 모양 — lib/look/editorial.json row): 모서리 0 · 바탕 없음 · 좌우 16 · 아래 가는 줄 · 층 사이 틈 없음
 *           순서: 맨 위 → 시작 노트 → 어떤 사업 → 하는 사람 → 숫자 → 보상 → 수수료 → 위험 → 소식 → 더 하기(참여한 수는 숫자 칸에 한 번 — 2026-12-29)
 *   글자    화면 안 모든 글자가 잰 크기이거나 새 모양의 큰 글자 넷(22 · 26 · 32 · 44) · 옆 테두리는 누르는 단추에만
 *   사진    맨 위 큰 사진 한 장(4:3)뿐 — AI 로 그렸다고 화면에 적고, 하는 사람 · 참여한 사람에게는 사진을 붙이지 않는다(지어낸 사람)
 *   아래    검정 네모 단추 48 하나([이 사업처럼 시작하기])가 처음부터 끝까지 화면 아래에 보인다 · 금액은 없다(지어낸 모집) · 하는 사람을 누르면 프로필 시트
 *   보상    보상형 하나(2026-12-09 — 투자형 포기): 보상 목록 · '예시 모집이에요 · 실제 결제는 되지 않아요' · '목표(100%)에 못 미치면 모두 취소돼요' ·
 *           고른 보상 금액이 확인 시트에 그대로 온다 · 투자 · 수익 · 원금 같은 말이 보이지 않는다(옛 수익배분형 alley-lunchbox · 옛 보상형 tangerine-letter 두 곳)
 * 휴대폰 폭(375)에서만 — 1440 은 같은 화면을 휴대폰 틀 안에 그린다.
 */
import { pickPart } from "../explore-pick.mjs";
import { mv } from "../../lib/measured/index.mjs";
import { CORNER_PX, EDITORIAL, SHEET_CORNER_PX, editorialRgb } from "../../lib/look/editorial.mjs";

const FONT = [mv("doc10/2-8/shareCircleLabel.fontSize"), mv("mv5/row.faint"), mv("mv5/chip.text"), mv("mv5/primary.text"), mv("mv2/switchRow.title"), mv("mv5/row.title"), mv("mv1/sheet.title"), mv("doc10/12-4/name.fontSize"), mv("doc10/2-4/row.emojiSize"), ...["lead", "name", "money", "number"].map((key) => parseFloat(EDITORIAL.head[key]))].map(Number);
// 시작 노트(note)는 맨 위 바로 아래(2026-12-25 — 이 화면에 온 까닭이 '나도 하면 얼마 들고 얼마 남나'라서 먼저 보인다)
const ORDER = ["hero", "note", "about", "owner", "numbers", "rewards", "fee", "risks", "news", "more"];
const near = (a, b, d = 0.6) => typeof a === "number" && Math.abs(a - b) <= d;
const won = (text) => Number((text.match(/([\d,]+)원/)?.[1] ?? "").replace(/,/g, ""));

/** 보상을 고르고 [예시로 참여하기] → 확인 시트의 금액 → [취소](넣지 않는다) */
async function pickedAmount(page, sleep, amount) {
  const click = (selector) => page.evaluate((s) => document.querySelector(s)?.click(), selector);
  await click(`[data-showcase-amount='${amount}']`); await sleep(250); await click("[data-showcase-action=pledge]"); await sleep(400);
  const seen = await page.evaluate(() => document.querySelector("dialog[data-showcase-confirm-sheet=ask][open] [data-showcase-confirm-amount]")?.innerText ?? "");
  await click("[data-showcase-confirm=cancel]"); await sleep(300);
  return won(seen);
}

export default async function showcaseFrame({ page, BASE, width, mobile, check, violations, sleep }) {
  if (!mobile) return;
  const where = `${width}px · 사업 구경 틀`;
  const bad = (line) => violations.push(`${where} · ${line}`);
  const click = (selector) => page.evaluate((s) => document.querySelector(s)?.click(), selector);
  await page.goto(`${BASE}/api/dev/synthetic-login?uid=syn-1&next=${encodeURIComponent("/plan/explore/showcase/alley-lunchbox")}`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  if (!(await page.waitForSelector("[data-showcase-layer=rewards]", { timeout: 30000 }).then(() => true).catch(() => false))) { bad("검사 못 함: 상세가 뜨지 않았어요"); return; }
  if (await page.$("[data-showcase-action=pledge-cancel]")) { await click("[data-showcase-action=pledge-cancel]"); await sleep(300); }

  const got = await page.evaluate((FONT) => {
    const root = document.querySelector("[data-showcase-screen]");
    const probe = (token) => { const el = document.createElement("i"); el.style.background = `var(${token})`; root.append(el); const value = getComputedStyle(el).backgroundColor; el.remove(); return value; };
    const layers = [...root.querySelectorAll("[data-showcase-layer]")].map((el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return { id: el.dataset.showcaseLayer, left: r.left, right: innerWidth - r.right, top: r.top, bottom: r.bottom, radius: parseFloat(cs.borderTopLeftRadius), border: cs.borderTopWidth, line: cs.borderBottomWidth, lineColor: cs.borderBottomColor, bg: cs.backgroundColor, pad: parseFloat(cs.paddingLeft) }; });
    const fonts = new Set(), boxed = [];
    for (const el of root.querySelectorAll("*")) {
      const cs = getComputedStyle(el);
      if ((parseFloat(cs.borderLeftWidth) > 0 || parseFloat(cs.borderRightWidth) > 0) && !el.matches("button, a[href], input, select, textarea")) boxed.push(el.className || el.tagName);
      if ([...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim())) { const size = parseFloat(cs.fontSize); if (!FONT.some((f) => Math.abs(f - size) < 0.05)) fonts.add(`${size}px(${(el.textContent || "").trim().slice(0, 10)})`); }
    }
    const dock = [...root.querySelectorAll("[data-showcase-dock] a, [data-showcase-dock] button")].map((el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return { h: r.height, bottom: r.bottom, bg: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius), text: el.innerText }; });
    const name = root.querySelector("[data-showcase-detail] h2");
    return {
      layers, fonts: [...fonts], boxed, dock, vh: innerHeight, card: probe("--ui-card"), page: probe("--ui-page"), ink: probe("--ui-ink"),
      screenBg: getComputedStyle(document.querySelector("[data-my-sub]")).backgroundColor,
      name: name ? { size: parseFloat(getComputedStyle(name).fontSize), weight: getComputedStyle(name).fontWeight } : null,
      people: root.querySelector("[data-showcase-layer=numbers]")?.innerText ?? "", owner: root.querySelector("[data-showcase-layer=owner]")?.innerText ?? "", imgs: [...root.querySelectorAll("img")].map((img) => ({ art: img.hasAttribute("data-showcase-art"), ratio: img.getBoundingClientRect().width / img.getBoundingClientRect().height, src: img.getAttribute("src") })),
      text: root.innerText, scroll: document.documentElement.scrollWidth,
    };
  }, FONT);

  const side = mv("doc10/2-7/card.side"), pill = mv("mv5/primary.height"), clear = "rgba(0, 0, 0, 0)", hair = editorialRgb("--ui-hair");
  if (got.screenBg !== got.card) bad(`바탕 ${got.screenBg} ≠ 흰 종이(${got.card})`);
  if (got.layers.map((l) => l.id).join(" ") !== ORDER.join(" ")) bad(`층 순서 '${got.layers.map((l) => l.id).join(" ")}' ≠ '${ORDER.join(" ")}'`);
  got.layers.forEach((layer, index) => {
    if (layer.radius !== 0 || layer.border !== "0px" || layer.bg !== clear) bad(`층 '${layer.id}' ${JSON.stringify({ radius: layer.radius, border: layer.border, bg: layer.bg })} ≠ 상자 없음(모서리 0 · 윗선 없음 · 바탕 없음)`);
    if (index < got.layers.length - 1 && (layer.line !== "1px" || layer.lineColor !== hair)) bad(`층 '${layer.id}' 아래 줄 ${layer.line} ${layer.lineColor} ≠ 가는 줄 1px ${hair}`);
    if (!near(layer.left, side) || !near(layer.right, side) || layer.pad !== 0) bad(`층 '${layer.id}' 좌우 ${layer.left} / ${layer.right} · 안쪽 ${layer.pad} ≠ ${side} · 0`);
    if (index && !near(layer.top - got.layers[index - 1].bottom, 0)) bad(`층 '${got.layers[index - 1].id}' → '${layer.id}' 사이 ${layer.top - got.layers[index - 1].bottom} ≠ 0(가는 줄 하나)`);
  });
  if (got.fonts.length) bad(`잰 크기가 아닌 글자: ${got.fonts.slice(0, 6).join(" · ")}`);
  if (got.boxed.length) bad(`테두리 판이 있어요: ${got.boxed.slice(0, 4).join(" · ")}`);
  if (got.dock.filter((item) => item.bg !== clear).length !== 1 || !near(got.dock[0]?.h, pill) || got.dock[0].bg !== editorialRgb("--ui-fill") || !near(got.dock[0].radius, CORNER_PX)) bad(`아래 고정 단추 ${JSON.stringify(got.dock)} ≠ 검정 네모 ${pill} 하나`);
  else if (got.dock[0].bottom > got.vh + 0.5) bad(`아래 고정 단추가 처음 화면 밖에 있어요(아래 ${got.dock[0].bottom} > ${got.vh})`);
  if (got.dock.some((item) => /\d|원/.test(item.text))) bad(`아래 고정 단추에 금액이 보여요 '${got.dock.map((item) => item.text).join(" / ")}'`);
  if (!got.name || !near(got.name.size, parseFloat(EDITORIAL.head.name)) || got.name.weight !== "700") bad(`사업 이름 ${JSON.stringify(got.name)} ≠ ${EDITORIAL.head.name} 굵게`);
  if (!/\d+명/.test(got.people)) bad(`참여한 사람 수가 안 보여요(${got.people})`);
  if (!/가명/.test(got.owner)) bad("하는 사람이 가명이라는 말이 없어요");
  if (got.imgs.length !== 1 || !got.imgs[0].art || !near(got.imgs[0].ratio, 4 / 3, 0.02) || !got.imgs[0].src.startsWith("/showcase/")) bad(`사진 ${JSON.stringify(got.imgs)} ≠ 맨 위 큰 사진(4:3) 한 장`);
  if (!/사진은 AI로 그렸어요/.test(got.text)) bad("사진이 AI 그림이라는 말이 없어요");
  if (/보장|확정|무조건|원금|수익|배당|지분|투자|이자|캐시백/.test(got.text)) bad("돈으로 돌려준다는 말 · 투자 낱말(보장 · 원금 · 수익 · 배당 · 지분 · 투자 …)이 보여요");
  for (const need of ["예시 모집이에요 · 실제 결제는 되지 않아요", "목표(100%)에 못 미치면 모두 취소돼요", "수수료"]) if (!got.text.includes(need)) bad(`'${need}' 가 보이지 않아요`);
  if (got.scroll > width) bad(`가로 넘침(문서 폭 ${got.scroll}px)`);
  await check(page, "사업 구경 틀(상세)", width);

  // 보상 — 고른 금액이 확인 시트에 그대로 온다
  const amounts = await page.evaluate(() => [...document.querySelectorAll("[data-showcase-panel=reward] [data-showcase-amount]")].map((el) => el.getAttribute("data-showcase-amount")));
  if (amounts.length < 2) bad(`보상이 ${amounts.length}가지예요(2가지 이상)`);
  else for (const amount of [amounts.at(-1), amounts[0]]) if ((await pickedAmount(page, sleep, amount)) !== Number(amount)) bad(`보상 ${amount}원을 골라도 확인 시트 금액이 달라요`);
  // 끝까지 내려도 아래 단추가 화면 안에 있다
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await sleep(300);
  const end = await page.evaluate(() => { const r = document.querySelector("[data-showcase-dock] button, [data-showcase-dock] a")?.getBoundingClientRect(); return r ? { top: r.top, bottom: r.bottom, vh: innerHeight } : null; });
  if (!end || end.top < 0 || end.bottom > end.vh + 0.5) bad(`끝까지 내리면 아래 단추가 화면 밖이에요 ${JSON.stringify(end)}`);

  // 프로필 시트 — 아래에서 올라오는 시트(화면 아래에 붙음)
  await click("[data-showcase-owner-open]"); await sleep(900);
  const sheet = await page.evaluate(() => { const el = document.querySelector("[data-showcase-owner-sheet]"); if (!el) return null; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return { open: el.open, radius: parseFloat(cs.borderTopLeftRadius), bottom: innerHeight - r.bottom, left: r.left, text: el.innerText, imgs: el.querySelectorAll("img").length }; });
  if (!sheet || !sheet.open || !near(sheet.radius, SHEET_CORNER_PX) || !near(sheet.bottom, 0, 1) || !near(sheet.left, 0, 1) || sheet.imgs) bad(`프로필 시트 ${JSON.stringify(sheet && { ...sheet, text: undefined })} ≠ 아래 시트(위 모서리 ${SHEET_CORNER_PX} · 사람 사진 없음)`);
  else if (!/가명/.test(sheet.text) || !/경력/.test(sheet.text) || !/현재 사업/.test(sheet.text)) bad("프로필 시트에 가명 표시 · 이력 · 사업 수가 없어요");
  await click("[data-showcase-owner-close]"); await sleep(300);
  if (await page.$("[data-showcase-owner-sheet]")) bad("[닫기]를 눌러도 프로필 시트가 남아 있어요");

  // 옛 보상형이던 곳(tangerine-letter)도 같은 틀 — 보상 목록 · 입력칸 없음 · 고른 금액이 확인 시트로
  await page.goto(`${BASE}/plan/explore/showcase/tangerine-letter`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-showcase-panel=reward]", { timeout: 30000 }).catch(() => {});
  if (await page.$("[data-showcase-action=pledge-cancel]")) { await click("[data-showcase-action=pledge-cancel]"); await sleep(300); }
  const reward = await page.evaluate(() => { const el = document.querySelector("[data-showcase-panel=reward]"); return el ? { rewards: [...el.querySelectorAll("[data-showcase-amount]")].map((b) => b.dataset.showcaseAmount), text: el.innerText, fields: el.querySelectorAll("input, select, textarea").length } : null; });
  if (!reward) bad("tangerine-letter 에 보상 층이 없어요");
  else {
    if (reward.rewards.length < 2 || reward.fields) bad(`보상 ${JSON.stringify({ rewards: reward.rewards.length, fields: reward.fields })} — 보상 2개 이상 · 입력칸 없음`);
    if (!/예시 모집이에요 · 실제 결제는 되지 않아요/.test(reward.text) || /예상 수익|수익률|투자|원금/.test(reward.text)) bad("보상 층에 예시 안내가 없거나 수익 말이 섞였어요");
    if ((await pickedAmount(page, sleep, reward.rewards.at(-1))) !== Number(reward.rewards.at(-1))) bad("tangerine-letter: 고른 보상과 확인 시트 금액이 달라요");
  }
  await check(page, "사업 구경 틀(보상형)", width);

  // 목록 — 첫 줄은 큰 사진(4:3 · 글과 같은 폭) + [이 사업처럼 시작하기], 나머지는 72 사진 줄 · 펀딩 줄은 모은 돈 막대(가는 줄) · 줄마다 '예시' 표시
  await page.goto(`${BASE}/plan/explore#showcase`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-showcase-card]", { timeout: 30000 }).catch(() => {});
  const thumb = parseFloat(EDITORIAL.photo.thumb), meter = parseFloat(EDITORIAL.photo.bar);
  for (const purpose of ["idea", "fund"]) {
    if (!(await pickPart(page, `[data-showcase-purpose=${purpose}]`))) bad(`검사 못 함: '${purpose}' 칸을 못 골랐어요`);
    await page.waitForSelector(`[data-showcase-list=${purpose}] [data-showcase-card]`, { timeout: 30000 }).catch(() => {});
    const list = await page.evaluate((purpose) => [...document.querySelectorAll(`[data-showcase-list=${purpose}] [data-showcase-card]`)].map((card) => { const img = card.querySelector("img"), bar = card.querySelector("[data-showcase-bar]"), r = img?.getBoundingClientRect(); return { id: card.dataset.showcaseCard, img: r ? { w: r.width, h: r.height, src: img.getAttribute("src"), radius: parseFloat(getComputedStyle(img).borderTopLeftRadius) } : null, bar: bar ? bar.getBoundingClientRect().height : null, mark: card.querySelector("[data-showcase-example-mark]")?.textContent ?? "", take: Boolean(card.parentElement.querySelector("[data-showcase-take]")) }; }), purpose);
    if (!list.length) { bad(`검사 못 함: '${purpose}' 목록 줄이 뜨지 않았어요`); continue; }
    for (const [index, row] of list.entries()) {
      const want = index ? { w: thumb, h: thumb } : { w: width - 2 * side, h: (width - 2 * side) * 3 / 4 };
      if (!row.img || !near(row.img.w, want.w, 1) || !near(row.img.h, want.h, 1) || row.img.src !== `/showcase/${row.id}.webp`) bad(`목록 줄(${purpose}) ${row.id} 사진 ${JSON.stringify(row.img)} ≠ ${want.w}×${want.h} 제 사진`);
      if (row.mark !== "예시") bad(`목록 줄(${purpose}) ${row.id} 에 '예시' 표시가 없어요`);
      if (purpose === "fund" ? !near(row.bar, meter) : row.bar !== null) bad(`목록 줄(${purpose}) ${row.id} 막대 ${row.bar} ≠ ${purpose === "fund" ? `모은 돈 막대 ${meter}` : "막대 없음(아이디어 줄)"}`);
    }
    if (purpose === "idea" && (!list[0].take || list.slice(1).some((row) => row.take))) bad("[이 사업처럼 시작하기]가 첫 사업 하나에만 있지 않아요");
    await check(page, `사업 구경 틀(목록 · ${purpose})`, width);
  }
}
