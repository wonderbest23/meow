/*
 * 사업 구경(목록 · 상세) — 틀 안 화면은 틀 부품만: 화면에 실제로 그려진 값을 실측 표(lib/measured/registry.json)와 견준다. 소스 쪽은 scripts/frame-vocabulary.test.ts.
 * 까닭(2026-12-06): 이 화면이 예전 사이트 부품으로 그려져 참고 앱 규칙과 달랐는데, 그때 화면 규칙은 칩 · 알약 · 막대 몇 개만 쟀다. 이제 화면 전체를 본다.
 *   층      모든 층이 흰 카드(모서리 20 · 테두리 없음 · 좌우 16 · 카드 사이 12) · 순서: 맨 위 → 하는 사람 → 어떤 사업 → 시작 노트 → 숫자 → 보상 → 수수료 → 위험 → 소식 → 참여한 사람들 → 더 하기
 *   글자    화면 안 모든 글자가 잰 크기 · 옆 테두리(판) 없음
 *   얼굴    원 40(사진이 아니라 글자) · 누르면 프로필 시트(위 모서리 32 · 화면 아래에 붙음)
 *   아래    검정 알약 48 하나가 처음부터 끝까지 화면 아래에 보인다
 *   보상    보상형 하나(2026-12-09 — 투자형 포기): 보상 목록 · '예시 모집이에요 · 실제 결제는 되지 않아요' · '목표(100%)에 못 미치면 모두 취소돼요' ·
 *           보상을 고르면 아래 단추 금액이 바뀐다 · 투자 · 수익 · 원금 같은 말이 보이지 않는다(옛 수익배분형 alley-lunchbox · 옛 보상형 tangerine-letter 두 곳)
 * 휴대폰 폭(375)에서만 — 1440 은 같은 화면을 휴대폰 틀 안에 그린다.
 */
import { mv } from "../../lib/measured/index.mjs";

