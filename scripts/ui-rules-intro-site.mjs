/*
 * 화면 규칙 intro-site(scripts/ui-rules.d) — 새 소개 화면(참고 앱 소개 사이트 실측판, components/intro-site). 폴더 규칙 scripts/ui-rules.d/intro-site.mjs 가 휴대폰 폭(375)에서 부르고, 함수 안에서 412 도 잰다.
 * 소스 쪽(CSS 값 = 실측 표, 스위치 · 링크)은 scripts/intro-site-measured.test.ts. 여기서는 실제로 계산된 값 · 상자 · 스크롤 움직임을 잰다.
 *   스위치  시험 쿠키가 없으면(기본) 첫 화면은 지금 그대로 — 새 소개 화면이 없다. 쿠키 syn_intro=1(합성 미리보기에서만 듣는다)이면 새 소개 화면
 *   첫 화면 제목 · 부제는 영상이 흰색이어도 대비 4.5 이상(글 뒤 어둠 판) · 떠 있는 상담 단추 없음
 *   첫 화면 판 좌우 12 · 높이 화면 − 16 · 아래 40 둥글게 · 글 묶음 위 30% · 제목 36 590 줄높이 46.8 두 줄 · 부제 18 한 줄 · 사이 9 · 화살표 29 판 아래 16 · 단추 · 입력칸 없음
 *   머리줄  고정 68 · 맨 위 투명 · 흰 구간 흰 .78 · 어두운 구간 검정 .62(알약은 흰색) · 내리면 −77 위로 숨고 조금 올리면 나옴 · ☰ → ✕ · 흰 판 메뉴 3줄(56 · 57 · 57) · Esc 로 닫힘
 *   앱 받기 머리줄 · 가게 · 바닥 단추는 모두 앱 받기(웹 대화로 가는 링크 없음). 휴대폰 표시면 가게 링크(새 창), PC 표시면 단추 → QR 카드 358 · r35 · QR 223(안의 그림이 실제로 뜸) · Esc 로 닫힘
 *   소개    위 96 · 머리말 16 → 12 → 제목 28 → 24 → 단추 48(#f7f7f7 r14) → 20 + 15 → 흰 휴대폰 판 212 × 460 r27.4(실측 표 mv) → 15 + 8 → 알약(높이 42.4 · r90 · 16 590)
 *   결과물  글이 구간 위 96 · 카드 357.4 × 450.7 가운데 · 뒤판 층 진하기가 구간 윗변 47.5% 에서 반 · 25% 에서 다
 *   요금    그림 56 · 알약 43 · 첫 알약 흰색 · 타일 폭 화면 − 48 · 높이 329.5 · #1d1d1f r28 · 질문은 처음에 다 접힘 → 누르면 펴짐
 *   바닥    흰 판 아래 32 둥글게 + 그림자 4겹 · 맨 끝까지 내리면 흰 판 아래로 바닥 제목 · 알약(44)이 드러난다
 *   375 · 412 넘침 없음(check)
 */
import { readFileSync } from "node:fs";

import { mv } from "../lib/measured/index.mjs";

/* 휴대폰 판(375) — 실측 표(11 문서 4장 58행)에서 읽는다 */
const PHONE_M = { width: mv("intro/intro.phone.width.m"), height: mv("intro/intro.phone.height.m"), radius: mv("intro/intro.phone.radius.m") };
/* 화면 안에서 쓰는 값은 실측 표(lib/measured/registry.json)에서 — 숫자를 이 파일에 적지 않는다(2026-12-05 감사 3차: 제목 36px · 카드 357.4 · 흰 판 32 가 표 바뀜을 따르지 않았다) */
const REG = {
  heroTitle: { fontSize: mv("intro/hero.title.fontSize.m"), lineHeight: mv("doc11/3/heroTitle.lineHeightMobile"), lines: mv("doc11/3/heroTitle.lines") },
  researchCard: mv("intro/research.card.m"),
  whiteRound: mv("intro/white.round.m"),
};
const M = { ...JSON.parse(readFileSync(new URL("../lib/landing/intro-site-measured.json", import.meta.url), "utf8")), phoneM: PHONE_M, reg: REG };

