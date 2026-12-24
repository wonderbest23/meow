/*
 * 화면 규칙 ⑲ — 비교 카드가 참고 앱 실측 값 그대로인가(명세 16 §2 · 캡처 16-3 픽셀 값, 소스 쪽은 scripts/talk-compare-card.test.ts).
 * 확인 화면 /dev/talk-cards 의 [data-compare-fixture] 를 375 · 412px 에서 getComputedStyle · 상자 크기로 잰다:
 *   묶음 #F4F4F4 r20 안쪽 16 · 폭 = 말풍선 줄 − 30 · 제목 16 굵게(600) · 설명 15/17 — 'n개 항목' 줄(실측 12 #AAAAAA)은 2026-12-11 사장님 결정으로 없다(data/talk/card-text.json)
 *   표 머리 15 #AAAAAA + 1 #DBDBDB 선 · 줄 22 · 1등 줄만 16 굵게 #000 · 나머지 이름 #707070 · 값 #000 오른쪽 끝
 *   상품 줄 사진 64 r12 · 사진 → 글 12 · 줄 간격 74 · 이름 15 굵게 한 줄(… 자름) · 가격 · 배송 14 #7A7A7A · › 16 #AAAAAA 카드 끝에서 18 · 새 창(noopener)
 *   카드 다음 AI 말풍선(요약)과 사이 2 · 가로 넘침 없음
 * scripts/ui-rules.mjs 의 ⑪(대화 카드) 다음에 부른다.
 */
import { CORNER } from "../lib/look/editorial.mjs";
import { tl, tlRgb } from "../lib/look/toss.mjs";
const flat = (name) => tlRgb(name).replace(/\s+/g, "");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function look(page) {
  return page.evaluate(() => {
    const rgb = (value) => value.replace(/\s+/g, "");
    const host = document.querySelector("[data-compare-fixture]"), card = host?.querySelector("[data-talk-compare]");
    if (!card) return null;
    const cs = (el) => getComputedStyle(el), box = (el) => el.getBoundingClientRect();
    const lane = document.querySelector("[data-talk-thread] [class*=lines]");
    const laneBox = lane ? box(lane) : null, lanePad = lane ? parseFloat(cs(lane).paddingLeft) + parseFloat(cs(lane).paddingRight) : 0;
    const c = box(card), title = card.querySelector("p"), line = title?.nextElementSibling;
    const head = card.querySelector("[role=row]"), rows = [...card.querySelectorAll("[data-talk-compare-row]")];
    const items = [...card.querySelectorAll("[data-talk-compare-item]")];
    const after = host.querySelector(":scope > p");
    const font = (el) => el ? { size: cs(el).fontSize, weight: Number(cs(el).fontWeight), color: rgb(cs(el).color), line: cs(el).lineHeight } : null;
    return {
      width: c.width, lane: laneBox ? laneBox.width - lanePad : 0, right: c.right, view: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth,
      bg: rgb(cs(card).backgroundColor), radius: cs(card).borderTopLeftRadius, pad: cs(card).padding,
      title: font(title), count: [...card.querySelectorAll("p")].filter((p) => /개 항목/.test(p.textContent ?? "")).length, line: font(line),
      head: head ? { ...font(head), border: `${cs(head).borderBottomWidth} ${cs(head).borderBottomStyle} ${rgb(cs(head).borderBottomColor)}` } : null,
      rows: rows.map((row) => { const [key, value] = row.querySelectorAll("[role=cell]"); return { h: Math.round(box(row).height * 10) / 10, best: row.hasAttribute("data-best"), key: font(key), value: { ...font(value), right: Math.round((box(row).right - box(value).right) * 10) / 10 } }; }),
      items: items.map((item) => {
        const img = item.querySelector("img"), name = item.querySelector("span > span"), sub = name?.nextElementSibling, chevron = item.querySelector("svg");
        const i = box(img), n = box(name);
        return { top: box(item).top, photo: { w: i.width, h: i.height, radius: cs(img).borderTopLeftRadius }, gap: Math.round((n.left - i.right) * 10) / 10,
          name: { ...font(name), oneLine: cs(name).whiteSpace === "nowrap" && cs(name).textOverflow === "ellipsis", h: n.height, cut: name.scrollWidth > name.clientWidth + 1 },
          sub: font(sub), chevron: chevron ? { w: box(chevron).width, color: rgb(cs(chevron).color), right: Math.round((c.right - parseFloat(cs(card).borderRightWidth) /* 가는 테 안쪽에서 */ - box(chevron).right) * 10) / 10 } : null,
          target: item.getAttribute("target"), rel: item.getAttribute("rel") };
      }),
      afterGap: after ? Math.round((box(after).top - c.bottom) * 10) / 10 : null, afterIsAi: after ? rgb(cs(after).backgroundColor) : null,
    };
  });
}