const FONT = [mv("doc10/2-8/shareCircleLabel.fontSize"), mv("mv5/row.faint"), mv("mv5/chip.text"), mv("mv5/primary.text"), mv("mv2/switchRow.title"), mv("mv5/row.title"), mv("mv1/sheet.title"), mv("doc10/12-4/name.fontSize"), mv("doc10/2-4/row.emojiSize")].map(Number);
// 시작 노트(note)는 '어떤 사업인지' 바로 아래(2026-12-08 — 아이디어로 따라 하기: 비용 나눔 · 손익 · 첫 걸음 · 조심할 점)
const ORDER = ["hero", "owner", "about", "note", "numbers", "rewards", "fee", "risks", "news", "backers", "more"];
const near = (a, b, d = 0.6) => typeof a === "number" && Math.abs(a - b) <= d;
const won = (text) => Number((text.match(/([\d,]+)원/)?.[1] ?? "").replace(/,/g, ""));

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
    const layers = [...root.querySelectorAll("[data-showcase-layer]")].map((el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return { id: el.dataset.showcaseLayer, left: r.left, right: innerWidth - r.right, top: r.top, bottom: r.bottom, radius: parseFloat(cs.borderTopLeftRadius), border: cs.borderTopWidth, bg: cs.backgroundColor, pad: parseFloat(cs.paddingLeft) }; });
    const fonts = new Set(), boxed = [];
    for (const el of root.querySelectorAll("*")) {
      const cs = getComputedStyle(el);
      if (parseFloat(cs.borderLeftWidth) > 0 || parseFloat(cs.borderRightWidth) > 0) boxed.push(el.className || el.tagName);
      if ([...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim())) { const size = parseFloat(cs.fontSize); if (!FONT.some((f) => Math.abs(f - size) < 0.05)) fonts.add(`${size}px(${(el.textContent || "").trim().slice(0, 10)})`); }
    }
    const dock = [...root.querySelectorAll("[data-showcase-dock] a, [data-showcase-dock] button")].map((el) => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return { h: r.height, bottom: r.bottom, bg: cs.backgroundColor, radius: parseFloat(cs.borderTopLeftRadius) }; });
    const face = root.querySelector("[data-showcase-layer=owner] [data-showcase-face]"), fr = face?.getBoundingClientRect();
    const name = root.querySelector("[data-showcase-detail] h1");
    return {
      layers, fonts: [...fonts], boxed, dock, vh: innerHeight, card: probe("--ui-card"), page: probe("--ui-page"), ink: probe("--ui-ink"),
      screenBg: getComputedStyle(document.querySelector("[data-my-sub]")).backgroundColor,
      face: face ? { w: fr.width, h: fr.height, radius: getComputedStyle(face).borderTopLeftRadius, img: !!face.querySelector("img"), text: face.textContent.trim().length } : null,
      name: name ? { size: parseFloat(getComputedStyle(name).fontSize), weight: getComputedStyle(name).fontWeight } : null,
      people: root.querySelectorAll("[data-showcase-people] [class*=face]").length, imgs: root.querySelectorAll("img").length,
      text: root.innerText, scroll: document.documentElement.scrollWidth,
    };
  }, FONT);

  const radius = mv("doc10/2-7/card.radius"), side = mv("doc10/2-7/card.side"), gap = mv("doc10/2-7/card.gap"), pill = mv("mv5/primary.height"), faceSize = mv("talk/people.face");
  if (got.screenBg !== got.page) bad(`바탕 ${got.screenBg} ≠ 하위 화면 회색(${got.page})`);
  if (got.layers.map((l) => l.id).join(" ") !== ORDER.join(" ")) bad(`층 순서 '${got.layers.map((l) => l.id).join(" ")}' ≠ '${ORDER.join(" ")}'`);
  got.layers.forEach((layer, index) => {
    if (!near(layer.radius, radius) || layer.border !== "0px" || layer.bg !== got.card) bad(`층 '${layer.id}' ${JSON.stringify({ radius: layer.radius, border: layer.border, bg: layer.bg })} ≠ 흰 카드 · 모서리 ${radius} · 테두리 없음`);
    if (!near(layer.left, side) || !near(layer.right, side) || !near(layer.pad, side)) bad(`층 '${layer.id}' 좌우 ${layer.left} / ${layer.right} · 안쪽 ${layer.pad} ≠ ${side}`);
    if (index && !near(layer.top - got.layers[index - 1].bottom, gap)) bad(`층 '${got.layers[index - 1].id}' → '${layer.id}' 사이 ${layer.top - got.layers[index - 1].bottom} ≠ ${gap}`);
  });
  if (got.fonts.length) bad(`잰 크기가 아닌 글자: ${got.fonts.slice(0, 6).join(" · ")}`);
  if (got.boxed.length) bad(`테두리 판이 있어요: ${got.boxed.slice(0, 4).join(" · ")}`);
  if (got.dock.length !== 1 || !near(got.dock[0].h, pill) || got.dock[0].bg !== got.ink || got.dock[0].radius < pill / 2 - 0.5) bad(`아래 고정 단추 ${JSON.stringify(got.dock)} ≠ 검정 알약 ${pill} 하나`);
  else if (got.dock[0].bottom > got.vh + 0.5) bad(`아래 고정 단추가 처음 화면 밖에 있어요(아래 ${got.dock[0].bottom} > ${got.vh})`);
  if (!got.face || !near(got.face.w, faceSize) || !near(got.face.h, faceSize) || got.face.radius !== "50%" || got.face.img || got.face.text !== 1) bad(`얼굴 원 ${JSON.stringify(got.face)} ≠ 원 ${faceSize} · 글자 하나(사진 아님)`);
  if (!got.name || !near(got.name.size, mv("doc10/12-4/name.fontSize")) || got.name.weight !== "700") bad(`사업 이름 ${JSON.stringify(got.name)} ≠ ${mv("doc10/12-4/name.fontSize")} 굵게`);
  if (got.people < 3) bad(`참여한 사람들 얼굴 원이 ${got.people}개예요`);
  if (got.imgs) bad(`사진(img)이 ${got.imgs}장 있어요 — 얼굴 · 대표 그림은 글자로만`);
  if (/보장|확정|무조건|원금|수익|배당|지분|투자|이자|캐시백/.test(got.text)) bad("돈으로 돌려준다는 말 · 투자 낱말(보장 · 원금 · 수익 · 배당 · 지분 · 투자 …)이 보여요");
  for (const need of ["예시 모집이에요 · 실제 결제는 되지 않아요", "목표(100%)에 못 미치면 모두 취소돼요", "수수료"]) if (!got.text.includes(need)) bad(`'${need}' 가 보이지 않아요`);
  if (got.scroll > width) bad(`가로 넘침(문서 폭 ${got.scroll}px)`);
  await check(page, "사업 구경 틀(상세)", width);

  // 보상 — 고르면 아래 단추 금액이 바뀐다
  const amounts = await page.evaluate(() => [...document.querySelectorAll("[data-showcase-panel=reward] [data-showcase-amount]")].map((el) => el.getAttribute("data-showcase-amount")));
  if (amounts.length < 2) bad(`보상이 ${amounts.length}가지예요(2가지 이상)`);
  else {
    await click(`[data-showcase-amount='${amounts.at(-1)}']`); await sleep(250);
    if (won(await page.evaluate(() => document.querySelector("[data-showcase-dock]")?.innerText ?? "")) !== Number(amounts.at(-1))) bad("보상을 바꿔도 아래 단추 금액이 그대로예요");
  }
  // 끝까지 내려도 아래 단추가 화면 안에 있다
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await sleep(300);
  const end = await page.evaluate(() => { const r = document.querySelector("[data-showcase-dock] button, [data-showcase-dock] a")?.getBoundingClientRect(); return r ? { top: r.top, bottom: r.bottom, vh: innerHeight } : null; });
  if (!end || end.top < 0 || end.bottom > end.vh + 0.5) bad(`끝까지 내리면 아래 단추가 화면 밖이에요 ${JSON.stringify(end)}`);

  // 프로필 시트 — 아래에서 올라오는 시트(위 모서리 32 · 화면 아래에 붙음)
  await click("[data-showcase-owner-open]"); await sleep(900);
  const sheet = await page.evaluate(() => { const el = document.querySelector("[data-showcase-owner-sheet]"); if (!el) return null; const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return { open: el.open, radius: parseFloat(cs.borderTopLeftRadius), bottom: innerHeight - r.bottom, left: r.left, text: el.innerText, face: el.querySelector("[class*=face]")?.getBoundingClientRect().width }; });
  if (!sheet || !sheet.open || !near(sheet.radius, mv("mv1/sheet.radius")) || !near(sheet.bottom, 0, 1) || !near(sheet.left, 0, 1) || !near(sheet.face, faceSize)) bad(`프로필 시트 ${JSON.stringify(sheet && { ...sheet, text: undefined })} ≠ 아래 시트(위 모서리 ${mv("mv1/sheet.radius")} · 얼굴 ${faceSize})`);
  else if (!/가명/.test(sheet.text) || !/이력/.test(sheet.text) || !/지금까지 한 사업/.test(sheet.text)) bad("프로필 시트에 가명 표시 · 이력 · 사업 수가 없어요");
  await click("[data-showcase-owner-close]"); await sleep(300);
  if (await page.$("[data-showcase-owner-sheet]")) bad("[닫기]를 눌러도 프로필 시트가 남아 있어요");

  // 옛 보상형이던 곳(tangerine-letter)도 같은 틀 — 보상 목록 · 입력칸 없음 · 고르면 아래 단추가 바뀐다
  await page.goto(`${BASE}/plan/explore/showcase/tangerine-letter`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-showcase-panel=reward]", { timeout: 30000 }).catch(() => {});
  if (await page.$("[data-showcase-action=pledge-cancel]")) { await click("[data-showcase-action=pledge-cancel]"); await sleep(300); }
  const reward = await page.evaluate(() => { const el = document.querySelector("[data-showcase-panel=reward]"); return el ? { rewards: [...el.querySelectorAll("[data-showcase-amount]")].map((b) => b.dataset.showcaseAmount), text: el.innerText, fields: el.querySelectorAll("input, select, textarea").length } : null; });
  if (!reward) bad("tangerine-letter 에 보상 층이 없어요");
  else {
    if (reward.rewards.length < 2 || reward.fields) bad(`보상 ${JSON.stringify({ rewards: reward.rewards.length, fields: reward.fields })} — 보상 2개 이상 · 입력칸 없음`);
    if (!/예시 모집이에요 · 실제 결제는 되지 않아요/.test(reward.text) || /예상 수익|수익률|투자|원금/.test(reward.text)) bad("보상 층에 예시 안내가 없거나 수익 말이 섞였어요");
    await click(`[data-showcase-amount='${reward.rewards.at(-1)}']`); await sleep(250);
    const label = await page.evaluate(() => document.querySelector("[data-showcase-dock]")?.innerText ?? "");
    if (won(label) !== Number(reward.rewards.at(-1)) || !/예시로 참여하기/.test(label)) bad(`보상을 골라도 아래 단추가 '${label}' 예요`);
  }
  await check(page, "사업 구경 틀(보상형)", width);

  // 목록 — 줄마다 대표 그림 표지(타일 40 · 모서리 16 · 글자 그림, 사진 아님) · 펀딩 줄은 모은 돈 막대 8 · 고르기 상자 없음
  // 사업 구경은 찾아보기의 둘째 보기라 주소 #showcase 로 연다(2026-12-08 #824 부터 /plan/explore 첫 보기는 '맡길 일'). 줄의 얼굴 원은 같은 PR 에서 대표 그림 표지로 바뀌었다
  // (소스 쪽 값은 scripts/measured-values-5.test.ts '대표 그림 표지'). 아이디어 얻기 · 펀딩 두 칸을 모두 잰다 — 펀딩 줄에는 막대가 꼭 있어야 한다
  await page.goto(`${BASE}/plan/explore#showcase`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-showcase-purpose=idea]", { timeout: 30000 }).catch(() => {});
  const tile = mv("doc10/2-4/row.emojiSize"), tileRadius = mv("tokens/radius.radiusTile"), meter = mv("mv5/meter.height");
  for (const purpose of ["idea", "fund"]) {
    await click(`[data-showcase-purpose=${purpose}]`);
    await page.waitForSelector(`[data-showcase-list=${purpose}] [data-showcase-card]`, { timeout: 30000 }).catch(() => {});
    const list = await page.evaluate((purpose) => [...document.querySelectorAll(`[data-showcase-list=${purpose}] [data-showcase-card]`)].map((card) => { const cover = card.querySelector("[data-showcase-cover]"), bar = card.querySelector("[data-showcase-bar]"), r = cover?.getBoundingClientRect(); return { id: card.dataset.showcaseCard, cover: r ? { w: r.width, h: r.height, radius: parseFloat(getComputedStyle(cover).borderTopLeftRadius), img: !!cover.querySelector("img"), text: cover.textContent.trim().length > 0 } : null, bar: bar ? bar.getBoundingClientRect().height : null, select: document.querySelectorAll("[data-showcase-section] select").length }; }), purpose);
    if (!list.length) { bad(`검사 못 함: '${purpose}' 목록 줄이 뜨지 않았어요`); continue; }
    for (const row of list) {
      const cover = row.cover;
      if (!cover || !near(cover.w, tile) || !near(cover.h, tile) || !near(cover.radius, tileRadius) || cover.img || !cover.text || row.select) bad(`목록 줄(${purpose}) ${JSON.stringify(row)} ≠ 대표 그림 표지 ${tile} · 모서리 ${tileRadius} · 글자 그림 · 고르기 상자 없음`);
      if (purpose === "fund" ? !near(row.bar, meter) : row.bar !== null) bad(`목록 줄(${purpose}) ${row.id} 막대 ${row.bar} ≠ ${purpose === "fund" ? `모은 돈 막대 ${meter}` : "막대 없음(아이디어 줄)"}`);
    }
    await check(page, `사업 구경 틀(목록 · ${purpose})`, width);
  }
}