/* 맨 위(스크롤 0)에서 재는 값 — 화면 안에서 돈다 */
const MEASURE = (m) => {
  const out = [], W = innerWidth, H = innerHeight, near = (a, b, d = 1) => Math.abs(a - b) <= d;
  const q = (sel) => document.querySelector(sel), cs = (el) => getComputedStyle(el), box = (el) => { const r = el.getBoundingClientRect(); return { top: r.top + scrollY, bottom: r.bottom + scrollY, left: r.left, right: r.right, width: r.width, height: r.height }; };
  const need = (sel, name) => { const el = q(sel); if (!el) out.push(`${name} 없음(${sel})`); return el; };
  const bar = need("[data-intro-topbar]", "머리줄");
  if (bar) {
    const s = cs(bar), b = box(bar);
    if (s.position !== "fixed" || !near(b.height, m.topbar.height.m)) out.push(`머리줄 ${s.position} · 높이 ${b.height} ≠ fixed · ${m.topbar.height.m}`);
    if (s.backgroundColor !== "rgba(255, 255, 255, 0)") out.push(`맨 위 머리줄 바탕 ${s.backgroundColor} ≠ 투명`);
    if (!/blur\(14\.6px\)/.test(s.backdropFilter || s.webkitBackdropFilter || "")) out.push(`머리줄 흐림 ${s.backdropFilter} ≠ blur(14.6px)`);
    const pill = bar.querySelector("[data-get-app=top]");
    if (!pill) out.push("머리줄 알약 없음");
    else { const p = cs(pill), pb = pill.getBoundingClientRect(); if (!near(pb.height, m.topbar.pill.m.height) || p.fontSize !== m.topbar.pill.m.fontSize + "px" || p.fontWeight !== String(m.topbar.pill.fontWeight)) out.push(`머리줄 알약 ${pb.height} · ${p.fontSize} · ${p.fontWeight} ≠ ${m.topbar.pill.m.height} · ${m.topbar.pill.m.fontSize}px · ${m.topbar.pill.fontWeight}`); }
    const logo = bar.querySelector("img"); if (logo && !near(logo.getBoundingClientRect().height, m.topbar.logoHeight.m)) out.push(`로고 높이 ${logo.getBoundingClientRect().height} ≠ ${m.topbar.logoHeight.m}`);
  }
  const hero = need("[data-intro-tone=clear]", "첫 화면");
  const frame = hero?.firstElementChild;
  if (frame) {
    const f = box(frame);
    if (!near(f.left, m.hero.inset.m) || !near(f.width, W - 2 * m.hero.inset.m) || !near(f.height, H - m.hero.shorter.m)) out.push(`첫 화면 판 x${f.left} · ${f.width} × ${f.height} ≠ x${m.hero.inset.m} · ${W - 2 * m.hero.inset.m} × ${H - m.hero.shorter.m}`);
    if (cs(frame).borderBottomLeftRadius !== m.hero.round.m + "px") out.push(`첫 화면 판 아래 모서리 ${cs(frame).borderBottomLeftRadius} ≠ ${m.hero.round.m}px`);
    const h1 = frame.querySelector("h1"), sub = h1?.nextElementSibling, text = h1?.parentElement;
    if (text && !near(box(text).top - f.top, f.height * 0.3)) out.push(`글 묶음 위 ${Math.round(box(text).top - f.top)} ≠ 판 높이의 30%(${Math.round(f.height * 0.3)})`);
    if (h1 && cs(h1).color !== "rgb(255, 255, 255)") out.push(`첫 화면 제목 글자 ${cs(h1).color} ≠ 흰색(어두운 우주 영상 위)`);
    if (h1) { const s = cs(h1), lines = Math.round(box(h1).height / parseFloat(s.lineHeight)); if (s.fontSize !== m.reg.heroTitle.fontSize + "px" || s.fontWeight !== "590" || s.lineHeight !== m.reg.heroTitle.lineHeight + "px" || lines !== m.reg.heroTitle.lines) out.push(`제목 ${s.fontSize} ${s.fontWeight} 줄높이 ${s.lineHeight} · ${lines}줄 ≠ 36px 590 46.8px · 2줄`); }
    if (h1 && sub) { const s = cs(sub), gap = box(sub).top - box(h1).bottom, lines = Math.round(box(sub).height / parseFloat(s.lineHeight)); if (s.fontSize !== "18px" || s.lineHeight !== "21.6px" || !near(gap, 9) || lines !== 1) out.push(`부제 ${s.fontSize} 줄높이 ${s.lineHeight} · 제목 아래 ${Math.round(gap)} · ${lines}줄 ≠ 18px 21.6px · 9 · 1줄`); }
    const chevron = frame.querySelector("a[href='#intro']");
    if (!chevron) out.push("아래 화살표 없음");
    // 화살표는 위아래로 까딱인다(움직임 중 상자가 4px 안팎 움직임) — 자리는 계산된 bottom 값으로 본다
    else { const c = box(chevron), bottom = cs(chevron).bottom; if (!near(c.width, 29) || !near(c.height, 29) || bottom !== m.hero.chevron.bottom.m + "px") out.push(`화살표 ${c.width} × ${c.height} · 판 아래 ${bottom} ≠ 29 × 29 · ${m.hero.chevron.bottom.m}px`); }
    if (frame.querySelector("button, input, textarea, form")) out.push("첫 화면에 단추 · 입력칸이 있어요(실측: 화살표만)");
    /*
     * 제목 · 부제 대비 — 영상이 가장 밝을 때(흰색)를 기준으로 4.5 이상. 글 묶음 뒤 어둠 판(::before)의 진하기 a 로 보면
     * 바탕은 흰색 × (1 − a) 회색이 된다(가림막 그라데이션은 더 어둡게만 하므로 빼고 본다). 번짐(blur)이 글자까지 오지 않게 판이 글 묶음보다 번짐 × 2 이상 넓어야 한다.
     */
    if (text) {
      const before = getComputedStyle(text, "::before"), rgba = (before.backgroundColor.match(/[\d.]+/g) || []).map(Number);
      const a = before.content === "none" ? 0 : rgba.length === 4 ? rgba[3] : rgba.length === 3 ? 1 : 0;
      const blur = Number((before.filter.match(/blur\(([\d.]+)px\)/) || [0, 0])[1]);
      const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
      const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const bg = 255 * (1 - a) + (rgba[0] || 0) * a, bgL = lum(bg, bg, bg);
      for (const el of [h1, sub].filter(Boolean)) {
        const c = (getComputedStyle(el).color.match(/[\d.]+/g) || []).map(Number), fg = lum(c[0], c[1], c[2]);
        const ratio = (Math.max(fg, bgL) + 0.05) / (Math.min(fg, bgL) + 0.05);
        if (ratio < 4.5) out.push(`첫 화면 ${el === h1 ? "제목" : "부제"} 대비 ${ratio.toFixed(2)}:1 < 4.5(영상이 흰색일 때 · 글 뒤 어둠 판 진하기 ${a})`);
      }
      const reach = Math.min(...["top", "right", "bottom", "left"].map(side => -parseFloat(before[side]) || 0));
      if (a > 0 && reach < blur * 2) out.push(`글 뒤 어둠 판이 번짐(${blur}px) × 2 만큼 넓지 않아 글자 가장자리가 옅어요(${reach}px)`);
    }
  }
  const intro = need("#intro", "소개");
  if (intro) {
    const eyebrow = intro.querySelector("p"), title = intro.querySelector("h2"), row = title?.nextElementSibling, phone = intro.querySelector("[data-intro-phone]"), viewport = phone?.parentElement?.nextElementSibling;
    if (eyebrow && !near(box(eyebrow).top - box(intro).top, 96)) out.push(`소개 위 여백 ${Math.round(box(eyebrow).top - box(intro).top)} ≠ 96`);
    if (eyebrow && cs(eyebrow).fontSize !== "16px") out.push(`소개 머리말 ${cs(eyebrow).fontSize} ≠ 16px`);
    if (title && (cs(title).fontSize !== "28px" || cs(title).lineHeight !== "39.2px" || !near(box(title).top - box(eyebrow).bottom, 12))) out.push(`소개 제목 ${cs(title).fontSize} · ${cs(title).lineHeight} · 머리말 아래 ${Math.round(box(title).top - box(eyebrow).bottom)} ≠ 28px · 39.2px · 12`);
    if (row) {
      if (!near(box(row).top - box(title).bottom, 24)) out.push(`단추 줄이 제목 아래 ${Math.round(box(row).top - box(title).bottom)} ≠ 24`);
      const buttons = [...row.querySelectorAll("[data-get-app=store]")];
      if (!buttons.length || buttons.some(b => !/App Store|Google Play/.test(b.innerText))) out.push(`가게 단추 ${buttons.map(b => b.innerText.trim()).join(" · ")} ≠ App Store(· Google Play)`);
      if (row.querySelector("a[href^='/plan']")) out.push("소개 구간에 웹 대화로 가는 단추가 있어요(앱 내려받기 전용)");
      for (const a of buttons) { const s = cs(a), b = box(a); if (!near(b.height, 48) || s.borderTopLeftRadius !== "14px" || s.backgroundColor !== "rgb(247, 247, 247)" || s.fontSize !== "16px" || s.fontWeight !== "590") out.push(`단추 '${a.innerText.trim()}' ${b.height} · r${s.borderTopLeftRadius} · ${s.backgroundColor} · ${s.fontSize} ${s.fontWeight} ≠ 48 · 14px · #f7f7f7 · 16px 590`); if (b.right > W + 0.5 || b.left < -0.5) out.push(`단추 '${a.innerText.trim()}' 가 화면 밖`); }
    }
    if (!phone) out.push("흰 휴대폰 판 없음");
    else {
      const p = box(phone), s = cs(phone);
      if (p.width !== m.phoneM.width || p.height !== m.phoneM.height || s.borderTopLeftRadius !== m.phoneM.radius + "px" || s.borderTopWidth !== "2px" || s.backgroundColor !== "rgb(255, 255, 255)") out.push(`휴대폰 판 ${p.width} × ${p.height} · r${s.borderTopLeftRadius} · 테두리 ${s.borderTopWidth} · ${s.backgroundColor} ≠ ${m.phoneM.width} × ${m.phoneM.height} · ${m.phoneM.radius}px · 2px · 흰색`);
      if (row && !near(p.top - box(row).bottom, 35)) out.push(`휴대폰 판이 단추 아래 ${Math.round(p.top - box(row).bottom)} ≠ 20 + 15`);
      if (!near(p.left + p.width / 2, W / 2)) out.push("휴대폰 판이 가운데가 아니에요");
      if (phone.querySelectorAll(":scope > [data-on]").length !== 1) out.push(`휴대폰 안 보이는 장면이 ${phone.querySelectorAll(":scope > [data-on]").length}개(하나여야 — 잘림 · 넘침은 scripts/ui-rules.d/intro-phone-fit.mjs)`);
    }
    if (viewport) {
      if (phone && !near(box(viewport).top - box(phone).bottom, 23)) out.push(`알약 띠가 휴대폰 아래 ${Math.round(box(viewport).top - box(phone).bottom)} ≠ 15 + 8`);
      const track = viewport.firstElementChild, pill = track?.querySelector("button[aria-pressed]");
      if (track && cs(track).columnGap !== "10px") out.push(`알약 사이 ${cs(track).columnGap} ≠ 10px`);
      if (track && (cs(track).filter.match(/drop-shadow/g) || []).length !== 4) out.push(`알약 띠 그림자 ${cs(track).filter} ≠ 4겹`);
      if (pill) { const s = cs(pill), b = box(pill); if (!near(b.height, 42.4) || s.fontSize !== "16px" || s.fontWeight !== "590" || parseFloat(s.borderTopLeftRadius) < 21 || s.backgroundColor !== "rgb(255, 255, 255)") out.push(`알약 ${b.height} · ${s.fontSize} ${s.fontWeight} · r${s.borderTopLeftRadius} · ${s.backgroundColor} ≠ 42.4 · 16px 590 · 90 · 흰색`); }
    } else out.push("알약 띠 없음");
  }
  const research = need("#results", "결과물");
  if (research) {
    const eyebrow = research.querySelector("p"), card = research.querySelector("[aria-hidden] > div");
    if (eyebrow && !near(box(eyebrow).top - box(research).top, 96)) out.push(`결과물 글이 구간 위 ${Math.round(box(eyebrow).top - box(research).top)} ≠ 96`);
    if (eyebrow && cs(eyebrow).fontSize !== "18px") out.push(`결과물 머리말 ${cs(eyebrow).fontSize} ≠ 18px`);
    if (card) { const c = box(card); const [cw, ch] = m.reg.researchCard; if (!near(c.width, cw) || !near(c.height, ch) || !near(c.left, (W - c.width) / 2)) out.push(`결과물 카드 x${c.left} · ${c.width} × ${c.height} ≠ 가운데 · ${cw} × ${ch}`); }
    else out.push("결과물 카드 없음");
  }
  const price = need("#price", "요금");
  if (price) {
    const icon = price.querySelector("span"), pills = [...price.querySelectorAll("a[data-filled], a[data-filled] ~ a")], tiles = [...price.querySelectorAll("a[href] > span:first-child img")].map(img => img.closest("a"));
    if (icon && !near(box(icon).width, 56)) out.push(`요금 그림 칸 ${box(icon).width} ≠ 56`);
    if (pills.length !== 3) out.push(`요금 알약 ${pills.length}개 ≠ 3`);
    for (const a of pills) if (!near(box(a).height, 43)) out.push(`알약 '${a.innerText.trim()}' 높이 ${box(a).height} ≠ 43`);
    if (pills[0] && cs(pills[0]).backgroundColor !== "rgb(255, 255, 255)") out.push(`첫 알약 바탕 ${cs(pills[0]).backgroundColor} ≠ 흰색`);
    if (tiles.length !== 3) out.push(`타일 ${tiles.length}개 ≠ 3`);
    for (const t of tiles) { const s = cs(t), b = box(t); if (!near(b.width, W - 48) || !near(b.height, 329.5) || s.backgroundColor !== "rgb(29, 29, 31)" || s.borderTopLeftRadius !== "28px") out.push(`타일 ${b.width} × ${b.height} · ${s.backgroundColor} · r${s.borderTopLeftRadius} ≠ ${W - 48} × 329.5 · #1d1d1f · 28px`); }
    const questions = [...price.querySelectorAll("button[aria-expanded]")];
    if (questions.length < 4) out.push(`자주 묻는 질문 ${questions.length}개(4개 이상)`);
    for (const b of questions) { if (b.getAttribute("aria-expanded") !== "false") out.push("질문이 처음부터 펼쳐져 있어요(실측: 다 접힘)"); const panel = document.getElementById(b.getAttribute("aria-controls")); if (panel && panel.getBoundingClientRect().height > 0.5) out.push(`접힌 답 칸 높이 ${panel.getBoundingClientRect().height} ≠ 0`); }
    if (questions[0] && (cs(questions[0]).fontSize !== "17px" || cs(questions[0]).paddingTop !== "20px")) out.push(`질문 ${cs(questions[0]).fontSize} · 위아래 ${cs(questions[0]).paddingTop} ≠ 17px · 20px`);
  }
  const white = hero?.parentElement;
  if (white) { const s = cs(white); if (s.borderBottomLeftRadius !== m.reg.whiteRound + "px" || !/418px 167px/.test(s.boxShadow) || (s.boxShadow.match(/rgba/g) || []).length !== 4) out.push(`흰 판 아래 ${s.borderBottomLeftRadius} · 그림자 ${s.boxShadow.slice(0, 60)}… ≠ ${m.white.round.m}px · 4겹`); }
  // 참고 앱 소개 화면에는 떠 있는 상담 단추가 없다 — 이 화면에서는 숨긴다(앱 · 다른 화면은 그대로)
  const support = q(".support-chat-toggle, .support-chat-widget");
  if (support && support.getBoundingClientRect().width > 0 && cs(support).visibility !== "hidden") out.push("떠 있는 상담 단추가 보여요(참고 앱 소개 화면에는 없음)");
  const bottom = q("#intro-bottom-title");
  if (bottom && cs(bottom).fontSize !== "28px") out.push(`바닥 제목 ${cs(bottom).fontSize} ≠ 28px`);
  const bottomPill = q("[data-get-app=bottom]");
  if (bottomPill && !near(bottomPill.getBoundingClientRect().height, 44)) out.push(`바닥 알약 높이 ${bottomPill.getBoundingClientRect().height} ≠ 44`);
  return out;
};