export async function compareCardRule(page, base, width, mobile, violations, check) {
  await page.goto(`${base}/dev/talk-cards`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-compare-fixture] [data-talk-compare]", { timeout: 20000 }).catch(() => {});
  for (const at of mobile ? [width, 412] : [width]) {
    if (at !== width) { await page.setViewport({ width: at, height: 915, isMobile: true, hasTouch: true }); await sleep(400); }
    const m = await look(page).catch(() => null);
    const where = `${at}px · 비교 카드(⑲)`;
    const want = (ok, what) => { if (!ok) violations.push(`${where} · ${what}`); };
    if (!m) { violations.push(`${where} · 검사 못 함: /dev/talk-cards 에 비교 카드가 없어요`); continue; }
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
    want(m.bg === flat("--tl-card") && m.radius === tl("--tl-card-radius") && m.pad === "16px", `묶음 ${m.bg} · ${m.radius} · ${m.pad} ≠ ${tl("--tl-card")} · ${tl("--tl-card-radius")} · 16`);
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
    want(Math.abs(m.lane - m.width) <= 1 && m.right <= m.view, `폭 ${Math.round(m.width)} ≠ 말풍선 줄 ${Math.round(m.lane)}(--tl-card-max ${tl("--tl-card-max")})`);
    want(m.title?.size === "16px" && m.title.weight === 600 && m.title.color === "rgb(0,0,0)", `제목 ${JSON.stringify(m.title)} ≠ 16 · 600 · #000`);
    want(m.count === 0, `'n개 항목' 줄이 ${m.count}개 있어요(2026-12-11 사장님 결정으로 없다)`);
    want(m.line?.size === "15px" && m.line.line === "17px" && m.line.color === "rgb(0,0,0)", `설명 ${JSON.stringify(m.line)} ≠ 15/17 #000`);
    want(m.head?.size === "15px" && m.head.color === "rgb(170,170,170)" && m.head.border === "1px solid rgb(219,219,219)", `표 머리 ${JSON.stringify(m.head)} ≠ 15 #AAAAAA · 아래 1 #DBDBDB`);
    want(m.rows.length >= 2 && m.rows.every((row) => row.h === 22 && row.value.color === "rgb(0,0,0)" && row.value.right <= 0.5), `표 줄 ${JSON.stringify(m.rows.map((row) => [row.h, row.value.color, row.value.right]))} ≠ 22 · 값 #000 오른쪽 끝`);
    const [best, ...rest] = m.rows;
    want(best?.best && best.key.size === "16px" && best.key.weight === 600 && best.key.color === "rgb(0,0,0)" && best.value.weight === 600, `1등 줄 ${JSON.stringify(best)} ≠ 16 · 600 · #000`);
    want(rest.every((row) => !row.best && row.key.size === "15px" && row.key.weight === 400 && row.key.color === "rgb(112,112,112)"), `나머지 줄 이름 ${JSON.stringify(rest.map((row) => row.key))} ≠ 15 · 보통 · #707070`);
    want(m.items.length >= 2 && m.items.every((item) => item.photo.w === 64 && item.photo.h === 64 && item.photo.radius === CORNER && item.gap === 12), `상품 사진 ${JSON.stringify(m.items.map((item) => [item.photo, item.gap]))} ≠ 64 · r12 · 글과 12`);
    want(m.items.slice(1).every((item, index) => Math.abs(item.top - m.items[index].top - 74) <= 0.5), `상품 줄 간격 ${m.items.map((item) => Math.round(item.top)).join(",")} ≠ 74`);
    want(m.items.every((item) => item.name.size === "15px" && item.name.weight === 600 && item.name.oneLine && item.name.h === 22), `상품 이름 ${JSON.stringify(m.items.map((item) => item.name))} ≠ 15 · 600 · 한 줄`);
    want(m.items.some((item) => item.name.cut), "긴 상품 이름이 한 줄로 잘리지 않아요(… 자름)");
    want(m.items.every((item) => item.sub?.size === "14px" && item.sub.color === "rgb(122,122,122)"), `가격 · 배송 ${JSON.stringify(m.items.map((item) => item.sub))} ≠ 14 #7A7A7A`);
    want(m.items.every((item) => item.chevron?.w === 16 && item.chevron.color === "rgb(170,170,170)" && Math.abs(item.chevron.right - 18) <= 0.5), `› ${JSON.stringify(m.items.map((item) => item.chevron))} ≠ 16 #AAAAAA · 카드 끝에서 18`);
    want(m.items.every((item) => item.target === "_blank" && item.rel === "noopener noreferrer"), "상품 줄이 새 창 · noopener noreferrer 가 아니에요");
    // 사장님 2026-12-12 결정 — 토스식 2차, 일부러 다르게(lib/look/ours.json toss · 실측 값은 registry 에 그대로)
    want(m.afterGap === parseFloat(tl("--tl-bubble-card-gap")) && m.afterIsAi === flat("--tl-bubble"), `카드 다음 요약 말풍선과 사이 ${m.afterGap} ≠ ${tl("--tl-bubble-card-gap")}(말풍선 ${m.afterIsAi})`);
    want(m.scroll <= m.view, `가로 넘침(${m.scroll} > ${m.view})`);
    await check(page, "대화 카드(비교)", at);
  }
  if (mobile) { await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true }); await sleep(300); }
}