/* 스크롤한 뒤 머리줄 · 뒤판 층 상태 */
const STATE = () => {
  const bar = document.querySelector("[data-intro-topbar]"), s = getComputedStyle(bar), pill = bar.querySelector("[data-get-app=top]");
  const layers = [...document.querySelectorAll("[data-intro-site] [aria-hidden] > div[style]")].map(el => Number(getComputedStyle(el).opacity));
  return { bg: s.backgroundColor, transform: s.transform, pill: pill ? getComputedStyle(pill).backgroundColor : "", layers };
};
const topOf = (sel) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}); return el ? el.getBoundingClientRect().top + scrollY : null; })()`;

/** PC 가게 단추 → QR 카드(폭 · 모서리 · QR 크기는 실측 표 doc11/9 정본). 넓은 화면(1440)에서 부른다 — 휴대폰 표시에서는 가게 단추가 링크라 여기 오지 않는다 */
async function qrCardCheck({ page, w, at, check, violations, sleep }) {
  const before = await page.evaluate(`window.scrollY`);
  await page.evaluate(`document.querySelector("[data-get-app=store]").scrollIntoView({ block: "center" })`); await sleep(300);
  await page.evaluate(`document.querySelector("[data-get-app=store]").click()`); await sleep(450);
  const qr = await page.evaluate(`(() => { const b = document.querySelector("[data-get-app=store]"), p = document.getElementById(b.getAttribute("aria-controls")), img = p && p.querySelector("img"), s = p && getComputedStyle(p.parentElement); return p ? { open: b.getAttribute("aria-expanded"), vis: s.visibility, op: s.opacity, w: Math.round(p.getBoundingClientRect().width), r: getComputedStyle(p).borderTopLeftRadius, img: img ? [Math.round(img.getBoundingClientRect().width), img.complete && img.naturalWidth > 0] : null } : null; })()`);
  if (!qr || qr.open !== "true" || qr.vis !== "visible" || qr.op !== "1" || qr.w !== mv("doc11/9/qrCard.widthWide") || qr.r !== `${mv("doc11/9/qrCard.radiusWide")}px` || !qr.img || qr.img[0] !== mv("doc11/9/qrCard.qrSize") || !qr.img[1]) violations.push(`${at(w)} · PC 가게 단추 → QR 카드가 실측과 달라요(${JSON.stringify(qr)})`);
  await check(page, `새 소개 화면(${w} · QR 카드)`, w);
  await page.keyboard.press("Escape"); await sleep(300);
  if (await page.evaluate(`document.querySelector("[data-get-app=store]").getAttribute("aria-expanded")`) !== "false") violations.push(`${at(w)} · Esc 로 QR 카드가 닫히지 않아요`);
  await page.evaluate(`window.scrollTo(0, ${before})`); await sleep(300);
}

/** 넓은 화면(1440 · 휴대폰 표시 아님)에서 QR 카드를 실제로 연다 — 2026-12-05 감사: 휴대폰 폭에서만 돌아 QR 줄에 한 번도 닿지 않았다 */
export async function introQrWideRule({ page, BASE, width, check, violations, sleep }) {
  const at = (w) => `${w}px · 새 소개 화면`;
  await page.evaluate(`document.cookie = "syn_intro=1; path=/; max-age=900"`).catch(() => {});
  await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  await page.waitForSelector("[data-intro-site]", { timeout: 20000 }).catch(() => {});
  if (!(await page.$("[data-intro-site]"))) { violations.push(`${at(width)} · 검사 못 함: 시험 쿠키(syn_intro=1)를 달아도 새 소개 화면이 없어요`); return; }
  await sleep(1500);
  const tag = await page.evaluate(`document.querySelector("[data-get-app=store]")?.tagName ?? null`);
  if (tag !== "BUTTON") { violations.push(`${at(width)} · PC 표시인데 가게 단추가 QR 카드 단추가 아니에요(${tag})`); return; }
  // 넓은 화면의 소개 사이트는 휴대폰 틀 밖 전체 폭 — 휴대폰 틀 규칙(⑤)만 빼고(ui-rules.mjs NO_PHONE_FRAME 의 까닭) 다른 공통 검사는 그대로
  const wide = (p, name, w, opts = {}) => check(p, name, w, { ...opts, noPhoneFrame: true });
  await wide(page, `새 소개 화면(${width})`, width);
  await qrCardCheck({ page, w: width, at, check: wide, violations, sleep });
  // 공통 검사가 살아 있는지 — 글씨와 바탕이 같은 색(시스템 색 Canvas)인 입력칸을 넣으면 대비 위반이 나와야 한다(넘침은 440px 이하에서만 보는 검사라 대비로 확인)
  const probe = [];
  await page.evaluate(`(() => { const d = document.createElement("input"); d.id = "__contrast_probe"; d.setAttribute("aria-label", "대비 시험"); d.value = "대비 시험"; d.style.cssText = "position:fixed;top:0;left:0;z-index:2147483647;width:10em;height:2em;color:Canvas;-webkit-text-fill-color:Canvas;background:Canvas"; document.body.appendChild(d); })()`);
  await wide(page, `새 소개 화면(${width} · 대비 주입)`, width, { collect: probe });
  await page.evaluate(`document.getElementById("__contrast_probe")?.remove()`);
  if (!probe.some(line => line.includes("대비"))) violations.push(`${at(width)} · 휴대폰 틀 규칙만 빼야 하는데 공통 검사(대비)까지 꺼졌어요 — 같은 색 입력칸을 넣어도 잡히지 않음`);
}

export async function introSiteRule({ page, BASE, width, check, violations, sleep }) {
  const at = (w) => `${w}px · 새 소개 화면`;
  // 스위치 꺼짐(쿠키 없음) — 지금 첫 화면 그대로
  const off = await page.evaluate(`({ intro: !!document.querySelector("[data-intro-site]"), home: !!document.querySelector("footer.home-footer") })`).catch(() => null);
  if (off?.intro) violations.push(`${at(width)} · 스위치가 꺼져 있는데 새 소개 화면이 보여요`);
  await page.evaluate(`document.cookie = "syn_intro=1; path=/; max-age=900"`);
  try {
    for (const w of [width, 412]) {
      await page.setViewport({ width: w, height: w === 412 ? 915 : 812, isMobile: true, hasTouch: true });
      await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
      await page.waitForSelector("[data-intro-site]", { timeout: 20000 }).catch(() => {});
      if (!(await page.$("[data-intro-site]"))) { violations.push(`${at(w)} · 검사 못 함: 시험 쿠키(syn_intro=1)를 달아도 새 소개 화면이 없어요`); continue; }
      await sleep(1500);
      for (const item of await page.evaluate(MEASURE, M).catch(error => [`재기 실패: ${String(error).slice(0, 120)}`])) violations.push(`${at(w)} · 실측: ${item}`);
      // 법정 바닥글은 새 소개 화면 아래에도 그대로
      if (!(await page.evaluate(`!!document.querySelector("details.home-footer-details[open]")`))) violations.push(`${at(w)} · 법정 바닥글(사업자 정보, 펼침)이 없어요`);
      await check(page, `새 소개 화면(${w})`, w);

      // 앱 받기 — 휴대폰 표시면 링크(새 창 · 가게 주소), PC 표시면 QR 카드
      const getApp = await page.evaluate(`(() => { const b = document.querySelector("[data-get-app=store]"); return b ? { tag: b.tagName, href: b.getAttribute("href"), target: b.getAttribute("target") } : null; })()`);
      if (!getApp) violations.push(`${at(w)} · 가게 단추가 없어요`);
      else if (getApp.tag === "A") { if (!/^https:\/\/(apps\.apple\.com|play\.google\.com)\//.test(getApp.href ?? "") || getApp.target !== "_blank") violations.push(`${at(w)} · 휴대폰 가게 단추가 가게로 가지 않아요(${getApp.href} · ${getApp.target})`); }
      else {
        await qrCardCheck({ page, w, at, check, violations, sleep });
      }

      // ☰ → ✕ · 흰 판 메뉴 3줄 · Esc 로 닫힘
      await page.evaluate(`document.querySelector("[aria-controls=intro-menu]").click()`); await sleep(450);
      const menu = await page.evaluate(`(() => { const b = document.querySelector("[aria-controls=intro-menu]"), p = document.getElementById("intro-menu"), s = getComputedStyle(p), spans = [...b.querySelectorAll("span > span")].map(e => getComputedStyle(e).transform); return { open: b.getAttribute("aria-expanded"), op: s.opacity, vis: s.visibility, rows: [...p.querySelectorAll("a")].map(a => Math.round(a.getBoundingClientRect().height)), bar: getComputedStyle(document.querySelector("[data-intro-topbar]")).backgroundColor, spans, top: Math.round(p.getBoundingClientRect().top) }; })()`);
      if (menu.open !== "true" || menu.op !== "1" || menu.vis !== "visible") violations.push(`${at(w)} · ☰ 를 눌러도 메뉴가 열리지 않아요(${menu.open} · ${menu.op} · ${menu.vis})`);
      if (menu.rows.join(" ") !== "56 57 57") violations.push(`${at(w)} · 메뉴 줄 높이 ${menu.rows.join(" ")} ≠ 56 57 57`);
      if (menu.top !== M.topbar.height.m) violations.push(`${at(w)} · 메뉴 판이 머리줄(${M.topbar.height.m}) 바로 아래가 아니에요(${menu.top})`);
      if (menu.bar !== "rgb(255, 255, 255)") violations.push(`${at(w)} · 메뉴가 열렸는데 머리줄이 흰 판이 아니에요(${menu.bar})`);
      if (!menu.spans.every(t => /^matrix\(0\.7071/.test(t))) violations.push(`${at(w)} · 열렸는데 ☰ 가 ✕ 로 바뀌지 않았어요(${menu.spans.join(" / ")})`);
      await check(page, `새 소개 화면(${w} · 메뉴)`, w);
      await page.keyboard.press("Escape"); await sleep(350);
      if (await page.evaluate(`document.querySelector("[aria-controls=intro-menu]").getAttribute("aria-expanded")`) !== "false") violations.push(`${at(w)} · Esc 로 메뉴가 닫히지 않아요`);

      // 스크롤: 흰 구간 → 머리줄 흰 .78 · 숨김 −77 · 조금 올리면 나옴
      const introTop = await page.evaluate(topOf("#intro"));
      await page.evaluate(`window.scrollTo(0, ${introTop + 200})`); await sleep(600);
      let state = await page.evaluate(STATE);
      if (state.bg !== "rgba(255, 255, 255, 0.78)") violations.push(`${at(w)} · 흰 구간 머리줄 바탕 ${state.bg} ≠ rgba(255, 255, 255, 0.78)`);
      if (!/-77\)$/.test(state.transform)) violations.push(`${at(w)} · 내려 읽는데 머리줄이 숨지 않아요(${state.transform})`);
      await page.evaluate(`window.scrollTo(0, ${introTop + 160})`); await sleep(600);
      state = await page.evaluate(STATE);
      if (state.transform !== "none" && !/, 0\)$/.test(state.transform)) violations.push(`${at(w)} · 조금 올렸는데 머리줄이 나오지 않아요(${state.transform})`);
      // 뒤판 층: 결과물 윗변이 화면 높이 47.5% 면 반, 맨 위 가까이면 다 · 머리줄 검정 .62 · 알약 흰색
      const vh = w === 412 ? 915 : 812, researchTop = await page.evaluate(topOf("#results"));
      await page.evaluate(`window.scrollTo(0, ${researchTop - 0.475 * vh})`); await sleep(400);
      state = await page.evaluate(STATE);
      if (Math.abs((state.layers[0] ?? -1) - 0.5) > 0.06) violations.push(`${at(w)} · 결과물 윗변이 화면 47.5% 인데 뒤판 층 진하기 ${state.layers[0]} ≠ 0.5`);
      // 구간 윗변이 소수점이면 스크롤이 정수로 잘려 윗변이 머리줄 가운데(34)보다 아래에 남는다 — 올림으로 맞춘다
      await page.evaluate(`window.scrollTo(0, ${Math.ceil(researchTop - 30)})`); await sleep(500);
      await page.evaluate(`window.scrollTo(0, ${Math.ceil(researchTop - 34)})`); await sleep(600);
      state = await page.evaluate(STATE);
      if (state.layers[0] !== 1) violations.push(`${at(w)} · 결과물 구간인데 뒤판 층 진하기 ${state.layers[0]} ≠ 1`);
      if (state.bg !== "rgba(0, 0, 0, 0.62)" || state.pill !== "rgb(255, 255, 255)") violations.push(`${at(w)} · 어두운 구간 머리줄 ${state.bg} · 알약 ${state.pill} ≠ rgba(0, 0, 0, 0.62) · 흰색`);
      const priceTop = await page.evaluate(topOf("#price"));
      await page.evaluate(`window.scrollTo(0, ${priceTop})`); await sleep(500);
      state = await page.evaluate(STATE);
      if (state.layers[1] !== 1) violations.push(`${at(w)} · 요금 구간인데 검정 층 진하기 ${state.layers[1]} ≠ 1`);
      // 질문 하나를 펴면 › 가 돌고 답 칸이 열린다
      await page.evaluate(`document.querySelector("#price button[aria-expanded]").click()`); await sleep(600);
      const faq = await page.evaluate(`(() => { const b = document.querySelector("#price button[aria-expanded]"), p = document.getElementById(b.getAttribute("aria-controls")); return { open: b.getAttribute("aria-expanded"), h: p.getBoundingClientRect().height, turn: getComputedStyle(b.lastElementChild).transform, links: p.querySelectorAll("a").length }; })()`);
      if (faq.open !== "true" || faq.h < 40 || !/^matrix\(0, 1|^matrix\(6\.1/.test(faq.turn) || faq.links < 1) violations.push(`${at(w)} · 질문을 눌러도 답이 펴지지 않아요(${faq.open} · 높이 ${Math.round(faq.h)} · ${faq.turn} · 링크 ${faq.links})`);
      await check(page, `새 소개 화면(${w} · 질문 펼침)`, w);
      // 맨 끝: 흰 판이 끝나고 뒤에 고정된 바닥(제목 · 알약)이 드러난다
      await page.evaluate(`window.scrollTo(0, document.querySelector("[data-intro-site]").getBoundingClientRect().bottom + scrollY - innerHeight)`); await sleep(600);
      const end = await page.evaluate(`(() => { const t = document.getElementById("intro-bottom-title").getBoundingClientRect(), white = document.querySelector("[data-intro-tone=clear]").parentElement.getBoundingClientRect(); return { title: Math.round(t.top), bottom: Math.round(t.bottom), white: Math.round(white.bottom) }; })()`);
      if (!(end.title >= end.white && end.bottom <= vh)) violations.push(`${at(w)} · 맨 끝에서 바닥 제목이 흰 판 아래로 드러나지 않아요(제목 ${end.title}~${end.bottom} · 흰 판 끝 ${end.white})`);
      await page.evaluate(`window.scrollTo(0, 0)`);
    }
  } finally {
    await page.evaluate(`document.cookie = "syn_intro=; path=/; max-age=0"`).catch(() => {});
    await page.setViewport({ width, height: 812, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/`, { waitUntil: "networkidle2", timeout: 120000 }).catch(() => {});
  }
}
